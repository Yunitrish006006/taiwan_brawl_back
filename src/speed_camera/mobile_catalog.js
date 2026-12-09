import { hashPoints, MAX_BYTES } from './snapshots.js';
import { parseCsvObjects } from './csv.js';
import taichungReferences from './taichung_references.js';

export const MOBILE_CATALOG_KEY = 'mobile-camera:catalog:v1';
export const MOBILE_SOURCES = Object.freeze([
  { id: 'changhua-hemei', agency: '彰化縣警察局和美分局', url: 'https://www.chpb.gov.tw/hemei/Announcement/C042100?ID=16b30f6b-8da4-4182-9c3a-7a9d3b4c67e5&PageIndex=1&PageType=1' },
  { id: 'changhua-fangyuan', agency: '彰化縣警察局芳苑分局', url: 'https://www.chpb.gov.tw/fangyuan/Announcement/C053100?ID=afe34ce3-4296-401a-bfe9-488dd72f21db&PageIndex=1&PageType=1' },
  { id: 'hsinchu-city', agency: '新竹市警察局交通警察隊', city: '新竹市', url: 'https://tra6.hccp.gov.tw/trafficweb/pages/camera' },
  { id: 'taichung-city', agency: '臺中市政府警察局', city: '臺中市', url: 'https://newdatacenter.taichung.gov.tw/api/v1/no-auth/resource.download?rid=98a68386-8664-4004-a00b-5318e826646e' },
]);

function text(html) {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, value) => String.fromCodePoint(Number(value)))
    .replace(/\s+/g, ' ').trim();
}

// Parse the published enforcement tables. Refuse incomplete or changed source
// pages so a transient response never replaces last-good data.
export function parseMobileTable(html, source) {
  if (typeof html !== 'string' || new TextEncoder().encode(html).length > 2_000_000 ||
      !html.includes('移動式') || !html.includes('經度') || !html.includes('緯度')) {
    throw new Error('Mobile camera source missing expected content');
  }
  const tables = [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)];
  const points = [];
  for (const [, table] of tables) {
    for (const [, row] of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m => text(m[1]));
      let address, rawLimit, directionRaw, lon, lat;
      if (source.id === 'hsinchu-city') {
        if (cells.length !== 5 || cells[4] !== '移動式') continue;
        [address, rawLimit, lon, lat] = cells;
        // Only retain explicit compass directions; other destinations remain unknown.
        directionRaw = address.match(/[（(](往東|往西|往南|往北|北上|南下|雙向)[）)]/)?.[1] ?? '';
      } else {
        if (cells.length !== 6 || !/^\d+$/.test(cells[0])) continue;
        [, address, rawLimit, directionRaw, lon, lat] = cells;
      }
      const longitude = Number(lon), latitude = Number(lat), speedLimitKmh = Number(rawLimit);
      if (!address || !lon || !lat || !Number.isFinite(latitude) || latitude < 18 || latitude > 27 ||
          !Number.isFinite(longitude) || longitude < 115 || longitude > 124 ||
          !Number.isInteger(speedLimitKmh) || speedLimitKmh < 10 || speedLimitKmh > 130) {
        throw new Error('Invalid mobile camera row');
      }
      points.push({
        id: `mobile:${source.id}:${encodeURIComponent(address)}:${latitude.toFixed(6)}:${longitude.toFixed(6)}:${encodeURIComponent(directionRaw)}`,
        type: 'mobile_enforcement_location', source: source.id, sourceUrl: source.url,
        agency: source.agency, city: source.city ?? '彰化縣', address, directionRaw, latitude, longitude, speedLimitKmh,
      });
    }
  }
  if (points.length < 5 || new Set(points.map(p => p.id)).size !== points.length) {
    throw new Error('Mobile camera source has too few or duplicate points');
  }
  return points;
}

// A reference is eligible only while the current official row matches all four
// audited fields. The coordinate is explicitly approximate and never presented
// as a police-provided enforcement-device coordinate.
export function parseTaichungMobileCsv(csv, source) {
  let rows;
  try {
    rows = parseCsvObjects(csv);
  } catch (error) {
    // Some official exports end mid-quoted final row. Never repair or publish
    // that row: parse only complete preceding records, and reject all other
    // malformed input. Last-good and per-source count safeguards still apply.
    const lastNewline = csv.lastIndexOf('\n');
    const tail = csv.slice(lastNewline + 1);
    if (error.message !== 'Unclosed quoted CSV field' || lastNewline < 0 ||
        !/^"\d+",/.test(tail) || !tail.endsWith(',"')) throw error;
    rows = parseCsvObjects(csv.slice(0, lastNewline + 1));
  }
  if (rows.length < 5 || !['行政區', '取締地點', '取締行向', '速限Speed'].every(k => k in rows[0])) {
    throw new Error('Taichung announcement missing expected rows or columns');
  }
  const key = (district, address, direction, speed) => JSON.stringify([district, address, direction, speed].map(x => x.trim()));
  const index = new Map(taichungReferences.map(p => [key(p.district, p.address, p.direction, p.speed), p]));
  const seen = new Set();
  const points = [];
  for (const row of rows) {
    const match = index.get(key(row['行政區'], row['取締地點'], row['取締行向'], row['速限Speed']));
    if (!match) continue;
    const id = `mobile:taichung-city:${encodeURIComponent(match.district)}:${encodeURIComponent(match.address)}:${encodeURIComponent(match.direction)}`;
    if (seen.has(id)) throw new Error('Duplicate Taichung announcement');
    seen.add(id);
    const osm = match.coordinateSource === 'osm_intersection_reference';
    points.push({ id, type: 'mobile_enforcement_location', source: source.id, sourceUrl: source.url,
      agency: source.agency, city: source.city, address: `${match.district}${match.address}${osm ? '（OSM 路口參考位置，© OpenStreetMap 貢獻者）' : '（門牌參考位置）'}`,
      directionRaw: match.direction, latitude: match.latitude, longitude: match.longitude,
      speedLimitKmh: Number(match.speed), locationPrecision: 'approximate', coordinateSource: match.coordinateSource,
      coordinateSourceUrl: osm ? 'https://www.openstreetmap.org/copyright' : 'https://data.gov.tw/dataset/177460' });
  }
  return points;
}

