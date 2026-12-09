import {traitGroups,preferenceGroups,conflictPairs,eventPlaces,eventIcons} from './household_catalog.js';
import {layoutTransforms} from './household_layouts.js';

const traitsAllowed = Object.values(traitGroups).flat();
const preferencesAllowed = Object.values(preferenceGroups).flat();
function validList(values, allowed, max) {
  return Array.isArray(values) && values.length <= max && new Set(values).size === values.length && values.every(v=>allowed.includes(v));
}
function validEvent(e) {
  return e && text(e.name,32) && eventIcons.includes(e.icon) && [1,2,7].includes(e.days) &&
    [30,60,90,120].includes(e.minutes) && Number.isInteger(e.slot) && e.slot>=0 && e.slot<48 &&
    validList(e.places,Object.keys(eventPlaces),6) && e.places.length>0 && Number.isInteger(e.phase??0) && (e.phase??0)>=0 && (e.phase??0)<e.days && typeof e.note==='string' && e.note.length<=80;
}
function customAt(r,slot,elapsed,awakeSlots){
  for(const e of r.events ?? []){
    const delta=(slot%48-e.slot+48)%48;
    const start=slot-delta;
    if(Math.floor(start/48)%e.days!==(e.phase??0) || delta>=e.minutes/30 || delta>elapsed) continue;
    const place=e.places[Math.floor(start/48)%e.places.length];
    return {activity:'custom:'+JSON.stringify([place,e.icon,e.name,e.note]),delta,length:Math.min(e.minutes/30,awakeSlots-elapsed+delta)};
  }
  return null;
}
// This schedule is also used by the Flutter owner's offline preview.
const minute = 60_000;
const dayLength = 1440 * minute;
const taipeiOffset = 480 * minute;
export const interests = ['read', 'cook', 'watch', 'chat', 'water'];
const slotMs = 30 * minute;

function moment(config, at) {
  const slot = Math.floor((at + taipeiOffset) / slotMs);
  const halfHour = slot % 48;
  const people = config.residents.map((r, index) => {
    const wake = (r.wake ?? 7) * 2;
    const bed = (r.bed ?? 23) * 2;
    const elapsed = (halfHour - wake + 48) % 48;
    const awakeSlots = (bed - wake + 48) % 48;
    const choice = slot + index;
    const blocked = r.dislikes ?? [];
    const words = {read:'看書',cook:'下廚',watch:'追劇',water:'園藝'};
    const options = [...r.interests.filter(id => id !== 'chat' && !blocked.includes(words[id])), ...(r.likes ?? []).filter(x=>x!=='聊天').map(x=>'pref:'+x)];
    let activity = options[choice % options.length] ?? 'rest';
    if (r.favorite && r.favorite !== 'chat' && !blocked.includes(words[r.favorite]) && choice % 3 !== 0) activity = r.favorite;
    if (elapsed >= awakeSlots) activity = 'sleep';
    else if (elapsed === 0) activity = 'breakfast';
    else if (halfHour === 24) activity = 'lunch';
    else if (halfHour === 36) activity = 'dinner';
    const custom=elapsed<awakeSlots ? customAt(r,slot,elapsed,awakeSlots) : null;
    if(custom) return {at:at-custom.delta*slotMs,index,name:r.name,activity:custom.activity,until:at+(custom.length-custom.delta)*slotMs};
    return { at, index, name: r.name, activity };
  });
  const free = people.filter(p => !p.activity.startsWith('custom:') && !config.residents[p.index].dislikes?.includes('聊天') && !['sleep','breakfast','lunch','dinner'].includes(p.activity));
  const initiator = free.find(p => {
    const r = config.residents[p.index];
    const interval = r.social === 'quiet' ? 16 : r.social === 'social' || r.favorite === 'chat' ? 3 : r.interests.includes('chat') ? 4 : 8;
    return (slot + p.index + 2) % interval === 0;
  });
  if (initiator && free.length > 1) {
    const partner = free.find(p => p !== initiator);
    initiator.activity = partner.activity = 'chat';
  }
  for (const p of people) {
    p.until ??= at + slotMs;
    if (p.activity === 'sleep') {
      const wake = (config.residents[p.index].wake ?? 7) * 2;
      const bed = (config.residents[p.index].bed ?? 23) * 2;
      p.at -= ((halfHour - bed + 48) % 48) * slotMs;
      p.until = at + ((wake - halfHour + 48) % 48) * slotMs;
    }
  }
  return people;
}

