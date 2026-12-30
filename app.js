'use strict';
{
/* ───────── Utilidades (las mismas de Gymbros) ───────── */
const $ = (q, r = document) => r.querySelector(q);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = v => JSON.parse(JSON.stringify(v));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const nf = (v, d = 0) => (+v || 0).toLocaleString('es', { maximumFractionDigits: d });
const km = (m, d = 2) => (m / 1000).toLocaleString('es', { minimumFractionDigits: d, maximumFractionDigits: d });
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pad = n => String(n).padStart(2, '0');
const key = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toDate = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const shift = (k, n) => { const d = toDate(k); d.setDate(d.getDate() + n); return key(d); };
const monday = k => shift(k, -((toDate(k).getDay() + 6) % 7));
const sum = (a, f) => a.reduce((t, x) => t + (+f(x) || 0), 0);
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const cap = s => s.replace(/^./, c => c.toUpperCase());
const dayName = k => k === key() ? 'Hoy' : k === shift(key(), -1) ? 'Ayer' : cap(toDate(k).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }));
const when = t => { const d = new Date(t); return `${dayName(key(d))}, ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const clock = s => { s = Math.round(s); return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`; };
const pace = p => p > 0 && p < 1800 ? clock(p) : '–';
const paceOf = r => r.time / (r.dist / 1000);
const buzz = p => PHONE.buzz(p);

/* ───────── Estado y guardado en este dispositivo ───────── */
const STORE = 'gymbros-run-1';
const blank = () => ({ prof: null, runs: [], routes: [], fav: [], notes: {}, joined: ['km50'], pos: null, shoes: [{ id: 's1', name: 'Mis tenis', base: 0, max: 700 }], set: { voice: true, vox: 'dora', auto: true, north: false } });
const S = { tab: 'inicio', sheets: [], ob: null, live: null, period: 'semana', board: 'km', len: 5, db: blank(), gps: null, near: '' };
const read = t => { const d = JSON.parse(t); if (!d?.set) return false; S.db = { ...blank(), ...d, set: { ...blank().set, ...d.set } }; return true; };
let cache = null;
const save = () => { cache = null; const t = JSON.stringify(S.db); PHONE.backup(STORE, t); try { localStorage.setItem(STORE, t); } catch { if (!PHONE.native) toast('No se pudo guardar en este dispositivo'); } };
const P = () => S.db.prof;
const TABS = [['inicio', 'home', 'Inicio'], ['rutas', 'route', 'Rutas'], ['progreso', 'chart', 'Progreso'], ['grupo', 'people', 'Grupo']];
const COLORS = ['#ff5a1f', '#2f8fff', '#ff2d55', '#18a874', '#b0791a', '#1493a8'];
const who = id => id === 'me' ? { name: P()?.name || 'Tú', color: P()?.color } : S.db.soc?.friends.find(f => f.uid === id) || (id === S.db.soc?.uid ? { name: P()?.name, color: P()?.color } : { name: 'Alguien', color: '#86868f' });

/* ───────── Carreras ───────── */
const kcalOf = (m, kg) => m / 1000 * (kg || 70) * 1.036;
// track = [[lng, lat, segundos del tramo anterior, altura], …] cada GEO.STEP metros
function finish(r) { return { ...r, gain: GEO.gain(r.track.map(p => p[3]), 4), kcal: Math.round(kcalOf(r.dist, P()?.weight)) }; }
const all = () => cache ||= [...S.db.runs, ...(S.db.soc?.posts || [])].filter(r => !S.db.gone?.includes(r.id)).sort((a, b) => b.start - a.start);
const mine = () => all().filter(r => r.who === 'me');
const runOf = id => all().find(r => r.id === id);
const inWeek = (r, m) => { const k = key(new Date(r.start)); return k >= m && k < shift(m, 7); };
const tot = l => ({ n: l.length, dist: sum(l, r => r.dist), time: sum(l, r => r.time), gain: sum(l, r => r.gain), kcal: sum(l, r => r.kcal) });
const myPace = () => { const l = mine().slice(0, 8); return l.length ? sum(l, r => r.time) / (sum(l, r => r.dist) / 1000) : 360; };
function streakWeeks() { let m = monday(key()), n = 0; const l = mine(); if (!l.some(r => inWeek(r, m))) m = shift(m, -7); while (l.some(r => inWeek(r, m))) { n++; m = shift(m, -7); } return n; }
function best(r, meters) { // mejor tiempo en una distancia dentro de una carrera
  const n = Math.round(meters / GEO.STEP), t = r.track; if (t.length <= n) return Infinity;
  let s = 0, b = Infinity; for (let i = 1; i < t.length; i++) { s += t[i][2]; if (i > n) s -= t[i - n][2]; if (i >= n) b = Math.min(b, s); } return b;
}
const DISTS = [[1000, '1 km'], [3000, '3 km'], [5000, '5 km'], [8000, '8 km'], [10000, '10 km']];
const record = (m, l = mine().filter(r => !r.by)) => l.reduce((b, r) => { const t = best(r, m); return t < b.t ? { t, r } : b; }, { t: Infinity });
function splits(r) { const out = []; let t = 0, d = 0; for (let i = 1; i < r.track.length; i++) { t += r.track[i][2]; d += GEO.STEP; if (d === 1000) { out.push({ t, d, i }); t = d = 0; } } if (d >= 100) out.push({ t, d, i: r.track.length - 1 }); return out; }
const paces = r => { const v = r.track.map(p => p[2] / GEO.STEP * 1000); v[0] = v[1] || 0; return v.map((_, i) => { const s = v.slice(Math.max(0, i - 3), i + 4); return s.reduce((a, b) => a + b, 0) / s.length; }); };
const segTime = (r, g) => sum(r.track.slice(g.a / GEO.STEP + 1, g.b / GEO.STEP + 1), p => p[2]);
const segBoard = g => { const b = {}; for (const r of all()) if (r.route === g.route && r.track.length > g.b / GEO.STEP) { const t = segTime(r, g); if (!b[r.who] || t < b[r.who].t) b[r.who] = { who: r.who, t, r }; } return Object.values(b).sort((a, b) => a.t - b.t); };
const trackFor = r => r.track;

const routes = () => S.db.routes.map(r => { if (!r.T) Object.defineProperty(r, 'T', { value: GEO.sample(r.pts), enumerable: false }); return r; });
const near = () => routes().filter(r => !S.db.pos || GEO.hyp(r.pts[0], S.db.pos) < 4000);
const elevOf = r => r.T.every(p => p[2] != null) ? r.T.map(p => p[2]) : null;
const elevRun = r => { const v = r.track.map(p => p[3]); return v.every(x => x != null) ? GEO.smooth(v) : null; };
const fullRuns = id => mine().filter(r => r.route === id && r.dist >= (routeOf(id)?.dist || Infinity) * .94).sort((a, b) => a.time - b.time);
const routeOf = id => routes().find(r => r.id === id);
const hilly = r => { const g = r.gain / (r.dist / 1000); return g < 9 ? 'Plana' : g < 17 ? 'Ondulada' : 'Con subida'; };

/* ───────── Dibujo: actualiza solo lo que cambia ───────── */
function morph(a, b) {
  if (a.nodeType === 3) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  if (a.nodeType !== 1 || a.hasAttribute('data-keep')) return;
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  if (a.tagName === 'INPUT') { if (a.hasAttribute('data-keepv')) return; if (a !== document.activeElement || a.type === 'range') { const v = b.getAttribute('value') ?? ''; if (a.value !== v) a.value = v; } return; }
  if (a.tagName === 'TEXTAREA') { if (a !== document.activeElement && a.value !== b.textContent) a.value = b.textContent; return; }
  kids(a, b);
}
function kids(a, b) {
  const same = (x, y) => x.nodeType === y.nodeType && x.nodeName === y.nodeName && (x.nodeType !== 1 || x.getAttribute('data-k') === y.getAttribute('data-k'));
  const want = [...b.childNodes];
  want.forEach((n, i) => {
    let o = a.childNodes[i];
    if (o && !same(o, n)) { const k = n.nodeType === 1 && n.getAttribute('data-k'); const f = k && [...a.childNodes].slice(i).find(x => same(x, n)); if (f) { a.insertBefore(f, o); o = f; } }
    if (!o) a.append(n); else if (same(o, n)) morph(o, n); else if (n.nodeType === 1 && n.getAttribute('data-k')) a.insertBefore(n, o); else o.replaceWith(n);
  });
  while (a.childNodes.length > want.length) a.lastChild.remove();
}
function paint(el, html) { const t = document.createElement('template'); t.innerHTML = html; kids(el, t.content); }
let shown = '';
function render() {
  const v = $('#view'), id = P() ? S.tab : 'ob';
  document.body.dataset.tab = P() ? S.tab : 'inicio';
  document.body.classList.toggle('lock', !!S.live || S.sheets.some(s => !s.out));
  $('#nav').hidden = !P();
  if (id !== shown) { v.replaceChildren(); v.className = 'enter'; clearTimeout(render.t); render.t = setTimeout(() => v.classList.remove('enter'), 900); scrollTo(0, 0); shown = id; }
  if (id === 'ob') { v.className = ''; v.style.padding = 0; paint(v, onboarding()); } else { v.style.padding = ''; paint(v, VIEWS[S.tab]()); nav(); }
  paint($('#sheets'), S.sheets.map(s => `<div class="layer${s.out ? ' out' : ''}" data-k="${s.k}"><section class="sheet${SHEETS[s.t].full ? ' full' : ''}" role="dialog" aria-modal="true" aria-label="${esc(SHEETS[s.t].title(s))}" tabindex="-1"><div class="bar0"><h2>${esc(SHEETS[s.t].title(s))}</h2>${SHEETS[s.t].right?.(s) || ''}<button class="round" data-a="close" aria-label="Cerrar">${icon('close')}</button></div>${SHEETS[s.t].body(s)}</section></div>`).join(''));
}
function nav() { paint($('#nav'), `<div class="tabs glass" id="tabs" style="--i:${TABS.findIndex(t => t[0] === S.tab)}"><span class="pill"></span>${TABS.map(([t, i, n]) => `<button data-a="tab" data-v="${t}" class="${t === S.tab ? 'on' : ''}"${t === S.tab ? ' aria-current="page"' : ''}>${icon(i)}<span>${n}</span></button>`).join('')}</div><button class="add go" data-a="pre" aria-label="Correr">${icon('run')}</button>`); }
const open = (t, st = {}) => { S.sheets.push({ t, k: uid(), ...st }); render(); $('#sheets .layer:last-child .sheet')?.focus({ preventScroll: true }); };
function close(n = 1) { const l = S.sheets.filter(s => !s.out).slice(-n); if (!l.length) return; l.forEach(s => { s.out = true; SHEETS[s.t].bye?.(s); if (s.t === 'save' && !s.ok) toast('La carrera no se guardó', () => open('save', { r: s.r })); }); render(); setTimeout(() => { S.sheets = S.sheets.filter(s => !l.includes(s)); render(); }, 340); }
const top = () => S.sheets.filter(s => !s.out).at(-1);
let undoFn = null;
function toast(msg, undo, label = 'Deshacer') { const t = $('#toast'); undoFn = undo || null; t.innerHTML = `<span>${esc(msg)}</span>${undo ? `<button data-a="undo">${label}</button>` : ''}`; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), undo ? 5500 : 3200); }

/* ───────── Piezas ───────── */
const ring = (r, v, c) => { const L = 2 * Math.PI * r, p = clamp(v || 0, 0, 1); return `<circle class="t" cx="100" cy="100" r="${r}" stroke="${c}"/><circle class="r" cx="100" cy="100" r="${r}" stroke="${c}" stroke-dasharray="${L}" stroke-dashoffset="${L * (1 - p)}" style="opacity:${p ? 1 : 0}"/>`; };
const ava = (p, x = '') => `<span class="ava${x}" style="--c:${/^#[0-9a-f]{6}$/i.test(p?.color) ? p.color : '#ff5a1f'}">${esc((p?.name || '?').trim()[0]?.toUpperCase())}</span>`;
const header = (t, s) => `<header class="top"><div><small>${esc(s)}</small><h1>${esc(t)}</h1></div><button data-a="open" data-v="profile" aria-label="Tu perfil">${ava(P())}</button></header>`;
const slider = (m, v, a, b, st = 1, lab = m) => `<input type="range" id="r-${m}" data-m="${m}" data-r min="${a}" max="${b}" step="${st}" value="${v}" style="--p:${(v - a) / (b - a) * 100}%" aria-label="${lab}">`;
const seg = (m, v, o, a = 'set') => `<div class="seg">${o.map(([k, n]) => `<button class="${k === v ? 'on' : ''}" aria-pressed="${k === v}" data-a="${a}" data-m="${m}" data-v="${k}"${typeof k === 'number' ? ' data-n' : ''}>${n}</button>`).join('')}</div>`;
const field = (l, m, v, at = '') => `<label class="fld">${l}<input class="in" id="f-${m}" data-m="${m}" value="${esc(v)}" ${at}></label>`;
const sw = (k, on, l) => `<button class="sw${on ? ' on' : ''}" role="switch" aria-checked="${!!on}" aria-label="${l}" data-a="sw" data-v="${k}"></button>`;
const tri = l => `<div class="tri">${l.map(([v, u, n]) => `<div><small>${n}</small><b class="num">${v}<i>${u ? ' ' + u : ''}</i></b></div>`).join('')}</div>`;
const lift = f => ({ ...f, y: f.y + f.h * .13 });
const isBest = r => r.who === 'me' && DISTS.filter(([m]) => r.dist >= m && record(m).r?.id === r.id).at(-1);
function area(v, c, o = {}) { // curva simple con relleno; invert = menor arriba (ritmo)
  const a = Math.min(...v), b = Math.max(...v), h = b - a || 1, pt = v.map((y, i) => `${(i / (v.length - 1) * 300).toFixed(1)},${(o.invert ? 10 + (y - a) / h * 62 : 74 - (y - a) / h * 62).toFixed(1)}`).join(' L');
  return `<svg class="line${o.cls || ''}" viewBox="0 0 300 90" preserveAspectRatio="none" aria-hidden="true"><path d="M0,90 L${pt} L300,90z" fill="${c}" opacity=".16"/><path d="M${pt}" fill="none" stroke="${c}" stroke-width="2.500" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>${o.x != null ? `<path d="M${o.x * 300},0V90" stroke="var(--ink)" stroke-width="1.500" vector-effect="non-scaling-stroke"/>` : ''}</svg>`;
}
const hillLine = v => v ? area(v, 'var(--fat)', { cls: ' hill' }) : '<p class="empty">Sin datos de altura.</p>';

