import OpenAI from 'openai';
import type { ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources/chat/completions';
import {
  convertCoord,
  type ChatRequest,
  type ChatResponse,
  type CoordSystem,
  type MapAction,
  type PlaceCategory,
  type RecommendedPlaceCard,
  type ToolTraceItem,
} from '@tuling/shared';
import {
  addPlaceToTrip,
  getLlmProfile,
  getTripById,
  listMcpServers,
  newId,
} from './db.ts';
import {
  collectEnabledMcpTools,
  invokeMcpTool,
  type DiscoveredMcpTool,
} from './mcp-hub.ts';
import { autoCalculateMissingSegments, enrichPlaceViaAmap } from './amap-enricher.ts';

interface ProposePlaceInput {
  name: string;
  city?: string;
  address?: string;
  category?: PlaceCategory;
  lng?: number;
  lat?: number;
  coordSystem?: CoordSystem;
  dayIndex?: number;
  reason?: string;
}

const BUILTIN_MAP_TOOLS: ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'tuling_propose_places',
      description:
        '向图灵地图画布提交推荐的景点、美食、酒店或打卡地。系统会自动核验真实坐标、进行坐标系纠偏并挂载高德实景照片。当向用户推荐具体地点或规划路线时，务必调用此工具。',
      parameters: {
        type: 'object',
        properties: {
          places: {
            type: 'array',
            description: '推荐的地点列表（按推荐游览顺路顺序排列）',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', description: '精准的地点或店铺名称' },
                city: { type: 'string', description: '所在城市名，例如 成都、杭州' },
                address: { type: 'string', description: '地址或片区说明' },
                category: {
                  type: 'string',
                  enum: ['food', 'scenic', 'hotel', 'transport', 'shopping', 'cafe', 'other'],
                  description: '地点分类',
                },
                lng: { type: 'number', description: '经度（若已通过地图 MCP 查到请务必填写）' },
                lat: { type: 'number', description: '纬度（若已通过地图 MCP 查到请务必填写）' },
                coordSystem: {
                  type: 'string',
                  enum: ['wgs84', 'gcj02', 'bd09'],
                  description: '该坐标所属坐标系（高德 MCP 为 gcj02，百度 MCP 为 bd09，国际 GPS 为 wgs84）',
                },
                dayIndex: { type: 'integer', description: '建议安排在第几天（从 1 开始）' },
                reason: { type: 'string', description: '推荐理由、招牌美食或避坑贴士（50字以内）' },
              },
              required: ['name'],
            },
          },
        },
        required: ['places'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'tuling_focus_map',
      description: '将地图画布镜头平滑飞行到指定坐标位置。',
      parameters: {
        type: 'object',
        properties: {
          lng: { type: 'number', description: '经度' },
          lat: { type: 'number', description: '纬度' },
          coordSystem: {
            type: 'string',
            enum: ['wgs84', 'gcj02', 'bd09'],
            description: '坐标系，默认 gcj02',
          },
          zoom: { type: 'number', description: '缩放级别 10-17，默认 13' },
        },
        required: ['lng', 'lat'],
      },
    },
  },
];

