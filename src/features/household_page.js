import { layoutTransforms } from './household_layouts.js';
import { findPublicHousehold } from '../api/household_api.js';

const activities = {
  arrive:'搬進小屋', sleep: '睡覺', breakfast: '吃早餐', lunch: '吃午餐', dinner: '吃晚餐',
  read: '看書', cook: '煮飯', watch: '看電視', chat: '聊天', water: '照顧植物', rest: '休息',
};
// Coordinates match the shared Flutter floor-plan asset (720 by 600).
const stations = {"sleep": [[72, 107], [181, 107], [72, 153], [181, 153]], "read": [[364, 143], [285, 130], [325, 163], [405, 154]], "water": [[54, 522], [104, 525], [156, 520], [201, 505]], "cook": [[637, 323], [548, 322], [582, 388], [635, 382]], "dine": [[486, 450], [547, 450], [486, 534], [547, 534]], "lounge": [[110, 325], [166, 325], [220, 325], [99, 370]]};
const labels = [[30, 28, "臥室"], [270, 184, "書房"], [583, 135, "衛浴"], [28, 266, "客廳"], [518, 378, "廚房"], [400, 411, "餐廳"], [29, 496, "花園"], [252, 496, "玄關"]];
const colors = ['#c17657', '#477d70', '#9b6a91', '#816e4b'];
const formatter = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

const styles = `
  :root{color-scheme:light;--ink:#223b34;--dim:#4f655b;--paper:#fbf7ed;--border:#d8dfce;--green:#e5eee1;--warm:#f3e6d1}
  *{box-sizing:border-box}body{margin:0;background:#e9eee3;color:var(--ink);font:1rem/1.55 system-ui,sans-serif}
  main{max-width:67rem;padding:clamp(1rem,4vw,3.5rem);margin:auto}
  header{display:flex;gap:1rem;flex-wrap:wrap;justify-content:space-between;align-items:end;margin-bottom:1.4rem}
  h1,h2,p{margin:0}h1{font:650 clamp(2rem,6vw,3.8rem)/1.08 Georgia,"Songti TC",serif;overflow-wrap:anywhere}
  h2{font-size:1.05rem}small,.muted{color:var(--dim)}.clock{background:var(--paper);padding:.45rem .75rem;border:1px solid var(--border);border-radius:.5rem}
  .layout{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(13rem,1fr);gap:1rem;align-items:start}
  .panel{border:1px solid var(--border);border-radius:1.2rem;background:var(--paper);padding:1rem;min-width:0}
  .section{margin-bottom:.7rem}.plan{position:relative;aspect-ratio:720/600;container-type:inline-size}
  .plan>img{display:block;width:100%;height:auto}
  .plan-label,.pin{position:absolute}.plan-label{padding:0 .28em;border-radius:.24em;background:#fcf8ec;color:#36463b;font-size:clamp(.58rem,2.65cqw,1.2rem);font-weight:650}
  .pin{transform:translate(-50%,-50%);display:grid;place-items:center;width:6.6%;aspect-ratio:1;text-decoration:none}
  .pin .avatar{width:84%;height:84%;font-size:3cqw;box-shadow:0 2px 4px #0004}
  .people li:target{outline:2px solid #477d70;border-radius:.5rem}
  .avatar{display:inline-grid;place-items:center;flex:none;width:2.3rem;height:2.3rem;border-radius:50%;background:var(--portrait);color:white;font-weight:700;overflow:hidden;border:2px solid var(--paper)}
  .avatar img{width:100%;height:100%;object-fit:cover}.people,.journal{list-style:none;margin:0;padding:0}
  .people li,.journal li{padding:.65rem 0;display:flex;gap:.65rem;align-items:center;overflow-wrap:anywhere}
  .people li+li,.journal li+li{border-top:1px solid var(--border)}
  .person{min-width:0}.person small{display:block}.journal time{flex:none;color:var(--dim);font-variant-numeric:tabular-nums;font-size:.8rem}
  .log{margin-top:1rem}.empty{padding:1.2rem 0}.error{margin:12vh auto;max-width:29rem}
  @media(max-width:43rem){.layout{grid-template-columns:minmax(0,1fr)}}
`;

function avatar(resident, index) {
  const name = escapeHtml(resident.name);
  return `<span class="avatar" style="--portrait:${colors[index]}" title="${name}">${resident.photo
    ? `<img alt="" src="data:image/png;base64,${resident.photo}">`
    : escapeHtml(Array.from(resident.name)[0])}</span>`;
}

