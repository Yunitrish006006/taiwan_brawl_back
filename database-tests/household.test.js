import { env } from 'cloudflare:workers';
import { applyD1Migrations } from 'cloudflare:test';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import worker from '../src/index.js';
import { deliverLifecycle } from '../src/features/account_lifecycle.js';

const api = '/api/household/share';
const opened = Date.parse('2026-11-24T23:20:00Z');
const portrait = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMIacgAAAJoAT2nFyrCAAAAAElFTkSuQmCC';
const readers = {
  name: '窗邊 <script>小屋</script>',
  residents: [{ name: '小雨', interests: ['read'], photo: portrait }],
};

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.MAIN_MIGRATIONS);
  await applyD1Migrations(env.SOCIAL_DB, env.SOCIAL_MIGRATIONS);
  await applyD1Migrations(env.GAME_DB, env.GAME_MIGRATIONS);
  for (const id of [201, 202, 211, 212]) {
    await env.DB.prepare('INSERT INTO users (id, name, email) VALUES (?, ?, ?)')
      .bind(id, 'Household test', `${id}@example.invalid`).run();
    await env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, '2099-01-01T00:00:00Z')")
      .bind(`test-${id}`, id).run();
  }
});

afterEach(() => vi.useRealTimers());

function call(path, { method = 'GET', actor, headers = {}, payload } = {}) {
  const request = new Request(`https://household.example${path}`, {
    method,
    headers: {
      ...(actor ? { Authorization: `Bearer test-${actor}`, 'X-Expected-Account-ID': String(actor) } : {}),
      ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  return worker.fetch(request, env, {});
}

test('household forms a live, persisted, read-only view and revokes its link', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(opened);
  const create = await call(api, { method: 'PUT', actor: 201, payload: {
    config: readers, revision: null, createdAt: opened,
  } });
  expect(create.status).toBe(200);
  const { share } = await create.json();
  expect(share.result.current[0].activity).toBe('breakfast');
  expect(share.result.events[0].activity).toBe('arrive');

  vi.setSystemTime(opened + 10 * 60_000);
  const page = await call(share.sharePath);
  expect(page.status).toBe(200);
  expect(page.headers.get('Cache-Control')).toBe('no-store');
  const html = await page.text();
  expect(html).toContain('窗邊 &lt;script&gt;小屋&lt;/script&gt;');
  expect(html).toContain('看書');
  expect(html).toContain('src="data:image/png;base64,' + portrait + '"');
  expect(html).not.toMatch(/<script>|登入|其他小遊戲/);
  const row = await env.GAME_DB.prepare('SELECT evaluated_ms, result_json FROM household_shares WHERE owner_id = 201').first();
  expect(row.evaluated_ms).toBe(opened + 10 * 60_000);
  expect(JSON.parse(row.result_json).events).toMatchObject([{ activity: 'read', name: '小雨' }, {activity:'arrive'}]);

  expect((await (await call(api, { actor: 202 })).json()).share).toBeNull();
  expect((await call(api, { actor: 202, headers: { 'X-Expected-Account-ID': '201' } })).status).toBe(409);
  expect((await call(share.sharePath, { method: 'PUT', actor: 201 })).status).toBe(405);
  expect((await call(api, { method: 'PUT', actor: 201, headers: { Origin: 'https://elsewhere.example' },
    payload: { config: readers, revision: null } })).status).toBe(403);

  vi.setSystemTime(opened + 20 * 60_000);
  const updatePayload = {
    config: { name: '雨天小屋', residents: [{ name: '阿海', interests: ['cook'] }] },
    revision: share.revision,
    sharePath: share.sharePath,
  };
  const updated = await (await call(api, { method: 'PUT', actor: 201, payload: updatePayload })).json();
  expect(updated.share.sharePath).toBe(share.sharePath);
  expect(updated.share.revision).toBe(2);
  expect(updated.share.result.events[0].name).toBe('小雨');
  const repeated = await (await call(api, { method: 'PUT', actor: 201, payload: updatePayload })).json();
  expect(repeated.share.revision).toBe(2);

  const deletePath = `${api}?path=${encodeURIComponent(share.sharePath)}`;
  expect((await call(deletePath, { method: 'DELETE', actor: 202 })).status).toBe(200);
  expect((await call(share.sharePath)).status).toBe(200);
  expect((await call(deletePath, { method: 'DELETE', actor: 201 })).status).toBe(200);
  expect((await call(share.sharePath)).status).toBe(404);

  const republished = await (await call(api, {
    method: 'PUT', actor: 201, payload: { config: readers, revision: null },
  })).json();
  expect(republished.share.sharePath).not.toBe(share.sharePath);
  await deliverLifecycle(env, {
    event_id: crypto.randomUUID(), user_id: 201, epoch: 2, event_type: 'deleting',
  }, 'games');
  expect((await call(republished.share.sharePath)).status).toBe(404);
});

test('private character library survives move-out, validates conflicts, and isolates accounts',async()=>{
  const path='/api/household/player';
  const resident={id:'rain',name:'小雨',age:32,gender:'女',job:'設計師',traits:['獨立'],interests:['read'],likes:['看書'],dislikes:['追劇'],
    events:[{name:'速寫',icon:'🎨',days:1,slot:20,places:['read','water'],minutes:60,note:'畫下今天的天空'}]};
  const put=(revision,residents,layout='courtyard')=>call(path,{method:'PUT',actor:202,payload:{createdAt:opened,revision,config:{name:'中庭',layout,residents}}});
  const get=async(actor)=>(await (await call(path,{actor})).json());
  expect((await put(0,[resident])).status).toBe(200);
  expect((await get(202)).roster[0]).toMatchObject({job:'設計師',events:[{minutes:60}]});
  expect((await put(1,[{...resident,traits:['黏人','獨立']}])).status).toBe(400);
  expect((await put(1,[{...resident,dislikes:['看書']}])).status).toBe(400);
  expect((await put(1,[{...resident,id:'sea',name:'阿海'}],'loft')).status).toBe(200);
  const state=await get(202);
  expect(state.home.layout).toBe('loft');
  expect(state.home.residents.map(r=>r.id)).toEqual(['sea']);
  expect(state.roster.map(r=>r.id)).toEqual(['rain','sea']);
  expect((await put(1,[resident])).status).toBe(409);
  expect((await get(201)).roster).toEqual([]);
  expect((await put(2,state.roster,'terrace')).status).toBe(200);
  expect((await get(202)).home.residents).toHaveLength(2);
  expect((await (await call(api,{actor:202})).json()).share).toBeNull();
});

test('friends can move in regardless of partners, and only eligible residents can be marked as a partner', async () => {
  const path = '/api/household/player';
  const social = env.SOCIAL_DB;
  const write = (actor,payload) => call(path,{method:'PUT',actor,payload});
  const directory = async () => (await call(path,{actor:211})).json();
  const artist = {name:'阿禾',interests:['read']};
  for (const actor of [211,212]) {
    expect((await write(actor,{operation:'profile',profile:artist,revision:0})).status).toBe(200);
  }
  const before = await directory();
  expect(before.home).toBeNull();
  expect(before.members.map(m=>m.profile.id)).toEqual(['member-211']);
  await social.prepare('INSERT INTO friendships(user_one_id,user_two_id) VALUES(211,212)').run();
  const {members} = await directory();
  const residents = members.map(m=>({...m.profile,name:'改名'}));
  const save = (revision,partnerId) => write(211,{config:{name:'家',residents,partnerId},revision,createdAt:opened});
  expect((await save(0,'member-212')).status).toBe(200);
  expect((await directory()).home.residents[1].name).toBe('阿禾');
  await social.prepare("INSERT INTO couple_relationships(id,user_a_id,user_b_id,started_on,status,created_at,updated_at) VALUES('c',212,213,'2026-01-01','active','now','now')").run();
  await social.prepare("INSERT INTO couple_active_members VALUES(212,'c'),(213,'c')").run();
  expect((await save(1,'member-212')).status).toBe(409);
  expect((await save(1,null)).status).toBe(200);
  await social.prepare("UPDATE couple_relationships SET user_a_id=211,user_b_id=212 WHERE id='c'").run();
  await social.prepare("UPDATE couple_active_members SET user_id=211 WHERE user_id=213").run();
  expect((await save(2,'member-212')).status).toBe(200);
  await social.prepare('INSERT INTO user_blocks(blocker_user_id,blocked_user_id) VALUES(212,211)').run();
  expect((await directory()).members).toHaveLength(1);
  expect((await save(3,null)).status).toBe(409);
});
