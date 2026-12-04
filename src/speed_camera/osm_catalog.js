import { hashPoints } from './snapshots.js';
export const OSM_CATALOG_KEY = 'osm-camera:catalog:v1';

export function validOsmSnapshot(s) {
  if (s?.schemaVersion !== 1 || s.source !== 'OSM-SPEED-CAMERA' ||
      !Number.isFinite(Date.parse(s.generatedAt)) || !Number.isFinite(Date.parse(s.dataAsOf)) || !/^[a-f0-9]{64}$/.test(s.contentSha256 ?? '') ||
      !Array.isArray(s.points) || s.recordCount !== s.points.length || s.points.length < 1 || s.points.length > 30000) return false;
  const ids = new Set();
  return s.points.every(p => {
    if (!p || typeof p.id !== 'string' || !/^osm:\d+$/.test(p.id) || ids.has(p.id) ||
        !Number.isFinite(p.latitude) || p.latitude < 18 || p.latitude > 27 ||
        !Number.isFinite(p.longitude) || p.longitude < 115 || p.longitude > 124 ||
        typeof p.address !== 'string' || !p.address.trim() || typeof p.directionRaw !== 'string' ||
        (p.speedLimitKmh !== null && (!Number.isInteger(p.speedLimitKmh) || p.speedLimitKmh < 10 || p.speedLimitKmh > 130))) return false;
    ids.add(p.id); return true;
  });
}

export async function readOsmPublication(kv, version = null) {
  let catalog;
  try { catalog = JSON.parse(await kv.get(OSM_CATALOG_KEY)); } catch { return null; }
  for (const snapshot of [catalog?.current, catalog?.previous]) {
    if (validOsmSnapshot(snapshot) && (version === null || snapshot.contentSha256 === version) &&
        await hashPoints(snapshot.points) === snapshot.contentSha256) return snapshot;
  }
  return null;
}