function page(title, body, status = 200) {
  return new Response(`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${escapeHtml(title)}</title>
${status === 200 ? '<meta http-equiv="refresh" content="60">' : ''}
<style>${styles}</style></head><body><main>${body}</main></body></html>`, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function handleHouseholdPage(request, env, url) {
  if (url.pathname !== '/house' && !url.pathname.startsWith('/house/')) return null;
  if (request.method !== 'GET') return page('家庭觀察', '<p>此頁僅供觀看。</p>', 405);
  const match = url.pathname.match(/^\/house\/([a-f0-9]{32})$/);
  try {
    const state = match && await findPublicHousehold(env, match[1]);
    if (!state) return page('找不到這個家', '<div class="panel error"><h1>找不到這個家</h1><p>這個觀看連結可能已停止分享。</p></div>', 404);
    const { row, config, result } = state;
    const layout=Object.hasOwn(layoutTransforms,config.layout)?config.layout:'laneway';
    function transform(room,x,y){
      const [sx,sy,dx,dy]=layoutTransforms[layout]?.[room]??[1,1,0,0];
      return [x*sx+dx,y*sy+dy];
    }
    function label(activity){
      if(activity.startsWith('custom:')){
        const [,icon,name,note]=JSON.parse(activity.slice(7));
        return escapeHtml([icon,name,note].filter(Boolean).join(' '));
      }
      if(activity.startsWith('pref:')) return escapeHtml(activity.slice(5));
      return activities[activity]??'休息';
    }
    const locate = (x,y) => `left:${100*x/720}%;top:${100*y/600}%`;
    const used = {};
    const pins = result.current.map(({index,activity}) => {
      const mapped={'pref:看書':'read','pref:寫程式':'read','pref:園藝':'water','pref:曬太陽':'water','pref:下廚':'cook','pref:咖啡':'dine','pref:喝茶':'dine'};
      const key = activity.startsWith('custom:')?JSON.parse(activity.slice(7))[0]:mapped[activity]??(['breakfast','lunch','dinner'].includes(activity) ? 'dine' :
        Object.hasOwn(stations,activity) ? activity : 'lounge');
      const slot = used[key] ?? 0;
      used[key] = slot + 1;
      const [x,y] = transform(key,...stations[key][slot]);
      const resident = config.residents[index];
      return `<a class="pin" style="${locate(x,y)}" href="#resident-${index}" aria-label="查看${escapeHtml(resident.name)}">${avatar(resident,index)}</a>`;
    }).join('');
    const roomMarkup = `<img width="1440" height="1200" alt="小屋家具配置平面圖" src="/assets/packages/taiwan_brawl_game_household/assets/${layout}_house.png">` +
      labels.map(([x,y,label],i) => `<span class="plan-label" style='${locate(...transform(['sleep','read','bath','lounge','cook','dine','water','entry'][i],x,y))}'>${label}</span>`).join('') + pins;
    const people = result.current.map(({ index, activity, at, until }) => {
      const resident = config.residents[index];
      const likes = resident.interests.map(id => activities[id]).join('、');
      return `<li id="resident-${index}">${avatar(resident, index)}<div class="person"><strong>${escapeHtml(resident.name)}${config.partnerId && config.partnerId===resident.id?' · 屋主的情侶':''}</strong>
        <small>${label(activity)} · ${formatter.format(at)}${until ? ` – ${formatter.format(until)}` : ''}${likes ? ` · 喜歡${likes}` : ''}</small></div></li>`;
    }).join('');
    const events = result.events.slice(0, 18).map(event => `<li><time datetime="${new Date(event.at).toISOString()}">${formatter.format(event.at)}</time>
      <span>${escapeHtml(event.name)} · ${label(event.activity)}</span></li>`).join('');
    return page(config.name, `<header><h1>${escapeHtml(config.name)}</h1><p class="clock">台灣時間 · ${formatter.format(row.evaluated_ms)}</p></header>
      <div class="layout"><section class="panel"><h2 class="section">家裡現在</h2><div class="plan">${roomMarkup}</div></section>
      <section class="panel"><h2>住戶</h2><ul class="people">${people}</ul></section></div>
      <section class="panel log"><h2>近期日常</h2>${events ? `<ul class="journal">${events}</ul>` :
      '<p class="muted empty">住戶剛入住，下一項活動開始後會出現在這裡。</p>'}</section>`);
  } catch (error) {
    console.error('Household view unavailable', error.name);
    return page('暫時無法載入', '<div class="panel error"><h1>暫時無法載入</h1><p>請稍後重新整理。</p></div>', 503);
  }
}