function feedCard(r) {
  const w = who(r.who), c = r.notes.length + (S.db.notes[r.id]?.length || 0), b = isBest(r);
  return `<article class="card post" data-k="${r.id}"><div class="by">${ava(w)}<span><b>${esc(w.name)}</b><small>${when(r.start)}${r.with?.length ? ` · con ${names(r.with)}` : ''}</small></span>${b ? `<span class="medal">${icon('trophy')}${b[1]}</span>` : ''}</div>
  <button class="hit" data-a="act" data-v="${r.id}"><h2>${esc(r.title)}</h2>${tri([[km(r.dist), 'km', 'Distancia'], [pace(paceOf(r)), '/km', 'Ritmo'], [clock(r.time), '', 'Tiempo']])}${MAP.svg(trackFor(r), { ratio: 1.75 })}</button>
  <div class="acts2"><button data-a="act" data-v="${r.id}">${icon('chart')}<span>Ver detalle</span></button><button data-a="talk" data-v="${r.id}">${icon('chat')}<span>${c ? `${c} ${c === 1 ? 'nota' : 'notas'}` : 'Agregar nota'}</span></button></div></article>`;
}
function plan() { // tres sesiones a la medida de la meta semanal
  const g = P().goal, p = myPace(), d = mine().filter(r => inWeek(r, monday(key()))).length;
  return [{ t: 'Rodaje suave', s: `${nf(g * .28, 1)} km a ${pace(p * 1.06)} /km`, i: 'route', a: { mode: 'dist', km: Math.max(2, Math.round(g * .28)) } }, { t: 'Intervalos', s: '6 × 2 min rápido, 1 min suave', i: 'timer', a: { mode: 'int', reps: 6, on: 2, off: 1 } }, { t: 'Tirada larga', s: `${nf(g * .45, 1)} km sin mirar el reloj`, i: 'hill', a: { mode: 'dist', km: Math.max(3, Math.round(g * .45)) } }].map((x, n) => ({ ...x, done: d > n }));
}

/* ───────── Amigos ───────── */
const SOC = () => S.db.soc || null;
const pals = () => (SOC()?.friends || []).filter(f => f.ok);
const pairOf = (a, b) => a < b ? `${a}_${b}` : `${b}_${a}`;
const names = l => l.map(id => esc(who(id).name)).join(', ').replace(/, ([^,]*)$/, ' y $1');
// El recorrido que ven los demás no muestra los primeros ni los últimos 200 m
const publicTrack = T => T.length > 16 ? T.slice(5, -5) : [];
const pack = T => JSON.stringify(T.map(p => [p[0], p[1], p[2], p[3] ?? null])), unpack = t => { try { const v = JSON.parse(t); return Array.isArray(v) && v.length > 1 && v.every(p => p.slice(0, 3).every(Number.isFinite)) ? v.slice(0, 5000) : null; } catch { return null; } };
const postId = r => `${9999999999999 - r.start}_${r.id}`;
// Cola de envíos: si no hay internet, salen después
const send = (path, obj) => { (S.db.out ||= []).push([path, obj]); save(); flush(); };
let flushing = false;
async function flush() {
  if (flushing || !CLOUD.on() || !SOC()) return; flushing = true;
  while (S.db.out?.length) { const [p, o] = S.db.out[0]; try { o ? await CLOUD.set(p, o) : await CLOUD.del(p); } catch (e) { if (!(e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429)) break; } S.db.out.shift(); save(); }
  flushing = false;
}
let lastMe = '';
function pushMe() {
  if (!SOC() || !P()) return; const w = monday(key()), T = tot(mine().filter(r => inWeek(r, w))), me = { name: P().name, color: P().color, wk: { key: w, dist: Math.round(T.dist), time: Math.round(T.time), gain: Math.round(T.gain), n: T.n } }, j = JSON.stringify(me);
  if (j !== lastMe) { lastMe = j; CLOUD.set('users/' + SOC().uid, me).catch(() => { lastMe = ''; }); }
}
async function joinCloud() { // crea la cuenta anónima y un código propio
  await CLOUD.token(); const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', code = Array.from(crypto.getRandomValues(new Uint8Array(8)), x => A[x % 31]).join('');
  await CLOUD.set('codes/' + code, { uid: CLOUD.uid, name: P().name, color: P().color }); S.db.soc = { uid: CLOUD.uid, code, friends: [], inbox: [], posts: [], live: [], share: true }; save(); pushMe();
}
let syncing = false;
async function sync() {
  const s = SOC(); if (!s || !CLOUD.on() || syncing) return; syncing = true;
  try {
    await CLOUD.token(); await flush(); pushMe();
    const F = await CLOUD.mine('friends', 100), known = Object.fromEntries(s.friends.map(f => [f.uid, f]));
    const fr = await Promise.all(F.map(async d => { const uid = d.m.find(x => x !== s.uid), mineReq = d.from === s.uid, base = { uid, ok: d.ok, mine: mineReq, name: String((mineReq ? d.toName : d.fromName) || 'Amigo').slice(0, 24), color: mineReq ? d.toColor : d.fromColor }; if (!d.ok) return base; const u = await CLOUD.get('users/' + uid).catch(() => null); return { ...base, ...(known[uid] || {}), ok: true, ...(u ? { name: String(u.name).slice(0, 24), color: u.color, wk: u.wk } : {}) }; }));
    const ok = new Set(fr.filter(f => f.ok).map(f => f.uid)), [posts, inbox, lv] = await Promise.all([CLOUD.mine('posts'), CLOUD.list(`inbox/${s.uid}/in`), CLOUD.mine('live', 20)]);
    s.friends = fr; s.inbox = inbox.filter(x => ok.has(x.from) && unpack(x.track)); s.live = lv.filter(x => ok.has(x.id));
    s.posts = posts.filter(x => ok.has(x.who) && unpack(x.track)).map(x => ({ id: x.id, who: x.who, title: String(x.title).slice(0, 48), start: +x.start, dist: +x.dist, time: +x.time, gain: +x.gain || 0, kcal: 0, track: unpack(x.track), with: (x.with || []).filter(u => u !== x.who), route: '', effort: 1, kudos: [], notes: [], far: true }));
    save(); if (!S.live) render();
  } catch { } syncing = false;
}
const liveNow = () => (SOC()?.live || []).filter(x => Date.now() - x.t < 120000 && Array.isArray(x.p));
function share(r) { const s = SOC(); if (!s) return; if (r.pub && s.share && pals().length) send('posts/' + postId(r), { who: s.uid, m: pals().map(f => f.uid), title: r.title, start: r.start, dist: Math.round(r.dist), time: Math.round(r.time), gain: r.gain, with: r.with || [], track: pack(publicTrack(r.track)) }); pushMe(); }
const tag = (r, uid) => send(`inbox/${uid}/in/${r.id}`, { from: SOC().uid, title: r.title, start: r.start, dist: Math.round(r.dist), time: Math.round(r.time), with: [SOC().uid, ...(r.with || []).filter(x => x !== uid)], track: pack(r.track) });
// ¿Ya grabé yo esta misma carrera? Se compara el horario
const same = x => S.db.runs.find(r => !S.db.gone?.includes(r.id) && Math.min(r.start + r.time * 1000, x.start + x.time * 1000) - Math.max(r.start, x.start) > Math.min(r.time, x.time) * 500);
const mateSeg = (m, l) => `<div class="picks">${l.map(f => `<button class="chip who${m.includes(f.uid) ? ' on' : ''}" aria-pressed="${m.includes(f.uid)}" data-a="mate" data-v="${f.uid}">${ava(f, ' xs')}${esc(f.name)}</button>`).join('')}</div>`;
const far = m => m < 1000 ? `${Math.round(m / 10) * 10} m` : `${km(m, 1)} km`;

/* Correr juntos: cada celular publica su posición solo para los elegidos */
let mateBusy = false, mateAt = 0;
async function mateLoop() {
  const L = S.live, s = SOC(); if (!L || !s || !L.mates?.length || mateBusy || Date.now() - mateAt < 6000 || L.state === 'count') return; mateBusy = true; mateAt = Date.now();
  const got = await Promise.allSettled([CLOUD.set('live/' + s.uid, { m: L.mates, p: [+L.pos[0].toFixed(5), +L.pos[1].toFixed(5)], dist: Math.round(L.dist), time: Math.round(L.time), v: Math.round(L.v * 10) / 10, start: L.start, t: Date.now(), on: L.state !== 'pause' }), CLOUD.mine('live', 20)]);
  if (S.live === L && got[1].value) { L.seen = got[1].value.filter(x => L.mates.includes(x.id) && Array.isArray(x.p) && Date.now() - x.t < 120000).map(x => ({ id: x.id, p: x.p, dist: x.dist })); live.gl?.mates(L.seen.map(x => ({ ...x, ...who(x.id) }))); }
  mateBusy = false; if (S.live !== L) stopSharing();
}
const stopSharing = () => { if (SOC()) CLOUD.del('live/' + SOC().uid).catch(() => { }); };
setInterval(() => { if (document.hidden || S.live || !SOC()) return; const w = top()?.t === 'watch'; if (S.tab === 'grupo' || w || Date.now() - (sync.t || 0) > 60000) { if (Date.now() - (sync.t || 0) > (w ? 6000 : 15000)) { sync.t = Date.now(); sync(); } } }, 2000);

/* ───────── Seguridad de las rutas ───────── */
const chip = r => { const s = r.safe; if (!s) return `<span class="safe wait"><i></i>${r.safeErr ? 'Seguridad sin revisar' : 'Revisando seguridad'}</span>`; const [c, t] = SAFE.level(r), n = s.xs.filter(x => x.st === 'sin').length; return `<span class="safe ${c}"><i></i>${t} · ${s.por ? `${nf(s.por)} m por avenida` : s.jun ? `${nf(s.jun)} m junto a avenida` : n ? `${n} ${n === 1 ? 'cruce' : 'cruces'} sin paso marcado` : 'sin avenidas'}</span>`; };
const CROSS = { semaforo: ['good', 'Con semáforo'], cebra: ['mid', 'Paso peatonal sin semáforo'], sin: ['low', 'Sin paso peatonal marcado'], puente: ['good', 'Por puente o túnel'] };
const ten = r => { if (!r.S10) Object.defineProperty(r, 'S10', { value: GEO.sample(r.pts, 10) }); return r.S10; };
const danger = r => (r.safe?.av || []).map(a => ten(r).slice(a.at / 10, (a.at + a.m) / 10 + 1)).filter(p => p.length > 1);
const xdots = r => (r.safe?.xs || []).filter(x => x.st !== 'puente').map(x => [x.p, 'pin', .012, { semaforo: '#f0a500', cebra: '#f0a500', sin: '#e0333c' }[x.st]]);
const checking = new Set();
async function inspect(r) { // completa el análisis detallado, una ruta a la vez
  if (r.safe || checking.has(r.id)) return; checking.add(r.id); if (top()?.t === 'route') render();
  try { r.safe = await SAFE.check(r.pts); save(); } catch { r.safeErr = true; } checking.delete(r.id); if (!S.live) render();
}
async function inspectAll(l) { for (const r of l) { if (S.live) return; await inspect(r); } }
function safetyCard(r) {
  const s = r.safe, mix = r.mix, tot = mix ? mix.reduce((a, b) => a + b, 0) || 1 : 1, [c, t] = SAFE.level(r), names = ['Senderos y aceras', 'Calles tranquilas', 'Calles con tráfico', 'Avenidas', 'Vías rápidas'], cols = ['#18a874', '#7bc67e', '#f0a500', '#e0333c', '#7d1128'];
  const bar = mix ? `<div class="mixbar">${mix.map((m, i) => m / tot > .004 ? `<i style="width:${m / tot * 100}%;background:${cols[i]}"></i>` : '').join('')}</div><div class="mixleg">${mix.map((m, i) => m / tot > .004 ? `<small><i style="background:${cols[i]}"></i>${names[i]} ${Math.max(1, Math.round(m / tot * 100))} %</small>` : '').join('')}</div>` : '';
  if (!s) return `<section class="card col"><div class="hd" style="margin:0"><h3>Seguridad</h3></div>${bar}<p class="s" role="status">${checking.has(r.id) ? 'Revisando avenidas, cruces e iluminación…' : 'No se pudo revisar el detalle. Necesita internet.'}</p>${checking.has(r.id) ? '' : `<button class="btn w" data-a="inspect" data-v="${r.id}">Revisar ahora</button>`}</section>`;
  const by = {}; for (const a of s.av) { const k = a.n + a.por; (by[k] ||= { ...a, m: 0 }).m += a.m; by[k].nowalk ||= a.nowalk; } const av = Object.values(by).sort((a, b) => b.por - a.por || b.m - a.m), h = new Date().getHours(), dark = h >= 18 || h < 6;
  return `<section class="card col"><div class="hd" style="margin:0"><h3>Seguridad</h3><span class="safe ${c}"><i></i>${t}</span></div>${bar}
    <div class="rows">${av.length ? av.map(a => `<div><span class="tile" style="--c:${a.por ? '#e0333c' : '#f0a500'}">${icon('alert')}</span><span class="g"><span>${a.por ? 'Vas por' : 'Vas junto a'} ${esc(a.n)}</span><small>${nf(a.m)} m${a.fast ? ' · vía rápida' : ''}${a.por ? a.nowalk ? ' · sin acera registrada' : ' · con acera' : ' · por acera o sendero'}</small></span></div>`).join('') : `<div><span class="tile" style="--c:#18a874">${icon('shield')}</span><span class="g"><span>No pasa por avenidas</span><small>Ni por autopistas</small></span></div>`}
    ${s.xs.map(x => `<div><span class="tile" style="--c:${{ good: '#18a874', mid: '#f0a500', low: '#e0333c' }[CROSS[x.st][0]]}">${icon('cross')}</span><span class="g"><span>Cruzas ${esc(x.n)}</span><small>${CROSS[x.st][1]} · en el km ${km(x.at, 1)}</small></span></div>`).join('')}
    <div><span class="tile" style="--c:#7a7aff">${icon('light')}</span><span class="g"><span>${s.lit.yes >= 70 ? 'Bien iluminada' : s.lit.yes + s.lit.no < 25 ? 'Iluminación sin datos' : `Iluminada en un ${s.lit.yes} %`}</span><small>${dark && s.lit.yes < 70 ? 'Ya es de noche: ve acompañado y con luz' : s.lit.no >= 10 ? `Un ${s.lit.no} % figura sin luz` : 'Según el mapa'}</small></span></div></div>
    <p class="s">Sale de OpenStreetMap, que puede estar incompleto o desactualizado. No incluye delincuencia ni obras. Si un cruce no te convence, no lo hagas.</p></section>`;
}
const talk = (keys, text) => { if (S.db.set.voice) VOICE.say(keys, text); };

