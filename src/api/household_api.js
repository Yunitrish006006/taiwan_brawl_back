import { gameDatabase } from '../core/databases.js';
import { requireUser } from '../core/request_helpers.js';
import { jsonResponse } from '../core/utils.js';
import { householdConfig, observeHousehold } from '../features/household.js';

import { householdDirectory, isMember, resolveMembers, writeProfile } from '../features/household_friends.js';

export const householdApiPath = '/api/household/share';
const maxBody = 510_000;
const retryLimit = 4;

function reply(data, status, request) {
  const response = jsonResponse(data, status, request);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

async function readPayload(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json' || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let input = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(input + decoder.decode());
      size += value.byteLength;
      if (size > maxBody) {
        await reader.cancel();
        return null;
      }
      input += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function resultFor(row, now) {
  const config = JSON.parse(row.config_json);
  const previous = JSON.parse(row.result_json);
  const result = observeHousehold(config, row.since_ms, now, previous.events.reverse(), previous.carried, previous.moveIn);
  return { config, result };
}

async function advance(db, column, id) {
  for (let attempt = 0; attempt < retryLimit; attempt++) {
    const row = await db.prepare(`SELECT * FROM household_shares WHERE ${column} = ?`).bind(id).first();
    if (!row) return null;
    const now = Math.max(row.evaluated_ms, Date.now());
    if (JSON.parse(row.result_json).version === 2 && Math.floor(row.evaluated_ms / 60_000) === Math.floor(now / 60_000)) {
      return { row, config: JSON.parse(row.config_json), result: JSON.parse(row.result_json) };
    }
    const { config, result } = resultFor(row, now);
    const updated = await db.prepare(`UPDATE household_shares SET evaluated_ms = ?, result_json = ?
      WHERE owner_id = ? AND share_id = ? AND revision = ? AND evaluated_ms = ?`)
      .bind(now, JSON.stringify(result), row.owner_id, row.share_id, row.revision, row.evaluated_ms).run();
    if (updated.meta.changes) return { row: { ...row, evaluated_ms: now }, config, result };
  }
  throw new Error('Household share changed during refresh');
}

export function findPublicHousehold(env, shareId) {
  return advance(gameDatabase(env), 'share_id', shareId);
}

const ownerView = ({ row, config, result }) => ({
  sharePath: `/house/${row.share_id}`,
  revision: row.revision,
  since: row.since_ms,
  config,
  result,
});

async function playerData(request,db,owner,env) {
  if(request.method==='GET'){
    const [homes,profiles]=await db.batch([
      db.prepare('SELECT home_json, revision FROM household_players WHERE owner_id=?').bind(owner),
      db.prepare('SELECT profile_json FROM household_characters WHERE owner_id=? ORDER BY character_id').bind(owner)
    ]);
    const row=homes.results[0];
    const roster=profiles.results.map(p=>JSON.parse(p.profile_json));
    const home=row ? JSON.parse(row.home_json) : null;
    if(home) home.residents=home.residents.map(id=>typeof id==='object' ? id : roster.find(p=>p.id===id));
    const directory=await householdDirectory(env,owner);
    return reply({home,roster,...directory,revision:row?.revision??0},200,request);
  }
  if(request.method!=='PUT')return reply({error:'Method not allowed'},405,request);
  const body=await readPayload(request);
  if(body?.operation==='profile') {
    const status=await writeProfile(db,owner,body);
    return reply(status===200 ? {revision:body.revision+1} : {error:'Invalid or outdated profile'},status,request);
  }
  const config=householdConfig(body?.config);
  if(!config || !config.residents.every(r=>r.id) || !Number.isSafeInteger(body.revision) || body.revision<0 || !Number.isSafeInteger(body.createdAt))
    return reply({error:'Invalid player home'},400,request);
  if(!await resolveMembers(env,owner,config,body.config.partnerId)) return reply({error:"Resident or relationship unavailable"},409,request);
  const home=JSON.stringify({name:config.name,layout:config.layout,partnerId:config.partnerId,createdAt:body.createdAt,residents:config.residents.map(r=>isMember(r.id)?r:r.id)});
  const token=crypto.randomUUID();
  const update=body.revision===0
    ? db.prepare('INSERT INTO household_players VALUES(?,?,1,?) ON CONFLICT(owner_id) DO NOTHING').bind(owner,home,token)
    : db.prepare('UPDATE household_players SET home_json=?,revision=revision+1,write_token=? WHERE owner_id=? AND revision=?').bind(home,token,owner,body.revision);
  const result=await db.batch([update,...config.residents.filter(r=>!isMember(r.id)).map(r=>db.prepare(
    `INSERT INTO household_characters SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM household_players WHERE owner_id=? AND write_token=?)
     ON CONFLICT(owner_id,character_id) DO UPDATE SET profile_json=excluded.profile_json`
  ).bind(owner,r.id,JSON.stringify(r),owner,token))]);
  return result[0].meta.changes ? reply({revision:body.revision+1},200,request) : reply({error:'Player data changed'},409,request);
}

export async function handleHouseholdApi(request, env, url) {
  const player=url.pathname==='/api/household/player';
  if (!player && url.pathname !== householdApiPath) return null;
  if (!['GET', 'PUT', 'DELETE'].includes(request.method)) return reply({ error: 'Method not allowed' }, 405, request);
  const origin = request.headers.get('Origin');
  // Web uses the integrated Worker's cookie. Native clients use a bearer.
  const trustedMutation = origin ? origin === url.origin : request.headers.get('Authorization')?.startsWith('Bearer ');
  if (request.method !== 'GET' && !trustedMutation) {
    return reply({ error: 'Forbidden origin' }, 403, request);
  }
  const user = await requireUser(request, env);
  if (!user) return reply({ error: 'Not logged in' }, 401, request);
  if (request.headers.get('X-Expected-Account-ID') !== String(user.id)) {
    return reply({ error: 'Account changed' }, 409, request);
  }
  const db = gameDatabase(env);
  if(player) return playerData(request,db,user.id,env);
  if (request.method === 'GET') {
    const state = await advance(db, 'owner_id', user.id);
    return reply({ share: state ? ownerView(state) : null }, 200, request);
  }
  if (request.method === 'DELETE') {
    const path = url.searchParams.get('path');
    const match = path?.match(/^\/house\/([a-f0-9]{32})$/);
    if (!match) return reply({ error: 'Invalid share link' }, 400, request);
    await db.prepare('DELETE FROM household_shares WHERE owner_id = ? AND share_id = ?').bind(user.id, match[1]).run();
    return reply({ share: null }, 200, request);
  }

  const payload = await readPayload(request);
  const config = householdConfig(payload?.config);
  if (!config || !(payload.revision === null || Number.isSafeInteger(payload.revision) && payload.revision > 0)) {
    return reply({ error: 'Invalid household' }, 400, request);
  }
  if (!await resolveMembers(env,user.id,config,payload.config.partnerId)) return reply({error:"Resident or relationship unavailable"},409,request);
  const serialized = JSON.stringify(config);
  for (let attempt = 0; attempt < retryLimit; attempt++) {
    const row = await db.prepare('SELECT * FROM household_shares WHERE owner_id = ?').bind(user.id).first();
    if (row?.config_json === serialized &&
      (payload.revision === null || payload.sharePath === `/house/${row.share_id}`)) {
      const current = await advance(db, 'owner_id', user.id);
      return reply({ share: current ? ownerView(current) : null }, 200, request);
    }
    if ((row?.revision ?? null) !== payload.revision || (row && payload.sharePath !== `/house/${row.share_id}`)) {
      return reply({ error: 'Share changed. Refresh before updating.' }, 409, request);
    }
    const now = Math.max(row?.evaluated_ms ?? 0, Date.now());
    const shareId = row?.share_id ?? crypto.randomUUID().replaceAll('-', '');
    const since = row ? now : Math.min(now, Math.max(now - 172_800_000,
      Number.isSafeInteger(payload.createdAt) ? payload.createdAt : now));
    const prior = row ? resultFor(row, now).result : null;
    const history = prior?.events.reverse() ?? [];
    const result = observeHousehold(config, since, now, history, prior?.current, !row);
    const updated = row
      ? await db.prepare(`UPDATE household_shares SET config_json = ?, since_ms = ?, evaluated_ms = ?,
          result_json = ?, revision = revision + 1 WHERE owner_id = ? AND share_id = ? AND revision = ? AND evaluated_ms = ?`)
        .bind(serialized, since, now, JSON.stringify(result), user.id, shareId, row.revision, row.evaluated_ms).run()
      : await db.prepare(`INSERT INTO household_shares (owner_id, share_id, config_json, since_ms, evaluated_ms, result_json)
          VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(owner_id) DO NOTHING`)
        .bind(user.id, shareId, serialized, since, now, JSON.stringify(result)).run();
    if (updated.meta.changes) return reply({ share: ownerView({
      row: { share_id: shareId, revision: (row?.revision ?? 0) + 1, since_ms: since }, config, result,
    }) }, 200, request);
  }
  return reply({ error: 'Share changed. Refresh before updating.' }, 409, request);
}
