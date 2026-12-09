import test from 'node:test';
import assert from 'node:assert/strict';
import { MOBILE_CATALOG_KEY, MOBILE_SOURCES, parseMobileTable, readMobilePublication, syncMobileCatalog } from '../src/speed_camera/mobile_catalog.js';
import { handleSpeedCameraRequest } from '../src/api/speed_camera_api.js';
import { handleApiRequest } from '../src/api/api_router.js';

const sourcePage = n => `移動式測速 經度 緯度<table>${Array.from({length: 6}, (_, i) =>
  `<tr>${[i + 1, `測試路${n}-${i}`, 50, '雙向', 120.1 + i / 1000, 24.1 + i / 1000].map(v => `<td>${v}</td>`).join('')}</tr>`).join('')}</table>`;
const hsinchuPage = n => `移動式測速 經度 緯度<table>${Array.from({length: 6}, (_, i) =>
  `<tr>${[`新竹測試路${n}-${i}(往北)`, 50, 120.9 + i / 1000, 24.8, '移動式'].map(v => `<td>${v}</td>`).join('')}</tr>`).join('')}</table>`;
const cache = () => {
  const values = new Map();
  return { values, get: async k => values.get(k), put: async (k, v) => values.set(k, v) };
};

test('validates official rows and rejects malformed or incomplete listings', () => {
  assert.equal(parseMobileTable(sourcePage(1), MOBILE_SOURCES[0]).length, 6);
  assert.throws(() => parseMobileTable('移動式測速 經度 緯度<table></table>', MOBILE_SOURCES[0]));
  assert.throws(() => parseMobileTable(sourcePage(1).replace('120.1', ''), MOBILE_SOURCES[0]));
  assert.equal(parseMobileTable(hsinchuPage(1), MOBILE_SOURCES[2]).length, 6);
});

test('publishes separately with last good snapshot and versioned mobile routes', async () => {
  const kv = cache();
  let generation = 1;
  const fetcher = async url => new Response(url.includes('hccp.gov.tw') ? hsinchuPage(generation) : sourcePage(`${generation}-${url.includes('hemei') ? 'h' : 'f'}`));
  const env = { SPEED_CAMERA_DATA: kv };
  assert.deepEqual(await syncMobileCatalog(env, fetcher), { updated: true, recordCount: 18 });
  const first = await readMobilePublication(kv);
  const fixedBefore = 'fixed catalog';
  kv.values.set('npa7320:catalog:v1', fixedBefore);
  assert.equal((await syncMobileCatalog(env, fetcher)).updated, false);
  generation++;
  await syncMobileCatalog(env, fetcher);
  assert.equal(kv.values.get('npa7320:catalog:v1'), fixedBefore);
  assert.equal((await readMobilePublication(kv, first.contentSha256)).contentSha256, first.contentSha256);
  const before = kv.values.get(MOBILE_CATALOG_KEY);
  await assert.rejects(syncMobileCatalog(env, async () => new Response('broken')));
  assert.equal(kv.values.get(MOBILE_CATALOG_KEY), before);
  const url = new URL(`https://example.test/api/speed-cameras/mobile/snapshot?version=${first.contentSha256}`);
  const response = await handleSpeedCameraRequest(new Request(url), env, url);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).recordCount, 18);
  const manifestUrl = new URL('https://example.test/api/speed-cameras/mobile/manifest');
  const proxied = await handleApiRequest(new Request(manifestUrl), { SPEED_CAMERA_API: { fetch: async request => handleSpeedCameraRequest(request, env, new URL(request.url)) } }, manifestUrl, {});
  assert.equal(proxied.status, 200);
  assert.match((await proxied.json()).coverage, /彰化/);
  const compatibleUrl = new URL('https://example.test/api/speed-cameras/manifest?dataset=mobile');
  const compatible = await handleApiRequest(new Request(compatibleUrl), { SPEED_CAMERA_API: { fetch: async request => handleSpeedCameraRequest(request, env, new URL(request.url)) } }, compatibleUrl, {});
  assert.equal((await compatible.json()).source, 'POLICE-MOBILE');
  const compatibleSnapshot = new URL(`https://example.test/api/speed-cameras/snapshot?dataset=mobile&version=${first.contentSha256}`);
  const throughExistingRoute = await handleApiRequest(new Request(compatibleSnapshot), { SPEED_CAMERA_API: { fetch: async request => handleSpeedCameraRequest(request, env, new URL(request.url)) } }, compatibleSnapshot, {});
  assert.equal((await throughExistingRoute.json()).recordCount, 18);
});

test('one unavailable city retains its previous records while others update', async () => {
  const kv = cache();
  const env = { SPEED_CAMERA_DATA: kv };
  const initial = async url => new Response(url.includes('hccp.gov.tw') ? hsinchuPage(1) : sourcePage(url.includes('hemei') ? 'h1' : 'f1'));
  await syncMobileCatalog(env, initial);
  const old = await readMobilePublication(kv);
  const updated = async url => {
    if (url.includes('hccp.gov.tw')) throw new Error('offline');
    return new Response(sourcePage(url.includes('hemei') ? 'h2' : 'f2'));
  };
  await syncMobileCatalog(env, updated);
  const current = await readMobilePublication(kv);
  assert.equal(current.recordCount, 18);
  assert.deepEqual(current.points.filter(p => p.source === 'hsinchu-city'), old.points.filter(p => p.source === 'hsinchu-city'));
  assert.notEqual(current.contentSha256, old.contentSha256);
});