export function validMobileSnapshot(snapshot) {
  if (snapshot?.schemaVersion !== 1 || snapshot.source !== 'POLICE-MOBILE' ||
      !Number.isFinite(Date.parse(snapshot.generatedAt)) || !Array.isArray(snapshot.points) ||
      snapshot.recordCount !== snapshot.points.length || snapshot.points.length < 1 || snapshot.points.length > 30000 ||
      !/^[a-f0-9]{64}$/.test(snapshot.contentSha256 ?? '')) return false;
  const seen = new Set();
  return snapshot.points.every(p => {
    if (!p || typeof p.id !== 'string' || !p.id.startsWith('mobile:') || seen.has(p.id) ||
      p.type !== 'mobile_enforcement_location' || typeof p.address !== 'string' || !p.address.trim() ||
      typeof p.directionRaw !== 'string' || !Number.isFinite(p.latitude) || p.latitude < 18 || p.latitude > 27 ||
      !Number.isFinite(p.longitude) || p.longitude < 115 || p.longitude > 124 ||
      !Number.isInteger(p.speedLimitKmh) || p.speedLimitKmh < 10 || p.speedLimitKmh > 130 ||
      (p.locationPrecision !== undefined && (p.locationPrecision !== 'approximate' ||
        !['government_house_reference', 'osm_intersection_reference'].includes(p.coordinateSource) ||
        typeof p.coordinateSourceUrl !== 'string'))) return false;
    seen.add(p.id); return true;
  });
}

export async function readMobilePublication(kv, version = null) {
  let catalog;
  try { catalog = JSON.parse(await kv.get(MOBILE_CATALOG_KEY)); } catch { return null; }
  for (const snapshot of [catalog?.current, catalog?.previous]) {
    if (validMobileSnapshot(snapshot) && (version === null || snapshot.contentSha256 === version) &&
        await hashPoints(snapshot.points) === snapshot.contentSha256) return snapshot;
  }
  return null;
}

export async function syncMobileCatalog(env, fetcher = fetch) {
  const kv = env?.SPEED_CAMERA_DATA;
  if (!kv?.get || !kv?.put) throw new Error('Mobile camera storage unavailable');
  const old = await readMobilePublication(kv);
  const all = [];
  const included = [];
  let freshSources = 0;
  let taichungValidated = false;
  for (const source of MOBILE_SOURCES) {
    const prior = old?.points.filter(point => point.source === source.id) ?? [];
    try {
    const response = await fetcher(source.url, { signal: AbortSignal.timeout(30000), redirect: 'error' });
    if (!response.ok) throw new Error(`Mobile camera source unavailable: ${source.id}`);
    if (Number(response.headers.get('content-length')) > 2_000_000 || !response.body) {
      throw new Error('Mobile camera source exceeds size limit');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let size = 0, body = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 2_000_000) throw new Error('Mobile camera source exceeds size limit');
        body += decoder.decode(value, { stream: true });
      }
      body += decoder.decode();
    } finally { reader.releaseLock(); }
    const points = source.id === 'taichung-city' ? parseTaichungMobileCsv(body, source) : parseMobileTable(body, source);
    if (source.id === 'taichung-city') taichungValidated = true;
    if (source.id !== 'taichung-city' && prior.length && points.length < prior.length * 0.8) throw new Error('Source count dropped unexpectedly');
    all.push(...points);
    if (points.length) included.push(source);
    freshSources++;
    } catch (error) {
      if (prior.length) { all.push(...prior); included.push(source); }
      console.warn(`Mobile camera source unavailable: ${source.id}`, String(error));
    }
  }
  if (!freshSources) throw new Error('No mobile camera sources available');
  all.sort((a, b) => a.id.localeCompare(b.id));
  const contentSha256 = await hashPoints(all);
  if (old?.contentSha256 === contentSha256) return { updated: false, recordCount: old.recordCount };
  if (old && all.length < old.recordCount * 0.8 && !taichungValidated) throw new Error('Mobile camera record count dropped unexpectedly');
  const current = { schemaVersion: 1, source: 'POLICE-MOBILE', generatedAt: new Date().toISOString(),
    recordCount: all.length, contentSha256, coverage: included.map(({ agency }) => agency).join('、'),
    sources: included.map(({ agency, url }) => ({ agency, url })), points: all };
  if (!validMobileSnapshot(current)) throw new Error('Invalid mobile camera snapshot');
  const payload = JSON.stringify({ format: 1, current, previous: old });
  if (new TextEncoder().encode(payload).length > MAX_BYTES) throw new Error('Mobile camera catalog too large');
  await kv.put(MOBILE_CATALOG_KEY, payload);
  return { updated: true, recordCount: current.recordCount };
}