/* ───────── Secciones ───────── */
const VIEWS = {
  inicio() {
    const m = monday(key()), l = mine().filter(r => inWeek(r, m)), T = tot(l), g = P().goal, h = new Date().getHours(), pl = plan(), next = pl.find(x => !x.done), feed = all(), n = S.more || 6, sug = near()[0], sw = streakWeeks();
    return header(`${h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'}, ${P().name.split(' ')[0]}`, cap(new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }))) + `<div class="grid"><div class="col">
    <section class="card"><div class="hero"><div class="dial"><svg class="rings" viewBox="0 0 200 200" role="img" aria-label="${km(T.dist, 1)} de ${g} kilómetros esta semana">${ring(88, T.dist / 1000 / g, 'var(--kcal)')}</svg><div><b class="num">${km(T.dist, 1)}</b><small>de ${g} km<br>esta semana</small></div></div>
      <div class="legend"><div style="--c:var(--water)"><small>Tiempo</small><b class="num">${clock(T.time)}</b></div><div style="--c:var(--prot)"><small>Ritmo medio</small><b class="num">${pace(T.dist ? T.time / (T.dist / 1000) : 0)}<i> /km</i></b></div><div style="--c:var(--fat)"><small>Subida</small><b class="num">${nf(T.gain)}<i> m</i></b></div></div></div>
      <div class="wk">${[0, 1, 2, 3, 4, 5, 6].map(i => { const k = shift(m, i), d = sum(l.filter(r => key(new Date(r.start)) === k), r => r.dist); return `<div class="${d ? 'on' : ''}${k === key() ? ' now' : ''}"><i>${d ? km(d, 1) : ''}</i>${'LMXJVSD'[i]}</div>`; }).join('')}</div></section>
    ${sug ? `<button class="route0" data-a="route" data-v="${sug.id}">${MAP.svg(sug.T, { frame: lift(MAP.frame(sug.T, 1.9, .3)) })}<span class="glass"><b>${esc(sug.name)}</b><small>${km(sug.dist, 1)} km · ${clock(sug.dist / 1000 * myPace())} a tu ritmo</small></span></button>` : `<button class="act wide" data-a="tab" data-v="rutas">${icon('route')}<span>Busca rutas cerca de ti<br><small>Vueltas por calles y senderos reales</small></span></button>`}
    <section class="card"><div class="hd"><h2>Plan de la semana</h2><small>${pl.filter(x => x.done).length} de 3</small></div><div class="rows">${pl.map((x, i) => `<button data-k="p${i}" data-a="plan" data-v="${i}"><span class="tile" style="--c:${x.done ? '#18a874' : 'var(--kcal)'}">${icon(x.done ? 'check' : x.i)}</span><span class="g"><span>${x.t}</span><small>${x.s}</small></span>${x === next ? '<span class="tag">Sigue</span>' : ''}${icon('right')}</button>`).join('')}</div>
      <div class="rows"><div style="border-top:.5px solid var(--line)"><span class="tile" style="--c:var(--prot)">${icon('flame')}</span><span class="g"><span>${sw ? `${sw} ${sw === 1 ? 'semana seguida' : 'semanas seguidas'}` : 'Empieza tu racha'}</span><small>Corre al menos una vez por semana</small></span></div></div></section></div>
    <div class="col"><div class="bar2"><h2>Actividad</h2></div>${feed.slice(0, n).map(feedCard).join('') || `<section class="card center"><span class="tile">${icon('run')}</span><h2>Tu primera carrera va aquí</h2><p class="s">Toca el botón naranja y sal a correr.</p></section>`}${feed.length > n ? '<button class="btn w" style="background:var(--card)" data-a="more">Ver más carreras</button>' : ''}</div></div>`;
  },
  rutas() {
    const l = near(), sel = l.find(r => r.id === S.sel) || l[0], pos = S.db.pos, busy = S.near === 'load';
    const f = sel ? MAP.frame(sel.T, 1.15, .27) : pos ? MAP.frame([pos], 1.15, .4, 900) : null; if (sel) f.cy += f.h * .1;
    const row = r => `<button data-k="${r.id}" data-a="pickRoute" data-v="${r.id}" class="${r === sel ? 'sel' : ''}" aria-pressed="${r === sel}"><span class="mini">${MAP.svg(r.T, { ratio: 1, pins: false, px: 180 })}</span><span class="g"><span>${esc(r.name)}</span><small>${km(r.dist, 1)} km · ${hilly(r)}</small>${chip(r)}</span><span class="v num">${clock(r.dist / 1000 * myPace())}</span></button>`;
    const by = (a, b) => (b.safe?.score ?? 100 - ROUTER.bad(b) * 160) - (a.safe?.score ?? 100 - ROUTER.bad(a) * 160), G = [['Guardadas', l.filter(r => S.db.fav.includes(r.id))], ['Parques y rutas publicadas', l.filter(r => (r.park || r.signed) && !S.db.fav.includes(r.id)).sort(by)], ['Propuestas para ti', l.filter(r => !r.park && !r.signed && !S.db.fav.includes(r.id)).sort(by)]].filter(g => g[1].length);
    return header('Rutas', 'Salen y vuelven a donde estás') + `<div class="grid"><div class="col"><section class="bigmap">${f ? MAP.svg(sel ? sel.T : [pos], { frame: f, draw: 1, ghosts: l.filter(r => r !== sel).slice(0, 6).map(r => r.T), danger: sel ? danger(sel) : [], dots: [...(sel ? xdots(sel) : []), ...MAP.here(sel ? sel.pts[0] : pos)], pins: false }) : `<div class="nomap">${icon('compass')}<b>Encuentra dónde correr</b><small>Elige cuántos kilómetros quieres y toca Buscar rutas. Te pediremos la ubicación.</small></div>`}
      ${sel ? `<button class="glass over" data-a="route" data-v="${sel.id}"><span class="g"><b>${esc(sel.name)}</b><small>${km(sel.dist, 1)} km · ${nf(sel.gain)} m de subida</small></span>${icon('right')}</button>` : ''}</section>${f ? '<small class="osm">Mapa: OpenFreeMap © OpenMapTiles, datos de © OpenStreetMap</small>' : ''}</div>
    <div class="col"><div class="scroll chips">${[2, 3, 5, 8, 10, 15, 21].map(k => `<button class="chip${S.len === k ? ' on' : ''}" aria-pressed="${S.len === k}" data-a="len" data-v="${k}">${k} km</button>`).join('')}</div>
    <div class="btns"><button class="btn p" data-a="gen" ${busy ? 'disabled' : ''}>${icon('spark')}${busy ? 'Buscando' : 'Buscar rutas'}</button><button class="btn" style="background:var(--card)" data-a="maker">${icon('pen')}Dibujar</button></div>${busy ? `<p class="s" role="status">${esc(S.nearMsg)}</p>` : ''}
    ${G.map(([n, x]) => `<section class="card" data-k="g${n}"><div class="hd"><h2>${n}</h2><small>${x.length}</small></div><div class="rows">${x.map(row).join('')}</div></section>`).join('')}
    <p class="s" style="padding:0 6px">Primero van las que menos pisan avenidas. Para buscarlas se envía el punto de partida a BRouter y a Overpass, dos servicios públicos.</p></div></div>`;
  },
  progreso() {
    const pr = S.period, now = new Date(), l = mine(); let bars, cur, prev, name, was;
    if (pr === 'semana') { const m = monday(key()); bars = [0, 1, 2, 3, 4, 5, 6].map(i => { const k = shift(m, i); return ['LMXJVSD'[i], l.filter(r => key(new Date(r.start)) === k)]; }); cur = l.filter(r => inWeek(r, m)); prev = l.filter(r => inWeek(r, shift(m, -7))); name = 'Esta semana'; was = 'la semana pasada'; }
    else if (pr === 'mes') { const m = monday(key()); bars = Array.from({ length: 8 }, (_, i) => { const k = shift(m, (i - 7) * 7), d = toDate(k); return [`${d.getDate()}/${d.getMonth() + 1}`, l.filter(r => inWeek(r, k))]; }); const mo = (r, o) => { const d = new Date(r.start), x = new Date(now.getFullYear(), now.getMonth() - o, 1); return d.getMonth() === x.getMonth() && d.getFullYear() === x.getFullYear(); }; cur = l.filter(r => mo(r, 0)); prev = l.filter(r => mo(r, 1)); name = cap(now.toLocaleDateString('es', { month: 'long' })); was = 'el mes pasado'; }
    else { bars = Array.from({ length: 12 }, (_, i) => ['EFMAMJJASOND'[i], l.filter(r => { const d = new Date(r.start); return d.getFullYear() === now.getFullYear() && d.getMonth() === i; })]); const y = o => l.filter(r => new Date(r.start).getFullYear() === now.getFullYear() - o); cur = y(0); prev = y(1); name = String(now.getFullYear()); was = 'el año pasado'; }
    const T = tot(cur), Q = tot(prev), mx = Math.max(1, ...bars.map(b => tot(b[1]).dist)), df = T.dist - Q.dist, b5 = record(5000), sh = S.db.shoes;
    const mo = new Date(now.getFullYear(), now.getMonth() + (S.mon || 0), 1), off = (mo.getDay() + 6) % 7, days = new Date(mo.getFullYear(), mo.getMonth() + 1, 0).getDate(), by = {}; l.forEach(r => { const k = key(new Date(r.start)); by[k] = (by[k] || 0) + r.dist; });
    return header('Progreso', `${nf(l.length)} carreras en total`) + `<div class="grid"><div class="col">${seg('period', pr, [['semana', 'Semana'], ['mes', 'Mes'], ['ano', 'Año']], 'view')}
    <section class="card"><small>${name}</small><div class="num big" style="margin:4px 0 6px">${km(T.dist, 1)}<span class="u"> km</span></div><small>${Q.n ? `${df >= 0 ? '+' : '−'}${km(Math.abs(df), 1)} km frente a ${was} completo`.replace('semana pasada completo', 'semana pasada completa').replace('a el ', 'al ') : `Sin datos de ${was}`}</small>
      <div class="cols kmb">${bars.map(([n, x]) => { const d = tot(x).dist; return `<div class="${d ? 'ok' : ''}"><span class="num">${d ? km(d, d >= 1e4 ? 0 : 1) : ''}</span><i style="height:${d / mx * 74}%"></i>${n}</div>`; }).join('')}</div>${tri([[nf(T.n), '', 'Carreras'], [clock(T.time), '', 'Tiempo'], [pace(T.dist ? T.time / (T.dist / 1000) : 0), '/km', 'Ritmo']])}${tri([[nf(T.gain), 'm', 'Subida'], [nf(T.kcal), '', 'Calorías'], [T.n ? km(T.dist / T.n, 1) : '0', 'km', 'Promedio']])}</section>
    <section class="card"><div class="hd"><button class="round" data-a="mon" data-v="-1" aria-label="Mes anterior">${icon('left')}</button><h3>${cap(mo.toLocaleDateString('es', { month: 'long', year: 'numeric' }))}</h3><button class="round" data-a="mon" data-v="1" aria-label="Mes siguiente" ${S.mon ? '' : 'disabled'}>${icon('right')}</button></div><div class="cal">${[...'LMXJVSD'].map(x => `<small>${x}</small>`).join('')}${'<span></span>'.repeat(off)}${Array.from({ length: days }, (_, i) => { const k = key(new Date(mo.getFullYear(), mo.getMonth(), i + 1)), d = by[k]; return `<button ${d ? `data-a="dayRun" data-v="${k}" aria-label="${dayName(k)}, ${km(d, 1)} km"` : 'disabled'} class="${d ? 'on' : ''}${k === key() ? ' now' : ''}" style="--o:${d ? clamp(d / 9000, .35, 1) : 0}">${i + 1}</button>`; }).join('')}</div></section></div>
    <div class="col"><section class="card"><div class="hd"><h2>Últimas carreras</h2>${l.length ? `<small>${l.length} en total</small>` : ''}</div>${l.length ? `<div class="rows">${l.slice(0, S.runsN || 5).map(r => `<button data-k="u${r.id}" data-a="act" data-v="${r.id}"><span class="mini">${MAP.svg(r.track, { ratio: 1, pins: false, px: 180 })}</span><span class="g"><span>${esc(r.title)}</span><small>${dayName(key(new Date(r.start)))}<br>${clock(r.time)} · ${pace(paceOf(r))} /km</small></span><span class="v num">${km(r.dist)} <small>km</small></span></button>`).join('')}</div>${l.length > (S.runsN || 5) ? '<button class="link" data-a="moreRuns">Ver más carreras</button>' : ''}` : '<p class="empty">Cuando corras, aquí verás cada carrera con su mapa, su tiempo y su ritmo.</p>'}</section>
    <section class="card"><div class="hd"><h2>Tus récords</h2></div><div class="rows">${DISTS.map(([m, n]) => { const b = record(m); return `<button data-k="${m}" ${b.r ? `data-a="act" data-v="${b.r.id}"` : 'disabled'}><span class="tile" style="--c:var(--gold)">${icon('trophy')}</span><span class="g"><span>${n}</span><small>${b.r ? `${dayName(key(new Date(b.r.start)))} · ${pace(b.t / (m / 1000))} /km` : 'Aún no corres esta distancia'}</small></span><span class="v num">${b.r ? clock(b.t) : '–'}</span></button>`; }).join('')}</div></section>
    <section class="card"><div class="hd"><h2>Lo que podrías hacer</h2></div>${b5.r ? `<div class="stat">${[[10000, '10 km'], [21097, 'Media'], [42195, 'Maratón']].map(([m, n]) => `<div><b class="num" style="font-size:21px">${clock(b5.t * (m / 5000) ** 1.06)}</b><small>${n}</small></div>`).join('')}</div><p class="s" style="margin-top:12px">Estimación a partir de tu mejor 5 km. Supone que entrenas para esa distancia.</p>` : '<p class="empty">Corre 5 km para ver tus tiempos estimados.</p>'}</section>
    <section class="card"><div class="hd"><h2>Tenis</h2><button data-a="shoe">Agregar</button></div><div class="rows">${sh.map(s => { const d = s.base * 1000 + sum(l.filter(r => (r.shoe || 's1') === s.id), r => r.dist), k = d / 1000 / s.max; return `<button data-k="${s.id}" data-a="shoe" data-v="${s.id}"><span class="tile" style="--c:#2f8fff">${icon('shoe')}</span><span class="g"><span>${esc(s.name)}</span><span class="bar" style="--c:${k > .9 ? '#e0333c' : '#2f8fff'};display:block"><i style="width:${clamp(k * 100, 1, 100)}%"></i></span><small>${km(d, 0)} de ${nf(s.max)} km${k > .9 ? ' · toca cambiarlos' : ''}</small></span>${icon('right')}</button>`; }).join('')}</div></section></div></div>`;
  },
  grupo() {
    const s = SOC(), m = monday(key()), mo = new Date(); mo.setDate(1); mo.setHours(0, 0, 0, 0); const T = tot(mine().filter(r => r.start >= mo)), W = tot(mine().filter(r => inWeek(r, m)));
    const B = { km: ['dist', v => `${km(v, 1)} km`], time: ['time', clock], gain: ['gain', v => `${nf(v)} m`] }[S.board], ps = pals(), t = [{ id: 'me', v: W[B[0]] }, ...ps.map(f => ({ id: f.uid, v: f.wk?.key === m ? +f.wk[B[0]] || 0 : 0 }))].sort((a, b) => b.v - a.v), mx = Math.max(1, t[0].v), reqs = (s?.friends || []).filter(f => !f.ok && !f.mine), sent = (s?.friends || []).filter(f => !f.ok && f.mine);
    const retos = `<section class="card"><div class="hd"><h2>Retos del mes</h2></div><div class="rows">${CHALLENGES.map(c => { const v = c.of === 'km' ? T.dist / 1000 : T[c.of], on = S.db.joined.includes(c.id); return `<div data-k="${c.id}"><span class="tile" style="--c:${c.c}">${icon(c.icon)}</span><span class="g"><span>${c.name}</span>${on ? `<span class="bar" style="--c:${c.c};display:block"><i style="width:${clamp(v / c.goal * 100, 0, 100)}%"></i></span><small>${v >= c.goal ? 'Reto cumplido' : `${nf(v, 1)} de ${c.goal} ${c.unit}`}</small>` : `<small>Empieza a contar desde el día 1</small>`}</span><button class="btn sm${on ? '' : ' p'}" data-a="join" data-v="${c.id}">${on ? 'Salir' : 'Unirme'}</button></div>`; }).join('')}</div></section>`;
    if (!s) return header('Grupo', 'Retos y amigos') + `<div class="grid"><div class="col"><section class="card center" style="padding:28px 22px"><span class="tile" style="--c:var(--prot)">${icon('people')}</span><h2>Corre con tus amigos</h2><p class="s">Compitan en la semana, véanse en el mapa y etiquétense para que los kilómetros cuenten para todos.</p>${CLOUD.on() ? `<button class="btn p w" data-a="joinCloud" ${S.joining ? 'disabled' : ''}>${S.joining ? 'Activando' : 'Activar mi grupo'}</button><p class="s">Tus amigos aceptados verán tu nombre, tus totales y las carreras que compartas, sin los primeros ni los últimos 200 m. Tu ubicación en vivo solo la ven las personas que elijas en cada carrera.</p>` : '<p class="s">Falta conectar el servicio de amigos en esta versión.</p>'}</section></div><div class="col">${retos}</div></div>`;
    return header('Grupo', 'La semana cierra el domingo') + `<div class="grid"><div class="col">${liveNow().map(x => `<button class="live" data-k="l${x.id}" data-a="watch" data-v="${x.id}"><i class="dot"></i><span class="g"><b>${esc(who(x.id).name)} está corriendo</b><small>${km(x.dist, 1)} km · te invitó a verse en el mapa</small></span>${icon('right')}</button>`).join('')}
    ${s.inbox.map(x => { const d = same(x); return `<section class="card col" data-k="i${x.id}"><div class="by">${ava(who(x.from))}<span><b>${esc(who(x.from).name)} te etiquetó</b><small>${when(x.start)}</small></span></div>${tri([[km(x.dist), 'km', 'Distancia'], [clock(x.time), '', 'Tiempo'], [pace(x.time / (x.dist / 1000)), '/km', 'Ritmo']])}${d ? `<p class="s">Ya grabaste esta carrera en tu celular, así que no se suma dos veces.</p><button class="btn w" data-a="inboxLink" data-v="${x.id}">Marcar que corrimos juntos</button>` : `<div class="btns"><button class="btn" data-a="inboxNo" data-v="${x.id}">No fui yo</button><button class="btn p" data-a="inboxYes" data-v="${x.id}">Sumar a mis km</button></div>`}</section>`; }).join('')}
    ${reqs.length ? `<section class="card"><h2>Quieren ser tus amigos</h2><div class="rows">${reqs.map(f => `<div data-k="${f.uid}">${ava(f)}<span class="g">${esc(f.name)}</span><button class="round" data-a="palNo" data-v="${f.uid}" aria-label="Rechazar a ${esc(f.name)}">${icon('close')}</button><button class="btn p sm" data-a="palYes" data-v="${f.uid}">Aceptar</button></div>`).join('')}</div></section>` : ''}
    <section class="card"><div class="hd"><h2>Tabla de la semana</h2></div>${seg('board', S.board, [['km', 'Distancia'], ['time', 'Tiempo'], ['gain', 'Subida']], 'view')}<div class="rows" style="margin-top:8px">${t.map((x, i) => `<button data-k="${x.id}" ${x.id === 'me' ? 'data-a="open" data-v="profile"' : `data-a="pal" data-v="${x.id}"`}><b class="num" style="width:18px">${i + 1}</b>${ava(who(x.id))}<span class="g"><span>${esc(who(x.id).name)}${x.id === 'me' ? ' (tú)' : ''}</span><span class="bar" style="--c:${i ? '#ff9a70' : 'var(--kcal)'};display:block"><i style="width:${x.v / mx * 100}%"></i></span></span><span class="v num">${B[1](x.v)}</span></button>`).join('')}</div>${ps.length ? '' : '<p class="empty">Agrega a tu primer amigo para competir.</p>'}</section></div>
    <div class="col"><section class="card col"><h2>Agregar amigos</h2><div class="code"><span><small>Tu código</small><b class="num">${s.code.slice(0, 4)} ${s.code.slice(4)}</b></span><button class="btn p sm" data-a="codeShare">${icon('copy')}Compartir</button></div><div class="say"><input class="in" id="pal" data-keepv maxlength="12" autocomplete="off" autocapitalize="characters" placeholder="Código de tu amigo" aria-label="Código de tu amigo"><button class="btn p" data-a="palAdd">Agregar</button></div>${sent.length ? `<small>Esperando respuesta de ${sent.map(f => esc(f.name)).join(', ')}</small>` : ''}<div class="rows"><div><span class="g"><span>Compartir mis carreras</span><small>Solo con tus amigos aceptados</small></span><button class="sw${s.share ? ' on' : ''}" role="switch" aria-checked="${!!s.share}" aria-label="Compartir mis carreras" data-a="socShare"></button></div></div></section>${retos}</div></div>`;
  }
};

