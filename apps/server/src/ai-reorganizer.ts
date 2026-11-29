import OpenAI from 'openai';
import {
  haversineDistanceKm,
  type AiReorganizeResponse,
  type Place,
  type ReorganizedDayPlan,
} from '@tuling/shared';
import { getLlmProfile, getTripById } from './db.ts';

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
 * Ask the configured LLM to intelligently rebalance all existing places across all trip days
 * (including newly added empty days) for geographic proximity, minimal backtracking, and relaxed pacing.
 * Strictly preserves 100% of existing places without dropping or fabricating IDs.
 */
export async function runAiReorganizeTrip(input: {
  tripId: string;
  llmProfileId?: string;
  preference?: string;
}): Promise<AiReorganizeResponse> {
  const trip = getTripById(input.tripId);
  if (!trip) throw new Error('找不到行程');

  const allPlaces: Place[] = trip.days.flatMap((d) => d.places);
  if (allPlaces.length < 2) {
    throw new Error('当前行程地点少于 2 个，先添加一些想去的地方再让 AI 整理吧！');
  }

  const profile = getLlmProfile(input.llmProfileId);
  if (!profile) {
    throw new Error('请先在「设置 → 大模型配置」中填入 DeepSeek 或其他模型 API Key。');
  }

  const placeListForPrompt = allPlaces.map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category,
    lng: Number(p.lngWgs84.toFixed(5)),
    lat: Number(p.latWgs84.toFixed(5)),
    address: p.address || '',
    notes: p.notes || '',
  }));

  const dayListForPrompt = trip.days.map((d) => ({
    dayId: d.id,
    dayIndex: d.dayIndex,
    currentCount: d.places.length,
  }));

  const prompt = `你是「图灵」资深旅行动线规划师。用户现在有 ${trip.days.length} 天行程（其中可能包含刚新增的空白天数），希望你把现有的全部 ${allPlaces.length} 个地点重新合理分配到这 ${trip.days.length} 天里，让每天：
1. **地理片区高度聚拢、绝对顺路不走回头路**（参考每个地点的 lng/lat 经纬度）；
2. **节奏松弛不累人**（避免某一天塞太多、另一天太空；上午适合景点/公园、中午晚上顺路穿插美食、下午茶咖逛街）；
3. **严格保留全部已有 placeId，不能遗漏、不能重复、不能凭空编造 ID**；
4. 给每一天起一个优雅简洁的主题标题（如“第 1 天 · 老城茶馆与烟火美食”）和一句节奏点评，并对整理后的整体路线做合理性与舒适度评估。

目的地城市：${trip.destinationCity}
用户补充偏好：${input.preference?.trim() || '轻松不特种兵、顺路省体力、美食和景点合理穿插'}

可用天数列表：
${JSON.stringify(dayListForPrompt, null, 2)}

全部已有地点（必须全部覆盖且只使用这里的 id）：
${JSON.stringify(placeListForPrompt, null, 2)}

请严格只返回如下 JSON（不要输出其他文字）：
{
  "comfortScore": 92,
  "evaluation": "80字以内的整体合理性与轻松度评估，说明为什么这样分天更省体力、更顺路",
  "tips": [
    "实用贴士 1",
    "实用贴士 2"
  ],
  "days": [
    {
      "dayId": "原样填写 dayId",
      "dayIndex": 1,
      "title": "第 1 天 · 主题名",
      "summary": "25字以内当天节奏与顺路说明",
      "placeIds": ["plc_xxx", "plc_yyy"]
    }
  ]
}`;

  const client = new OpenAI({
    apiKey: profile.apiKey,
    baseURL: profile.baseUrl,
  });

  const completion = await client.chat.completions.create({
    model: profile.modelName,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.3,
  });

  const rawText = completion.choices[0]?.message?.content ?? '';
  let parsed: any;
  try {
    parsed = extractJsonObject(rawText);
  } catch {
    throw new Error('模型未能返回标准整理方案 JSON，请重试一次');
  }

  // Strictly reconcile day IDs & place IDs so zero places are ever lost or duplicated
  const validPlaceMap = new Map(allPlaces.map((p) => [p.id, p]));
  const assigned = new Set<string>();

  const aiDaysRaw: Array<any> = Array.isArray(parsed.days) ? parsed.days : [];
  const normalizedDays: ReorganizedDayPlan[] = trip.days.map((origDay) => {
    const match =
      aiDaysRaw.find((d) => d.dayId === origDay.id) ??
      aiDaysRaw.find((d) => Number(d.dayIndex) === origDay.dayIndex);

    const cleanIds: string[] = [];
    for (const pid of Array.isArray(match?.placeIds) ? match.placeIds : []) {
      if (typeof pid === 'string' && validPlaceMap.has(pid) && !assigned.has(pid)) {
        assigned.add(pid);
        cleanIds.push(pid);
      }
    }

    return {
      dayId: origDay.id,
      dayIndex: origDay.dayIndex,
      title: typeof match?.title === 'string' && match.title.trim() ? match.title.trim() : origDay.title,
      summary: typeof match?.summary === 'string' ? match.summary.trim() : '',
      placeIds: cleanIds,
    };
  });

  // Safety net: if the LLM omitted any existing place, attach it to the geographically nearest day
  for (const place of allPlaces) {
    if (assigned.has(place.id)) continue;
    let bestDay = normalizedDays[0];
    let bestDist = Infinity;
    for (const d of normalizedDays) {
      if (d.placeIds.length === 0) {
        bestDay = d;
        break;
      }
      const lastP = validPlaceMap.get(d.placeIds[d.placeIds.length - 1]);
      if (!lastP) continue;
      const dist = haversineDistanceKm(
        { lng: lastP.lngWgs84, lat: lastP.latWgs84 },
        { lng: place.lngWgs84, lat: place.latWgs84 },
      );
      if (dist < bestDist) {
        bestDist = dist;
        bestDay = d;
      }
    }
    bestDay.placeIds.push(place.id);
    assigned.add(place.id);
  }

  return {
    comfortScore: Math.max(60, Math.min(100, Number(parsed.comfortScore) || 90)),
    evaluation:
      typeof parsed.evaluation === 'string' && parsed.evaluation.trim()
        ? parsed.evaluation.trim()
        : `已将 ${allPlaces.length} 个地点按地理片区和松弛节奏重新分配至 ${trip.days.length} 天，减少绕路并让每天更轻松。`,
    tips: Array.isArray(parsed.tips)
      ? parsed.tips.filter((t: unknown): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 4)
      : [],
    days: normalizedDays,
  };
}
