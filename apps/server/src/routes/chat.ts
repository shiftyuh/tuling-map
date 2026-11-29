import { Hono } from 'hono';
import type { ChatRequest } from '@tuling/shared';
import { runAiPlanner } from '../ai-planner.ts';
import { broadcastTripUpdate } from '../realtime-bus.ts';

export const chatRoutes = new Hono();

chatRoutes.post('/', async (c) => {
  const body = await c.req.json<ChatRequest>();
  if (!body.tripId || !body.message?.trim()) {
    return c.json({ error: '缺少 tripId 或消息内容' }, 400);
  }
  try {
    const result = await runAiPlanner(body);
    if (result.updatedTrip) {
      broadcastTripUpdate(body.tripId, 'ai_updated');
    }
    return c.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return c.json({ error: msg }, 400);
  }
});