/* ───────── Bienvenida ───────── */
const ADDHOME = !PHONE.native && /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone;
function onboarding() {
  const o = S.ob ||= { step: 0, name: '', weight: 70, goal: 15 };
  const st = [`<div class="center"><svg width="112" height="112" viewBox="0 0 104 104" fill="none" stroke="var(--accent)" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="trace" pathLength="1" d="M24 82h34a15 15 0 0 0 0-30H46a15 15 0 0 1 0-30h34"/></svg><h1 style="font-size:46px">Gymbros Run</h1><p class="s" style="font-size:18px;max-width:320px">Traza tu ruta, corre y supera a tu gente.</p>${ADDHOME ? `<div class="card addh"><b>Primero agrégala a tu inicio</b><p class="s">En Safari toca <b>Compartir</b> y luego <b>Agregar a inicio</b>. Ábrela desde su ícono y empieza ahí, para que tus carreras no se pierdan.</p></div>` : ''}</div>`,
    `<h1>¿Cómo te llamas?</h1>${field('Así te verán tus amigos', 'name', o.name, 'maxlength="24" autocomplete="given-name" placeholder="Tu nombre"')}`,
    `<h1>Tu punto de partida</h1>${[['Peso', 'weight', 35, 180, 'kg', 'Solo se usa para estimar calorías'], ['Meta semanal', 'goal', 3, 80, 'km', o.goal < 10 ? 'Dos salidas cortas' : o.goal < 25 ? 'Unas tres salidas por semana' : 'Cuatro salidas o más']].map(([n, m, a, b, u, h]) => `<div class="card"><div class="hd" style="margin:0"><span>${n}</span><span><b class="num" style="font-size:28px">${o[m]}</b> <small>${u}</small></span></div>${slider(m, o[m], a, b, 1, n)}<small>${h}</small></div>`).join('')}`];
  return `<div class="ob">${o.step ? `<div style="display:flex;gap:14px;align-items:center"><button class="round" data-a="ob" data-v="-1" aria-label="Atrás">${icon('left')}</button><div class="prog" style="flex:1"><i style="width:${o.step * 50}%"></i></div></div>` : ''}<div class="mid" data-k="s${o.step}">${st[o.step]}</div><button class="btn p w" id="obNext" data-a="ob" data-v="1" ${o.step === 1 && !o.name.trim() ? 'disabled' : ''}>${['Empezar', 'Continuar', 'Entrar a Gymbros Run'][o.step]}</button></div>`;
}