export function observeHousehold(config, since, now, previous = [], carried = [], moveIn = false) {
  const slot = Math.floor(now / slotMs) * slotMs;
  const events = previous.filter(e => e.at < since && e.at >= now - 2 * dayLength);
  if (moveIn && since >= now - 2 * dayLength) {
    config.residents.forEach((r,index) => events.push({at:since,index,name:r.name,activity:'arrive'}));
  }
  let current = [];
  for (let at = Math.max(slot - 2 * dayLength, Math.floor(since / slotMs) * slotMs); at <= slot; at += slotMs) {
    current = moment(config, at);
    for (const p of current) {
      const old = carried.find(e => e.index === p.index && e.name === p.name && e.until > Math.max(at,since));
      if (old && (old.activity !== 'chat' || carried.filter(e => e.activity === 'chat' && config.residents[e.index]?.name === e.name).length === 2)) Object.assign(p,old);
    }
    const chatting = current.filter(p => p.activity === 'chat');
    if (chatting.length === 1) chatting[0].activity = 'rest';
    if (at < since || (moveIn && at === since)) continue;
    const grouped = new Set();
    for (const p of current) {
      if (p.at !== at) continue;
      if (['chat','lunch','dinner','breakfast'].includes(p.activity)) {
        if (grouped.has(p.activity)) continue;
        grouped.add(p.activity);
        events.push({...p,name:current.filter(e => e.activity === p.activity).map(e => e.name).join('、')});
      } else events.push({...p});
    }
  }
  return { version:2, current, events:events.slice(-48).reverse(), carried, moveIn };
}

function text(value, max) {
  return typeof value === 'string' && value.trim() && value.trim().length <= max
    ? value.trim() : null;
}

function validPng(photo) {
  if (!/^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(photo) || photo.length > 112_000) return false;
  try {
    const header = Uint8Array.from(atob(photo.slice(0, 44)), char => char.charCodeAt(0));
    const view = new DataView(header.buffer);
    const width = view.getUint32(16);
    const height = view.getUint32(20);
    return view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452 &&
      width > 0 && width <= 144 && height > 0 && height <= 144 && photo.length % 4 === 0;
  } catch {
    return false;
  }
}

export function householdConfig(input) {
  const name = text(input?.name, 40);
  if (!name || !Array.isArray(input.residents) || !input.residents.length || input.residents.length > 4) {
    return null;
  }
  const residents = [];
  for (const resident of input.residents) {
    const residentName = text(resident?.name, 24);
    const likes = resident?.interests;
    const photo = resident?.photo ?? null;
    if (!residentName || !Array.isArray(likes) || likes.length > interests.length ||
      likes.some(like => !interests.includes(like)) ||
      (photo !== null && (typeof photo !== 'string' || !validPng(photo)))) return null;
    const {favorite = null, wake = 7, bed = 23, social = 'neutral'} = resident;
    if ((favorite !== null && !likes.includes(favorite)) || !['quiet','neutral','social'].includes(social) ||
        ![wake,bed].every(h => Number.isInteger(h) && h >= 0 && h < 24) || wake === bed) return null;
    const {id=null,job='',age=25,gender='未指定',traits=[],likes:positive=[],dislikes=[],events=[]}=resident;
    if ((id!==null && (typeof id!=='string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id))) ||
        typeof job!=='string'||job.length>40||!Number.isInteger(age)||age<0||age>120||
        !['男','女','未指定'].includes(gender)||!validList(traits,traitsAllowed,10)||
        conflictPairs.some(([a,b])=>traits.includes(a)&&traits.includes(b))||
        !validList(positive,preferencesAllowed,10)||!validList(dislikes,preferencesAllowed,10)||
        positive.some(x=>dislikes.includes(x))||!Array.isArray(events)||events.length>8||!events.every(validEvent)) return null;
    residents.push({ id,job,age,gender,traits,likes:positive,dislikes,events:events.map(({name,icon,days,minutes,slot,places,note,phase=0})=>({name,icon,days,minutes,slot,places,note,phase})), name: residentName, interests: [...new Set(likes)], photo, favorite, wake, bed, social });
  }
  const layout=input.layout??'laneway';
  if(typeof layout!=='string' || (layout!=='laneway' && !Object.hasOwn(layoutTransforms,layout))) return null;
  const ids=residents.map(r=>r.id).filter(Boolean);
  if(new Set(ids).size!==ids.length) return null;
  return {name, residents, layout};
}