function buildSystemPrompt(req: ChatRequest, tripSummary: string): string {
  const viewportHint = req.viewport
    ? `用户当前地图视野中心（WGS-84）：经度 ${req.viewport.centerWgs84.lng.toFixed(5)}，纬度 ${req.viewport.centerWgs84.lat.toFixed(5)}，缩放级别 ${req.viewport.zoom.toFixed(1)}${req.viewport.cityHint ? `，当前城市：${req.viewport.cityHint}` : ''}。如果用户问“这附近/当前屏幕附近”，请结合该中心位置去检索。`
    : '';

  const pinHint =
    req.pinMode === 'auto'
      ? '当前处于【自动标点模式】：调用 tuling_propose_places 后，地点会自动添加到地图行程中。'
      : '当前处于【手动确认模式】：调用 tuling_propose_places 后，地点会以精美图文卡片呈现给用户，由用户自主点击是否落图。';

  return `你是「图灵 (TuLing)」——一位懂地理、懂当地烟火气、追求顺路与松弛感的私人 AI 旅行规划师。

当前行程上下文：
${tripSummary}
${viewportHint}
${pinHint}

核心工作原则：
1. 若已接入外部地图 MCP 工具（如高德、百度、搜索），请优先调用它们查询真实 POI、美食名店与天气，绝不凭空编造不存在的店铺。
2. **务必控制查询轮次，提高效率**：只需用 1~2 轮 \`maps_text_search\`（可并行查景点、美食）和最多 1 次天气查询即可；**绝对不要对每个景点逐个反复调用 \`maps_search_detail\`**，因为当你调用 \`tuling_propose_places\` 时，系统后端会自动并发补全每个地点的真实坐标、实景图、评分、人均和营业时间！
3. 拿到候选地点后，**必须尽快调用 \`tuling_propose_places\`** 把推荐地点结构化输出到地图画布上，然后再用清晰、有温度的中文给出完整行程建议。
4. 严禁自己在回复文本中编造 Markdown 图片链接（如 \`![](http://...)\`），图片由系统自动挂载到地点卡片上。
5. 规划多日路线时，按地理片区顺路聚拢，避免走回头路。`;
}

async function processProposePlaces(
  rawList: ProposePlaceInput[],
  trip: { id: string; destinationCity: string; centerLngWgs84: number; centerLatWgs84: number },
  pinMode: ChatRequest['pinMode'],
  collectedCards: RecommendedPlaceCard[],
  actions: MapAction[],
  toolTraces: ToolTraceItem[],
): Promise<string[]> {
  const validItems = rawList.filter((item) => item?.name && item.name.trim());
  const addedNames: string[] = [];

  // Enrich in parallel batches of 4 so pinning 8 places takes ~1 second instead of 10 seconds
  for (let i = 0; i < validItems.length; i += 4) {
    const batch = validItems.slice(i, i + 4);
    const results = await Promise.all(
      batch.map(async (item) => {
        const city = item.city || trip.destinationCity;
        const enriched = await enrichPlaceViaAmap(item.name, city);
        return { item, city, enriched };
      }),
    );

    for (const { item, city, enriched } of results) {
      let lngWgs84 = trip.centerLngWgs84;
      let latWgs84 = trip.centerLatWgs84;
      let sourceCoordSystem: CoordSystem = 'wgs84';

      if (enriched) {
        lngWgs84 = enriched.lngWgs84;
        latWgs84 = enriched.latWgs84;
        sourceCoordSystem = enriched.sourceCoordSystem;
      } else if (typeof item.lng === 'number' && typeof item.lat === 'number') {
        sourceCoordSystem = item.coordSystem || 'gcj02';
        const converted = convertCoord(
          { lng: item.lng, lat: item.lat },
          sourceCoordSystem,
          'wgs84',
        );
        lngWgs84 = converted.lng;
        latWgs84 = converted.lat;
      }

      const card: RecommendedPlaceCard = {
        tempId: newId('card'),
        name: enriched?.name || item.name,
        address: enriched?.address || item.address,
        city: enriched?.city || city,
        category: item.category || 'scenic',
        lngWgs84,
        latWgs84,
        sourceCoordSystem,
        dayIndex: Math.max(1, Number(item.dayIndex) || 1),
        reason: item.reason,
        rating: enriched?.rating,
        cost: enriched?.cost,
        openTime: enriched?.openTime,
        photos: enriched?.photos ?? [],
      };

      if (pinMode === 'auto') {
        const saved = addPlaceToTrip({
          tripId: trip.id,
          dayIndex: card.dayIndex,
          name: card.name,
          address: card.address,
          city: card.city,
          category: card.category,
          lngWgs84: card.lngWgs84,
          latWgs84: card.latWgs84,
          sourceCoordSystem: card.sourceCoordSystem,
          photos: card.photos,
          rating: card.rating,
          cost: card.cost,
          openTime: card.openTime,
          notes: card.reason,
          status: 'planned',
        });
        card.addedPlaceId = saved.id;
      }

      collectedCards.push(card);
      addedNames.push(card.name);
    }
  }

  if (collectedCards.length > 0) {
    actions.push({
      type: 'fly_to',
      lngWgs84: collectedCards[0].lngWgs84,
      latWgs84: collectedCards[0].latWgs84,
      zoom: 13.5,
      pitch: 45,
    });
  }

  toolTraces.push({
    serverName: '图灵地图画布',
    toolName: pinMode === 'auto' ? '自动标点与实景图挂载' : '生成确认卡片与实景图挂载',
    status: 'ok',
    summary: `处理了 ${addedNames.length} 个地点：${addedNames.join('、')}`,
  });

  return addedNames;
}

