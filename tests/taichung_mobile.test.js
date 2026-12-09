import test from 'node:test';
import assert from 'node:assert/strict';
import refs from '../src/speed_camera/taichung_references.js';
import { MOBILE_SOURCES, parseTaichungMobileCsv } from '../src/speed_camera/mobile_catalog.js';
const source = MOBILE_SOURCES.find(s => s.id === 'taichung-city');
const quote = value => `"${String(value).replaceAll('"', '""')}"`;
const head = ['編號', '轄區分局', '行政區', '取締地點', '取締行向', '速限Speed', '經度', '緯度'].join(',');
function csv(rows) {
  return head+'\n'+rows.map((p, i) => [i+1,'測試',p.district,p.address,p.direction,p.speed,'',''].map(quote).join(',')).join('\n')+'\n';
}
test('Taichung matches current official text and labels approximate provenance', () => {
  const sample = [refs.find(p=>p.coordinateSource==='osm_intersection_reference'), ...refs.filter(p=>p.coordinateSource==='government_house_reference').slice(0,5)];
  const input = csv(sample);
  const points = parseTaichungMobileCsv(input, source);
  assert.equal(points.length, 6);
  assert.equal(points[0].locationPrecision, 'approximate');
  assert.equal(points[0].coordinateSource, 'osm_intersection_reference');
  assert.match(points[0].address, /OSM 路口參考位置/);
  assert.match(points[1].address, /門牌參考位置/);
  const changed = input.replace(sample[1].address, sample[1].address+'變更');
  assert.equal(parseTaichungMobileCsv(changed, source).length, 5);
  const changedLimit = csv([sample[0], {...sample[1], speed:'99'}, ...sample.slice(2)]);
  assert.equal(parseTaichungMobileCsv(changedLimit, source).length, 5);
  assert.equal(parseTaichungMobileCsv(csv(sample.map(x=>({...x, address:x.address+'已取消'}))), source).length, 0);
});
test('only a malformed final incomplete row is discarded', () => {
  const input = csv(refs.slice(0,5));
  assert.equal(parseTaichungMobileCsv(input+'"99","尾列","', source).length, 5);
});
test('removed official Taichung rows are removed rather than restored from stale data', async () => {
  const { syncMobileCatalog, MOBILE_CATALOG_KEY } = await import('../src/speed_camera/mobile_catalog.js');
  const vals = new Map();
  const kv = { get: async k => vals.get(k), put: async (k,v) => vals.set(k,v) };
  const html = `移動式測速 經度 緯度<table>${Array.from({length:6},(_,i)=>`<tr>${[i+1,`測試路${i}`,50,'雙向',120.1+i/1000,24.1].map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')}</table>`;
  const hsinchu = `移動式測速 經度 緯度<table>${Array.from({length:6},(_,i)=>`<tr>${[`新竹${i}(往北)`,50,120.9+i/1000,24.8,'移動式'].map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')}</table>`;
  let taichung = csv(refs.slice(0,50));
  const fetcher = async url => new Response(url.includes('newdatacenter') ? taichung : url.includes('hccp') ? hsinchu : html);
  await syncMobileCatalog({SPEED_CAMERA_DATA:kv}, fetcher);
  assert.equal(JSON.parse(vals.get(MOBILE_CATALOG_KEY)).current.recordCount, 68);
  await syncMobileCatalog({SPEED_CAMERA_DATA:kv}, async url => {
    if (url.includes('newdatacenter')) throw new Error('offline');
    return fetcher(url);
  });
  assert.equal(JSON.parse(vals.get(MOBILE_CATALOG_KEY)).current.recordCount, 68);
  taichung = csv(refs.slice(0,50).map(p=>({...p, address:p.address+'取消'})));
  await syncMobileCatalog({SPEED_CAMERA_DATA:kv}, fetcher);
  const current = JSON.parse(vals.get(MOBILE_CATALOG_KEY)).current;
  assert.equal(current.recordCount, 18);
  assert.equal(current.points.some(p=>p.source==='taichung-city'), false);
});
