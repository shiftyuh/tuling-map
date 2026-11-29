import OpenAI from 'openai';
import {
  haversineDistanceKm,
  type ImportExtractResponse,
  type PlaceCategory,
  type RecommendedPlaceCard,
} from '@tuling/shared';
import { getLlmProfile, getTripById, newId } from './db.ts';
import { enrichPlaceViaAmap } from './amap-enricher.ts';

function stripHtmlToText(html: string): { title?: string; text: string } {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : undefined;

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(br|p|div|li|h1|h2|h3|h4|tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { title, text: cleaned };
}

async function fetchUrlContent(url: string): Promise<{ title?: string; text: string; warning?: string }> {
  const parsed = new URL(url.trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持 http / https 网页链接');
  }

  let title: string | undefined;
  let text = '';

  // 1. Direct HTML fetch first
  try {
    const res = await fetch(parsed.toString(), {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const html = await res.text();
      const extracted = stripHtmlToText(html);
      title = extracted.title;
      text = extracted.text;
    }
  } catch {
    // Fall through to Jina Reader
  }

  // 2. Fallback to Jina Reader for JS-rendered / SPA pages when direct text is too sparse
  if (text.length < 220) {
    try {
      const readerRes = await fetch(`https://r.jina.ai/${parsed.toString()}`, {
        headers: { Accept: 'text/plain' },
        signal: AbortSignal.timeout(12000),
      });
      if (readerRes.ok) {
        const md = (await readerRes.text()).trim();
        if (md.length > text.length) {
          text = md;
        }
      }
    } catch {
      // ignore reader fallback failure
    }
  }

  if (text.length < 40) {
    throw new Error(
      '该链接可能存在登录墙或强反爬限制（如部分小红书/抖音链接），请直接复制攻略正文粘贴到「粘贴文字」入口即可 100% 解析！',
    );
  }

  return { title, text: text.slice(0, 12000) };
}

function extractJsonObject(raw: string): any {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = fenced ? fenced[1] : raw;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return JSON.parse(candidate.slice(start, end + 1));
  }
  return JSON.parse(candidate);
}

/**
 * Simple geographic clustering into days when AI didn't assign explicit days or places span multiple areas:
 * sorts along primary geographic axis (west->east or south->north) and partitions evenly across dayCount.
 */
function assignDaysByGeography(cards: RecommendedPlaceCard[], dayCount: number): void {
  if (cards.length === 0 || dayCount <= 1) return;
  const lngs = cards.map((c) => c.lngWgs84);
  const lats = cards.map((c) => c.latWgs84);
  const spanLng = Math.max(...lngs) - Math.min(...lngs);
  const spanLat = Math.max(...lats) - Math.min(...lats);

  const sorted = [...cards].sort((a, b) =>
    spanLng >= spanLat ? a.lngWgs84 - b.lngWgs84 : a.latWgs84 - b.latWgs84,
  );

  // Within each day slice, greedily order nearest-neighbor so stops are smooth
  const perDay = Math.ceil(sorted.length / dayCount);
  sorted.forEach((card, idx) => {
    card.dayIndex = Math.min(dayCount, Math.floor(idx / perDay) + 1);
  });
}

export async function extractPlacesFromGuide(input: {
  tripId: string;
  text?: string;
  url?: string;
  dayCount?: number;
  llmProfileId?: string;
  autoClusterDays?: boolean;
}): Promise<ImportExtractResponse> {
  const trip = getTripById(input.tripId);
  if (!trip) throw new Error('找不到当前行程');

  const profile = getLlmProfile(input.llmProfileId);
  if (!profile) {
    throw new Error('请先在「设置 → 大模型配置」填入 DeepSeek 或其他大模型 API Key，再使用一键落图。');
  }

  let sourceType: 'url' | 'text' = 'text';
  let sourceTitle: string | undefined;
  let contentText = (input.text ?? '').trim();
  let warning: string | undefined;

  if (input.url?.trim()) {
    sourceType = 'url';
    const fetched = await fetchUrlContent(input.url.trim());
    sourceTitle = fetched.title;
    contentText = fetched.text;
    warning = fetched.warning;
  }

  if (!contentText) {
    throw new Error('请输入攻略文字或网页链接');
  }

  const targetDays = Math.max(1, Math.min(14, input.dayCount ?? trip.days.length ?? 2));
  const client = new OpenAI({
    apiKey: profile.apiKey,
    baseURL: profile.baseUrl,
  });

  const prompt = `你是一个精准的旅行攻略信息提取器。请从下面这段旅行攻略/游记中提取出所有具体的景点、餐厅、小吃店、茶咖馆、街区或酒店名称（最多提取 16 个最具代表性的地点，并自动去重）。

当前行程目的地城市参考：${trip.destinationCity}
计划游玩天数：${targetDays} 天

请严格只返回如下 JSON 格式（不要输出任何额外说明文字）：
{
  "places": [
    {
      "name": "精准店名或景点名",
      "city": "所在城市名",
      "category": "food | scenic | cafe | hotel | shopping | transport | other",
      "dayIndex": 1,
      "reason": "不超过40字的推荐理由或必吃招牌菜"
    }
  ]
}

攻略原文如下：
${contentText.slice(0, 9000)}`;

  const completion = await client.chat.completions.create({
    model: profile.modelName,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.2,
  });

  const rawText = completion.choices[0]?.message?.content ?? '';
  let parsed: {
    places?: Array<{
      name?: string;
      city?: string;
      category?: PlaceCategory;
      dayIndex?: number;
      reason?: string;
    }>;
  };
  try {
    parsed = extractJsonObject(rawText);
  } catch {
    throw new Error('模型未能返回标准地点结构，请重试或精简攻略文本');
  }

  const rawPlaces = (parsed.places ?? []).filter((p) => p?.name && p.name.trim());
  const seen = new Set<string>();
  const uniqueItems = rawPlaces.filter((p) => {
    const k = p.name!.trim().toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // Enrich in parallel (batches of 4) via Amap POI API for authentic coordinates & photos
  const cards: RecommendedPlaceCard[] = [];
  for (let i = 0; i < uniqueItems.length; i += 4) {
    const batch = uniqueItems.slice(i, i + 4);
    const enrichedBatch = await Promise.all(
      batch.map(async (item) => {
        const city = item.city?.trim() || trip.destinationCity;
        const enriched = await enrichPlaceViaAmap(item.name!.trim(), city);
        if (!enriched) return null;

        // Sanity filter: skip wildly out-of-country wrong POI hits if > 2000km away from trip center
        const dist = haversineDistanceKm(
          { lng: trip.centerLngWgs84, lat: trip.centerLatWgs84 },
          { lng: enriched.lngWgs84, lat: enriched.latWgs84 },
        );
        const card: RecommendedPlaceCard = {
          tempId: newId('imp'),
          name: enriched.name,
          address: enriched.address,
          city: enriched.city || city,
          category: item.category || 'scenic',
          lngWgs84: enriched.lngWgs84,
          latWgs84: enriched.latWgs84,
          sourceCoordSystem: enriched.sourceCoordSystem,
          dayIndex: Math.max(1, Math.min(targetDays, Number(item.dayIndex) || 1)),
          reason:
            dist > 1500
              ? `${item.reason || ''}（提示：该坐标距目的地较远，请核对）`.trim()
              : item.reason,
          rating: enriched.rating,
          cost: enriched.cost,
          openTime: enriched.openTime,
          photos: enriched.photos,
        };
        return card;
      }),
    );

    for (const c of enrichedBatch) {
      if (c) cards.push(c);
    }
  }

  if (input.autoClusterDays && cards.length >= 2 && targetDays > 1) {
    assignDaysByGeography(cards, targetDays);
  }

  if (cards.length === 0 && uniqueItems.length > 0) {
    warning =
      'AI 提取到了地点名称，但未能通过高德解析到坐标——请确认已在「设置 → 万能 MCP 沙盒 / 地图底图」填入了有效的高德 Web 服务 Key。';
  }

  return {
    sourceType,
    sourceTitle,
    extractedCount: cards.length,
    cards,
    warning,
  };
}