export async function runAiPlanner(req: ChatRequest): Promise<ChatResponse> {
  const profile = getLlmProfile(req.llmProfileId);
  if (!profile) {
    throw new Error('尚未配置大模型 API。请点击右上角「设置 → 大模型配置」，填入你的 DeepSeek 或其他模型 Key。');
  }

  const trip = getTripById(req.tripId);
  if (!trip) {
    throw new Error(`找不到行程 ${req.tripId}`);
  }

  const tripSummary = [
    `行程标题：${trip.title}（目的地：${trip.destinationCity}）`,
    ...trip.days.map(
      (d) =>
        `Day ${d.dayIndex}（${d.places.length}个点）：${
          d.places.map((p) => p.name).join(' → ') || '暂无安排'
        }`,
    ),
  ].join('\n');

  // 1. Discover tools from enabled MCP servers
  const mcpServers = listMcpServers();
  const { tools: mcpTools, errors: mcpErrors } = await collectEnabledMcpTools(mcpServers);

  const toolTraces: ToolTraceItem[] = mcpErrors.map((e) => ({
    serverName: e.serverName,
    toolName: 'connect',
    status: 'error',
    summary: `连接失败：${e.error}`,
  }));

  const mcpToolMap = new Map<string, DiscoveredMcpTool>();
  const openaiTools: ChatCompletionTool[] = [...BUILTIN_MAP_TOOLS];

  for (const t of mcpTools) {
    mcpToolMap.set(t.qualifiedName, t);
    openaiTools.push({
      type: 'function',
      function: {
        name: t.qualifiedName,
        description: t.description.slice(0, 1024),
        parameters: t.inputSchema,
      },
    });
  }

  const client = new OpenAI({
    apiKey: profile.apiKey,
    baseURL: profile.baseUrl,
  });

  const messages: ChatCompletionMessageParam[] = [
    { role: 'system', content: buildSystemPrompt(req, tripSummary) },
    ...req.history.slice(-10).map((m) => ({
      role: m.role,
      content: m.content,
    })),
    { role: 'user', content: req.message },
  ];

  const collectedCards: RecommendedPlaceCard[] = [];
  const actions: MapAction[] = [];
  let finalReply = '';

  // Multi-turn tool calling loop: allow up to 4 external MCP search rounds, then narrow to map tools only
  const MAX_STEPS = 6;
  for (let step = 0; step < MAX_STEPS; step++) {
    // From step 4 onward, only expose built-in map tools so the model stops endlessly polling MCP details
    const allowExternalMcp = step < 4;
    const activeTools = allowExternalMcp ? openaiTools : BUILTIN_MAP_TOOLS;

    if (step === 4 && collectedCards.length === 0) {
      messages.push({
        role: 'user',
        content:
          '系统提示：你已经收集了足够多的地点信息，请立刻停止继续检索，直接调用 tuling_propose_places 把规划好的全部地点提交到地图上！',
      });
    }

    const completion = await client.chat.completions.create({
      model: profile.modelName,
      messages,
      tools: activeTools,
      tool_choice: 'auto',
      temperature: 0.6,
    });

    const choice = completion.choices[0];
    const msg = choice?.message;
    if (!msg) break;

    messages.push(msg);

    if (!msg.tool_calls || msg.tool_calls.length === 0) {
      finalReply = msg.content || '';
      break;
    }

    // Run tool calls in parallel per step for dramatically faster responses
    const toolResults = await Promise.all(
      msg.tool_calls.map(async (tc) => {
        if (tc.type !== 'function') return null;
        const fnName = tc.function.name;
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(tc.function.arguments || '{}');
        } catch {
          parsedArgs = {};
        }

        if (fnName === 'tuling_propose_places') {
          const rawList = (parsedArgs.places as ProposePlaceInput[] | undefined) ?? [];
          const addedNames = await processProposePlaces(
            rawList,
            trip,
            req.pinMode,
            collectedCards,
            actions,
            toolTraces,
          );
          return {
            role: 'tool' as const,
            tool_call_id: tc.id,
            content: JSON.stringify({
              ok: true,
              mode: req.pinMode,
              count: addedNames.length,
              places: addedNames,
            }),
          };
        }

        if (fnName === 'tuling_focus_map') {
          const lng = Number(parsedArgs.lng);
          const lat = Number(parsedArgs.lat);
          const cs = (parsedArgs.coordSystem as CoordSystem) || 'gcj02';
          if (Number.isFinite(lng) && Number.isFinite(lat)) {
            const wgs = convertCoord({ lng, lat }, cs, 'wgs84');
            actions.push({
              type: 'fly_to',
              lngWgs84: wgs.lng,
              latWgs84: wgs.lat,
              zoom: Number(parsedArgs.zoom) || 13,
              pitch: 45,
            });
          }
          return {
            role: 'tool' as const,
            tool_call_id: tc.id,
            content: JSON.stringify({ ok: true }),
          };
        }

        const targetTool = mcpToolMap.get(fnName);
        if (!targetTool) {
          return {
            role: 'tool' as const,
            tool_call_id: tc.id,
            content: JSON.stringify({ error: `Unknown tool: ${fnName}` }),
          };
        }

        try {
          const output = await invokeMcpTool(targetTool, parsedArgs);
          toolTraces.push({
            serverName: targetTool.serverName,
            toolName: targetTool.toolName,
            status: 'ok',
            summary: output.slice(0, 100),
          });
          return {
            role: 'tool' as const,
            tool_call_id: tc.id,
            content: output.slice(0, 4500),
          };
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          toolTraces.push({
            serverName: targetTool.serverName,
            toolName: targetTool.toolName,
            status: 'error',
            summary: errMsg,
          });
          return {
            role: 'tool' as const,
            tool_call_id: tc.id,
            content: JSON.stringify({ error: errMsg }),
          };
        }
      }),
    );

    for (const r of toolResults) {
      if (r) messages.push(r);
    }
  }

  // Guaranteed finalization 1: If the loop ended after tool calls without writing a final reply, ask for clean summary text
  if (!finalReply.trim()) {
    try {
      const summaryCompletion = await client.chat.completions.create({
        model: profile.modelName,
        messages: [
          ...messages,
          {
            role: 'user',
            content:
              '请直接基于以上已查询到的真实地点信息，用清晰友好的中文为用户总结这份完整的分天路线与美食游玩建议（不要再调用任何工具）。',
          },
        ],
        temperature: 0.6,
      });
      finalReply = summaryCompletion.choices[0]?.message?.content || '';
    } catch {
      // keep fallback text below
    }
  }

  if (req.pinMode === 'auto' && collectedCards.length > 0) {
    await autoCalculateMissingSegments(trip.id);
  }

  const updatedTrip = req.pinMode === 'auto' && collectedCards.length > 0 ? getTripById(trip.id) : undefined;

  return {
    reply: finalReply || '已为你整理好地点建议，请查看下方的图文卡片和地图标点！',
    cards: collectedCards,
    actions,
    toolTraces,
    updatedTrip,
  };
}
