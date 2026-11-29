import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { PublicSharePayload, SharePermission } from '@tuling/shared';
import {
  addPlaceComment,
  createShareLink,
  deleteShareLink,
  getMapSettings,
  getTripById,
  listCommentsForTrip,
  listShareLinksForTrip,
  listVotesForTrip,
  togglePlaceVote,
  verifyShareAccess,
} from '../db.ts';
import { broadcastTripUpdate, subscribeTripUpdates } from '../realtime-bus.ts';

export const shareAdminRoutes = new Hono();
export const sharePublicRoutes = new Hono();

// ===== Admin Share Management =====

shareAdminRoutes.get('/trips/:id/shares', (c) => {
  const tripId = c.req.param('id');
  return c.json({ shares: listShareLinksForTrip(tripId) });
});

shareAdminRoutes.post('/trips/:id/shares', async (c) => {
  const tripId = c.req.param('id');
  const trip = getTripById(tripId);
  if (!trip) return c.json({ error: 'Trip not found' }, 404);

  const body = await c.req.json<{
    permission?: SharePermission;
    passcode?: string;
    expiresInDays?: number;
  }>();

  const share = createShareLink({
    tripId,
    permission: body.permission === 'collaborate' ? 'collaborate' : 'read',
    passcode: body.passcode,
    expiresInDays: body.expiresInDays,
  });

  return c.json({ share, shares: listShareLinksForTrip(tripId) }, 201);
});

shareAdminRoutes.delete('/shares/:token', (c) => {
  deleteShareLink(c.req.param('token'));
  return c.json({ ok: true });
});

// ===== Public Isolated Share Endpoints (NO API keys / LLM / MCP exposed!) =====

function readPasscode(c: any): string | undefined {
  return c.req.header('X-Share-Passcode') || c.req.query('passcode') || undefined;
}

sharePublicRoutes.get('/share/:token', (c) => {
  const token = c.req.param('token');
  const check = verifyShareAccess(token, readPasscode(c));
  if (!check.ok) {
    const statusMap = {
      not_found: 404,
      expired: 410,
      passcode_required: 401,
      passcode_invalid: 403,
    } as const;
    return c.json({ error: check.code, code: check.code }, statusMap[check.code]);
  }

  const trip = getTripById(check.share.tripId);
  if (!trip) return c.json({ error: 'not_found', code: 'not_found' }, 404);

  const mapSettings = getMapSettings();
  const payload: PublicSharePayload = {
    share: check.share,
    trip,
    // Strictly only expose frontend map display settings; NEVER amapWebServiceKey / LLM keys / MCP URLs
    mapPublicConfig: {
      activeEngine: mapSettings.activeEngine,
      theme: mapSettings.theme,
      amapJsKey: mapSettings.amapJsKey,
      amapSecurityJsCode: mapSettings.amapSecurityJsCode,
      amapCustomStyleId: mapSettings.amapCustomStyleId,
    },
    votes: listVotesForTrip(trip.id),
    comments: listCommentsForTrip(trip.id),
  };

  return c.json(payload);
});

sharePublicRoutes.post('/share/:token/vote', async (c) => {
  const token = c.req.param('token');
  const check = verifyShareAccess(token, readPasscode(c));
  if (!check.ok) return c.json({ error: check.code, code: check.code }, 403);
  if (check.share.permission !== 'collaborate') {
    return c.json({ error: '当前链接为只读模式，无法点赞投票' }, 403);
  }

  const body = await c.req.json<{ placeId: string; voterName: string }>();
  if (!body.placeId) return c.json({ error: '缺少 placeId' }, 400);

  const votes = togglePlaceVote(check.share.tripId, body.placeId, body.voterName || '同行伙伴');
  broadcastTripUpdate(check.share.tripId, 'vote_updated');
  return c.json({ votes });
});

sharePublicRoutes.post('/share/:token/comment', async (c) => {
  const token = c.req.param('token');
  const check = verifyShareAccess(token, readPasscode(c));
  if (!check.ok) return c.json({ error: check.code, code: check.code }, 403);
  if (check.share.permission !== 'collaborate') {
    return c.json({ error: '当前链接为只读模式，无法留言' }, 403);
  }

  const body = await c.req.json<{ placeId: string; authorName: string; content: string }>();
  if (!body.placeId || !body.content?.trim()) {
    return c.json({ error: '请填写留言内容' }, 400);
  }

  const comment = addPlaceComment(
    check.share.tripId,
    body.placeId,
    body.authorName || '同行伙伴',
    body.content,
  );
  broadcastTripUpdate(check.share.tripId, 'comment_added');
  return c.json({ comment, comments: listCommentsForTrip(check.share.tripId) }, 201);
});

sharePublicRoutes.get('/share/:token/events', (c) => {
  const token = c.req.param('token');
  const check = verifyShareAccess(token, readPasscode(c));
  if (!check.ok) return c.json({ error: check.code }, 403);

  const tripId = check.share.tripId;
  return streamSSE(c, async (stream) => {
    let closed = false;
    const unsubscribe = subscribeTripUpdates(tripId, (ev) => {
      if (closed) return;
      void stream.writeSSE({
        event: ev.type,
        data: JSON.stringify(ev),
      });
    });

    await stream.writeSSE({
      event: 'connected',
      data: JSON.stringify({ tripId, time: new Date().toISOString() }),
    });

    stream.onAbort(() => {
      closed = true;
      unsubscribe();
    });

    // Keep connection alive with lightweight heartbeats
    while (!closed) {
      await stream.sleep(25_000);
      if (!closed) {
        await stream.writeSSE({ event: 'ping', data: '{}' });
      }
    }
    unsubscribe();
  });
});
