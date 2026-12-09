import { corsHeaders, jsonResponse } from '../core/utils.js';

import { readPublication, snapshotVersion } from '../speed_camera/snapshots.js';
import { readMobilePublication } from '../speed_camera/mobile_catalog.js';
import { readOsmPublication } from '../speed_camera/osm_catalog.js';

export { validateCameraSnapshot } from '../speed_camera/snapshots.js';

export async function handleSpeedCameraRequest(request, env, url) {
  const dataset = url.searchParams.get('dataset');
  const osm = dataset === 'osm';
  const mobile = dataset === 'mobile' || url.pathname.startsWith('/api/speed-cameras/mobile/');
  const mode = ['/api/speed-cameras/manifest', '/api/speed-cameras/mobile/manifest'].includes(url.pathname) ? 'manifest' :
    ['/api/speed-cameras/snapshot', '/api/speed-cameras/mobile/snapshot'].includes(url.pathname) ? 'snapshot' : null;
  if (request.method !== 'GET' || !mode) return null;
  if (dataset !== null && dataset !== 'mobile' && dataset !== 'osm') {
    return jsonResponse({ error: 'Invalid speed-camera dataset' }, 400, request);
  }

  if (!env.SPEED_CAMERA_DATA || typeof env.SPEED_CAMERA_DATA.get !== 'function') {
    return jsonResponse({ error: 'Speed-camera dataset is not configured' }, 503, request);
  }

  const version = mode === 'snapshot' ? url.searchParams.get('version') : null;
  if (version !== null && (!version || version.length > 64)) {
    return jsonResponse({ error: 'Invalid speed-camera version' }, 400, request);
  }

  let snapshot;
  try {
    if (osm) snapshot = await readOsmPublication(env.SPEED_CAMERA_DATA, version);
    else if (mobile) snapshot = await readMobilePublication(env.SPEED_CAMERA_DATA, version);
    else ({ snapshot } = await readPublication(env.SPEED_CAMERA_DATA, version));
  } catch {
    return jsonResponse({ error: 'Speed-camera dataset temporarily unavailable' }, 503, request);
  }
  if (!snapshot) return jsonResponse({
    error: version === null ? 'Speed-camera dataset unavailable' : 'Requested speed-camera version unavailable',
  }, version === null ? 503 : 404, request);

  const metadata = {
    schemaVersion: snapshot.schemaVersion,
    source: snapshot.source,
    sourceUrl: snapshot.sourceUrl,
    generatedAt: snapshot.generatedAt,
    ...(osm ? { dataAsOf: snapshot.dataAsOf } : {}),
    recordCount: snapshot.recordCount,
    version: snapshotVersion(snapshot),
    ...(mobile ? { coverage: snapshot.coverage, sources: snapshot.sources } : {}),
  };

  return new Response(JSON.stringify(mode === 'manifest' ? metadata : snapshot), {
    status: 200,
    headers: {
      ...corsHeaders(request),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
