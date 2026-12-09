import { gameDatabase, socialDatabase } from '../core/databases.js';
import { householdConfig } from './household.js';

export const memberId = id => 'member-' + id;
export const isMember = id => id?.startsWith('member-');

async function partnerOf(env, owner) {
  const row = await socialDatabase(env).prepare(`SELECT CASE WHEN user_a_id=? THEN user_b_id ELSE user_a_id END AS partner
    FROM couple_relationships WHERE status='active' AND (user_a_id=? OR user_b_id=?)`)
    .bind(owner, owner, owner).first();
  return row?.partner ?? null;
}

export async function householdDirectory(env, owner) {
  const social = socialDatabase(env), db = gameDatabase(env);
  const {results} = await social.prepare(`WITH friends AS (
    SELECT CASE WHEN user_one_id=? THEN user_two_id ELSE user_one_id END AS id
    FROM friendships WHERE user_one_id=? OR user_two_id=?)
    SELECT id FROM friends WHERE NOT EXISTS (SELECT 1 FROM user_blocks WHERE
      (blocker_user_id=? AND blocked_user_id=id) OR (blocker_user_id=id AND blocked_user_id=?))
    AND NOT EXISTS (SELECT 1 FROM account_tombstones WHERE user_id=id)`).bind(owner,owner,owner,owner,owner).all();
  const ids = [owner,...results.map(row => row.id)];
  const partner = await partnerOf(env,owner);
  const members = [];
  for (let start=0; start<ids.length; start+=80) {
    const chunk=ids.slice(start,start+80), params=chunk.map(()=>'?').join(',');
    const [profiles, active, paired] = await Promise.all([
      db.prepare(`SELECT * FROM household_profiles WHERE owner_id IN (${params})`).bind(...chunk).all(),
      env.DB.prepare(`SELECT id FROM users WHERE lifecycle_status='active' AND id IN (${params})`).bind(...chunk).all(),
      social.prepare(`SELECT user_id FROM couple_active_members WHERE user_id IN (${params})`).bind(...chunk).all()
    ]);
    const available = new Set(active.results.map(r=>r.id));
    const inCouple = new Set(paired.results.map(r=>r.user_id));
    for(const row of profiles.results) {
      if(!available.has(row.owner_id)) continue;
      const self=row.owner_id===owner;
      members.push({self,profile:JSON.parse(row.profile_json),revision:self?row.revision:undefined,
        canPair:!self && (partner===row.owner_id || (partner===null && !inCouple.has(row.owner_id)))});
    }
  }
  return {members, hasPartner:partner!==null};
}

export async function writeProfile(db, owner, body) {
  const config=householdConfig({name:'profile',residents:[{...body.profile,id:memberId(owner)}]});
  if(!config || !Number.isSafeInteger(body.revision) || body.revision<0) return 400;
  const data=JSON.stringify(config.residents[0]);
  const query=body.revision===0
    ? db.prepare('INSERT INTO household_profiles VALUES(?,?,1) ON CONFLICT DO NOTHING').bind(owner,data)
    : db.prepare('UPDATE household_profiles SET profile_json=?,revision=revision+1 WHERE owner_id=? AND revision=?').bind(data,owner,body.revision);
  return (await query.run()).meta.changes ? 200 : 409;
}

export async function resolveMembers(env, owner, config, partnerId) {
  if (!config.residents.some(r=>isMember(r.id)) && partnerId==null) return true;
  const {members,hasPartner}=await householdDirectory(env,owner);
  for(const [i,r] of config.residents.entries()) {
    if(!isMember(r.id)) continue;
    const member=members.find(m=>m.profile.id===r.id);
    if(!member) return false;
    config.residents[i]=member.profile;
  }
  if(partnerId==null) return true;
  const self=memberId(owner);
  if(!config.residents.some(r=>r.id===self) || partnerId===self || !config.residents.some(r=>r.id===partnerId)) return false;
  const eligible=isMember(partnerId)?members.some(m=>m.profile.id===partnerId && m.canPair):!hasPartner;
  if(eligible) config.partnerId=partnerId;
  return eligible;
}
