import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPoints } from '../src/speed_camera/snapshots.js';
import { OSM_CATALOG_KEY, readOsmPublication, validOsmSnapshot } from '../src/speed_camera/osm_catalog.js';
import { handleSpeedCameraRequest } from '../src/api/speed_camera_api.js';

test('OSM data is independently versioned and rejects corrupted snapshots', async () => {
  const points = [{id:'osm:123', latitude:24, longitude:121, address:'測試', directionRaw:'', speedLimitKmh:null}];
  const snapshot = { schemaVersion:1, source:'OSM-SPEED-CAMERA', sourceUrl:'https://www.openstreetmap.org/copyright',
    generatedAt:'2026-12-04T00:00:00Z', dataAsOf:'2026-12-03T00:00:00Z', recordCount:1, points, contentSha256:await hashPoints(points) };
  let content = JSON.stringify({current:snapshot});
  const kv = { get: async key => key === OSM_CATALOG_KEY ? content : null };
  const url = new URL('https://example.test/api/speed-cameras/manifest?dataset=osm');
  const response = await handleSpeedCameraRequest(new Request(url), { SPEED_CAMERA_DATA:kv }, url);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).source, 'OSM-SPEED-CAMERA');
  assert.equal((await readOsmPublication(kv, snapshot.contentSha256)).recordCount, 1);
  assert.equal(await readOsmPublication(kv, 'bad'), null);
  content = JSON.stringify({current:{...snapshot, points:[{...points[0], latitude:25}]}});
  assert.equal(await readOsmPublication(kv), null);
  assert.equal(validOsmSnapshot({...snapshot, points:[{...points[0], id:'npa7320:1'}]}), false);
});
