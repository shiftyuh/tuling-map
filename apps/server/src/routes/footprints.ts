import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Hono } from 'hono';
import type { PlaceCategory, PlacePhoto } from '@tuling/shared';
import {
  computeFootprintStats,
  createFootprint,
  deleteFootprint,
  listFootprints,
} from '../db.ts';
import { reverseGeocodeViaAmap } from '../amap-enricher.ts';

const UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export const footprintsRoutes = new Hono();
export const uploadsRoutes = new Hono();

// Serve uploaded personal travel photos cleanly
uploadsRoutes.get('/:filename', (c) => {
  const filename = path.basename(c.req.param('filename'));
  const filePath = path.join(UPLOADS_DIR, filename);
  if (!fs.existsSync(filePath)) return c.text('Not found', 404);
  const ext = path.extname(filename).toLowerCase();
  const mime =
    ext === '.png'
      ? 'image/png'
      : ext === '.webp'
        ? 'image/webp'
        : 'image/jpeg';
  const buf = fs.readFileSync(filePath);
  return new Response(buf, {
    status: 200,
    headers: {
      'Content-Type': mime,
      'Cache-Control': 'public, max-age=31536000',
      'Access-Control-Allow-Origin': '*',
    },
  });
});

// Upload base64 dataURL photo (already client-resized to crisp <=1400px JPEG)
uploadsRoutes.post('/', async (c) => {
  const body = await c.req.json<{ dataUrl?: string; title?: string }>();
  if (!body.dataUrl || !body.dataUrl.startsWith('data:image/')) {
    return c.json({ error: '无效的图片数据' }, 400);
  }
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i.exec(body.dataUrl);
  if (!match) return c.json({ error: '仅支持 JPEG / PNG / WebP 图片' }, 400);
  const ext = match[1].toLowerCase() === 'png' ? 'png' : match[1].toLowerCase() === 'webp' ? 'webp' : 'jpg';
  const buf = Buffer.from(match[2], 'base64');
  if (buf.byteLength > 8 * 1024 * 1024) {
    return c.json({ error: '单张图片不能超过 8MB' }, 400);
  }
  const filename = `photo_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf);
  return c.json({
    url: `/api/uploads/${filename}`,
    title: body.title || filename,
  });
});

// Footprints CRUD
footprintsRoutes.get('/', (c) => {
  const footprints = listFootprints();
  return c.json({
    footprints,
    stats: computeFootprintStats(footprints),
  });
});

footprintsRoutes.post('/regeo', async (c) => {
  const body = await c.req.json<{ lngWgs84: number; latWgs84: number }>();
  if (!Number.isFinite(body.lngWgs84) || !Number.isFinite(body.latWgs84)) {
    return c.json({ error: '无效坐标' }, 400);
  }
  const geo = await reverseGeocodeViaAmap({ lng: body.lngWgs84, lat: body.latWgs84 });
  return c.json({ geo });
});

footprintsRoutes.post('/', async (c) => {
  const body = await c.req.json<{
    placeId?: string;
    tripId?: string;
    name?: string;
    city?: string;
    province?: string;
    address?: string;
    category?: PlaceCategory;
    lngWgs84: number;
    latWgs84: number;
    visitedAt?: string;
    rating?: number;
    note?: string;
    photos?: PlacePhoto[];
  }>();

  if (!Number.isFinite(body.lngWgs84) || !Number.isFinite(body.latWgs84)) {
    return c.json({ error: '缺少有效坐标' }, 400);
  }

  let name = body.name?.trim() || '';
  let city = body.city?.trim() || '';
  let province = body.province?.trim() || '';
  let address = body.address?.trim() || '';

  if (!name || !city || !province) {
    const geo = await reverseGeocodeViaAmap({ lng: body.lngWgs84, lat: body.latWgs84 });
    if (geo) {
      if (!name) name = geo.name;
      if (!city) city = geo.city;
      if (!province) province = geo.province;
      if (!address) address = geo.address;
    }
  }

  const footprint = createFootprint({
    placeId: body.placeId,
    tripId: body.tripId,
    name: name || '旅行足迹',
    city: city || '未知城市',
    province,
    address,
    category: body.category ?? 'scenic',
    lngWgs84: body.lngWgs84,
    latWgs84: body.latWgs84,
    visitedAt: body.visitedAt,
    rating: body.rating ?? 5,
    note: body.note,
    photos: body.photos ?? [],
  });

  const footprints = listFootprints();
  return c.json(
    {
      footprint,
      footprints,
      stats: computeFootprintStats(footprints),
    },
    201,
  );
});

footprintsRoutes.post('/batch', async (c) => {
  const body = await c.req.json<{
    items: Array<{
      name?: string;
      city?: string;
      province?: string;
      address?: string;
      category?: PlaceCategory;
      lngWgs84: number;
      latWgs84: number;
      visitedAt?: string;
      rating?: number;
      note?: string;
      photos?: PlacePhoto[];
    }>;
  }>();

  for (const item of body.items ?? []) {
    if (!Number.isFinite(item.lngWgs84) || !Number.isFinite(item.latWgs84)) continue;
    let name = item.name?.trim() || '';
    let city = item.city?.trim() || '';
    let province = item.province?.trim() || '';
    let address = item.address?.trim() || '';

    if (!name || !city || !province) {
      const geo = await reverseGeocodeViaAmap({ lng: item.lngWgs84, lat: item.latWgs84 });
      if (geo) {
        if (!name) name = geo.name;
        if (!city) city = geo.city;
        if (!province) province = geo.province;
        if (!address) address = geo.address;
      }
    }

    createFootprint({
      name: name || '旅行足迹',
      city: city || '未知城市',
      province,
      address,
      category: item.category ?? 'scenic',
      lngWgs84: item.lngWgs84,
      latWgs84: item.latWgs84,
      visitedAt: item.visitedAt,
      rating: item.rating ?? 5,
      note: item.note,
      photos: item.photos ?? [],
    });
  }

  const footprints = listFootprints();
  return c.json({ footprints, stats: computeFootprintStats(footprints) }, 201);
});

footprintsRoutes.delete('/:id', (c) => {
  deleteFootprint(c.req.param('id'));
  const footprints = listFootprints();
  return c.json({ ok: true, footprints, stats: computeFootprintStats(footprints) });
});
