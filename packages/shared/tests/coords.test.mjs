import test from 'node:test';
import assert from 'node:assert/strict';
import {
  wgs84ToGcj02,
  gcj02ToWgs84,
  gcj02ToBd09,
  bd09ToGcj02,
  convertCoord,
  haversineDistanceKm,
} from '../src/coords.ts';

test('WGS-84 <-> GCJ-02 round-trip precision in China (Chengdu Chunxi Rd)', () => {
  const orig = { lng: 104.081534, lat: 30.657349 };
  const gcj = wgs84ToGcj02(orig.lng, orig.lat);
  // GCJ-02 in China should be visibly offset from WGS-84
  assert.ok(Math.abs(gcj.lng - orig.lng) > 0.001);
  const back = gcj02ToWgs84(gcj.lng, gcj.lat);
  assert.ok(Math.abs(back.lng - orig.lng) < 1e-6);
  assert.ok(Math.abs(back.lat - orig.lat) < 1e-6);
});

test('WGS-84 <-> BD-09 conversion round-trip precision', () => {
  const orig = { lng: 116.397428, lat: 39.90923 };
  const bd = convertCoord(orig, 'wgs84', 'bd09');
  const back = convertCoord(bd, 'bd09', 'wgs84');
  assert.ok(Math.abs(back.lng - orig.lng) < 1e-4);
  assert.ok(Math.abs(back.lat - orig.lat) < 1e-4);
});

test('GCJ-02 <-> BD-09 round-trip precision', () => {
  const orig = { lng: 121.473701, lat: 31.230416 };
  const bd = gcj02ToBd09(orig.lng, orig.lat);
  const back = bd09ToGcj02(bd.lng, bd.lat);
  assert.ok(Math.abs(back.lng - orig.lng) < 1e-5);
  assert.ok(Math.abs(back.lat - orig.lat) < 1e-5);
});

test('Out of China coordinates remain untouched', () => {
  const tokyo = { lng: 139.767125, lat: 35.681236 };
  const gcj = wgs84ToGcj02(tokyo.lng, tokyo.lat);
  assert.deepEqual(gcj, tokyo);
});

test('Haversine distance Beijing <-> Shanghai is around 1068 km', () => {
  const d = haversineDistanceKm(
    { lng: 116.4074, lat: 39.9042 },
    { lng: 121.4737, lat: 31.2304 },
  );
  assert.ok(d > 1050 && d < 1090, `unexpected distance: ${d}`);
});