/* ───────── Hojas ───────── */
const MODES = [['free', 'Libre'], ['dist', 'Distancia'], ['time', 'Tiempo'], ['int', 'Intervalos']];
const SHEETS = {
  pre: { full: 1, title: () => 'Preparar carrera', body: s => {
    const r = s.route && routeOf(s.route), pos = S.gps?.p || S.db.pos, far = r && S.gps && GEO.hyp(S.gps.p, r.pts[0]) > 300, st = S.gpsErr ? ['bad', S.gpsErr === 'denied' ? 'Sin permiso de ubicación' : 'Sin señal GPS'] : !S.gps ? ['wait', 'Buscando GPS'] : S.gps.acc <= 12 ? ['good', 'GPS listo'] : S.gps.acc <= 35 ? ['ok', `GPS ±${Math.round(S.gps.acc)} m`] : ['wait', `Afinando, ±${Math.round(S.gps.acc)} m`], ready = S.gps && S.gps.acc <= 35;
    const f = r ? MAP.frame(r.T, 1.9) : pos ? MAP.frame([pos.map(x => +x.toFixed(3))], 1.9, .1, 420) : null;
    return `<div class="premap">${f ? MAP.svg(r ? r.T : [pos], { frame: f, pins: !!r, dots: pos ? MAP.here(pos) : [] }) : `<div class="nomap">${icon('compass')}</div>`}<span class="glass gps ${st[0]}" role="status"><i></i>${st[1]}</span></div>
    ${S.gpsErr ? `<section class="card col"><b>${S.gpsErr === 'denied' ? 'Gymbros Run necesita tu ubicación' : 'No llega la señal'}</b><p class="s">${S.gpsErr === 'denied' ? 'Permite la ubicación precisa en los ajustes del celular para medir tus carreras.' : 'Sal a un lugar abierto y espera unos segundos.'}</p><button class="btn w" data-a="gpsFix">${S.gpsErr === 'denied' && PHONE.native ? 'Abrir ajustes' : 'Intentar de nuevo'}</button></section>` : ''}
    ${seg('mode', s.mode, MODES)}
    ${s.mode === 'dist' ? `<div class="card center"><b class="num big">${nf(s.km, 1)}</b><small>kilómetros · unos ${clock(s.km * myPace())}</small>${slider('km', s.km, 1, 30, .5, 'Kilómetros')}</div>` : s.mode === 'time' ? `<div class="card center"><b class="num big">${s.min}</b><small>minutos · unos ${nf(s.min * 60 / myPace(), 1)} km</small>${slider('min', s.min, 5, 180, 5, 'Minutos')}</div>` : s.mode === 'int' ? `<div class="card">${[['reps', 'Repeticiones', 2, 15, ''], ['on', 'Rápido', 1, 10, ' min'], ['off', 'Suave', 1, 5, ' min']].map(([m, n, a, b, u]) => `<div class="step"><span>${n}</span><button class="round" data-a="inc" data-m="${m}" data-v="-1" data-lo="${a}" data-hi="${b}" aria-label="Menos">${icon('minus')}</button><b class="num">${s[m]}${u}</b><button class="round" data-a="inc" data-m="${m}" data-v="1" data-lo="${a}" data-hi="${b}" aria-label="Más">${icon('plus')}</button></div>`).join('')}<small>En total, ${s.reps * (s.on + s.off)} minutos</small></div>` : ''}
    <section class="card"><div class="rows"><button data-a="open" data-v="choose"><span class="tile">${icon('route')}</span><span class="g"><span>${r ? esc(r.name) : 'Sin ruta'}</span><small>${r ? far ? `Empieza a ${km(GEO.hyp(S.gps.p, r.pts[0]), 1)} km de aquí` : `${km(r.dist, 1)} km · ${hilly(r)}` : 'Corre por donde quieras'}</small>${r ? chip(r) : ''}</span>${icon('right')}</button>
      <div><span class="tile" style="--c:#2f8fff">${icon('voice')}</span><span class="g"><span>Voz en cada kilómetro</span><small>Dice tu tiempo y tu ritmo</small></span>${sw('voice', S.db.set.voice, 'Voz en cada kilómetro')}</div>
      <div><span class="tile" style="--c:#10b3a3">${icon('pause')}</span><span class="g"><span>Pausa automática</span><small>Se detiene en los semáforos</small></span>${sw('auto', S.db.set.auto, 'Pausa automática')}</div></div></section>
    ${pals().length ? `<section class="card col"><h3>Correr con</h3>${mateSeg(s.mates, pals())}<small>${s.mates.length ? `Verás a ${names(s.mates)} en tu mapa y podrán ver tu ubicación hasta que termines.` : 'Elige con quién compartir tu ubicación en esta carrera.'}</small></section>` : ''}
    ${PHONE.native ? '' : '<p class="s">Deja la pantalla encendida y Gymbros Run abierta mientras corres. Si bloqueas el celular, deja de medir.</p>'}
    <div class="startbar"><button class="start" data-a="start" ${ready ? '' : 'disabled'}>${ready ? 'Iniciar' : 'Espera'}</button></div>`; }, bye: () => { if (!S.live) stopGps(); } },
  choose: { title: () => 'Elegir ruta', body: s => `<section class="card"><div class="rows"><button data-a="setRoute" data-v=""><span class="tile">${icon('compass')}</span><span class="g">Sin ruta</span></button>${routes().map(r => `<button data-k="${r.id}" data-a="setRoute" data-v="${r.id}"><span class="mini">${MAP.svg(r.T, { ratio: 1, pins: false, px: 180 })}</span><span class="g"><span>${esc(r.name)}</span><small>${km(r.dist, 1)} km · ${hilly(r)}</small></span></button>`).join('')}</div>${routes().length ? '' : '<p class="empty">Todavía no tienes rutas. Pide propuestas en la sección Rutas.</p>'}</section>` },
  route: { full: 1, title: s => routeOf(s.id)?.name || 'Ruta', body: s => {
    const r = routeOf(s.id); if (!r) return ''; const l = fullRuns(r.id), gs = [], fav = S.db.fav.includes(r.id);
    return `<div class="rmap">${MAP.svg(r.T, { ratio: 1.35, draw: 1, danger: danger(r), dots: xdots(r) })}</div><p class="s">${esc(r.about)}. Sale y vuelve al mismo punto.</p><div class="card">${tri([[km(r.dist, 1), 'km', 'Distancia'], [clock(r.dist / 1000 * myPace()), '', 'A tu ritmo'], [nf(r.gain), 'm', 'Subida']])}</div>
    ${safetyCard(r)}
    <section class="card"><div class="hd"><h3>Altura</h3><small>${hilly(r)}</small></div>${hillLine(elevOf(r))}<div class="ax"><small>0 km</small><small>${km(r.dist, 1)} km</small></div></section>
    ${gs.map(g => `<button class="card rowb" data-a="seg" data-v="${g.id}"><span class="tile" style="--c:var(--gold)">${icon('trophy')}</span><span class="g"><b>${g.name}</b><small>Tramo cronometrado de ${nf(g.b - g.a)} m</small></span>${icon('right')}</button>`).join('')}
    ${l.length ? `<section class="card"><h3>Tus tiempos aquí</h3><div class="rows">${l.slice(0, 3).map((x, i) => `<button data-a="act" data-v="${x.id}"><b class="num" style="width:18px">${i + 1}</b><span class="g"><span>${dayName(key(new Date(x.start)))}</span><small>${pace(paceOf(x))} /km</small></span><span class="v num">${clock(x.time)}</span></button>`).join('')}</div></section>` : ''}
    <div class="btns"><button class="btn" data-a="fav" data-v="${r.id}" aria-pressed="${fav}">${icon(fav ? 'check' : 'star')}${fav ? 'Guardada' : 'Guardar'}</button><button class="btn p" data-a="runRoute" data-v="${r.id}">${icon('run')}Correrla</button></div>${r.own ? `<button class="btn red w" data-a="delRoute" data-v="${r.id}">${icon('trash')}Eliminar ruta</button>` : ''}`; } },
  maker: { full: 1, title: () => 'Dibujar ruta', bye: s => { s.gl?.end(); s.gl = null; }, body: s => { const D = sum(s.legs, x => x.dist), n = s.legs.length; return `<div class="rmap tall"><div id="draw" data-keep></div><span class="glass over pass"><span class="g"><b class="num">${km(D)} km</b><small>${s.busy ? 'Ajustando a las calles' : !s.gl ? 'Abriendo el mapa' : n ? D < 300 ? 'Sigue: necesita al menos 300 m' : `${clock(D / 1000 * myPace())} a tu ritmo` : 'Dibuja con un dedo, mueve con dos'}</small></span></span></div>
    ${seg('fit', S.db.set.fit ? 1 : 0, [[0, 'Tal como la dibujo'], [1, 'Por las calles']], 'drawFit')}
    <div class="btns tri3"><button class="btn" data-a="drawUndo" ${n && !s.busy ? '' : 'disabled'}>${icon('undo')}Deshacer</button><button class="btn" data-a="drawLoop" ${n && !s.busy ? '' : 'disabled'}>${icon('route')}Cerrar</button><button class="btn" data-a="drawClear" ${n && !s.busy ? '' : 'disabled'}>${icon('trash')}Borrar</button></div>${field('Nombre', 'name', s.name || '', 'maxlength="36" placeholder="Ej. La de los domingos"')}<button class="btn p w" data-a="drawSave" ${D < 300 || s.busy ? 'disabled' : ''}>Guardar ruta</button><small class="osm">Mapa: OpenFreeMap © OpenMapTiles, datos de © OpenStreetMap</small>`; } },
  act: { full: 1, title: s => runOf(s.id)?.title || 'Carrera', body: s => {
    const r = runOf(s.id); if (!r) return ''; const T = trackFor(r), el = elevRun(r), v = paces(r), sp = splits(r), lo = Math.min(...sp.map(x => x.t / x.d)), hi = Math.max(...sp.map(x => x.t / x.d)), n = r.track.length - 1, i = clamp(Math.round((s.x ?? 0) / 100 * n), 0, n), p = r.track[i], f = MAP.frame(T, 1.35), w = who(r.who), rt = routeOf(r.route), b = isBest(r), own = r.who === 'me';
    const recs = own ? DISTS.filter(([m]) => record(m).r?.id === r.id) : [], notes = [...r.notes, ...(S.db.notes[r.id] || []).map(x => ['me', x])], gs = SEGMENTS.filter(g => g.route === r.route && n >= g.b / GEO.STEP), t0 = sum(r.track.slice(0, i + 1), q => q[2]);
    return `<div class="by">${ava(w)}<span><b>${esc(w.name)}</b><small>${when(r.start)}${rt ? ` · ${esc(rt.name)}` : ''}${r.with?.length ? ` · con ${names(r.with)}` : ''}${r.by ? ' · grabada en su celular' : ''}</small></span></div>
    <div class="rmap">${MAP.svg(T, { frame: f, paces: v, dots: s.x != null ? [[p, 'me', .02]] : [] })}</div><div class="ramp"><small>Más lento</small><i></i><small>Más rápido</small></div>
    <div class="card">${tri([[km(r.dist), 'km', 'Distancia'], [clock(r.time), '', 'Tiempo'], [pace(paceOf(r)), '/km', 'Ritmo']])}${tri([[nf(r.dist / r.time * 3.6, 1), 'km/h', 'Velocidad'], [nf(r.gain), 'm', 'Subida'], [nf(r.kcal), 'kcal', 'Calorías']])}</div>
    ${recs.length ? `<div class="card rowb gold"><span class="tile" style="--c:var(--gold)">${icon('trophy')}</span><span class="g"><b>${recs.length > 1 ? 'Récords' : 'Récord'} en ${recs.map(x => x[1]).join(', ').replace(/, ([^,]*)$/, ' y $1')}</b><small>Tus mejores tiempos hasta hoy</small></span></div>` : ''}
    <section class="card"><div class="hd"><h3>${el ? 'Ritmo y altura' : 'Ritmo'}</h3><small class="num">${s.x == null ? 'Desliza para explorar' : `km ${km(i * GEO.STEP)} · ${pace(v[i])} /km · ${clock(t0)}`}</small></div><div class="two-l">${el ? area(el, 'var(--fat)', { cls: ' hill' }) : ''}${area(v, 'var(--kcal)', { invert: 1, x: s.x == null ? null : i / n })}</div>${slider('x', s.x ?? 0, 0, 100, .5, 'Punto del recorrido')}</section>
    <section class="card"><h3 style="margin-bottom:8px">Kilómetro a kilómetro</h3><div class="spl">${sp.map((x, j) => { const q = x.t / x.d; return `<small class="num">${x.d < 1000 ? km(x.d, 1) : j + 1}</small><span class="bar" style="--c:${q === lo ? '#18a874' : 'var(--kcal)'}"><i style="width:${100 - (q - lo) / (hi - lo || 1) * 45}%"></i></span><b class="num">${pace(q * 1000)}</b>`; }).join('')}</div></section>
    ${gs.map(g => { const bd = segBoard(g), t = segTime(r, g), pos = bd.findIndex(x => x.who === r.who) + 1; return `<button class="card rowb" data-a="seg" data-v="${g.id}"><span class="tile" style="--c:var(--gold)">${icon('trophy')}</span><span class="g"><b>${g.name}</b><small>${pos}.º del grupo</small></span><span class="v num">${clock(t)}</span>${icon('right')}</button>`; }).join('')}
    <section class="card"><h3>Notas</h3><div class="rows">${notes.map(([a, t]) => `<div>${ava(who(a), ' xs')}<span class="g"><b>${esc(who(a).name)}</b><small style="color:var(--ink)">${esc(t)}</small></span></div>`).join('')}</div><div class="say"><input class="in" id="say" data-m="say" data-r value="${esc(s.say || '')}" maxlength="140" placeholder="Cómo te fue, qué comiste, el clima" aria-label="Escribe una nota"><button class="round" data-a="say" aria-label="Enviar" ${s.say?.trim() ? '' : 'disabled'}>${icon('check')}</button></div></section>
    <div class="btns"><button class="btn" data-a="copy" data-v="${r.id}">${icon('copy')}Copiar resumen</button>${own ? `<button class="btn red" data-a="delRun" data-v="${r.id}">${icon('trash')}Eliminar</button>` : ''}</div>`; } },
  seg: { title: s => SEGMENTS.find(g => g.id === s.id).name, body: s => { const g = SEGMENTS.find(g => g.id === s.id), T = routeOf(g.route).T.slice(g.a / GEO.STEP, g.b / GEO.STEP + 1), b = segBoard(g); return `<div class="rmap">${MAP.svg(T, { ratio: 1.7, pad: .35 })}</div><div class="card">${tri([[nf(g.b - g.a), 'm', 'Largo'], [nf(GEO.gain(T)), 'm', 'Subida'], [b[0] ? clock(b[0].t) : '–', '', 'Mejor tiempo']])}</div><section class="card"><h3>Tabla del tramo</h3><div class="rows">${b.map((x, i) => `<button data-a="act" data-v="${x.r.id}"><b class="num" style="width:18px">${i + 1}</b>${ava(who(x.who))}<span class="g"><span>${esc(who(x.who).name)}</span><small>${dayName(key(new Date(x.r.start)))}</small></span><span class="v"><span class="num">${clock(x.t)}</span>${i ? ` <small>+${clock(x.t - b[0].t)}</small>` : ''}</span></button>`).join('') || '<p class="empty">Nadie lo ha corrido todavía. Sé el primero.</p>'}</div></section><button class="btn p w" data-a="runRoute" data-v="${g.route}">${icon('run')}Ir por el tramo</button>`; } },
  save: { full: 1, title: () => 'Guardar carrera', body: s => { const r = s.r; return `<div class="rmap">${MAP.svg(r.track, { ratio: 1.7, paces: paces(r) })}</div><div class="card">${tri([[km(r.dist), 'km', 'Distancia'], [clock(r.time), '', 'Tiempo'], [pace(paceOf(r)), '/km', 'Ritmo']])}</div>${field('Título', 'r.title', r.title, 'maxlength="48"')}<div class="card col"><small>¿Cómo la sentiste?</small>${seg('r.effort', r.effort, EFFORT.map((x, i) => [i, x]))}</div>${S.db.shoes.length > 1 ? `<div class="card col"><small>Tenis</small><div class="picks">${S.db.shoes.map(x => `<button class="chip${r.shoe === x.id ? ' on' : ''}" data-a="set" data-m="r.shoe" data-v="${x.id}">${esc(x.name)}</button>`).join('')}</div></div>` : ''}${pals().length ? `<section class="card col"><h3>¿Con quién corriste?</h3>${mateSeg(r.with || [], pals())}<small>Les llega la carrera para que sumen los kilómetros. Quien ya la grabó no los cuenta dos veces.</small><div class="rows"><div><span class="g">Mostrarla a mis amigos</span><button class="sw${r.pub ? ' on' : ''}" role="switch" aria-checked="${!!r.pub}" aria-label="Mostrarla a mis amigos" data-a="pubx"></button></div></div></section>` : ''}<button class="btn p w" data-a="saveRun">Guardar carrera</button><button class="btn red w" data-a="dropRun">${s.sure ? 'Toca otra vez para descartarla' : 'Descartar'}</button>`; } },
  done: { title: () => 'Carrera guardada', body: s => { const r = runOf(s.id); if (!r) return ''; return `<div class="card center"><span class="tile ringing2" style="--c:${s.recs.length ? 'var(--gold)' : 'var(--kcal)'}">${icon(s.recs.length ? 'trophy' : 'check')}</span><h2>${s.recs.length ? `Récord en ${s.recs.at(-1)}` : `Buen trabajo, ${esc(P().name.split(' ')[0])}`}</h2><small>${s.recs.length > 1 ? `También en ${s.recs.slice(0, -1).join(', ')}` : `${km(s.week, 1)} de ${P().goal} km esta semana`}</small></div><div class="card">${tri([[km(r.dist), 'km', 'Distancia'], [clock(r.time), '', 'Tiempo'], [nf(r.kcal), '', 'Calorías']])}</div><div class="btns"><button class="btn" data-a="close">Listo</button><button class="btn p" data-a="doneSee" data-v="${r.id}">Ver detalle</button></div>`; } },
  pal: { title: s => who(s.id).name, body: s => { const f = pals().find(x => x.uid === s.id); if (!f) return ''; const l = all().filter(r => r.who === s.id), j = mine().filter(r => r.with?.includes(s.id)), w = f.wk?.key === monday(key()) ? f.wk : null; return `<div class="card center">${ava(f)}<small>Esta semana</small><b class="num big">${km(w?.dist || 0, 1)}<span class="u"> km</span></b><small>Han corrido juntos ${j.length} ${j.length === 1 ? 'vez' : 'veces'}, ${km(tot(j).dist, 1)} km</small></div><section class="card"><h3>Sus carreras</h3><div class="rows">${l.slice(0, 8).map(r => `<button data-k="${r.id}" data-a="act" data-v="${r.id}"><span class="mini">${MAP.svg(r.track, { ratio: 1, pins: false, px: 180 })}</span><span class="g"><span>${esc(r.title)}</span><small>${when(r.start)}</small></span><span class="v num">${km(r.dist, 1)} km</span></button>`).join('') || '<p class="empty">Todavía no comparte carreras.</p>'}</div></section><button class="btn p w" data-a="runWith" data-v="${s.id}">${icon('run')}Correr con ${esc(f.name)}</button><button class="btn red w" data-a="palDel" data-v="${s.id}">${s.sure ? 'Toca otra vez para eliminarlo' : 'Eliminar amigo'}</button>`; } },
  watch: { full: 1, title: s => `${who(s.id).name} en vivo`, body: s => { const x = liveNow().find(q => q.id === s.id); if (!x) return '<p class="empty">Ya no está compartiendo su ubicación.</p>'; const c = x.p.map(v => Math.round(v * 200) / 200); return `<div class="rmap tall">${MAP.svg([x.p], { frame: MAP.frame([c], 1 / 1.08, .1, 1300), dots: [[x.p, 'me0', .05], [x.p, 'me', .024, who(x.id).color]], label: 'Ubicación en vivo' })}</div><div class="card">${tri([[km(x.dist), 'km', 'Distancia'], [clock(x.time), '', 'Tiempo'], [x.on ? nf(x.v * 3.6, 1) : '0', 'km/h', 'Velocidad']])}</div><button class="btn p w" data-a="runWith" data-v="${x.id}">${icon('run')}Correr con ${esc(who(x.id).name)}</button>`; } },
  shoe: { title: s => s.id ? 'Editar tenis' : 'Agregar tenis', body: s => `${field('Nombre', 'name', s.name, 'maxlength="30" placeholder="Ej. Los rojos"')}<div class="two">${field('Kilómetros que ya tienen', 'base', s.base, 'inputmode="decimal"')}${field('Cambiarlos a los (km)', 'max', s.max, 'inputmode="numeric"')}</div><button class="btn p w" data-a="saveShoe">Guardar</button>${s.id && S.db.shoes.length > 1 ? `<button class="btn red w" data-a="delShoe">${icon('trash')}Eliminar</button>` : ''}` },
  profile: { title: () => 'Perfil', body: s => { const p = P(); s.e ||= { name: p.name, weight: p.weight, goal: p.goal }; return `<div class="card center">${ava(p)}<h2>${esc(p.name)}</h2><small>${nf(mine().length)} carreras · ${km(tot(mine()).dist, 0)} km</small></div><section class="card col">${field('Nombre', 'e.name', s.e.name, 'maxlength="24"')}<div class="two">${field('Peso (kg)', 'e.weight', s.e.weight, 'inputmode="decimal"')}${field('Meta semanal (km)', 'e.goal', s.e.goal, 'inputmode="numeric"')}</div><button class="btn p w" data-a="saveProf">Guardar cambios</button></section>
    <section class="card"><div class="rows">${[['voice', 'voice', 'Voz en cada kilómetro', '#2f8fff'], ['auto', 'pause', 'Pausa automática', '#10b3a3'], ['north', 'compass', 'Mapa siempre hacia el norte', '#7a7aff']].map(([k, i, n, c]) => `<div><span class="tile" style="--c:${c}">${icon(i)}</span><span class="g">${n}</span>${sw(k, S.db.set[k], n)}</div>`).join('')}<div style="flex-wrap:wrap"><span class="g" style="flex:1 1 100%"><span>Quién te habla</span><small>Voces grabadas en español latino</small></span>${seg('vox', S.db.set.vox, [['dora', 'Dora'], ['alex', 'Álex'], ['sistema', 'Del celular']], 'vox')}<button class="btn w" data-a="voxTry">${icon('play')}Escuchar</button></div><div><span class="tile">${icon('gym')}</span><span class="g"><span>Enviar carreras a Gymbros</span><small>Lo conectamos en la siguiente etapa</small></span></div></div></section>
    <section class="card col"><small>Tu color</small><div style="display:flex;gap:10px;flex-wrap:wrap">${COLORS.map(c => `<button class="ava" style="--c:${c}" data-a="color" data-v="${c}" aria-label="Color" aria-pressed="${p.color === c}">${p.color === c ? icon('check') : ''}</button>`).join('')}</div></section><button class="btn red w" data-a="wipe">${s.sure ? 'Toca otra vez para borrar todo' : 'Borrar mis datos'}</button><p class="s">${SOC() ? 'Tus carreras se guardan en este celular; tus amigos solo reciben lo que compartes.' : 'Tus carreras se guardan solo en este celular.'} Los mapas y las calles se descargan de OpenFreeMap y OpenStreetMap, y la altura, de Valhalla: esos servicios reciben la zona o la ruta que consultas, no tus carreras.</p>${UPDATE.label ? `<p class="s" style="text-align:center">${UPDATE.label}</p>` : ''}`; } }
};

