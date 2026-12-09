import assert from 'node:assert/strict';
import test from 'node:test';
import { observeHousehold } from '../src/features/household.js';

test('solo, shared and night-shift households agree with their schedules', () => {
  const reader = {name:'小雨', interests:['read','chat'], social:'social', favorite:'read'};
  const dinner = Date.parse('2026-11-25T18:05:00+08:00');
  const since = dinner - 86400000;
  const solo = observeHousehold({residents:[reader]}, since, dinner);
  assert.ok(solo.events.every(e => e.activity !== 'chat'));
  const pair = observeHousehold({residents:[reader,{...reader,name:'阿海'}]}, since, dinner);
  assert.equal(pair.events[0].name, '小雨、阿海');
  assert.ok(pair.events.some(e => e.activity === 'chat' && e.name === '小雨、阿海'));
  const night = observeHousehold({residents:[{...reader,wake:18,bed:9}]}, since, dinner - 3*3600000);
  assert.equal(night.current[0].activity,'sleep');
  assert.equal(night.current[0].until, dinner - 5*60000);
});

test('a one-hour custom routine retains its start, caption and allowed room across time slots',()=>{
  const start=Date.parse('2026-11-25T10:00:00+08:00');
  const resident={name:'小雨',interests:[],events:[{days:1,slot:20,minutes:60,places:['read','water'],name:'畫畫',icon:'🎨',note:'窗外的樹'}]};
  const result=observeHousehold({residents:[resident]},start-60000,start+45*60000);
  const event=result.current[0];
  assert.equal(event.at,start);
  assert.equal(event.until,start+3600000);
  const [room,icon,name,note]=JSON.parse(event.activity.slice(7));
  assert.ok(['read','water'].includes(room));
  assert.deepEqual([icon,name,note],['🎨','畫畫','窗外的樹']);
  assert.equal(result.events.filter(e=>e.activity.startsWith('custom:')).length,1);
});
