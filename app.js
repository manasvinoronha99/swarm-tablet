// SWARM tablet prototype. Screens are rebuilt from the Figma "UI v4" frames (1920 x 1080 coordinates).
// Flow: Idle -> swipe up -> face check pop-up -> the home for whoever was recognised.
// Manasvi (operator, CL 1) can request a resume on C7; Maitreyi (supervisor, CL 3) approves it with a second face check.
import * as face from './face.js?v=10';
import { ScanViz } from './scanviz.js?v=10';
import { openEnroll } from './enroll.js?v=10';

// People who can sign in on this tablet. Built-ins plus anyone added in setup (kept in localStorage).
// The role sets the clearance and the screen they land on.
const ROLES = {
  operator:    { role: 'Operator',    roleLong: 'Cell operator',     cl: 1, home: ['cell', { id: 'c1' }], does: 'Runs cells · requests resumes' },
  materials:   { role: 'Materials',   roleLong: 'Material handler',  cl: 1, home: ['materials', {}],      does: 'Stock and deliveries' },
  maintenance: { role: 'Maintenance', roleLong: 'Maintenance tech',  cl: 2, home: ['cell', { id: 'c7' }], does: 'Clears faults on site' },
  supervisor:  { role: 'Supervisor',  roleLong: 'Shift supervisor',  cl: 3, home: ['floor', {}],          does: 'Approves resumes and builds' },
};
const BUILTIN = {
  manasvi:  { id: 'manasvi',  full: 'Manasvi Noronha', kind: 'supervisor' },
  maitreyi: { id: 'maitreyi', full: 'Maitreyi Verma',  kind: 'operator' },
};
const PKEY = 'swarm_people', TKEY = 'swarm_thumbs';
let PEOPLE = {};
function person(p) {
  const parts = p.full.trim().split(/\s+/);
  const name = parts.length > 1 ? `${parts[0][0]}. ${parts.slice(1).join(' ')}` : parts[0];
  const ini = (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  return { ...p, ...ROLES[p.kind], name, ini };
}
function storedPeople() { try { return JSON.parse(localStorage.getItem(PKEY) || '{}'); } catch { return {}; } }
function loadPeople() {
  PEOPLE = {};
  for (const [k, v] of Object.entries({ ...BUILTIN, ...storedPeople() })) if (v && ROLES[v.kind]) PEOPLE[k] = person(v);
}
function putPerson(p) { const all = storedPeople(); all[p.id] = { id: p.id, full: p.full, kind: p.kind }; localStorage.setItem(PKEY, JSON.stringify(all)); loadPeople(); }
function dropPerson(id) { const all = storedPeople(); all[id] = null; localStorage.setItem(PKEY, JSON.stringify(all)); face.clearSamples(id); const t = thumbs(); delete t[id]; localStorage.setItem(TKEY, JSON.stringify(t)); loadPeople(); }
function thumbs() { try { return JSON.parse(localStorage.getItem(TKEY) || '{}'); } catch { return {}; } }
loadPeople();
const nm = id => (PEOPLE[id] ? PEOPLE[id].name : 'an operator');
// the supervisor a request goes to: a clearance 3 person other than whoever is signed in
const sup = () => Object.values(PEOPLE).find(p => p.cl >= 3 && p.id !== S.user) || Object.values(PEOPLE).find(p => p.cl >= 3) || { id: '', name: 'a supervisor' };
const TABS = ['floor', 'queue', 'materials', 'reports'];
const C7_STATES = ['held', 'paged', 'cleared', 'requested', 'resumed'];

// ---------- state (kept in localStorage so a reload keeps the demo where it was)
const STORE = 'swarm_state';
const fresh = () => ({ user: null, c7: 'held', t: {}, clock0: Date.now(), paused: false, reorder: false, acked: {} });
let S = load();
function load() { try { return { ...fresh(), ...JSON.parse(localStorage.getItem(STORE) || '{}') }; } catch { return fresh(); } }
function save() { localStorage.setItem(STORE, JSON.stringify(S)); }
function resetDemo() { const keep = S.user; S = fresh(); S.user = keep; save(); }

// Demo clock starts at 14:32 (the time on the Figma screens) and runs in real time.
function clock(offsetMin = 0) {
  const m = 14 * 60 + 32 + Math.floor((Date.now() - S.clock0) / 60000) + offsetMin;
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
const minsSince = hhmm => { const [h, m] = (hhmm || '14:30').split(':').map(Number); const [H, M] = clock().split(':').map(Number); return Math.max(0, H * 60 + M - (h * 60 + m)); };
const me = () => PEOPLE[S.user];
const STANDALONE = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches;

// ---------- stage scaling
const stage = document.getElementById('stage');
const screenEl = document.getElementById('screen');
const overlay = document.getElementById('overlay');
// On screens taller than 16:9 (iPad is ~4:3) the stage grows taller instead of letterboxing:
// the top bar stays at the top, bottom cards move to the bottom, the middle band is centred.
let SCALE = 1, DY = 0, TOPPAD = 0;
const safeProbe = document.createElement('div');
safeProbe.style.cssText = 'position:fixed;top:0;height:0;padding-top:env(safe-area-inset-top);visibility:hidden';
document.body.appendChild(safeProbe);
function fit() {
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
  const iw = innerWidth, ih = innerHeight;
  let H = 1080;
  if (iw / ih < 1920 / 1080) { SCALE = iw / 1920; H = Math.round(ih / SCALE); } else SCALE = ih / 1080;
  stage.style.height = `${H}px`;
  stage.style.transform = `translate(${(iw - 1920 * SCALE) / 2}px, 0) scale(${SCALE})`;
  const inset = parseFloat(getComputedStyle(safeProbe).paddingTop) || 0;
  TOPPAD = Math.max(0, Math.round(inset / SCALE) - 12);
  DY = H - 1080;
  bands(screenEl); bands(overlay);
}
// Move each absolutely placed child by its band: header (y < 110), bottom (y >= 600), middle (the rest).
function bands(root) {
  const mode = root.dataset.mode;
  for (const el of root.children) {
    if (el.classList.contains('toast') || el.classList.contains('dim')) { if (el.classList.contains('toast')) el.style.marginTop = `${TOPPAD}px`; continue; }
    if (el.dataset.y0 == null) { const t = parseFloat(el.style.top); if (Number.isNaN(t)) continue; el.dataset.y0 = t; }
    const y0 = +el.dataset.y0;
    const mid = Math.round((DY + TOPPAD) / 2);
    const dy = y0 < 110 ? TOPPAD : mode === 'mid' ? mid : y0 >= 600 ? DY : mid;
    el.style.top = `${y0 + dy}px`;
  }
}
addEventListener('resize', fit);
document.addEventListener('focusout', () => setTimeout(fit, 300));

// ---------- small html helpers
const px = (x, y, w, h) => `left:${x}px;top:${y}px;${w != null ? `width:${w}px;` : ''}${h != null ? `height:${h}px;` : ''}`;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const nl = s => esc(s).replace(/\n/g, '<br>');
const clr = cl => `<span class="clr${cl >= 3 ? ' hi' : ''}">CL ${cl}</span>`;
const FACE = (c = '#F9F9F9', o = 1) => `<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="${c}" stroke-opacity="${o}" stroke-width="1.6" stroke-linecap="round"><path d="M1 6V1h5M16 1h5v5M1 16v5h5M16 21h5v-5"/><circle cx="8" cy="9" r=".8" fill="${c}"/><circle cx="14" cy="9" r=".8" fill="${c}"/><path d="M8 14.5c1.6 1.4 4.4 1.4 6 0"/></svg>`;
const LOCK = (o = .5) => `<svg width="16" height="18" viewBox="0 0 14 16" fill="none" stroke="#F9F9F9" stroke-opacity="${o}" stroke-width="1.5"><rect x="1" y="7" width="12" height="8" rx="2"/><path d="M4 7V4.8a3 3 0 0 1 6 0V7"/></svg>`;
const CHECK = (o = .55) => `<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="#F9F9F9" stroke-opacity="${o}"><circle cx="11" cy="11" r="10" stroke-width="1.4"/><path d="M6.5 11.2l3 3 6-6.4" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const card = (x, y, w, h, hd, sub, inner = '', arrow = true) =>
  `<div class="card" style="${px(x, y, w, h)}">${hd ? `<div class="hd">${hd}</div>` : ''}${sub ? `<div class="sub lbl">${sub}</div>` : ''}${arrow ? '<div class="arrow">↗</div>' : ''}${inner}</div>`;
const stat = (x, y, n, label, c) => `<div class="stat glass" style="${px(x, y)}"><i style="background:${c}"></i><b>${n}</b><em>${label}</em></div>`;

function chrome(active) {
  const u = me();
  return `
  <div class="logo" style="${px(56, 44)}">SWARM</div><div class="floorb" style="${px(190, 50)}">Floor B</div>
  <div class="nav" style="${px(710, 30, 499, 60)};border-radius:6px">${TABS.map(t =>
    `<button class="tab${t === active ? ' on' : ''}" data-act="tab" data-arg="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div>
  <button class="role" style="${px(1384, 30, 300, 60)}" data-act="rolemenu">${FACE('#F9F9F9', .8)}<span>${u.name} · ${u.role}</span>${clr(u.cl)}</button>
  <button class="halt" style="${px(1696, 30, 168, 60)}" data-act="halt">HALT ALL</button>`;
}
function statsRow(x, y, step = 120) {
  const fault = ['held', 'paged'].includes(S.c7) ? 1 : 0;
  const att = S.c7 === 'cleared' || S.c7 === 'requested' ? 3 : 2;
  const run = S.c7 === 'resumed' ? 5 : 4;
  return stat(x, y, run, 'RUNNING', '#F9F9F9') + stat(x + step, y, att, 'ATTENTION', 'var(--am)') +
    stat(x + 2 * step, y, fault, 'FAULT', 'var(--rd)') + stat(x + 3 * step, y, 1, 'AVAILABLE', '#777');
}

// ---------- screens
const SCREENS = {};

SCREENS.idle = () => {
  const running = S.c7 === 'resumed' ? 7 : 6;
  return `
  <div class="logo" id="logo" style="${px(45, 77)}">SWARM</div>
  <div class="abs" style="${px(1621, 44, 254)};text-align:right">
    <div class="cnt" style="font:600 44px/1.15 var(--sans)">${running} of 8</div>
    <div style="font:300 24px var(--sans);opacity:.7">Cells running</div></div>
  <div class="abs art" data-art="idle" style="${px(0, 200, 1920, 680)}"></div>
  <button class="abs swipe" style="${px(760, 900, 400, 170)}" data-act="signIn">
    <span class="chev"><i></i><i></i><i></i></span>
    <span class="swipetxt">Swipe up to sign in</span></button>`;
};

SCREENS.floor = () => {
  const cl3 = me().cl >= 3, c7 = S.c7;
  const c7call = {
    held: ['Held', 'ARM A5 · TORQUE FAULT', 'var(--rd)'], paged: ['Held', 'MAINTENANCE PAGED', 'var(--rd)'],
    cleared: ['Held', 'A5 CLEARED · RESUME PENDING', 'var(--am)'], requested: ['Held', 'RESUME REQUESTED', 'var(--am)'],
    resumed: ['Running', `RESUMED ${S.t.resumed || ''}`, 'rgba(249,249,249,.5)'] }[c7];
  const items = [];
  if (c7 !== 'resumed') {
    const sub = { held: 'Waiting on maintenance', paged: 'Maintenance on the way', cleared: 'A5 cleared · ready for sign-off',
      requested: S.t.requestedBy === S.user ? `Sent by you · ${S.t.requested}` : `Requested by ${nm(S.t.requestedBy)} · ${S.t.requested}` }[c7];
    items.push({ cell: 'C7', cc: 'c-rd', title: `Resume C7 · A5 ${['held', 'paged'].includes(c7) ? 'held' : 'cleared'}`, sub, subc: c7 === 'requested' ? 'c-am' : 'op5', act: 'review', hot: c7 === 'requested' || c7 === 'cleared' });
  }
  items.push({ cell: 'C3', cc: 'c-am', title: 'Start HB-22 tube 1', sub: 'Pontoon · ring S · materials ready', subc: 'op5', act: 'other' });
  items.push({ cell: 'C2', cc: '', title: 'Swap resin batch', sub: 'R-118 → R-121 · same spec', subc: 'op5', act: 'other' });
  const ap = items.map((it, i) => `
    <div class="abs" style="${px(20, 70 + i * 92, 580, 80)};background:rgba(51,51,51,${i ? .45 : .6});border-radius:6px">
      <div class="abs ${it.cc}" style="${px(18, 28)};font:500 15px var(--mono)">${it.cell}</div>
      <div class="abs" style="${px(70, 14)};font:400 19px var(--sans)">${it.title}</div>
      <div class="abs ${it.subc}" style="${px(70, 44)};font:400 14px var(--sans)">${it.sub}</div>
      ${cl3 ? `<button class="btn ${it.hot ? 'or' : 'dk'}" style="${px(464, 16, 100, 48)};font-size:16px" data-act="${it.act}">Review</button>`
            : `<div class="abs" style="${px(536, 30)}">${LOCK(.45)}</div>`}
    </div>`).join('');
  const jp = ['cleared', 'requested'].includes(c7) ? 'C7 · 3.1 m from ring' : 'C3 · 4.2 m from ring';
  const op = PEOPLE[S.t.requestedBy] || Object.values(PEOPLE).find(p => p.kind === 'operator') || { name: 'J. Rivera', ini: 'JR', id: '' };
  const people = [[op.name, 'OPERATOR', jp, ''], ['S. Lee', 'MATERIALS', 'Inside C3 zone', 'c-am'], ['A. Ruiz', 'ASSEMBLY BAY', 'Bay 1', ''],
    ['D. Chen', 'OPERATOR', c7 === 'paged' ? 'Walking to C7' : 'C6 · C7 · C8', ''], ['3 visitors', 'TOUR', 'Walkway', '']]
    .map((r, i) => `<i class="abs" style="${px(24, 96 + i * 54, 8, 8)};border-radius:50%;background:${r[3] ? 'var(--am)' : '#777'}"></i>
      <div class="abs" style="${px(46, 86 + i * 54)};font:400 18px var(--sans)">${r[0]}</div>
      <div class="abs lbl" style="${px(194, 91 + i * 54)}">${r[1]}</div>
      <div class="abs ${r[3] || 'op6'}" style="${px(354, 87 + i * 54)};font:400 16px var(--sans)">${r[2]}</div>`).join('');
  const bars = [0, 1, 2, 3, 4, 5].map(i => `<i class="abs${i < 3 ? ' grow' : ''}" style="${px(196 + i * 64, 104, 60, 10)};background:${i < 3 ? 'var(--or)' : '#444'};--i:${i * 3}"></i>`).join('');
  const c7line = c7 === 'resumed' ? `C7 · 14:30 · torque fault · resumed ${S.t.resumed}` : 'C7 · 14:30 · torque fault · held';
  const hot = (cx, id) => `<button class="hot" style="${px(cx - 95, 300, 190, 240)}" data-act="cell" data-arg="${id}"></button>`;
  const centers = [256, 456, 656, 859, 1061, 1262, 1464, 1666];
  return `${chrome('floor')}
  <div class="h1" style="${px(56, 118)}">Hull Line B</div>
  ${statsRow(56, 206)}
  <div class="abs art" data-art="floor" style="${px(0, 230, 1920, 330)}"></div>
  <div class="glass abs" style="${px(647, 124, 240, 112)}"><div class="abs op7" style="${px(16, 14)};font:400 14px var(--sans)">C3 · Pontoon HB-22</div>
    <div class="abs" style="${px(16, 36)};font:300 34px var(--sans)">Waiting</div><div class="abs lbl c-am" style="${px(16, 86)};color:var(--am)">ZONE NOT CLEAR · S. LEE</div></div>
  <div class="glass abs" style="${px(1404, 124, 240, 112)}"><div class="abs op7" style="${px(16, 14)};font:400 14px var(--sans)">C7 · Hull H-108</div>
    <div class="abs" style="${px(16, 36)};font:300 34px var(--sans)">${c7call[0]}</div><div class="abs lbl" style="${px(16, 86)};color:${c7call[2]}">${c7call[1]}</div></div>
  ${[['SL', 620, 470], [op.ini, ['cleared', 'requested'].includes(c7) ? 1500 : 680, 488], ['AR', 1780, 470]].map(([t, x, y]) =>
    `<div class="abs" style="${px(x, y, 26, 26)};border-radius:50%;background:rgba(51,51,51,.9);box-shadow:inset 0 0 0 1px rgba(167,167,167,${t === op.ini && S.user === op.id ? .9 : .4});font:400 10px/26px var(--mono);text-align:center">${t}</div>`).join('')}
  ${centers.map((c, i) => hot(c, 'c' + (i + 1))).join('')}
  ${card(56, 667, 620, 372, 'Pending approvals', `${items.length} waiting${cl3 ? '' : ' · supervisor sign-off'}`, ap)}
  ${cl3 ? '' : `<div class="abs" style="${px(270, 688)}">${clr(3)}</div>`}
  ${card(696, 667, 560, 372, 'People on the floor', '7 people · 2 near rings', people)}
  ${card(1276, 667, 588, 178, 'Shift output', 'Hulls and tubes · target 6',
    `<div class="abs cnt" style="${px(24, 66)};font:300 72px var(--sans)">3</div><div class="abs op5" style="${px(76, 100)};font:300 22px var(--sans)">/ 6</div>${bars}`)}
  ${card(1276, 861, 588, 178, 'Stops today', 'Arm A5 · C3 and C7',
    `<div class="abs cnt" style="${px(24, 70)};font:300 72px var(--sans)">2</div>
     <div class="abs op6" style="${px(136, 82)};font:400 15px var(--sans)">C3 · 10:42 · cleared in 4 min</div>
     <div class="abs ${c7 === 'resumed' ? 'op6' : 'c-rd'}" style="${px(136, 112)};font:400 15px var(--sans)">${c7line}</div>`)}`;
};

SCREENS.cell = ({ id = 'c1' } = {}) => (id === 'c7' ? cellC7() : cellC1(id));

function cellTitle(name, idline) {
  return `<button class="abs op6" style="${px(56, 146)};font:400 15px var(--sans)" data-act="tab" data-arg="floor">← Floor</button>
  <div class="h1" style="${px(56, 166)}">${name}</div>
  <div class="abs lbl" style="${px(58, 246)}">${idline}</div>`;
}

function cellC1(id) {
  const n = id.toUpperCase();
  const paused = S.paused;
  const stages = ['Mount', 'Wrap', 'Infuse', 'Cure', 'Release'].map((s, i) => `
    <i class="abs" style="${px(62, 316 + i * 62, 10, 10)};border-radius:50%;background:${i === 0 ? '#F9F9F9' : i === 1 ? 'var(--or)' : '#555'}"></i>
    <div class="abs" style="${px(92, 304 + i * 62)};font:400 20px var(--sans);opacity:${i < 2 ? 1 : .45}">${s}</div>
    ${i === 1 ? `<div class="abs lbl" style="${px(210, 373)};color:var(--or)">${paused ? 'PAUSED · ' : ''}PLY 14 / 22</div>` : ''}`).join('');
  const plies = Array.from({ length: 22 }, (_, i) => `<i class="abs${i < 14 ? ' pop' : ''}" style="${px(24 + i * 13.6, 236, 11, 28)};background:${i < 14 ? 'var(--or)' : 'rgba(255,255,255,.12)'};--i:${i}"></i>`).join('');
  const arms = Array.from({ length: 8 }, (_, i) => `<div class="abs" style="${px(24 + (i % 4) * 75, 100 + Math.floor(i / 4) * 100, 60, 60)};border-radius:50%;box-shadow:inset 0 0 0 1.5px rgba(249,249,249,.8);font:500 15px/60px var(--sans);text-align:center">A${i + 1}</div>`).join('');
  const row = (y, k, v, mono) => `<div class="abs" style="${px(24, y)};font:400 16px var(--sans);opacity:.6">${k}</div><div class="abs" style="${px(140, y - (mono ? 0 : 10))};font:${mono ? '400 15px var(--mono)' : '300 32px var(--sans)'}">${v}</div><i class="abs" style="${px(24, y + 38, 301, 1)};background:rgba(255,255,255,.08)"></i>`;
  return `${chrome('floor')}
  ${cellTitle(`Cell ${n}`, 'ID: HULL H-102 · 48 FT · STANDARD PLY BOOK')}
  <i class="abs" style="${px(66, 326, 1, 248)};background:rgba(255,255,255,.15)"></i>${stages}
  <div class="abs art" data-art="cell" style="${px(330, 115, 1260, 530)}"></div>
  <div class="glass abs" style="${px(600, 451, 280, 96)}"><div class="abs op7" style="${px(18, 14)};font:400 15px var(--sans)">Arms</div><div class="abs" style="${px(18, 38)};font:300 30px var(--sans)">8 / 8 working</div></div>
  <div class="glass abs" style="${px(1480, 159, 330, 150)}"><div class="abs op7" style="${px(20, 16)};font:400 15px var(--sans)">Wrap progress</div>
    <div class="abs cnt" style="${px(20, 40)};font:300 44px var(--sans)">62%</div>
    <i class="abs" style="${px(20, 112, 290, 6)};border-radius:3px;background:rgba(167,167,167,.2)"></i><i class="abs grow" style="${px(20, 112, 180, 6)};border-radius:3px;background:var(--or);--i:6"></i></div>
  ${card(55, 668, 349, 372, 'Hull progress', 'ETA 1H 40M', `<div class="abs cnt" style="${px(24, 84)};font:300 72px var(--sans)">62%</div>${plies}<div class="abs op7" style="${px(24, 290)};font:400 15px var(--sans)">Plies placed 14 / 22</div>`)}
  ${card(420, 668, 349, 372, 'Arms', 'A1–A8', `${arms}<div class="abs op7" style="${px(24, 316)};font:400 14px var(--sans)">All arms on helix path</div>`)}
  ${card(785, 668, 349, 372, 'Air in cell', 'Live', row(106, 'VOC', '4 ppm') + row(184, 'Temp', '22 °C') + row(262, 'Extraction', 'On'))}
  ${card(1150, 668, 349, 372, 'Material passport', 'H-102', row(96, 'Flax lot', 'FX-2291', 1) + row(154, 'Resin', 'BR-0418', 1) + row(212, 'Ply book', 'STD-40 v3', 1) + row(270, 'Operator', me().name, 1))}
  <div class="card" style="${px(1515, 668, 349, 372)};background:rgba(46,46,46,.3)"><div class="hd">Controls</div><div class="sub lbl">${me().role}</div><div class="arrow">↗</div>
    <button class="btn lt" style="${px(24, 104, 301, 96)}" data-act="pause">${paused ? 'Resume' : 'Pause'}</button>
    <button class="btn stop" style="${px(24, 216, 301, 96)}" data-act="stop">Stop build</button></div>`;
}

function cellC7() {
  const c7 = S.c7, u = me(), isSup = u.cl >= 3, tech = u.kind === 'maintenance', t = S.t;
  const cur = { held: 1, paged: 2, cleared: 3, requested: 3, resumed: 4 }[c7];
  const status = {
    held: ['rd', 'Held · Arm A5 stopped'], paged: ['rd', 'Held · maintenance paged'],
    cleared: ['am', isSup ? 'Held · A5 cleared' : 'Held · A5 cleared, waiting on resume'],
    requested: ['am', isSup ? 'Held · resume requested' : `Held · waiting on ${sup().name}`],
    resumed: ['wt', `Running · resumed ${t.resumed}`] }[c7];
  const copy = {
    held: 'Resin valves locked.\nOther 7 arms parked.\nSafe to approach once\nthe tech locks it out.',
    paged: tech ? `Paged at ${t.paged}.\nA5 is locked out for you.\nClear the snag, then mark it done.` : `Maintenance paged at ${t.paged}.\nD. Chen is on the way.\nStay outside the ring zone.`,
    cleared: `Tech cleared A5 at ${t.cleared}.\nArm passed its self-test.\nResuming needs a supervisor.`,
    requested: isSup ? `Tech cleared A5 at ${t.cleared}.\n${nm(t.requestedBy)} asked to resume at ${t.requested}.\nArm passed its self-test.`
                     : `Tech cleared A5 at ${t.cleared}.\nArm passed its self-test.\nRequest sent to ${sup().name}.`,
    resumed: `Tech cleared A5 at ${t.cleared}.\n${t.resumedBy === S.user ? 'You' : nm(t.resumedBy)} approved at ${t.resumed}.\nWrap continues from ply 9.` }[c7];
  const steps = ['Check the A5 camera', 'Page a maintenance tech', 'Tech clears it on site', 'Supervisor resumes'].map((s, i) => {
    const st = i < cur ? 'done' : i === cur ? 'cur' : '';
    const extra = i < cur ? `<span class="x">${CHECK()}</span>` : (i === 2 && c7 === 'paged' && !tech ? `<span class="tag lbl c-am" style="color:var(--am)">D. CHEN ON THE WAY</span>` : '');
    const tap = i === 2 && c7 === 'paged' ? ' data-act="techClear"' : '';
    return `<div class="step ${st}" style="top:${84 + i * 62}px"${tap}><span class="n">0${i + 1}</span><span class="t">${s}</span>${extra}</div>`;
  }).join('');
  let a1, a2, roleLbl = `${u.role} · Clearance ${u.cl}`;
  const B = (x, y, cls, inner, act, dis) => `<button class="btn ${cls}" style="${px(24, y, 544, 96)}" ${act ? `data-act="${act}"` : ''}${dis ? ' disabled' : ''}>${inner}</button>`;
  if (c7 === 'held') { a1 = B(0, 104, 'or', 'Page maintenance', 'page'); a2 = B(0, 216, 'dk', 'Acknowledge', 'ack'); }
  else if (c7 === 'paged' && tech) { a1 = B(0, 104, 'or', 'Mark A5 cleared', 'techClear'); a2 = B(0, 216, 'dk', 'Acknowledge', 'ack'); }
  else if (c7 === 'paged') { a1 = B(0, 104, 'wait', `<span>Maintenance paged</span><small>${t.paged} · D. Chen on the way</small>`, '', 1); a2 = B(0, 216, 'dk', 'Acknowledge', 'ack'); }
  else if (c7 === 'resumed') { a1 = B(0, 104, 'dk', `<span>Approved · ${nm(t.resumedBy)}</span><small>Signed with face · ${t.resumed}</small>`, '', 1); a2 = B(0, 216, 'dk', 'Back to Floor', 'toFloor'); }
  else if (isSup) {
    if (c7 === 'requested') roleLbl = `Supervisor · request from ${nm(t.requestedBy)}`;
    a1 = B(0, 104, 'or', `<span class="row">${FACE()}Approve resume</span>`, 'approve'); a2 = B(0, 216, 'dk', 'Keep held', 'toFloor');
  } else {
    a1 = c7 === 'cleared' ? B(0, 104, 'or', `Request resume · ${sup().name}`, 'request')
                          : B(0, 104, 'wait', `<span>Waiting on ${sup().name}</span><small>Sent ${t.requested} · supervisor</small>`, '', 1);
    a2 = B(0, 216, 'lock', `<span class="row">${LOCK(.45)}Resume C7</span>${clr(3)}`, 'lockedResume');
  }
  const faultOn = c7 !== 'resumed';
  const callTitle = c7 === 'resumed' ? 'Cleared' : 'Torque fault';
  const callSub = ['held', 'paged'].includes(c7) ? `<span class="c-rd" style="color:var(--rd)">E-217 · ${minsSince('14:30')} MIN AGO</span>` : `E-217 · CLEARED ${t.cleared}`;
  return `${chrome('floor')}
  ${cellTitle('Cell C7', c7 === 'resumed' ? 'ID: HULL H-108 · RUNNING · PLY 9 / 22' : 'ID: HULL H-108 · HELD AT PLY 9 / 22')}
  <div class="abs art" data-art="fault" data-flow="${c7 === 'resumed' ? 'on' : 'off'}" style="${px(520, 126, 1400, 560)}"></div>
  ${faultOn ? `<div class="pin ring${['held', 'paged'].includes(c7) ? ' pulse' : ''}" style="${px(1042, 401, 64, 64)}"></div><div class="pin dot" style="${px(1067, 426, 14, 14)}"></div>` : ''}
  <div class="status ${status[0]}" style="${px(56, 292, 420, 60)}"><i></i>${status[1]}</div>
  <div class="abs" style="${px(56, 382, 440)};font:400 20px/1.45 var(--sans);opacity:.85">${nl(copy)}</div>
  <div class="glass abs" style="${px(1470, 180, 340, 140)};background:rgba(46,46,46,.2)">
    <div class="abs op7" style="${px(20, 16)};font:400 15px var(--sans)">Arm A5 · wrist joint</div>
    <div class="abs" style="${px(20, 40)};font:300 36px var(--sans)">${callTitle}</div>
    <div class="abs lbl" style="${px(20, 96)}">${callSub}</div></div>
  ${card(56, 668, 592, 372, 'What to do', '4 steps', steps)}
  ${card(664, 668, 592, 372, 'Arm A5 camera', 'Live', `<div class="abs" style="${px(24, 86, 544, 258)};border-radius:4px;overflow:hidden;background:rgba(255,255,255,.06)">
      <img id="feed" src="feed/f00.jpg" style="width:100%;height:100%;object-fit:cover;opacity:.9">
      <div class="abs lbl" style="${px(14, 228)};color:#fff;opacity:.8"><span style="color:var(--rd)">●</span> A5 · ${clock()}</div></div>`)}
  <div class="card" style="${px(1272, 668, 592, 372)}"><div class="hd">Actions</div><div class="sub lbl">${roleLbl}</div><div class="arrow">↗</div>${a1}${a2}</div>`;
}

SCREENS.queue = () => {
  const rows = [
    [['H-102', 226, 871, 'dk'], ['H-110', 1185, 551, 'lt']], [['H-103', 226, 1111, 'dk']],
    [['H-104', 226, 631, 'am'], ['H-111', 945, 631, 'lt']], [['H-105', 546, 1111, 'dk']],
    [['H-106', 226, 471, 'dk'], ['H-112', 785, 711, 'lt']], [['H-107', 226, 1191, 'am']],
    [['H-108', 226, 951, S.c7 === 'resumed' ? 'dk' : 'rd']], [['H-109', 865, 791, 'or']]];
  const col = { dk: ['#131313', 'rgba(249,249,249,.75)'], lt: ['#F7F5F1', '#131313'], am: ['#F2B33D', '#131313'], rd: ['#E0301E', '#fff'], or: ['#E85002', '#fff'] };
  const times = ['06:00', '10:00', '14:00', '18:00', '22:00'];
  return `${chrome('queue')}
  <div class="h1" style="${px(56, 118)}">Queue</div><div class="abs lbl" style="${px(58, 196)}">Today · shift B · 11 hulls planned</div>
  <div class="card" style="${px(56, 252, 1808, 788)}"></div>
  ${times.map((t, i) => `<div class="abs" style="${px(204 + i * 399.5, 280)};font:400 12px var(--mono);opacity:.5">${t}</div><i class="abs" style="${px(226 + i * 399.5, 308, 1, 690)};background:rgba(255,255,255,.08)"></i>`).join('')}
  ${rows.map((r, i) => `<div class="abs" style="${px(96, 334 + i * 84)};font:300 24px var(--sans)">C${i + 1}</div>
    <i class="abs" style="${px(226, 390 + i * 84, 1598, 1)};background:rgba(255,255,255,.08)"></i>
    ${r.map(([n, x, w, c]) => `<div class="bar grow" style="${px(x, 332 + i * 84, w)};background:${col[c][0]};color:${col[c][1]};--i:${i * 2 + (x > 600 ? 4 : 0)}">${n}</div>`).join('')}`).join('')}
  <i class="abs nowline" style="${px(977, 308, 2, 690)};background:var(--or)"></i>
  <div class="abs" style="${px(927, 996, 100, 30)};border-radius:6px;background:var(--or);font:400 11px/30px var(--mono);text-align:center;letter-spacing:.04em">NOW ${clock()}</div>`;
};

SCREENS.materials = () => {
  const lv = (n, k, c) => Array.from({ length: 20 }, (_, i) => `<i class="abs${i < k ? ' pop' : ''}" style="${px(24 + i * 19.6, 222, 17, 28)};background:${i < k ? c : 'rgba(255,255,255,.12)'};--i:${i}"></i>`).join('');
  const m = (x, name, num, unit, hulls, k, c, extra = '') => card(x, 668, 440, 372, name, 'Lot tracked',
    `<div class="abs cnt" style="${px(24, 90)};font:300 60px var(--sans)">${num}<span style="font:400 18px var(--sans);margin-left:10px">${unit}</span></div>
     <div class="abs" style="${px(24, 176)};font:400 18px var(--sans);color:${c === 'var(--am)' ? 'var(--am)' : 'inherit'}">${hulls}</div>${lv(0, k, c)}${extra}`);
  const reorder = S.reorder
    ? `<button class="btn wait" style="${px(24, 280, 392, 60)};font-size:17px" disabled>Reorder requested · ${S.t.reorder}</button>`
    : `<button class="btn or" style="${px(24, 280, 392, 60)};font-size:17px" data-act="reorder">Request reorder</button>`;
  return `${chrome('materials')}
  <div class="h1" style="${px(56, 118)}">Materials</div><div class="abs lbl" style="${px(58, 196)}">Store B · last sync ${clock()}</div>
  <div class="abs cnt" style="${px(56, 236)};font:300 140px var(--sans)">≈4</div>
  <div class="abs" style="${px(62, 420)};font:300 24px var(--sans)">Hulls of stock left</div>
  <div class="abs" style="${px(62, 460)};font:400 13px var(--mono);letter-spacing:.06em;color:var(--or)">LIMITED BY HARDENER</div>
  <div class="abs art" data-art="materials" style="${px(450, 140, 1190, 760)}"></div>
  ${m(56, 'Flax rolls', '38', 'rolls', '≈ 6 hulls', 12, 'rgba(255,255,255,.95)')}
  ${m(512, 'Bio-resin', '1,240', 'L', '≈ 4 hulls', 10, 'rgba(255,255,255,.95)')}
  ${m(968, 'Hardener', '95', 'L', '≈ 1 hull', 3, 'var(--am)', reorder)}
  ${m(1424, 'Bagging kits', '12', 'kits', '≈ 12 hulls', 16, 'rgba(255,255,255,.95)')}`;
};

SCREENS.reports = () => {
  const c7 = S.c7, t = S.t;
  const c7row = {
    held: ['var(--rd)', 'Arm A5 fault · cell held', `${minsSince('14:30')} MIN AGO`, ['Page maintenance', 'or', 'page']],
    paged: ['var(--rd)', 'Arm A5 fault · tech paged', `PAGED ${t.paged} · D. CHEN`, ['Open C7', 'dk', 'openC7']],
    cleared: ['var(--am)', 'Arm A5 cleared · resume pending', `CLEARED ${t.cleared}`, ['Open C7', 'or', 'openC7']],
    requested: ['var(--am)', 'Resume requested · C7', `${t.requested} · ${nm(t.requestedBy).toUpperCase()} → ${sup().name.toUpperCase()}`, ['Open C7', 'or', 'openC7']],
    resumed: ['rgba(249,249,249,.6)', `Resumed · approved by ${t.resumedBy === S.user ? 'you' : nm(t.resumedBy)}`, `${t.resumed} · SIGNED WITH FACE`, ['View log', 'dk', 'openC7']] }[c7];
  const rows = [['C7', ...c7row],
    ['C3', 'var(--am)', 'Hardener low · about 1 hull left', '18 MIN AGO', ['Acknowledge', 'lt', 'ack:c3']],
    ['C6', 'var(--am)', 'Running 40 min late', '32 MIN AGO', ['Acknowledge', 'lt', 'ack:c6']],
    ['C5', '', 'Cure stage started', '45 MIN AGO', null], ['C1', '', 'Ply 14 of 22 complete', '1 H AGO', null]];
  const call = c7 === 'resumed' ? ['C7 · Resumed', 'Running', `SIGNED · ${nm(t.resumedBy).toUpperCase()}`, '']
    : ['held', 'paged'].includes(c7) ? ['C7 · Critical', 'Arm A5 fault', c7 === 'held' ? 'PAGE MAINTENANCE' : 'TECH ON THE WAY', 'var(--rd)']
    : ['C7 · Held', 'Resume pending', 'SUPERVISOR SIGN-OFF', 'var(--am)'];
  return `${chrome('reports')}
  <div class="h1" style="${px(56, 118)}">Reports</div><div class="abs lbl" style="${px(58, 196)}">3 open · 5 info · sorted by severity</div>
  <div class="abs art" data-art="${c7 === 'resumed' ? 'reports_ok' : 'reports'}" style="${px(683, 240, 1237, 780)}"></div>
  ${rows.map(([cell, sev, title, sub, b], i) => {
    const acked = b && b[2].startsWith('ack') && S.acked[b[2]];
    return `<div class="card" style="${px(56, 252 + i * 156, 760, 140)}">
      ${sev ? `<i class="abs" style="${px(0, 0, 6, 140)};background:${sev};border-radius:6px 0 0 6px"></i>` : ''}
      <div class="abs" style="${px(32, 26)};font:300 30px var(--sans)">${cell}</div>
      <div class="abs" style="${px(100, 28)};font:400 22px var(--sans)">${title}</div>
      <div class="abs lbl" style="${px(100, 68)}">${sub}</div>
      ${b ? `<button class="btn ${acked ? 'dk' : b[1]}" style="${px(492, 40, 240, 60)};font-size:16px" data-act="${b[2]}"${acked ? ' disabled' : ''}>${acked ? 'Acknowledged' : b[0]}</button>` : ''}</div>`;
  }).join('')}
  <div class="glass abs" style="${px(1413, 893, 260, 112)};background:rgba(46,46,46,.3)">
    <div class="abs op7" style="${px(18, 14)};font:400 15px var(--sans)">${call[0]}</div>
    <div class="abs" style="${px(18, 38)};font:300 34px var(--sans)">${call[1]}</div>
    <div class="abs lbl" style="${px(18, 84)};${call[3] ? `color:${call[3]}` : ''}">${call[2]}</div></div>`;
};

SCREENS.setup = () => {
  const e = face.enrolled(), th = thumbs(), list = Object.values(PEOPLE);
  const slot = i => [56 + (i % 4) * 452, 236 + Math.floor(i / 4) * 236];
  const cardP = (p, i) => {
    const [x, y] = slot(i), n = (e[p.id] || []).length;
    return `<div class="card" style="${px(x, y, 436, 220)}">
      <div class="abs" style="${px(24, 24, 72, 72)};border-radius:50%;overflow:hidden;background:rgba(51,51,51,.9);box-shadow:inset 0 0 0 1.5px ${p.cl >= 3 ? 'var(--or)' : 'rgba(249,249,249,.7)'};font:400 17px/72px var(--mono);text-align:center">${th[p.id] ? `<img src="${th[p.id]}" style="width:100%;height:100%;object-fit:cover">` : p.ini}</div>
      <div class="abs" style="${px(116, 26, 296)};font:300 28px var(--sans);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.full)}</div>
      <div class="abs" style="${px(118, 70)};display:flex;align-items:center;gap:12px"><span class="lbl">${p.roleLong}</span>${clr(p.cl)}</div>
      <div class="abs" style="${px(24, 124)};display:flex;gap:6px">${[0, 1, 2, 3, 4].map(k => `<i style="width:24px;height:6px;border-radius:2px;background:${k < n ? 'var(--w)' : 'rgba(255,255,255,.15)'}"></i>`).join('')}</div>
      <div class="abs lbl" style="${px(178, 121)}">${n ? `${n} views` : 'No face yet'}</div>
      <button class="btn ${n ? 'dk' : 'or'}" style="${px(24, 152, 250, 48)};font-size:16px" data-act="enroll" data-arg="${p.id}">${n ? 'Retake views' : 'Capture views'}</button>
      <button class="btn dk" style="${px(286, 152, 126, 48)};font-size:16px" data-act="removePerson" data-arg="${p.id}">Remove</button></div>`;
  };
  const [ax, ay] = slot(list.length);
  return `<div class="logo" style="${px(56, 44)}">SWARM</div><div class="floorb" style="${px(190, 50)}">Face setup</div>
  <div class="h1" style="${px(56, 110)}">People</div>
  <div class="abs lbl" style="${px(58, 188)}">Everyone who can sign in on this tablet · faces stay on this tablet</div>
  ${list.map(cardP).join('')}
  ${list.length < 12 ? `<button class="abs addp" style="${px(ax, ay, 436, 220)}" data-act="enroll"><b>+</b><span>Add person</span></button>` : ''}
  <button class="btn dk" style="${px(56, 960, 300, 72)};font-size:18px" data-act="testFace"><span class="row">${FACE()}Test sign-in</span></button>
  <button class="btn dk" style="${px(372, 960, 230, 72)};font-size:18px" data-act="faceCopy">Copy faces</button>
  <button class="btn dk" style="${px(618, 960, 230, 72)};font-size:18px" data-act="facePaste">Paste faces</button>
  <div class="abs lbl" style="${px(866, 988)}">${STANDALONE ? 'Home-screen app' : 'Browser'}</div>
  <button class="btn dk" style="${px(1240, 960, 300, 72)};font-size:18px" data-act="resetDemo">Reset demo</button>
  <button class="btn or" style="${px(1564, 960, 300, 72)};font-size:18px" data-act="setupDone">Done</button>`;
};

// ---------- router
let current = 'idle', params = {};
let feedTimer = null, idleTimer = null;
function go(name, p = {}) {
  if (overlay.querySelector('.layer')) { face.stopCamera(); closeLayer('.layer'); }
  if (name === 'idle' && S.user) { S.user = null; save(); }
  current = name; params = p;
  if (name !== 'idle' && name !== 'setup' && !S.user) { current = 'idle'; params = {}; }
  render(true);
}
// anim = true when arriving on a screen (line art draws in, numbers count up); false for in-place state updates.
function render(anim, enter = 'fade') {
  screenEl.innerHTML = SCREENS[current](params);
  screenEl.dataset.mode = { queue: 'mid', reports: 'mid', setup: 'mid' }[current] || '';
  screenEl.classList.toggle('intro', !!anim);
  bands(screenEl);
  if (anim) { screenEl.classList.remove('fade', 'rise'); void screenEl.offsetWidth; screenEl.classList.add(enter); countUp(screenEl); }
  [...screenEl.querySelectorAll(':scope > .card')].forEach((c, i) => c.style.setProperty('--i', i));
  hydrateArt(screenEl, anim);
  clearInterval(feedTimer);
  const feed = document.getElementById('feed');
  if (feed) { let i = 0; feedTimer = setInterval(() => { i = (i + 1) % 27; feed.src = `feed/f${String(i).padStart(2, '0')}.jpg`; }, 140); }
  if (current === 'idle') { bindLogoHold(); bindSwipe(); }
  clearTimeout(idleTimer);
}
function goHome() {
  const u = me();
  go(...u.home);
  if (u.cl >= 3 || (current === 'cell' && params.id === 'c7')) return;
  if (['held', 'paged'].includes(S.c7)) toast('C7 held · Arm A5 torque fault', 'rd', ['Open C7', () => go('cell', { id: 'c7' })]);
  else if (S.c7 === 'resumed' && S.t.resumedBy !== S.user && S.t.requestedBy === S.user) toast(`C7 resumed · approved by ${nm(S.t.resumedBy)} at ${S.t.resumed}`, '', ['Open C7', () => go('cell', { id: 'c7' })]);
}

// ---------- overlays: toast, menu, modal
let toastTimer = null;
function toast(text, tone = '', action = null, ms = 6000) {
  document.querySelector('#overlay .toast')?.remove();
  const el = document.createElement('div');
  el.className = `toast ${tone}`;
  el.style.marginTop = `${TOPPAD}px`;
  el.innerHTML = `<i></i><span>${esc(text)}</span>${action ? `<button>${esc(action[0])}</button>` : ''}`;
  if (action) el.querySelector('button').onclick = () => { el.remove(); action[1](); };
  overlay.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), ms);
}
function closeLayer(sel) { overlay.querySelectorAll(sel).forEach(n => n.remove()); }
function modal(html, x, y, w, h) {
  const dim = document.createElement('div'); dim.className = 'dim layer';
  const box = document.createElement('div'); box.className = 'modal layer'; box.style.cssText = px(x, y, w, h); box.innerHTML = html;
  dim.onclick = () => closeLayer('.layer');
  overlay.append(dim, box);
  bands(overlay);
  return box;
}

// ---------- face pop-up (signing in, and signing an approval)
const sleep = ms => new Promise(r => setTimeout(r, ms));
function faceFlow({ mode, need = 0, signTitle = '', signFoot = '', test = false }) {
  return new Promise(resolve => {
    closeLayer('.layer');
    const dim = document.createElement('div'); dim.className = 'dim layer';
    const pop = document.createElement('div'); pop.className = 'pop layer'; pop.dataset.state = 'scan'; pop.style.top = '210px';
    pop.innerHTML = `
      <div class="cam" id="pcam"><video id="pvid" playsinline muted autoplay></video>
        <div class="camlbl"><i></i><span id="ptxt">STARTING CAMERA</span></div></div>
      <div class="abs" id="ptitle" style="${px(24, 454)};font:300 34px var(--sans)"></div>
      <div class="abs lbl" id="psub" style="${px(26, 508, 560)}"></div>
      <div class="abs" id="pclr" style="${px(648, 464)}"></div>
      <div class="pbar"><i id="pbar"></i></div>
      <div class="abs" id="pfoot" style="${px(24, 570, 672)};font:400 15px var(--sans);opacity:.7"></div>
      <div class="abs lbl" id="pnote" style="${px(24, 606)};font-size:10px;opacity:.6">Face data stays on this tablet</div>
      <div class="pbtns" id="pbtns"></div>`;
    overlay.append(dim, pop);
    bands(overlay);
    const $ = id => pop.querySelector('#' + id);
    const viz = new ScanViz($('pcam'));
    viz.start($('pvid'));
    const setSt = st => { pop.dataset.state = st; viz.setState(st); };
    let run = 0;  // bumps to cancel any running detection loop
    const text = (title, sub, foot = '') => { $('ptitle').textContent = title; $('psub').textContent = sub; $('pfoot').textContent = foot; };
    const buttons = list => {
      $('pfoot').style.display = $('pnote').style.display = list.length ? 'none' : '';
      $('pbtns').innerHTML = list.map((b, i) => `<button class="btn ${b[2] || 'dk'}" data-i="${i}">${b[0]}</button>`).join('');
      $('pbtns').querySelectorAll('button').forEach((el, i) => (el.onclick = list[i][1]));
    };
    const finish = async v => { run++; viz.hold(); face.stopCamera(); setTimeout(() => viz.stop(), 400); pop.classList.add('out'); await sleep(220); closeLayer('.layer'); resolve(v); };
    const cancelBtn = ['Cancel', () => finish(null)];
    const addNew = ['Add new person', () => { finish(null).then(() => A.enroll()); }];
    const fail = (title, sub) => { run++; viz.hold(); face.stopCamera(); setSt('deny'); text(title, sub); $('pclr').innerHTML = ''; buttons(mode === 'login' && !test ? [['Try again', start, 'or'], addNew, cancelBtn] : [['Try again', start, 'or'], cancelBtn]); };
    const manual = () => {
      run++; viz.hold(); face.stopCamera(); setSt('scan');
      text('Choose who is holding the tablet', 'Manual fallback for the demo');
      buttons([...Object.values(PEOPLE).slice(0, 3).map(p => [p.full, () => success(p.id)]), cancelBtn]);
    };
    // Hidden fallback: tap the camera view three times.
    let taps = [];
    $('pcam').addEventListener('click', () => { const n = Date.now(); taps = taps.filter(t => n - t < 900); taps.push(n); if (taps.length >= 3) { taps = []; manual(); } });

    async function success(id) {
      run++; viz.hold(); face.stopCamera();
      const p = PEOPLE[id];
      $('pclr').innerHTML = clr(p.cl);
      if (mode === 'sign' && p.cl < need) {
        setSt('deny');
        $('ptxt').textContent = `${p.name.toUpperCase()} · NO SIGN-OFF`;
        text(p.name, `Clearance ${p.cl} · needs clearance ${need} to sign`);
        buttons([['Try again', start, 'or'], cancelBtn]);
        return;
      }
      setSt('match');
      buttons([]);
      $('ptxt').textContent = `MATCH · ${p.name.toUpperCase()}`;
      if (mode === 'login') {
        const waiting = p.cl >= 3 && S.c7 === 'requested';
        const opening = { floor: 'Opening the floor', cell: p.home[1].id === 'c7' ? 'Opening C7' : 'Opening your cells', materials: 'Opening materials' }[p.home[0]];
        text(p.name, `${p.roleLong} · face match`, test ? 'Test only · not signed in' : waiting ? '1 request waiting · opening the floor' : opening);
      } else {
        text(signTitle, `Signed · ${p.name} · CL ${p.cl} · ${clock()}`, signFoot);
        $('psub').style.color = 'var(--or)';
      }
      requestAnimationFrame(() => ($('pbar').style.width = '100%'));
      await sleep(1700);
      finish(id);
    }

    async function start() {
      const my = ++run;
      setSt('scan'); viz.resume(); $('pclr').innerHTML = ''; $('psub').style.color = ''; buttons([]);
      $('pbar').style.width = '4%';
      if (mode === 'login') text('Checking your face', 'Hold the tablet at eye level', 'Signing you in to Floor B.');
      else text(signTitle ? 'Confirm it’s you' : 'Checking your face', `Clearance ${need} needed to sign`, signTitle);
      $('ptxt').textContent = 'LOADING';
      try { await face.load(); } catch { if (my === run) fail('Face check unavailable', 'Models did not load · check the connection'); return; }
      if (my !== run) return;
      const m = face.matcher();
      if (!m) {
        run++; setSt('deny'); $('ptxt').textContent = 'NO FACE SAMPLES';
        text(STANDALONE ? 'No faces set up in this app' : 'No faces set up yet', STANDALONE ? 'The home-screen app keeps its own data · set up here once' : 'Set up faces once on this tablet');
        buttons([['Add new person', () => { finish(null).then(() => A.enroll()); }, 'or'], ['Choose person', manual], cancelBtn]);
        return;
      }
      try { await face.startCamera($('pvid')); } catch (e) { if (my === run) fail('Camera unavailable', `${e && e.name || 'Error'} · allow camera access in Settings`); return; }
      if (my !== run) { face.stopCamera(); return; }
      const t0 = performance.now(); let last = null, n = 0, unknownSince = 0;
      while (my === run) {
        const d = await face.detect($('pvid')).catch(() => null);
        if (my !== run) break;
        viz.setDetection(d);
        const el = performance.now() - t0;
        $('pbar').style.width = `${Math.min(90, 4 + el / 200)}%`;
        if (d) {
          const best = m.findBestMatch(d.descriptor);
          if (best.label !== 'unknown' && PEOPLE[best.label]) {
            $('ptxt').textContent = `MATCHING · ${PEOPLE[best.label].name.toUpperCase()}`;
            n = last === best.label ? n + 1 : 1; last = best.label; unknownSince = 0;
            if (n >= 2 && el > 1200) return success(best.label);  // keep the scan on screen for a beat
          } else {
            $('ptxt').textContent = 'FACE NOT SET UP';
            n = 0; last = null; unknownSince = unknownSince || el;
            if (el - unknownSince > 4000) return fail('Face not recognised', 'This face is not set up on this tablet');
          }
        } else { $('ptxt').textContent = 'LOOKING FOR A FACE'; unknownSince = 0; }
        if (el > 20000) return fail('No face found', 'Hold the tablet at eye level');
        await sleep(60);
      }
    }
    start();
  });
}


// ---------- line art: inline the Figma SVGs so the strokes can draw in and move
const ART = {};
const artText = name => (ART[name] = ART[name] || fetch(`art/${name}.svg`).then(r => r.text()));
['idle', 'floor', 'cell', 'fault', 'materials', 'reports', 'reports_ok'].forEach(artText);
const STROKED = 'path,line,circle,ellipse,rect,polyline,polygon';
async function hydrateArt(root, intro) {
  for (const el of root.querySelectorAll('.art[data-art]')) {
    const txt = await artText(el.dataset.art);
    if (!el.isConnected) return;
    el.innerHTML = txt;
    const svg = el.querySelector('svg');
    svg.setAttribute('width', '100%'); svg.setAttribute('height', '100%');
    animateArt(svg, el.dataset.flow !== 'off', intro);
  }
}
function animateArt(svg, flow, intro) {
  const shapes = [...svg.querySelectorAll(STROKED)].filter(n => { const s = n.getAttribute('stroke'); return s && s !== 'none'; });
  const settle = () => {
    for (const p of shapes) {
      p.classList.remove('draw'); p.removeAttribute('pathLength'); p.style.animationDelay = '';
      const c = (p.getAttribute('stroke') || '').toUpperCase();
      if (c === '#E0301E') p.classList.add('alert-rd');
      else if (c === '#F2B33D') p.classList.add('alert-am');
      else if (flow && c === '#D9B979') travel(p, 'flow-gold');
      else if (flow && c === '#E85002') travel(p, 'flow-or');
    }
  };
  if (!intro) return settle();
  svg.classList.add('svg-in');
  shapes.forEach((p, i) => { p.setAttribute('pathLength', '1'); p.classList.add('draw'); p.style.animationDelay = `${(i / shapes.length) * 0.6}s`; });
  setTimeout(() => svg.isConnected && settle(), 1900);
}
// A bright copy of the stroke with a short dash that runs along it (tape being laid, light running round the ring).
function travel(p, cls) {
  const c = p.cloneNode();
  c.removeAttribute('id'); c.setAttribute('pathLength', '1'); c.classList.add(cls);
  p.after(c);
}

// ---------- numbers count up when a screen opens
function countUp(root) {
  for (const el of root.querySelectorAll('.cnt')) {
    const node = [...el.childNodes].find(n => n.nodeType === 3 && /\d/.test(n.textContent));
    if (!node) continue;
    const full = node.textContent, m = full.match(/[\d,]+/);
    const target = parseInt(m[0].replace(/,/g, ''), 10), comma = m[0].includes(',');
    const t0 = performance.now(), dur = 900;
    const step = now => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      const v = Math.round(target * e);
      node.textContent = full.replace(m[0], comma ? v.toLocaleString('en-US') : String(v));
      if (k < 1 && node.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

// ---------- idle: swipe up to sign in (the screen follows the finger; past the threshold the face check opens)
function bindSwipe() {
  let y0 = null, t0 = 0, dy = 0;
  const reset = () => { screenEl.style.transition = 'transform .35s cubic-bezier(.2,.8,.2,1), opacity .35s'; screenEl.style.transform = ''; screenEl.style.opacity = ''; };
  screenEl.onpointerdown = e => { if (current !== 'idle' || e.target.closest('#logo')) return; y0 = e.clientY; t0 = performance.now(); dy = 0; screenEl.style.transition = 'none'; };
  screenEl.onpointermove = e => {
    if (y0 == null) return;
    dy = Math.min(0, e.clientY - y0);
    screenEl.style.transform = `translateY(${dy / SCALE}px)`;
    screenEl.style.opacity = String(1 + dy / (innerHeight * 0.9));
  };
  screenEl.onpointerup = screenEl.onpointercancel = () => {
    if (y0 == null) return;
    const v = -dy / Math.max(1, performance.now() - t0);
    y0 = null;
    if (dy < -innerHeight * 0.12 || (dy < -30 && v > 0.6)) {
      A.signIn();
    } else reset();
  };
}

// ---------- long-press the idle logo to open setup
function bindLogoHold() {
  const logo = document.getElementById('logo');
  if (!logo) return;
  let t;
  logo.style.pointerEvents = 'auto'; logo.style.zIndex = 2;
  logo.onpointerdown = e => { e.stopPropagation(); t = setTimeout(() => go('setup'), 1200); };
  logo.onpointerup = logo.onpointerleave = () => clearTimeout(t);
  logo.onclick = e => e.stopPropagation();
}

// ---------- actions
const A = {
  // Swipe (or tap the arrow): idle lifts and dims behind the face check; cancelling drops it back.
  async signIn() {
    if (overlay.querySelector('.pop')) return;
    screenEl.style.transition = 'transform .45s cubic-bezier(.2,.8,.2,1), opacity .45s';
    screenEl.style.transform = 'translateY(-90px)'; screenEl.style.opacity = '.35';
    const id = await faceFlow({ mode: 'login' });
    screenEl.style.transition = 'transform .35s cubic-bezier(.2,.8,.2,1), opacity .35s';
    screenEl.style.transform = ''; screenEl.style.opacity = '';
    if (id) { S.user = id; save(); goHome(); }
  },
  tab: t => go(t),
  cell: id => (id === 'c1' || id === 'c7' ? go('cell', { id }) : toast(`${id.toUpperCase()} · open C1 or C7 in this prototype`)),
  openC7: () => go('cell', { id: 'c7' }),
  toFloor: () => go('floor'),
  review: () => go('cell', { id: 'c7' }),
  other: () => toast('This prototype covers the C7 approval'),
  page() { S.c7 = 'paged'; S.t.paged = clock(); save(); render(); toast('Maintenance paged · D. Chen on the way', 'am'); scheduleTech(); },
  techClear,
  ack: () => toast('Acknowledged · logged to the passport'),
  'ack:c3': () => { S.acked['ack:c3'] = 1; save(); render(); },
  'ack:c6': () => { S.acked['ack:c6'] = 1; save(); render(); },
  request() { S.c7 = 'requested'; S.t.requested = clock(); S.t.requestedBy = S.user; save(); render(); toast(`Resume request sent to ${sup().name}`, 'am'); },
  async lockedResume() {
    const id = await faceFlow({ mode: 'sign', need: 3, signTitle: 'Resume C7', signFoot: 'Supervisor sign-off on this tablet. Logged to the passport.' });
    if (id) resumeC7(id);
  },
  async approve() {
    const id = await faceFlow({ mode: 'sign', need: 3, signTitle: 'Resume C7', signFoot: `Logged to the passport. ${nm(S.t.requestedBy)} notified.` });
    if (id) { resumeC7(id); go('reports'); }
  },
  pause() { S.paused = !S.paused; save(); render(); toast(S.paused ? 'C1 paused · arms holding position' : 'C1 running', S.paused ? 'am' : ''); },
  stop: () => {
    const box = modal(`<div class="abs" style="${px(32, 28)};font:300 34px var(--sans)">Stop build H-102?</div>
      <div class="abs op7" style="${px(32, 84, 496)};font:400 18px/1.4 var(--sans)">The ring parks and the hull stays at ply 14. Restarting needs a supervisor.</div>
      <button class="btn dk" style="${px(32, 168, 240, 64)};font-size:18px" data-x="no">Cancel</button>
      <button class="btn stop" style="${px(288, 168, 240, 64)};font-size:18px" data-x="no">Stop build</button>`, 680, 400, 560, 264);
    box.querySelectorAll('[data-x]').forEach(b => (b.onclick = () => { closeLayer('.layer'); if (b.classList.contains('stop')) toast('Stop is disabled in this prototype'); }));
  },
  reorder() { S.reorder = true; S.t.reorder = clock(); save(); render(); toast(me().cl >= 3 ? 'Hardener reorder sent to stores' : `Reorder request sent to ${sup().name}`, 'am'); },
  halt: () => {
    const box = modal(`<div class="abs" style="${px(32, 28)};font:300 34px var(--sans)">Halt all cells?</div>
      <div class="abs op7" style="${px(32, 84, 496)};font:400 18px/1.4 var(--sans)">Every ring stops and parks its arms. Anyone can halt, even from the lock screen.</div>
      <button class="btn dk" style="${px(32, 168, 240, 64)};font-size:18px" data-x="no">Cancel</button>
      <button class="btn" style="${px(288, 168, 240, 64)};font-size:18px;background:rgba(224,48,30,.8)" data-x="yes">Halt all</button>`, 680, 400, 560, 264);
    box.querySelectorAll('[data-x]').forEach(b => (b.onclick = () => { closeLayer('.layer'); if (b.dataset.x === 'yes') toast('Halt sent to all 8 cells', 'rd'); }));
  },
  rolemenu: () => {
    if (overlay.querySelector('.menu')) return closeLayer('.layer');
    const dim = document.createElement('div'); dim.className = 'layer'; dim.style.cssText = 'position:absolute;inset:0';
    const m = document.createElement('div'); m.className = 'menu layer'; m.style.cssText = px(1384, 98, 300);
    m.innerHTML = `<div class="lbl" style="padding:10px 18px 6px">${me().full} · clearance ${me().cl}</div><button data-x="profiles">Manage profiles</button><button data-x="out">Sign out</button>`;
    dim.onclick = () => closeLayer('.layer');
    m.querySelector('[data-x=profiles]').onclick = () => { closeLayer('.layer'); go('setup', { from: 'app' }); };
    m.querySelector('[data-x=out]').onclick = () => { closeLayer('.layer'); S.user = null; save(); go('idle'); };
    overlay.append(dim, m);
    bands(overlay);
  },
  enroll(id) {
    openEnroll({ face, ScanViz, ROLES, px, clr, esc, overlay, bands, closeLayer, sleep, people: () => PEOPLE, save: savePerson }, id);
  },
  removePerson(id) {
    const p = PEOPLE[id];
    const box = modal(`<div class="abs" style="${px(32, 28)};font:300 34px var(--sans)">Remove ${esc(p.full)}?</div>
      <div class="abs op7" style="${px(32, 84, 496)};font:400 18px/1.4 var(--sans)">Their face views are deleted from this tablet. They can be added again later.</div>
      <button class="btn dk" style="${px(32, 168, 240, 64)};font-size:18px" data-x="no">Cancel</button>
      <button class="btn stop" style="${px(288, 168, 240, 64)};font-size:18px" data-x="yes">Remove</button>`, 680, 400, 560, 264);
    box.querySelectorAll('[data-x]').forEach(b => (b.onclick = () => {
      closeLayer('.layer');
      if (b.dataset.x !== 'yes') return;
      dropPerson(id); if (S.user === id) { S.user = null; save(); }
      render(); toast(`Removed ${p.full}`);
    }));
  },
  async testFace() {
    const id = await faceFlow({ mode: 'login', test: true });
    if (id) toast(`Matched ${PEOPLE[id].full} · ${PEOPLE[id].roleLong}, clearance ${PEOPLE[id].cl}`);
  },
  resetDemo() { resetDemo(); toast('Demo reset · C7 is held again'); },
  // Safari and the home-screen app keep separate storage, so people and their faces can be copied across.
  async faceCopy() {
    const faces = face.enrolled();
    if (!Object.keys(faces).length) return toast('No faces to copy yet', 'am');
    const data = JSON.stringify({ swarm: 2, people: storedPeople(), faces, thumbs: thumbs() });
    try { await navigator.clipboard.writeText(data); toast('Copied · open the other app, long-press SWARM, tap Paste faces'); }
    catch { toast('Copy failed · this browser blocked the clipboard', 'rd'); }
  },
  async facePaste() {
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch { text = prompt('Paste the copied faces here') || ''; }
    let data = null; try { data = JSON.parse(text); } catch {}
    if (data && data.swarm === 2) {
      localStorage.setItem(PKEY, JSON.stringify({ ...storedPeople(), ...data.people }));
      localStorage.setItem(TKEY, JSON.stringify({ ...thumbs(), ...data.thumbs }));
      for (const id of Object.keys(data.faces)) face.clearSamples(id);
      const n = face.importSamples(JSON.stringify(data.faces)) || 0;
      loadPeople(); render(); return toast(`Pasted ${Object.keys(data.faces).length} people · ${n} views`);
    }
    const n = face.importSamples(text);
    if (n == null) return toast('Nothing to paste · copy faces in the other app first', 'am');
    render(); toast(`Pasted ${n} face samples`);
  },
  // back to wherever setup was opened from: the app (via Manage profiles) or the idle screen
  setupDone: () => (params.from === 'app' && S.user && PEOPLE[S.user] ? go(...me().home) : go('idle')),
};

function savePerson(p, shots) {
  putPerson(p);
  face.clearSamples(p.id);
  for (const sh of shots) face.addSample(p.id, sh.desc);
  // keep a small avatar from the front view
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = c.height = 144;
    c.getContext('2d').drawImage(img, 0, 0, 144, 144);
    const t = thumbs(); t[p.id] = c.toDataURL('image/jpeg', 0.8); localStorage.setItem(TKEY, JSON.stringify(t));
    if (current === 'setup') render();
  };
  img.src = shots[0].img;
  render();
  toast(current === 'idle' ? `${p.full} saved · swipe up to sign in` : `${p.full} saved · ${shots.length} views · ${ROLES[p.kind].roleLong}, clearance ${ROLES[p.kind].cl}`);
}

function resumeC7(id) {
  S.c7 = 'resumed'; S.t.resumed = clock(); S.t.resumedBy = id; save();
  if (current === 'cell') render();
}
let techTimer = null;
function scheduleTech() { clearTimeout(techTimer); techTimer = setTimeout(techClear, 8000); }
function techClear() {
  clearTimeout(techTimer);
  if (S.c7 !== 'paged') return;
  const byMe = me() && me().kind === 'maintenance';
  S.c7 = 'cleared'; S.t.cleared = clock(); S.t.clearedBy = byMe ? S.user : 'tech'; save();
  if (current === 'cell' && params.id === 'c7') render();
  if (S.user) toast(byMe ? 'A5 cleared · logged to the passport' : 'D. Chen cleared A5 · ready to resume', 'am', current === 'cell' && params.id === 'c7' ? null : ['Open C7', () => go('cell', { id: 'c7' })]);
}

screenEl.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = A[el.dataset.act];
  if (fn) fn(el.dataset.arg, el);
});

// ---------- debug / direct links:  #setup   or   #<user>/<screen>/<arg>/<c7state>   e.g. #maitreyi/cell/c7/requested
function fromHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (!h) return false;
  if (h === 'setup') { go('setup'); return true; }
  if (h === 'reset') { localStorage.removeItem(STORE); S = fresh(); save(); go('idle'); return true; }
  const [user, scr, arg, st, extra] = h.split('/');
  if (extra === 'pop') setTimeout(() => (scr === 'idle' ? A.signIn() : A.approve()), 400);
  if (!PEOPLE[user] && user !== 'none') return false;
  S.user = PEOPLE[user] ? user : null;
  if (C7_STATES.includes(st)) {
    S.c7 = st;
    S.t = { paged: '14:33', cleared: '14:41', requested: '14:42', requestedBy: 'maitreyi', resumed: '14:44', resumedBy: 'manasvi' };
  }
  save();
  go(scr || 'idle', arg ? { id: arg } : {});
  return true;
}
addEventListener('hashchange', fromHash);
fit();
if (S.c7 === 'paged') scheduleTech();
if (!fromHash()) { if (S.user && PEOPLE[S.user]) go(...me().home); else { S.user = null; go('idle'); } }
face.load().catch(() => {});  // warm up the models in the background