/* ───────── Carrera en vivo ───────── */
const live = {};
let wake = null, loop = 0, stopWatch = null;
function startGps(background) {
  stopWatch?.(); S.gpsErr = null;
  stopWatch = PHONE.watch(f => { S.gps = f; S.gpsErr = null; if (S.live) onFix(f); else { if (f.acc < 60) S.db.pos = f.p; const n = Date.now(); if (top()?.t === 'pre' && n - (startGps.t || 0) > 700) { startGps.t = n; render(); } } }, e => { S.gpsErr = e; if (S.live) { S.live.gps = 'bad'; drawLive(); } else render(); }, background);
}
function stopGps() { stopWatch?.(); stopWatch = null; S.gps = null; S.gpsErr = null; }
function awake(on) { if (on) navigator.wakeLock?.request('screen').then(w => { wake = w; }).catch(() => { }); else { wake?.release?.().catch(() => { }); wake = null; } }
async function begin(s) {
  const g = S.gps; if (!g) return;
  S.live = { ...METER.fresh(), id: uid(), start: Date.now(), state: 'count', count: 3, route: s.route || '', mode: s.mode, goal: s.mode === 'dist' ? s.km * 1000 : s.mode === 'time' ? s.min * 60 : 0, int: s.mode === 'int' ? { reps: s.reps, on: s.on * 60, off: s.off * 60 } : null, mates: SOC() ? s.mates : [], seen: [], view: 'map', laps: [], phase: -1, pos: g.p, gps: 'ok' };
  S.db.pos = g.p; save(); S.sheets = []; render(); drawLive(); VOICE.unlock(); talk(['prep'], 'Prepárate'); awake(true); await PHONE.askNotify(); startGps(true);
  const tick = () => { if (!S.live || S.live.state !== 'count') return; if (--S.live.count < 1) { S.live.state = 'run'; S.live.start = Date.now(); talk(['go' + (1 + Math.floor(Math.random() * 3))], 'Vamos'); buzz([60, 60, 160]); run(); } else { buzz(40); setTimeout(tick, 900); } drawLive(); }; setTimeout(tick, 900);
}
// El reloj de pantalla es aparte: la medición depende solo del GPS, por eso sigue con el celular bloqueado
function run() { clearInterval(loop); loop = setInterval(() => { if (!S.live) return clearInterval(loop); cues(); mateLoop(); if (!document.hidden) drawLive(); }, 500); }
function onFix(f) {
  const L = S.live; if (L.state === 'count') { L.pos = f.p; L.gps = f.acc <= 12 ? 'good' : f.acc <= 35 ? 'ok' : 'bad'; return; } if (L.state === 'pause') { L.pos = f.p; return; }
  const was = L.state, n = L.track.length; METER.fix(L, f, S.db.set.auto); if (L.state !== was) buzz(30);
  const k = Math.floor(L.dist / 1000); if (k > L.laps.length) { const t = L.time - sum(L.laps, x => x); L.laps.push(t); L.flash = { k, t, u: Date.now() + 6000 }; buzz([40, 50, 40]); kmTalk(L, k, t); }
  if (L.mode === 'dist' && L.goal >= 2000 && !L.halfway && L.dist >= L.goal / 2) { L.halfway = true; talk(['half'], 'Ya vas por la mitad.'); }
  cues(); alerts(L); mateLoop(); if (L.track.length !== n) keepLive(); if (!document.hidden) drawLive();
}
// Avisos en ruta: cruces, avenidas y desvíos
function alerts(L) {
  const r = L.route && routeOf(L.route); if (!r || !L.pos) return; const now = Date.now(), T = ten(r); L.warn ||= {}; let near = 1e9, at = 0; for (let i = 0; i < T.length; i += 2) { const d = GEO.hyp(T[i], L.pos); if (d < near) { near = d; at = i; } }
  // En una vuelta, salida y llegada se tocan: solo cuenta lo que toca a esta altura, en el sentido en que voy
  if (L.rev == null && L.dist > 90) L.rev = at > T.length / 2; const soon = m => L.rev == null ? m < 160 : Math.abs((L.rev ? r.dist - m : m) - L.dist) < 350 + L.dist * .08;
  if (near > 70) { if (++L.lost === 4 && now - (L.lostAt || 0) > 180000) { L.lostAt = now; L.note = { t: 'Te saliste de la ruta', c: 'mid', u: now + 8000 }; talk(['off'], 'Creo que te saliste de la ruta.'); } return; } L.lost = 0;
  for (const [i, x] of (r.safe?.xs || []).entries()) {
    if (x.st === 'puente' || L.warn['x' + i] || !soon(x.at)) continue; const d = GEO.hyp(x.p, L.pos), was = L.warn['d' + i] ?? 1e9; L.warn['d' + i] = d;
    if (d < 70 && d < was && now - (L.noteAt || 0) > 9000) { L.warn['x' + i] = 1; L.noteAt = now; L.note = { t: `Cruce: ${x.n}. ${CROSS[x.st][1]}`, c: CROSS[x.st][0] === 'good' ? 'mid' : CROSS[x.st][0], u: now + 11000 }; buzz([90, 60, 90]); const k = { semaforo: 'xsem', cebra: 'xceb', sin: 'xsin' }[x.st]; talk([k], { xsem: 'Atención, vas a cruzar una avenida. Espera el semáforo.', xceb: 'Atención, vas a cruzar una avenida por un paso peatonal sin semáforo.', xsin: 'Cuidado. Vas a cruzar una avenida sin paso peatonal marcado.' }[k]); return; }
  }
  for (const [i, a] of (r.safe?.av || []).entries()) if (!L.warn['a' + i] && a.m >= 80 && soon(L.rev ? a.at + a.m : a.at) && GEO.hyp(T[Math.min(T.length - 1, Math.round((L.rev ? a.at + a.m : a.at) / 10))], L.pos) < 45 && now - (L.noteAt || 0) > 12000) { L.warn['a' + i] = 1; L.noteAt = now; L.note = { t: `${a.por ? 'Vas por' : 'Junto a'} ${a.n}, ${nf(a.m)} m`, c: a.por ? 'low' : 'mid', u: now + 9000 }; talk(['av'], 'Atención, el siguiente tramo va junto a una avenida. Ve siempre por la acera.'); return; }
}
function kmTalk(L, k, t) {
  const p = L.laps.at(-2), left = L.mode === 'dist' && L.goal ? L.goal - L.dist : 1e9, end = left > 0 && left <= 1010 ? 'last' : p && t < p - 8 ? 'up' : p && t > p + 25 ? 'down' : k % 2 ? 'ani' + (1 + k % 5) : '';
  talk(['km' + k, ...VOICE.time(t), ...(k > 1 ? ['total', ...VOICE.time(L.time)] : []), ...(end ? [end] : [])], `Kilómetro ${k}. ${speak(t)}. Tiempo total, ${speak(L.time)}.`);
}
function cues() {
  const L = S.live, T = METER.clock(L, S.db.set.auto); if (L.state !== 'run') return;
  if (L.int) { const c = L.int.on + L.int.off, i = Math.floor(T / c), fast = T % c < L.int.on, ph = i >= L.int.reps ? 99 : i * 2 + (fast ? 0 : 1); if (ph > L.phase) { L.phase = ph; buzz(fast ? [120, 60, 120] : 90); talk([ph === 99 ? 'intdone' : fast ? 'fast' : 'soft'], ph === 99 ? 'Intervalos completos' : fast ? 'Rápido' : 'Suave'); } }
  if (L.goal && !L.hit && (L.mode === 'dist' ? L.dist : T) >= L.goal) { L.hit = true; buzz([60, 60, 60, 60, 200]); talk(['goal'], 'Meta cumplida'); toast('Meta cumplida. Puedes seguir o terminar.'); }
}
const speak = s => { const m = Math.floor(s / 60), x = Math.round(s % 60); return `${m} ${m === 1 ? 'minuto' : 'minutos'}${x ? ` ${x}` : ''}`; };
const keepLive = () => { try { S.live ? localStorage.setItem(STORE + '-live', JSON.stringify(S.live)) : localStorage.removeItem(STORE + '-live'); } catch { } };
function ahead(L) { // segundos frente a tu mejor carrera en la misma ruta
  if (!L.route) return null; const b = live.best ??= fullRuns(L.route)[0] || 0, n = Math.floor(L.dist / GEO.STEP); if (!b || n < 5 || n >= b.track.length) return null;
  return sum(b.track.slice(0, n + 1), p => p[2]) - (L.time - L.acc);
}
function drawLive() {
  const el = $('#live'), L = S.live; if (!L) { live.gl?.end(); live.gl = null; live.at = null; live.fail = false; el.replaceChildren(); el.className = ''; return; }
  const TT = METER.clock(L, S.db.set.auto), paused = L.state === 'pause', avg = L.dist > 60 ? L.time / (L.dist / 1000) : 0, now = L.v > .5 ? 1000 / L.v : 0, a = ahead(L), rt = L.route && routeOf(L.route);
  const lap = L.time - sum(L.laps, x => x), lapD = L.dist - L.laps.length * 1000, prog = L.goal ? clamp((L.mode === 'dist' ? L.dist : TT) / L.goal, 0, 1) : rt ? clamp(L.dist / rt.dist, 0, 1) : null;
  const c = L.int && L.int.on + L.int.off, ph = L.int && L.phase !== 99 ? (() => { const f = TT % c < L.int.on; return { f, left: f ? L.int.on - TT % c : c - TT % c, i: Math.floor(TT / c) + 1 }; })() : null;
  el.className = 'on' + (L.view === 'data' ? ' data' : '') + (paused ? ' paused' : '') + (L.lock ? ' locked' : '');
  const big = (v, u, n) => `<div><b class="num">${v}<i>${u}</i></b><small>${n}</small></div>`;
  paint(el, `<div class="lmap" data-keep><div id="gl"></div></div>
  <div class="ltop"><span class="glass pillx ${L.state} ${L.gps}"><i></i>${L.state === 'auto' ? 'Pausa automática' : paused ? 'En pausa' : L.state === 'count' ? 'Prepárate' : L.gps === 'good' ? 'GPS bueno' : L.gps === 'ok' ? 'GPS regular' : 'Buscando GPS'}</span>${L.lock ? '' : `<div class="glass segx"><button class="${L.view === 'map' ? 'on' : ''}" data-a="lview" data-v="map" aria-pressed="${L.view === 'map'}">Mapa</button><button class="${L.view === 'data' ? 'on' : ''}" data-a="lview" data-v="data" aria-pressed="${L.view === 'data'}">Datos</button></div>`}</div>
  ${L.flash && L.flash.u > Date.now() ? `<div class="flash" data-k="fl${L.flash.k}"><small>Kilómetro ${L.flash.k}</small><b class="num">${pace(L.flash.t)}</b></div>` : ''}
  ${L.note && L.note.u > Date.now() ? `<div class="warnx ${L.note.c}" role="alert">${icon('alert')}<b>${esc(L.note.t)}</b></div>` : ''}
  <div class="panel glass">${ph ? `<div class="phase ${ph.f ? 'fast' : ''}"><b>${ph.f ? 'Rápido' : 'Suave'}</b><span class="num">${clock(ph.left)}</span><small>${ph.i} de ${L.int.reps}</small></div>` : ''}
    <div class="dist"><b class="num">${km(L.dist)}</b><small>kilómetros</small></div><div class="mets">${big(clock(TT), '', 'Tiempo')}${big(pace(avg), '', 'Ritmo medio')}${big(L.state === 'auto' || paused ? '0' : nf(L.v * 3.6, 1), '', 'km/h')}</div>
    <div class="mets more">${big(pace(now), '', 'Ritmo ahora')}${big(pace(lapD > 60 ? lap / (lapD / 1000) : 0), '', `Kilómetro ${L.laps.length + 1}`)}${big(nf(kcalOf(L.dist, P().weight)), '', 'Calorías')}</div>
    ${prog != null ? `<div class="bar goal" style="--c:var(--kcal)"><i style="width:${prog * 100}%"></i></div>` : ''}<div class="under"><small>${L.mode === 'dist' && L.goal ? L.hit ? 'Meta cumplida' : `Faltan ${km(L.goal - L.dist)} km` : L.mode === 'time' && L.goal ? L.hit ? 'Meta cumplida' : `Faltan ${clock(L.goal - TT)}` : rt ? esc(rt.name) : 'Carrera libre'}</small>${a != null ? `<small class="${a >= 0 ? 'good' : 'bad'}">${clock(Math.abs(a))} ${a >= 0 ? 'mejor' : 'más lento'} que tu récord aquí</small>` : ''}</div>
    ${L.mates?.length ? `<div class="mates">${L.mates.map(id => { const x = L.seen?.find(q => q.id === id), f = who(id); return `<span>${ava(f, ' xs')}<small><b>${esc(f.name)}</b>${x ? `a ${far(GEO.hyp(x.p, L.pos))} · ${km(x.dist, 1)} km` : 'Esperando'}</small></span>`; }).join('')}</div>` : ''}
    ${L.lock ? `<div class="ctl"><button class="hold wide" data-hold="unlock"><span>Mantén para desbloquear</span></button></div>` : paused ? `<div class="ctl"><button class="hold end" data-hold="finish" aria-label="Mantén presionado para terminar">${icon('stop')}<span>Mantén</span></button><button class="mainb" data-a="resume" aria-label="Seguir">${icon('play')}</button></div>` : `<div class="ctl"><button class="sideb" data-a="lockx" aria-label="Bloquear pantalla">${icon('lock')}</button><button class="mainb" data-a="pause" aria-label="Pausar">${icon('pause')}</button><button class="sideb" data-a="voicex" aria-label="Voz" aria-pressed="${S.db.set.voice}">${icon('voice')}</button></div>`}</div>
  ${L.state === 'count' ? `<div class="count" data-k="count"><b class="num" data-k="c${L.count}">${L.count}</b></div>` : ''}`);
  const D = $('#gl'); if (!D || L.view === 'data' || document.hidden) return;
  if (!live.gl && !live.busy) { live.busy = true; const at = L.pos; MAP.live(D, { center: at, zoom: 16.6, pitch: 45, bearing: S.db.set.north ? 0 : L.h }).then(g => { live.busy = false; if (!S.live) return g.end(); live.gl = g; g.mates((S.live.seen || []).map(x => ({ ...x, ...who(x.id) }))); if (rt) { g.put('plan', rt.pts); g.warn(danger(rt), (rt.safe?.xs || []).filter(x => x.st !== 'puente')); } live.n = -1; drawLive(); }).catch(() => { live.busy = false; live.fail = true; }); }
  if (live.gl && live.at !== L.pos) { live.at = L.pos; live.gl.follow(L.pos, L.h, S.db.set.north); live.gl.put('trail', [...L.track, L.pos]); }
  else if (live.fail && L.track.length > 1 && live.n !== L.track.length) { live.n = L.track.length; D.innerHTML = MAP.svg([...L.track, L.pos], { ratio: 1, dots: MAP.here(L.pos), pins: false }); }
}
function endLive() {
  const L = S.live; clearInterval(loop); if (L?.mates?.length) stopSharing(); awake(false); stopGps(); S.live = null; live.best = undefined; keepLive(); drawLive();
  if (!L || L.track.length < 3) { render(); return toast('La carrera fue muy corta para guardarla'); }
  const h = new Date(L.start).getHours(), r = finish({ id: L.id, who: 'me', with: L.mates || [], pub: true, route: L.route, start: L.start, title: `Carrera de la ${h < 12 ? 'mañana' : h < 19 ? 'tarde' : 'noche'}`, track: L.track, time: L.time, dist: L.dist, effort: 1, shoe: S.db.shoes[0].id, kudos: [], notes: [] });
  open('save', { r });
}

