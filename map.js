// Los puntos son [longitud, latitud, …]. Distancias en metros.
const GEO = (() => {
  const RAD = Math.PI / 180, R = 6371008.8, STEP = 40;
  const hyp = (a, b) => { const x = (b[0] - a[0]) * RAD * Math.cos((a[1] + b[1]) / 2 * RAD), y = (b[1] - a[1]) * RAD; return Math.sqrt(x * x + y * y) * R; };
  const bearing = (a, b) => (Math.atan2((b[0] - a[0]) * Math.cos(a[1] * RAD), b[1] - a[1]) / RAD + 360) % 360;
  const length = P => P.reduce((t, p, i) => i ? t + hyp(P[i - 1], p) : 0, 0);
  const move = (p, deg, m) => [p[0] + Math.sin(deg * RAD) * m / (R * RAD * Math.cos(p[1] * RAD)), p[1] + Math.cos(deg * RAD) * m / (R * RAD)];
  function sample(P, step = STEP) { // un punto cada `step` metros, con altura si la hay
    const out = [P[0]]; let need = step;
    for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], L = hyp(a, b); let u = 0; while (L - u >= need) { u += need; const k = u / L; out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] == null ? null : a[2] + (b[2] - a[2]) * k]); need = step; } need -= L - u; }
    return out;
  }
  const smooth = v => v.map((_, i) => { const s = v.slice(Math.max(0, i - 2), i + 3); return s.reduce((a, b) => a + b, 0) / s.length; });
  function gain(E, th = 3) { // subida acumulada, ignora el temblor de la altura
    const v = smooth(E.filter(x => x != null)); let low = v[0], g = 0; for (const e of v) { if (e < low) low = e; else if (e - low >= th) { g += e - low; low = e; } } return Math.round(g || 0);
  }
  // Quita el temblor del dedo sin mover el trazo de sitio: promedio corto y luego solo los puntos que hacen falta
  function tidy(P, tol) {
    if (P.length < 3) return P.map(p => [p[0], p[1], null]); const Q = P.map((p, i) => i && i < P.length - 1 ? [(P[i - 1][0] + p[0] * 2 + P[i + 1][0]) / 4, (P[i - 1][1] + p[1] * 2 + P[i + 1][1]) / 4] : [p[0], p[1]]), keep = new Uint8Array(Q.length), st = [[0, Q.length - 1]], kx = Math.cos(P[0][1] * RAD) * RAD * R, ky = RAD * R; keep[0] = keep[Q.length - 1] = 1;
    while (st.length) { const [a, b] = st.pop(), dx = (Q[b][0] - Q[a][0]) * kx, dy = (Q[b][1] - Q[a][1]) * ky, l = dx * dx + dy * dy; let m = 0, k = -1; for (let i = a + 1; i < b; i++) { const x = (Q[i][0] - Q[a][0]) * kx, y = (Q[i][1] - Q[a][1]) * ky, t = l ? Math.max(0, Math.min(1, (x * dx + y * dy) / l)) : 0, d = Math.hypot(x - dx * t, y - dy * t); if (d > m) { m = d; k = i; } } if (m > tol) { keep[k] = 1; st.push([a, k], [k, b]); } }
    return Q.filter((_, i) => keep[i]).map(p => [+p[0].toFixed(6), +p[1].toFixed(6), null]);
  }
  return { STEP, tidy, hyp, bearing, length, move, sample, smooth, gain };
})();

