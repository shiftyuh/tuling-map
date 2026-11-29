import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { tripsRoutes } from './routes/trips.ts';
import { settingsRoutes } from './routes/settings.ts';
import { chatRoutes } from './routes/chat.ts';
import { shareAdminRoutes, sharePublicRoutes } from './routes/share.ts';
import { footprintsRoutes, uploadsRoutes } from './routes/footprints.ts';

const app = new Hono();

app.use(
  '*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Share-Passcode'],
  }),
);

app.get('/api/health', (c) =>
  c.json({
    ok: true,
    name: '图灵 (TuLing) Map Server',
    version: '0.2.1',
    time: new Date().toISOString(),
  }),
);

// Lightweight CORS-safe image proxy so HD poster PNG export cleanly includes real Amap POI photos
app.get('/api/proxy-image', async (c) => {
  const target = c.req.query('url')?.trim();
  if (!target) return c.text('Missing url', 400);
  try {
    const parsed = new URL(target);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return c.text('Invalid protocol', 400);
    }
    const upstream = await fetch(parsed.toString(), { signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) return c.text('Upstream failed', 502);
    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) return c.text('Not an image', 400);
    const buf = await upstream.arrayBuffer();
    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch {
    return c.text('Proxy fetch failed', 502);
  }
});

app.route('/api/trips', tripsRoutes);
app.route('/api/settings', settingsRoutes);
app.route('/api/chat', chatRoutes);
app.route('/api/footprints', footprintsRoutes);
app.route('/api/uploads', uploadsRoutes);
app.route('/api', shareAdminRoutes);
app.route('/api/public', sharePublicRoutes);

const port = Number(process.env.PORT) || 3456;

console.log(`🧭 图灵 (TuLing) 服务端已启动: http://127.0.0.1:${port}`);
serve({
  fetch: app.fetch,
  port,
  hostname: process.env.HOST || '0.0.0.0',
});