/* ───────── Acciones ───────── */
const preState = x => ({ mode: 'free', km: 5, min: 30, reps: 6, on: 2, off: 1, route: '', mates: [], ...x });
const swap = (t, st) => { close(99); setTimeout(() => open(t, st), 360); };
const A = {
  tab(v) { S.tab = v; try { history.replaceState(null, '', '#' + v); } catch { } render(); },
  open(v) { open(v); }, close() { close(); }, undo() { undoFn?.(); undoFn = null; $('#toast').classList.remove('on'); render(); },
  set(v, el) { setPath(el.dataset.m, 'n' in el.dataset ? +v : v); render(); }, view(v, el) { S[el.dataset.m] = v; render(); },
  inc(v, el) { const s = top(), d = el.dataset; s[d.m] = clamp(s[d.m] + +v, +d.lo, +d.hi); render(); },
  sw(v) { S.db.set[v] = !S.db.set[v]; save(); render(); },
  moreRuns() { S.runsN = (S.runsN || 5) + 10; render(); },
  more() { S.more = (S.more || 6) + 6; render(); }, mon(v) { S.mon = Math.min(0, (S.mon || 0) + +v); render(); },
  len(v) { S.len = +v; render(); }, pickRoute(v) { if (S.sel === v || !S.sel && near()[0].id === v) return A.route(v); S.sel = v; render(); },
  route(v) { open('route', { id: v }); inspect(routeOf(v)); }, act(v) { open('act', { id: v }); }, seg(v) { open('seg', { id: v }); },
  dayRun(v) { const r = mine().find(r => key(new Date(r.start)) === v); if (r) open('act', { id: r.id }); },
  talk(v) { open('act', { id: v }); setTimeout(() => { $('#say')?.scrollIntoView({ block: 'center' }); $('#say')?.focus({ preventScroll: true }); }, 520); },
  say() { const s = top(), t = s.say?.trim(); if (!t) return; (S.db.notes[s.id] ||= []).push(t); s.say = ''; const i = $('#say'); if (i) i.value = ''; save(); render(); },
  fav(v) { const f = S.db.fav; S.db.fav = f.includes(v) ? f.filter(x => x !== v) : [v, ...f]; save(); render(); },
  join(v) { const j = S.db.joined; S.db.joined = j.includes(v) ? j.filter(x => x !== v) : [...j, v]; save(); render(); },
  pre() { startGps(); open('pre', preState()); }, plan(v) { startGps(); open('pre', preState(plan()[v].a)); },
  setRoute(v) { const s = S.sheets.find(x => x.t === 'pre'); s.route = v; close(); if (v) inspect(routeOf(v)); }, runRoute(v) { inspect(routeOf(v)); startGps(); swap('pre', preState({ route: v })); },
  start() { begin(top()); }, lview(v) { S.live.view = v; drawLive(); }, lockx() { S.live.lock = true; drawLive(); }, voicex() { S.db.set.voice = !S.db.set.voice; save(); toast(S.db.set.voice ? 'Voz activada' : 'Voz apagada'); drawLive(); },
  pause() { const L = S.live, T = METER.clock(L, S.db.set.auto); L.acc += T - L.time; L.time = T; L.state = 'pause'; L.v = 0; L.a = null; buzz(30); talk(['pause'], 'Carrera en pausa.'); keepLive(); drawLive(); }, resume() { S.live.state = 'run'; S.live.a = null; S.live.k = null; buzz(30); talk(['resume'], 'Seguimos.'); awake(true); run(); drawLive(); },
  saveRun() { const s = top(), { r } = s; s.ok = true; const before = DISTS.map(([m]) => record(m).t); r.title = r.title.trim() || 'Carrera'; S.db.runs.push(r); save(); share(r); if (SOC()) for (const u of r.with || []) tag(r, u); const recs = DISTS.filter(([m], i) => best(r, m) < before[i]).map(x => x[1]); buzz([20, 60, 40]); swap('done', { id: r.id, recs, week: tot(mine().filter(x => inWeek(x, monday(key())))).dist }); },
  dropRun() { const s = top(); if (!s.sure) { s.sure = true; return render(); } s.ok = true; close(); toast('Carrera descartada'); },
  doneSee(v) { swap('act', { id: v }); },
  delRun(v) { (S.db.gone ||= []).push(v); save(); close(); const r = S.db.runs.find(x => x.id === v); if (r?.pub && SOC()) send('posts/' + postId(r), null); pushMe(); toast('Carrera eliminada', () => { S.db.gone = S.db.gone.filter(x => x !== v); save(); if (r) share(r); }); },
  copy(v) { const r = runOf(v), t = `${r.title}: ${km(r.dist)} km en ${clock(r.time)} (${pace(paceOf(r))} /km)`; navigator.clipboard?.writeText(t).then(() => toast('Resumen copiado')).catch(() => toast(t)); },
  async joinCloud() { S.joining = true; render(); try { await joinCloud(); buzz(20); toast('Listo. Comparte tu código con tus amigos'); } catch (e) { toast(e.status ? 'El servicio de amigos no está bien configurado' : 'No hay conexión. Intenta de nuevo.'); } S.joining = false; render(); sync(); },
  async codeShare() { const c = SOC().code, t = `Agrégame en Gymbros Run con mi código: ${c}`; try { if (navigator.share) await navigator.share({ text: t }); else { await navigator.clipboard.writeText(t); toast('Código copiado'); } } catch (e) { if (e?.name !== 'AbortError') toast(`Tu código es ${c}`); } },
  async palAdd() {
    const s = SOC(), i = $('#pal'), c = i.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length !== 8) return toast('El código tiene 8 letras o números'); if (c === s.code) return toast('Ese es tu propio código');
    try {
      const u = await CLOUD.get('codes/' + c); if (!u) return toast('Ese código no existe. Revísalo con tu amigo.'); const id = 'friends/' + pairOf(s.uid, u.uid), was = await CLOUD.get(id);
      if (was?.ok) toast(`${u.name} ya está en tu grupo`); else if (was && was.from !== s.uid) { const { id: _, ...o } = was; await CLOUD.set(id, { ...o, ok: true }); toast(`${u.name} y tú ya son amigos`); } else { if (!was) await CLOUD.set(id, { m: [s.uid, u.uid], from: s.uid, ok: false, fromName: P().name, fromColor: P().color, toName: u.name, toColor: u.color }); toast(`Solicitud enviada a ${u.name}`); }
      i.value = ''; i.blur(); buzz(15); sync();
    } catch { toast('No se pudo agregar. Revisa tu conexión.'); }
  },
  async palYes(v) { const id = 'friends/' + pairOf(SOC().uid, v); try { const { id: _, ...o } = await CLOUD.get(id); await CLOUD.set(id, { ...o, ok: true }); buzz(20); toast(`${who(v).name} y tú ya son amigos`); } catch { toast('No se pudo aceptar. Intenta de nuevo.'); } sync(); },
  async palNo(v) { try { await CLOUD.del('friends/' + pairOf(SOC().uid, v)); SOC().friends = SOC().friends.filter(f => f.uid !== v); save(); render(); } catch { toast('No se pudo rechazar. Intenta de nuevo.'); } },
  palDel(v) { const s = top(); if (!s.sure) { s.sure = true; return render(); } close(); A.palNo(v).then(() => { SOC().posts = SOC().posts.filter(p => p.who !== v); for (const r of S.db.runs) if (r.pub) share(r); save(); render(); }); },
  pal(v) { open('pal', { id: v }); }, watch(v) { open('watch', { id: v }); }, runWith(v) { startGps(); swap('pre', preState({ mates: [v] })); },
  mate(v) { const s = top(), l = s.t === 'save' ? s.r.with ||= [] : s.mates; const n = l.includes(v) ? l.filter(x => x !== v) : [...l, v]; if (s.t === 'save') s.r.with = n; else s.mates = n; buzz(8); render(); },
  pubx() { const { r } = top(); r.pub = !r.pub; render(); }, socShare() { SOC().share = !SOC().share; save(); render(); },
  inboxYes(v) { const s = SOC(), x = s.inbox.find(q => q.id === v), r = finish({ id: 'in_' + v, who: 'me', by: x.from, with: x.with, route: '', start: +x.start, title: String(x.title).slice(0, 48), track: unpack(x.track), time: +x.time, dist: +x.dist, effort: 1, shoe: S.db.shoes[0].id, kudos: [], notes: [] }); if (!S.db.runs.some(q => q.id === r.id)) S.db.runs.push(r); A.inboxNo(v); pushMe(); buzz([20, 60, 40]); toast(`${km(r.dist, 1)} km sumados a tu semana`); },
  inboxLink(v) { const x = SOC().inbox.find(q => q.id === v), r = same(x); r.with = [...new Set([...(r.with || []), ...x.with.filter(u => u !== SOC().uid)])]; A.inboxNo(v); toast('Marcada como carrera en grupo'); },
  inboxNo(v) { const s = SOC(); s.inbox = s.inbox.filter(q => q.id !== v); send(`inbox/${s.uid}/in/${v}`, null); render(); },
  vox(v) { S.db.set.vox = v; save(); render(); VOICE.unlock(); VOICE.load(v).then(() => A.voxTry()); }, voxTry() { VOICE.unlock(); VOICE.say(['demo'], 'Hola. Voy a acompañarte mientras corres. Cuando quieras, empezamos.'); },
  inspect(v) { const r = routeOf(v); r.safeErr = false; inspect(r); },
  async gen() {
    if (S.near === 'load') return; S.near = 'load'; S.nearMsg = 'Buscando tu ubicación'; render(); let n = 0;
    try {
      const f = await PHONE.once(), at = f.p.slice(0, 2), m = S.len * 1000; S.db.pos = f.p; S.nearMsg = 'Calculando rutas tranquilas por las calles de tu zona'; render();
      S.db.routes = S.db.routes.filter(q => !q.id.startsWith('g') || S.db.fav.includes(q.id) || S.db.runs.some(x => x.route === q.id)); S.sel = null;
      const add = l => { const have = new Set(near().map(r => r.name)); for (const r of l) { let name = r.name, i = 2; while (have.has(name)) name = `${r.name} ${i++}`; have.add(name); S.db.routes.push({ id: 'g' + uid(), name, about: r.about, own: true, park: r.park, signed: r.signed, pts: r.pts, dist: r.dist, gain: r.gain, mix: r.mix, safe: r.safe }); n++; } save(); render(); };
      const R = await Promise.allSettled([ROUTER.published(at, m).then(add), ROUTER.around(at, m).then(add)]); if (!n) throw R[1].reason || new Error('ruta'); S.sel = near().filter(r => r.id.startsWith('g') && !S.db.fav.includes(r.id)).sort((a, b) => (b.safe?.score ?? 0) - (a.safe?.score ?? 0))[0]?.id; buzz(12); scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { toast(e === 'denied' ? 'Permite la ubicación para buscar rutas' : e === 'error' || e === 'none' ? 'No pude ubicarte. Prueba al aire libre.' : 'No pude calcular rutas ahora. Revisa tu conexión.'); }
    S.near = ''; render(); if (n) inspectAll(near().filter(r => !r.safe));
  },
  async maker() {
    open('maker', { legs: [], start: null, n: 0 }); const s = top(), had = S.db.pos, fix = PHONE.once().then(f => S.db.pos = f.p).catch(() => null); // abre ya en el último sitio conocido y se corrige al ubicarte
    const at = had || await fix; if (s.out) return; if (!at) { close(); return toast('Necesito tu ubicación para abrir el mapa'); } s.start = at.slice(0, 2);
    try {
      const g = await MAP.live($('#draw'), { center: s.start, zoom: 15, pen: { ready: () => !s.busy, move: P => showLegs(s, P), end: (P, tap, m) => stroke(s, P, tap, m) } }); if (s.out) return g.end(); s.gl = g; render();
      if (had) fix.then(p => { if (p && !s.out && s.gl && !s.legs.length && GEO.hyp(p, s.start) > 30) { s.start = p.slice(0, 2); s.gl.follow(s.start, 0, true, true); } });
    } catch { toast('No se pudo cargar el mapa. Revisa tu conexión.'); }
  },
  drawUndo() { const s = top(); s.legs.pop(); showLegs(s); render(); }, drawClear() { const s = top(), l = s.legs; s.legs = []; showLegs(s); render(); toast('Trazo borrado', () => { if (!s.out) { s.legs = l; showLegs(s); render(); } }); },
  drawLoop() { const s = top(), a = s.legs[0].raw[0], b = s.legs.at(-1).raw.at(-1); if (GEO.hyp(a, b) < 5) return toast('Ya está cerrada'); addLeg(s, [b, a]); },
  async drawFit(v) { const s = top(); if (s.busy) return; S.db.set.fit = +v === 1; save(); await shape(s, s.legs); },
  async drawSave() {
    const s = top(); if (s.busy) return; s.busy = true; render(); const pts = s.legs.flatMap((x, i) => (i ? x.pts.slice(1) : x.pts).map(p => [...p])), mix = s.legs.every(x => x.mix) ? s.legs.reduce((m, x) => m.map((v, i) => v + x.mix[i]), [0, 0, 0, 0, 0]) : null;
    const r = { id: 'r' + uid(), own: true, name: (s.name || '').trim() || 'Mi ruta', about: GEO.hyp(pts[0], pts.at(-1)) < 60 ? 'Dibujada por ti' : 'Dibujada por ti, termina en otro punto', pts, dist: Math.round(sum(s.legs, x => x.dist)), gain: 0, mix };
    await ROUTER.climb([r]); if (s.out) return; S.db.routes.unshift(r); S.db.fav.unshift(r.id); S.sel = r.id; save(); close(); toast('Ruta guardada'); setTimeout(() => inspect(routeOf(r.id)), 400);
  },
  gpsFix() { if (S.gpsErr === 'denied' && PHONE.native) PHONE.settings(); startGps(); render(); },
  delRoute(v) { const r = S.db.routes.find(x => x.id === v); S.db.routes = S.db.routes.filter(x => x.id !== v); S.db.fav = S.db.fav.filter(x => x !== v); save(); close(); toast('Ruta eliminada', () => { S.db.routes.unshift(r); save(); }); },
  shoe(v) { const x = S.db.shoes.find(q => q.id === v); open('shoe', x ? clone(x) : { name: '', base: 0, max: 700 }); },
  saveShoe() { const s = top(); if (!s.name.trim()) return toast('Ponles un nombre'); const x = { id: s.id || uid(), name: s.name.trim(), base: clamp(num(s.base), 0, 5000), max: clamp(num(s.max) || 700, 100, 3000) }, i = S.db.shoes.findIndex(q => q.id === x.id); i < 0 ? S.db.shoes.push(x) : S.db.shoes[i] = x; save(); close(); },
  delShoe() { const { id } = top(); S.db.shoes = S.db.shoes.filter(x => x.id !== id); save(); close(); toast('Tenis eliminados'); },
  saveProf() { const { e } = top(); if (!e.name.trim()) return toast('Ponte un nombre'); Object.assign(P(), { name: e.name.trim(), weight: clamp(num(e.weight) || 70, 30, 250), goal: clamp(Math.round(num(e.goal)) || 15, 1, 200) }); save(); close(); toast('Cambios guardados'); },
  color(v) { P().color = v; save(); render(); },
  wipe() { const s = top(); if (!s.sure) { s.sure = true; return render(); } const q = SOC(); if (q) { for (const r of S.db.runs) if (r.pub) CLOUD.del('posts/' + postId(r)).catch(() => { }); for (const f of q.friends) CLOUD.del('friends/' + pairOf(q.uid, f.uid)).catch(() => { }); CLOUD.del('codes/' + q.code).catch(() => { }); CLOUD.del('users/' + q.uid).catch(() => { }); } S.db = blank(); S.ob = null; S.sheets = []; save(); cache = null; render(); },
  ob(v) { const o = S.ob; if (+v > 0 && o.step === 1 && !o.name.trim()) return; if (+v > 0 && o.step === 2) { S.db.prof = { name: o.name.trim(), weight: o.weight, goal: o.goal, color: COLORS[0] }; S.ob = null; save(); } else o.step = clamp(o.step + +v, 0, 2); scrollTo(0, 0); render(); }
};
/* Dibujar: cada trazo guarda por dónde pasó el dedo (raw) y la línea que queda (pts) */
const showLegs = (s, P) => s.gl?.put('trail', [...s.legs.flatMap(x => x.pts), ...(P || [])]);
function stroke(s, P, tap, mpp) { // mpp: metros por píxel, para que la tolerancia sea la misma con cualquier zoom
  if (s.out) return; const end = s.legs.at(-1)?.raw.at(-1);
  if (tap) { if (!end) { showLegs(s); return toast('Desliza el dedo por donde quieres correr'); } if (GEO.hyp(end, P[0]) < 8) return showLegs(s); return addLeg(s, [end, P[0]]); }
  const T = GEO.tidy(P, mpp * 1.3); addLeg(s, end ? GEO.hyp(end, T[0]) < mpp * 40 ? [end, ...T.slice(1)] : [end, ...T] : T); // sigue donde quedó el trazo anterior
}
async function addLeg(s, raw) { if (s.busy) return; const x = { raw }; s.legs.push(x); buzz(8); await shape(s, [x]); }
async function shape(s, l) {
  const plain = x => Object.assign(x, { pts: x.raw.map(p => [p[0], p[1], null]), dist: GEO.length(x.raw), mix: null }); l.forEach(plain); showLegs(s);
  if (S.db.set.fit && l.length) { s.busy = true; render(); let bad = 0; for (const x of l) { try { const f = await ROUTER.fit(x.raw); if (f) Object.assign(x, f); else bad++; } catch { bad++; } } s.busy = false; if (bad && !s.out) toast('No pude ajustar ese trazo a las calles. Queda como lo dibujaste.'); }
  if (!s.out) { showLegs(s); render(); }
}
function setPath(p, v) { const o = p.split('.'), l = o.pop(); let t = P() ? top() : S.ob; for (const k of o) t = t[k]; t[l] = v; }