const MAP = (() => {
  const M = 20037508.34, css = v => getComputedStyle(document.body).getPropertyValue(v).trim();
  const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
  const merc = p => [p[0] / 180 * M, -Math.log(Math.tan(Math.PI / 4 + p[1] * Math.PI / 360)) / Math.PI * M], back = (x, y) => [x / M * 180, (Math.atan(Math.exp(-y / M * Math.PI)) * 360 / Math.PI) - 90];

  /* Estilo propio con la paleta de Gymbros sobre datos de OpenStreetMap */
  function style(d) {
    const c = d ? { land: '#17191c', blk: '#1f2226', road: '#2c3036', big: '#3a3f47', park: '#1c3a24', wat: '#12405a', way: '#4c8056', lbl: '#a9b0ba', halo: '#17191c', green: '#9db8a2' } : { land: '#eef0ec', blk: '#e2e5e0', road: '#ffffff', big: '#ffffff', park: '#c4e6b0', wat: '#a3d6f3', way: '#7fb768', lbl: '#4d5560', halo: '#ffffff', green: '#3f6b43' };
    const src = 'o', w = (a, b) => ['interpolate', ['exponential', 1.6], ['zoom'], 11, a, 18, b], name = ['coalesce', ['get', 'name:es'], ['get', 'name']];
    const line = (id, cls, col, a, b, x = {}) => ({ id, type: 'line', source: src, 'source-layer': 'transportation', filter: ['in', ['get', 'class'], ['literal', cls]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': col, 'line-width': w(a, b), ...x } });
    const text = (id, layer, size, col, x = {}) => ({ id, type: 'symbol', source: src, 'source-layer': layer, ...x, layout: { 'text-field': name, 'text-font': ['Noto Sans Bold'], 'text-size': size, 'text-max-width': 8, ...x.layout }, paint: { 'text-color': col, 'text-halo-color': c.halo, 'text-halo-width': 1.4 } });
    return { version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources: { o: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } }, layers: [
      { id: 'land', type: 'background', paint: { 'background-color': c.land } },
      { id: 'green', type: 'fill', source: src, 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['grass', 'wood']]], paint: { 'fill-color': c.park, 'fill-opacity': .8 } },
      { id: 'pitch', type: 'fill', source: src, 'source-layer': 'landuse', filter: ['in', ['get', 'class'], ['literal', ['pitch', 'track', 'cemetery', 'stadium']]], paint: { 'fill-color': c.park, 'fill-opacity': .55 } },
      { id: 'park', type: 'fill', source: src, 'source-layer': 'park', paint: { 'fill-color': c.park, 'fill-opacity': .5 } },
      { id: 'water', type: 'fill', source: src, 'source-layer': 'water', paint: { 'fill-color': c.wat } }, { id: 'stream', type: 'line', source: src, 'source-layer': 'waterway', paint: { 'line-color': c.wat, 'line-width': w(1, 7) } },
      { id: 'bld', type: 'fill', source: src, 'source-layer': 'building', minzoom: 13, paint: { 'fill-color': c.blk } },
      line('path', ['path'], c.way, .7, 3.5, { 'line-dasharray': [2, 1.6] }), line('minor', ['minor', 'service'], c.road, .8, 13), line('mid', ['tertiary', 'secondary'], c.big, 1.6, 19), line('big', ['primary', 'trunk', 'motorway'], c.big, 2.4, 25),
      text('street', 'transportation_name', 11.5, c.lbl, { minzoom: 14, layout: { 'symbol-placement': 'line' } }), text('watern', 'water_name', 12, c.green), text('poi', 'poi', 12, c.green, { minzoom: 13, filter: ['in', ['get', 'class'], ['literal', ['park', 'garden']]] }),
      text('place', 'place', 13, c.lbl, { filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village', 'suburb', 'neighbourhood', 'quarter']]] })
    ] };
  }
  let lib = null;
  const load = () => lib ||= new Promise((ok, no) => {
    const get = (base, next) => { const s = document.createElement('script'), l = document.createElement('link'); l.rel = 'stylesheet'; l.href = base + 'maplibre-gl.css'; s.src = base + 'maplibre-gl.js'; s.onload = () => ok(self.maplibregl); s.onerror = () => { s.remove(); l.remove(); next(); }; document.head.append(l, s); };
    get('https://unpkg.com/maplibre-gl@5.24.2/dist/', () => { lib = null; no(new Error('mapa')); });
  });

  /* Imágenes fijas del mapa: se dibujan una vez, se guardan y sirven sin conexión */
  const stills = new Map(), queue = new Map(), failed = new Map(); let box = null, shot = null, busy = false, onready = () => { };
  const idb = new Promise(ok => { try { const q = indexedDB.open('gymbros-maps', 1); q.onupgradeneeded = () => q.result.createObjectStore('m'); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); } catch { ok(null); } });
  const db = async (mode, f) => { const d = await idb; if (!d) return null; return new Promise(ok => { try { const q = f(d.transaction('m', mode).objectStore('m')); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); } catch { ok(null); } }); };
  function still(f, px) {
    const k = [f.cx, f.cy, f.w, f.h].map(Math.round).join() + ',' + px + (dark() ? 'd' : 'l'); if (stills.has(k)) return stills.get(k);
    if (!(Date.now() - failed.get(k) < 60000)) { queue.set(k, { f, px, dk: dark() }); clearTimeout(still.t); still.t = setTimeout(work, 60); } return '';
  }
  async function render({ f, px, dk }) {
    const gl = await load(), w = px, h = Math.round(px * f.h / f.w), zoom = Math.log2(M * 2 / 512 / (f.w / px));
    if (!box) { box = document.createElement('div'); document.body.append(box); } box.style.cssText = `position:fixed;left:-3000px;top:0;width:${w}px;height:${h}px;pointer-events:none`;
    if (!shot || shot.dk !== dk) { shot?.map.remove(); shot = { dk, map: new gl.Map({ container: box, style: style(dk), interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio: 1.5, canvasContextAttributes: { preserveDrawingBuffer: true }, center: back(f.cx, f.cy), zoom }) }; }
    const m = shot.map; m.resize(); m.jumpTo({ center: back(f.cx, f.cy), zoom });
    await new Promise((ok, no) => { const t = setTimeout(() => no(new Error('tiempo')), 15000); m.once('idle', () => { clearTimeout(t); ok(); }); m.triggerRepaint(); });
    if (!m.areTilesLoaded() || !navigator.onLine) throw new Error('red');
    return new Promise((ok, no) => m.getCanvas().toBlob(b => b ? ok(b) : no(new Error('blob')), 'image/jpeg', .85));
  }
  async function work() {
    if (busy) return; busy = true;
    while (queue.size) { const [k, job] = [...queue][0]; queue.delete(k); if (stills.has(k)) continue; try { let b = await db('readonly', s => s.get(k)); if (!b) { b = await render(job); db('readwrite', s => s.put(b, k)); } stills.set(k, URL.createObjectURL(b)); onready(); } catch { failed.set(k, Date.now()); } }
    busy = false;
  }

  /* Dibujo del recorrido encima de la imagen */
  function frame(P, ratio = 1.7, pad = .2, min = 420) {
    const Q = P.map(merc), X = Q.map(p => p[0]), Y = Q.map(p => p[1]), a = Math.min(...X), b = Math.max(...X), c = Math.min(...Y), d = Math.max(...Y), k = 1 / Math.cos(P[0][1] * Math.PI / 180);
    let w = Math.max(min * k, b - a) * (1 + pad * 2), h = Math.max(min * k, d - c) * (1 + pad * 2); if (w / h < ratio) w = h * ratio; else h = w / ratio; return { cx: (a + b) / 2, cy: (c + d) / 2, w, h };
  }
  const path = (P, f) => 'M' + P.map(p => { const q = merc(p); return `${(q[0] - f.cx).toFixed(1)} ${(q[1] - f.cy).toFixed(1)}`; }).join('L');
  const paceColor = k => `hsl(${Math.round(18 + Math.min(1, Math.max(0, k)) * 130)} 88% 46%)`;
  function svg(P, o = {}) {
    const f = o.frame || frame(P, o.ratio, o.pad), href = still(f, o.px || 720), dot = (p, cls, k, fill) => { const q = merc(p); return `<circle class="${cls}" cx="${(q[0] - f.cx).toFixed(1)}" cy="${(q[1] - f.cy).toFixed(1)}" r="${(f.w * k).toFixed(1)}"${fill ? ` style="fill:${fill}"` : ''}/>`; };
    let body = '';
    if (P.length > 1) {
      body = `<path class="tr0" d="${path(P, f)}"/>`;
      if (o.paces) { const v = o.paces, lo = Math.min(...v), hi = Math.max(...v), n = 6; for (let i = 0; i < P.length - 1; i += n) { const s = v.slice(i, i + n), m = s.reduce((a, b) => a + b, 0) / (s.length || 1); body += `<path class="tr" style="stroke:${paceColor(1 - (m - lo) / (hi - lo || 1))}" d="${path(P.slice(i, i + n + 1), f)}"/>`; } }
      else body += `<path class="tr${o.draw ? ' draw' : ''}" pathLength="1" d="${path(P, f)}"/>`;
      if (o.pins !== false) body += dot(P.at(-1), 'pin', .017, '#111') + dot(P[0], 'pin', .017, '#1c8a3c');
    }
    return `<svg class="map" viewBox="${[-f.w / 2, -f.h / 2, f.w, f.h].map(x => x.toFixed(1)).join(' ')}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${o.label || 'Mapa del recorrido'}">${href ? `<image href="${href}" x="${(-f.w / 2).toFixed(1)}" y="${(-f.h / 2).toFixed(1)}" width="${f.w.toFixed(1)}" height="${f.h.toFixed(1)}" preserveAspectRatio="none"/>` : ''}${(o.ghosts || []).map(g => `<path class="ghost" d="${path(g, f)}"/>`).join('')}${body}${(o.danger || []).map(g => `<path class="risk" d="${path(g, f)}"/>`).join('')}${(o.dots || []).map(x => dot(...x)).join('')}</svg>`;
  }
  const here = p => [[p, 'me0', .045], [p, 'me', .02]];

  /* Lápiz: un dedo dibuja, dos dedos mueven y acercan el mapa */
  function pen(el, m, cb) {
    const down = new Map(); let P = null, last = null, raf = 0; m.touchZoomRotate.disableRotation(); m.doubleClickZoom.disable();
    const at = e => { const b = el.getBoundingClientRect(); return [(e.clientX - b.left) * el.clientWidth / b.width, (e.clientY - b.top) * el.clientHeight / b.height]; }, geo = q => { const l = m.unproject(q); return [+l.lng.toFixed(6), +l.lat.toFixed(6)]; };
    const show = () => { raf = 0; if (P) cb.move(P); }, drop = () => { P = null; cb.move(null); };
    el.addEventListener('mousedown', e => e.stopPropagation(), true); // con ratón también se dibuja en vez de arrastrar el mapa
    el.addEventListener('pointerdown', e => { if (e.button) return; down.set(e.pointerId, 1); if (down.size > 1) return drop(); if (!cb.ready()) return; try { el.setPointerCapture(e.pointerId); } catch { } last = at(e); P = [geo(last)]; P.px = 0; });
    el.addEventListener('pointermove', e => { if (!P || !down.has(e.pointerId)) return; for (const x of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const q = at(x), d = Math.hypot(q[0] - last[0], q[1] - last[1]); if (d < 4) continue; P.px += d; last = q; P.push(geo(q)); } raf ||= requestAnimationFrame(show); });
    const up = e => { if (!down.delete(e.pointerId) || !P) return; const Q = P, one = (512 * 2 ** m.getZoom()) / (40075016 * Math.cos(Q[0][1] * Math.PI / 180)); P = null; if (e.type === 'pointercancel' && Q.px < 30) return cb.move(null); cb.end(Q, Q.px < 8, 1 / one); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  /* Mapa vivo: seguir la carrera o dibujar una ruta */
  async function live(el, o) {
    const gl = await load(), m = new gl.Map({ container: el, style: style(dark()), center: o.center, zoom: o.zoom || 16, pitch: o.pitch || 0, bearing: o.bearing || 0, attributionControl: false, dragRotate: false, pitchWithRotate: false, cooperativeGestures: !!o.pen }); let ok = false, risks = null; const wait = {};
    const warn = (l, x) => { risks = [l, x]; if (!ok) return; m.getSource('risk').setData({ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: l.map(g => g.map(p => [p[0], p[1]])) } }); m.getSource('cross').setData({ type: 'FeatureCollection', features: x.map(c => ({ type: 'Feature', properties: { c: c.st === 'sin' ? '#e0333c' : '#f0a500' }, geometry: { type: 'Point', coordinates: c.p } })) }); };
    const put = (id, P) => { wait[id] = P; if (ok) m.getSource(id).setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: P.length > 1 ? P.map(p => [p[0], p[1]]) : [] } }); };
    m.on('load', () => {
      const empty = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [] } }, add = (id, s, col, w, op = 1) => m.addLayer({ id, type: 'line', source: s, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': col, 'line-width': w, 'line-opacity': op } });
      m.addSource('plan', { type: 'geojson', data: empty }); m.addSource('risk', { type: 'geojson', data: empty }); m.addSource('cross', { type: 'geojson', data: empty }); m.addSource('trail', { type: 'geojson', data: empty });
      add('plan', 'plan', dark() ? '#86a9e6' : '#4b6fae', 6, .55); add('risk', 'risk', '#e0333c', 7, .9); add('t0', 'trail', dark() ? '#0b0b0c' : '#fff', 10); add('t1', 'trail', '#fb4d0c', 6); m.addLayer({ id: 'cross', type: 'circle', source: 'cross', paint: { 'circle-radius': 7, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } }); ok = true; for (const k in wait) put(k, wait[k]); if (risks) warn(...risks);
    });
    const el2 = document.createElement('div'); el2.className = 'gldot'; el2.innerHTML = '<svg viewBox="-18 -18 36 36"><circle class="me0" r="17"/><path class="arrow" d="M0-11 8 9 0 5-8 9z"/></svg>'; const mark = new gl.Marker({ element: el2, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(o.center).addTo(m);
    const M2 = new Map(); let free = 0; m.on('dragstart', () => { free = Date.now() + 9000; }); if (o.pen) pen(el, m, o.pen);
    return { map: m, put, warn, follow(p, h, north, fast) { mark.setLngLat(p).setRotation(h); if (Date.now() < free) return; m.easeTo({ center: p, bearing: north ? 0 : h, duration: fast ? 0 : 950, easing: t => t }); },
      mates(l) { for (const [k, x] of M2) if (!l.some(q => q.id === k)) { x.remove(); M2.delete(k); } for (const q of l) { let x = M2.get(q.id); if (!x) { const d = document.createElement('div'); d.className = 'matedot'; d.textContent = (q.name || '?').trim()[0].toUpperCase(); d.style.background = /^#[0-9a-f]{6}$/i.test(q.color) ? q.color : '#2f8fff'; x = new gl.Marker({ element: d }).setLngLat(q.p).addTo(m); M2.set(q.id, x); } x.setLngLat(q.p); } },
      end() { m.remove(); } };
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => onready());
  return { svg, frame, here, live, set ready(f) { onready = f; } };
})();