/* ───────── Eventos ───────── */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]'); if (el && !el.disabled) return A[el.dataset.a]?.(el.dataset.v, el);
  const h = e.target.closest('[data-hold]'); if (h && e.detail === 0) return held(h.dataset.hold); // teclado y lectores de pantalla
  if (e.target.classList?.contains('layer')) close();
});
function held(k) { if (k === 'finish') endLive(); else { S.live.lock = false; buzz(30); drawLive(); } }
let hold = null;
document.addEventListener('pointerdown', e => { const h = e.target.closest?.('[data-hold]'); if (h) { h.classList.add('go'); hold = { h, t: setTimeout(() => { hold = null; h.classList.remove('go'); held(h.dataset.hold); }, 900) }; } });
for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, () => { if (hold) { clearTimeout(hold.t); hold.h.classList.remove('go'); hold = null; } });
document.addEventListener('contextmenu', e => { if (e.target.closest?.('#live')) e.preventDefault(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !S.live) close(); if (e.key === 'Enter' && e.target.id === 'f-name' && !P()) A.ob(1); if (e.key === 'Enter' && e.target.id === 'say') A.say(); if (e.key === 'Enter' && e.target.id === 'pal') A.palAdd();
  if (e.key === 'Tab' && top()) { const f = [...document.querySelectorAll('#sheets .layer:last-child :is(button,input,textarea)')].filter(x => !x.disabled), a = document.activeElement; if (f.length && (e.shiftKey ? a === f[0] || !f.includes(a) : a === f.at(-1))) { e.preventDefault(); f.at(e.shiftKey ? -1 : 0).focus(); } }
});
document.addEventListener('input', e => { const t = e.target, d = t.dataset; if (!d.m) return; setPath(d.m, t.type === 'range' ? +t.value : t.value); if ('r' in d) render(); if (!P() && d.m === 'name') $('#obNext').disabled = !t.value.trim(); });
let drag = null;
// Sin zoom de la página ni arrastre lateral. Los mapas sí se acercan con dos dedos.
for (const n of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(n, e => e.preventDefault(), { passive: false });
document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', e => {
  if (!e.cancelable) return; if (e.touches.length > 1) return e.preventDefault();
  const t = e.target; if (t.closest?.('.scroll, input, textarea')) return;
  const s = t.closest?.('.sheet'); if (t.closest?.('#nav, #live, #draw') || (top() ? !s || s.scrollHeight <= s.clientHeight + 1 : document.documentElement.scrollHeight <= innerHeight + 1)) e.preventDefault();
}, { passive: false });
document.addEventListener('pointerdown', e => { const b = e.target.closest?.('.bar0'); if (b && !e.target.closest('button') && innerWidth < 760) { drag = { y: e.clientY, t: e.timeStamp, el: b.parentElement }; b.setPointerCapture(e.pointerId); } });
document.addEventListener('pointermove', e => { if (drag) { drag.el.style.transition = 'none'; drag.el.style.transform = `translateY(${Math.max(0, e.clientY - drag.y)}px)`; } });
const endDrag = e => { if (!drag) return; const { el, y, t } = drag, d = e.clientY - y; drag = null; el.style.transition = ''; if (e.type === 'pointerup' && (d > 130 || d / (e.timeStamp - t) > .6 && d > 30)) return close(); el.style.transition = 'transform .4s cubic-bezier(.32,.72,0,1)'; el.style.transform = ''; };
document.addEventListener('pointerup', endDrag); document.addEventListener('pointercancel', endDrag);
addEventListener('hashchange', () => { const h = location.hash.slice(1); if (P() && VIEWS[h] && h !== S.tab) { S.tab = h; render(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) keepLive(); else { cache = null; render(); if (S.live) { awake(true); drawLive(); } else { sync(); UPDATE.check(tellUpdate); } } });

/* Refracción del cristal en el borde de la barra (Chromium; en Safari queda el desenfoque) */
function lens() {
  const el = $('#tabs'); if (!el || !navigator.userAgentData || !el.offsetWidth) return;
  const w = el.offsetWidth, h = el.offsetHeight, r = Math.min(33, h / 2); if (lens.s === w + 'x' + h) return; lens.s = w + 'x' + h;
  const map = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="a"><stop stop-color="#f00"/><stop offset="1" stop-color="#000"/></linearGradient><linearGradient id="b" x2="0" y2="1"><stop stop-color="#00f"/><stop offset="1" stop-color="#000"/></linearGradient><filter id="f"><feGaussianBlur stdDeviation="7"/></filter></defs><rect width="100%" height="100%" fill="#000"/><rect width="100%" height="100%" rx="${r}" fill="url(#a)"/><rect width="100%" height="100%" rx="${r}" fill="url(#b)" style="mix-blend-mode:screen"/><rect x="9" y="9" width="${w - 18}" height="${h - 18}" rx="${r - 9}" fill="#800080" filter="url(#f)"/></svg>`;
  $('#lensDefs')?.remove(); $('#lensCss')?.remove();
  document.body.insertAdjacentHTML('beforeend', `<svg id="lensDefs" width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="lens" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feImage href="data:image/svg+xml,${encodeURIComponent(map)}" x="0" y="0" width="${w}" height="${h}" result="m" preserveAspectRatio="none"/><feDisplacementMap in="SourceGraphic" in2="m" scale="46" xChannelSelector="R" yChannelSelector="B"/></filter></svg><style id="lensCss">#tabs{backdrop-filter:blur(5px) url(#lens) saturate(180%)}</style>`);
}
addEventListener('resize', () => { lens.s = ''; lens(); });

MAP.ready = () => { if (!S.live) render(); };
async function start(d) {
  try { const t = localStorage.getItem(STORE); if (!t || !read(t)) { const b = await PHONE.restore(STORE); if (b) read(b); } } catch { }
  CLOUD.init(S.db.auth, a => { S.db.auth = a; save(); });
  const h = location.hash.slice(1); if (VIEWS[h]) S.tab = h;
  render(); lens(); sync(); VOICE.load(S.db.set.vox);
  try { const L = JSON.parse(localStorage.getItem(STORE + '-live')); if (L?.track?.length > 1 && P()) { S.live = { ...L, state: 'pause', lock: false, flash: null, a: null, k: null }; render(); drawLive(); startGps(true); run(); toast('Recuperamos la carrera que tenías en curso'); } } catch { }
  $('#splash').classList.add('bye'); setTimeout(() => $('#splash').remove(), 600); UPDATE.alive(); setTimeout(() => UPDATE.check(tellUpdate), 6000);
}
const tellUpdate = x => x === 'apk' ? toast('Hay una versión que necesita el APK nuevo. Pídeselo a quien te pasó la app.') : S.live ? 0 : toast('Hay una versión nueva', () => UPDATE.now(), 'Actualizar');
let pending = false; try { pending = !!localStorage.getItem(STORE + '-live'); } catch { }
UPDATE.boot(pending).then(start); // con una carrera a medias, primero la carrera
}
