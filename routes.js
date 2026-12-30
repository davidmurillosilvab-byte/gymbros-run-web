// Rutas a pie y su seguridad. Las calles de la zona se bajan una vez de OpenStreetMap (Overpass) y todo se calcula en el celular.

/* ───────── Consultas a OpenStreetMap ───────── */
const OSM = (() => {
  const HOSTS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  // Si un servidor falla o tarda más de 3 s, se pregunta también al siguiente y gana el primero que responda
  function over(q) {
    return new Promise((ok, no) => {
      let i = 0, open = 0, done = false, t; const next = () => {
        clearTimeout(t); if (done) return; if (i >= HOSTS.length) { if (!open) no(new Error('overpass')); return; } open++;
        fetch(HOSTS[i++], { method: 'POST', body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(25000) }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(j => { if (j.remark && !j.elements.length) throw new Error('tiempo'); if (!done) { done = true; clearTimeout(t); ok(j.elements); } }).catch(() => { open--; next(); });
        t = setTimeout(next, 3000);
      }; next();
    });
  }
  return { over };
})();

/* ───────── Red de calles de la zona, con su propio buscador de caminos ───────── */
const NET = (() => {
  const KIND = { motorway: 4, motorway_link: 4, trunk: 4, trunk_link: 4, primary: 3, primary_link: 3, secondary: 3, secondary_link: 3, tertiary: 2, tertiary_link: 2, residential: 1, unclassified: 1, road: 1, service: 1, living_street: 1 }; // sendero 0, calle tranquila, con tráfico, avenida, vía rápida
  // Cuánto "cuesta" cada metro. Autopistas prohibidas; avenidas solo si no queda otra opción.
  const COST = { trunk: 40, trunk_link: 40, primary: 14, primary_link: 14, secondary: 8, secondary_link: 8, tertiary: 3, tertiary_link: 3, steps: 3, service: 1.5, residential: 1.2, unclassified: 1.2, road: 1.2, living_street: 1.05, pedestrian: 1.05, footway: 1, path: 1, track: 1, cycleway: 1, bridleway: 1 };
  const NOISE = { motorway: 5, trunk: 5, primary: 3.5, secondary: 2 }, CELL = 110;
  const nets = [], pending = new Map(), yes = /^(yes|designated|permissive)$/, wait = () => new Promise(ok => setTimeout(ok));
  function build(E, c, R) {
    const kx = 111195 * Math.cos(c[1] * Math.PI / 180), xy = p => [(p[0] - c[0]) * kx, (p[1] - c[1]) * 111195], X = [], Y = [], adj = [], ids = new Map(), A = [], B = [], L = [], C = [], K = [], big = [], quiet = new Map(), cells = new Map(), marks = new Map();
    const code = p => (Math.round((p[0] - c[0]) * 1e7) + 1e7) * 4e7 + Math.round((p[1] - c[1]) * 1e7) + 1e7, cell = (x, y, s = CELL) => (Math.floor(x / s) + 5000) * 10000 + Math.floor(y / s) + 5000;
    const add = (x, y) => { X.push(x); Y.push(y); adj.push([]); return X.length - 1; }, node = p => { const k = code(p); let n = ids.get(k); if (n === undefined) { ids.set(k, n = add(...xy(p))); } return n; };
    const put = (i, x, y) => { const k = cell(x, y); let s = cells.get(k); if (!s) cells.set(k, s = new Set()); s.add(i); };
    // Primero las avenidas: hacen falta para saber qué calles quedan pegadas a su ruido
    E.forEach((e, i) => {
      if (e.type === 'node') { put(i, ...xy([e.lon, e.lat])); marks.set(code([e.lon, e.lat]), /traffic_signals/.test(e.tags.crossing + e.tags.highway) ? 25 : 60); return; } if (!e.geometry) return;
      const h = e.tags.highway.replace('_link', ''), z = NOISE[h], g = e.geometry.map(q => xy([q.lon, q.lat]));
      for (let j = 1; j < g.length; j++) { const n = Math.ceil(Math.hypot(g[j][0] - g[j - 1][0], g[j][1] - g[j - 1][1]) / 25) || 1; for (let q = 0; q <= n; q++) { const x = g[j - 1][0] + (g[j][0] - g[j - 1][0]) * q / n, y = g[j - 1][1] + (g[j][1] - g[j - 1][1]) * q / n; put(i, x, y); if (z) { const k = cell(x, y, 30); if (!(quiet.get(k) >= z)) quiet.set(k, z); } } }
    });
    const loud = (x, y) => { let z = 0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) z = Math.max(z, quiet.get(cell(x + a * 30, y + b * 30, 30)) || 0); return z; };
    for (const e of E) {
      if (!e.geometry) continue; const T = e.tags, h = T.highway, f = COST[h], ok = yes.test(T.foot || ''); if (!f || /^(no|private)$/.test(T.foot || '') || /^(no|private)$/.test(T.access || '') && !ok) continue;
      const k = KIND[h] || 0; let a = node([e.geometry[0].lon, e.geometry[0].lat]); if (k > 2) big[a] = 1;
      for (let j = 1; j < e.geometry.length; j++) {
        const b = node([e.geometry[j].lon, e.geometry[j].lat]); if (k > 2) big[b] = 1; if (a === b) continue; const d = Math.hypot(X[b] - X[a], Y[b] - Y[a]), n = Math.max(1, Math.round(d / 45)); let s = a; // tramos cortos: el trazo se engancha bien en cualquier punto
        for (let q = 1; q <= n; q++) { const v = q === n ? b : add(X[a] + (X[b] - X[a]) * q / n, Y[a] + (Y[b] - Y[a]) * q / n), i = A.length; if (k > 2) big[v] = 1; A.push(s); B.push(v); L.push(d / n); K.push(k); C.push(f + (k > 2 ? 0 : loud((X[s] + X[v]) / 2, (Y[s] + Y[v]) / 2))); adj[s].push(i); adj[v].push(i); s = v; }
        a = b;
      }
    }
    // Entrar a pie a una avenida: poco si hay semáforo, algo más con cebra, y caro donde no hay paso marcado
    const N = X.length, toll = new Float32Array(N); ids.forEach((n, k) => { const m = marks.get(k); toll[n] = m || (big[n] ? 150 : 0); });
    // Solo la parte conectada más grande: evita quedar encerrado en un parqueadero
    const comp = new Int32Array(N).fill(-1); let main = 0, most = 0; for (let i = 0, id = 0; i < N; i++) if (comp[i] < 0) { let n = 0; const st = [i]; comp[i] = id; while (st.length) { const v = st.pop(); n++; for (const e of adj[v]) { const o = A[e] === v ? B[e] : A[e]; if (comp[o] < 0) { comp[o] = id; st.push(o); } } } if (n > most) { most = n; main = id; } id++; }
    const grid = new Map(); for (let i = 0; i < N; i++) if (comp[i] === main) { const k = cell(X[i], Y[i]); (grid.get(k) || grid.set(k, []).get(k)).push(i); }
    const snap = (p, max = 600) => { const [x, y] = xy(p); let b = -1, bd = max; for (let r = 0; r <= Math.ceil(max / CELL) && (r - 1) * CELL <= bd; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (Math.max(Math.abs(i), Math.abs(j)) === r) for (const n of grid.get(cell(x + i * CELL, y + j * CELL)) || []) { const d = Math.hypot(X[n] - x, Y[n] - y); if (d < bd) { bd = d; b = n; } } return b; };
    const G = new Float64Array(N), F = new Int32Array(N), seen = new Int32Array(N), shut = new Int32Array(N); let turn = 0;
    // A*: `used` encarece lo ya recorrido para no ir y volver por la misma calle; `extra` acerca el camino a un trazo
    function walk(a, b, used, extra) {
      turn++; const hn = [a], hk = [Math.hypot(X[a] - X[b], Y[a] - Y[b])]; G[a] = 0; F[a] = -1; seen[a] = turn;
      const push = (n, k) => { let i = hn.length; while (i) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hn[i] = hn[p]; hk[i] = hk[p]; i = p; } hn[i] = n; hk[i] = k; };
      const pop = () => { const r = hn[0], n = hn.pop(), k = hk.pop(), z = hn.length; if (z) { let i = 0; for (;;) { let q = i * 2 + 1; if (q >= z) break; if (q + 1 < z && hk[q + 1] < hk[q]) q++; if (hk[q] >= k) break; hn[i] = hn[q]; hk[i] = hk[q]; i = q; } hn[i] = n; hk[i] = k; } return r; };
      while (hn.length) {
        const v = pop(); if (v === b) break; if (shut[v] === turn) continue; shut[v] = turn;
        for (const e of adj[v]) { const o = A[e] === v ? B[e] : A[e]; if (shut[o] === turn) continue; const g = G[v] + (extra ? L[e] * extra(e) : L[e] * C[e] * (used?.[e] ? 3 : 1) + (K[e] < 3 ? toll[o] : 0)); if (seen[o] !== turn || g < G[o]) { G[o] = g; F[o] = e; seen[o] = turn; push(o, g + Math.hypot(X[o] - X[b], Y[o] - Y[b])); } }
      }
      if (seen[b] !== turn) return null; const out = []; for (let v = b; v !== a;) { const e = F[v]; out.push([v, e]); v = A[e] === v ? B[e] : A[e]; } return out.reverse();
    }
    const at = n => [+(c[0] + X[n] / kx).toFixed(6), +(c[1] + Y[n] / 111195).toFixed(6), null];
    function route(P) {
      const S = P.map(p => snap(p)); if (S.some(n => n < 0)) return null; const used = new Uint8Array(A.length), pts = [at(S[0])], mix = [0, 0, 0, 0, 0]; let dist = 0;
      for (let i = 1; i < S.length; i++) { if (S[i] === S[i - 1]) continue; const w = walk(S[i - 1], S[i], used); if (!w) return null; for (const [n, e] of w) { pts.push(at(n)); dist += L[e]; mix[K[e]] += L[e]; used[e] = 1; } } return pts.length > 1 ? { pts, dist, gain: 0, mix } : null;
    }
    // Lleva un trazo hecho con el dedo a las calles que tiene debajo. Donde no hay calle, o seguirla sería un rodeo, deja el trazo.
    function fit(P) {
      const NEAR = 45, Q = GEO.sample(P, 25); if (GEO.hyp(Q.at(-1), P.at(-1)) > 8) Q.push(P.at(-1)); const pts = [], es = []; let a = snap(Q[0], NEAR), i = 0;
      const push = (n, p, l, k) => { if (pts.length) es.push([l, k]); pts.push([n, p]); }; push(a, a < 0 ? Q[0] : at(a));
      while (i < Q.length - 1) {
        let j = Math.min(Q.length - 1, i + 6); if (Q.length - 1 - j < 3) j = Q.length - 1; let b = snap(Q[j], NEAR); while (b < 0 && j < Q.length - 1 && j < i + 14) b = snap(Q[++j], NEAR);
        const W = Q.slice(Math.max(0, i - 1), j + 2).map(xy), far = GEO.length(Q.slice(i, j + 1));
        let w = a < 0 || b < 0 ? null : a === b ? [] : walk(a, b, null, e => { const x = (X[A[e]] + X[B[e]]) / 2, y = (Y[A[e]] + Y[B[e]]) / 2; let d = 1e9; for (let q = 1; q < W.length; q++) { const dx = W[q][0] - W[q - 1][0], dy = W[q][1] - W[q - 1][1], k = Math.max(0, Math.min(1, ((x - W[q - 1][0]) * dx + (y - W[q - 1][1]) * dy) / (dx * dx + dy * dy || 1))); d = Math.min(d, Math.hypot(x - W[q - 1][0] - dx * k, y - W[q - 1][1] - dy * k)); } return 1 + Math.min(d, 90) ** 2 / 120; });
        if (w && w.reduce((s, [, e]) => s + L[e], 0) > far * 1.6 + 70) w = null;
        if (w) for (const [n, e] of w) push(n, at(n), L[e], K[e]); else for (let q = i + 1; q <= j; q++) { const end = q === j && b >= 0, p = end ? at(b) : Q[q]; push(end ? b : -1, p, GEO.hyp(pts.at(-1)[1], p), 0); }
        a = b; i = j;
      }
      // Quita los picos cortos: entrar y salir de una esquina que solo servía de apoyo. Una ida y vuelta larga sí se respeta.
      for (let again = true; again;) { again = false; for (let i = 1; i < pts.length - 1; i++) { let k = 0, s = 0; while (i - k - 1 >= 0 && i + k + 1 < pts.length && pts[i - k - 1][0] >= 0 && pts[i - k - 1][0] === pts[i + k + 1][0]) { s += es[i - k - 1][0]; k++; } if (k && s < 170) { pts.splice(i - k + 1, k * 2); es.splice(i - k, k * 2); again = true; break; } } }
      const mix = [0, 0, 0, 0, 0]; let dist = 0; for (const [l, k] of es) { dist += l; mix[k] += l; } return pts.length > 1 ? { pts: pts.map(([, p]) => [p[0], p[1], null]), dist, gain: 0, mix } : null;
    }
    const covers = P => P.every(p => { const [x, y] = xy(p); return Math.hypot(x, y) < R - 40; });
    const nearby = P => { const s = new Set(); for (const p of GEO.sample(P, 60)) { const [x, y] = xy(p); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const i of cells.get(cell(x + a * CELL, y + b * CELL)) || []) s.add(i); } return [...s].map(i => E[i]); };
    return { c, R, N, route, fit, covers, nearby };
  }
  // Trae (o reutiliza) las calles alrededor de un punto
  function load(c, R) {
    R = Math.round(Math.min(4600, Math.max(900, R))); const have = nets.find(n => GEO.hyp(n.c, c) + R <= n.R + 250); if (have) return Promise.resolve(have);
    const o = [+c[0].toFixed(3), +c[1].toFixed(3)], k = o + ',' + R; if (pending.has(k)) return pending.get(k);
    const at = `(around:${R},${o[1]},${o[0]})`, less = R > 3300 ? '[highway!=service][footway!~"^(sidewalk|crossing)$"]' : R > 2000 ? '[highway!=service]' : '';
    const job = OSM.over(`[out:json][timeout:25];(way${at}[highway][highway!~"^(construction|proposed|corridor|elevator|raceway|platform)$"]${less};node${at}[highway~"^(crossing|traffic_signals)$"];);out tags geom;`).then(E => { if (E.length < 5) throw new Error('vacio'); const n = build(E, o, R); nets.unshift(n); nets.length = Math.min(nets.length, 2); return n; }).finally(() => pending.delete(k));
    pending.set(k, job); return job;
  }
  return { load, wait, covering: P => nets.find(n => n.covers(P)) };
})();

const ROUTER = (() => {
  const over = OSM.over;
  // Plan B si no se pudieron bajar las calles: un servicio público calcula el camino
  async function far(P) {
    const r = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${P.map(p => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(';')}?overview=full&geometries=geojson&continue_straight=true`, { signal: AbortSignal.timeout(9000) }); if (!r.ok) throw new Error('ruta');
    const x = (await r.json()).routes[0]; return { pts: x.geometry.coordinates.map(p => [+p[0].toFixed(6), +p[1].toFixed(6), null]), dist: x.distance, gain: 0, mix: null };
  }
  async function path(P, net = NET.covering(P)) { if (net) { const r = net.route(P); if (r) return r; throw new Error('ruta'); } return far(P); }
  // Altura del terreno, en una sola consulta para varias rutas. Si falla, la ruta sirve igual.
  async function climb(l) {
    l = l.filter(r => r.pts.some(p => p[2] == null)); if (!l.length) return; const S = l.map(r => { const s = GEO.sample(r.pts, Math.max(50, r.dist / 150)); s.step = Math.max(50, r.dist / 150); return s; });
    try {
      const r = await fetch('https://valhalla1.openstreetmap.de/height', { method: 'POST', body: JSON.stringify({ shape: S.flat().map(p => ({ lat: +p[1].toFixed(5), lon: +p[0].toFixed(5) })) }), signal: AbortSignal.timeout(5000) }); if (!r.ok) return; const H = (await r.json()).height; let i = 0;
      l.forEach((x, k) => { const h = H.slice(i, i += S[k].length); if (h.some(v => v == null)) return; const v = GEO.smooth(h); let d = 0; x.pts.forEach((p, j) => { if (j) d += GEO.hyp(x.pts[j - 1], p); const a = Math.min(v.length - 1, d / S[k].step), b = Math.floor(a); p[2] = +(v[b] + ((v[b + 1] ?? v[b]) - v[b]) * (a - b)).toFixed(1); }); x.gain = GEO.gain(v, 4); });
    } catch { }
  }
  const cells = P => { const s = new Set(); GEO.sample(P, 25).forEach(p => s.add(`${Math.round(p[0] * 3000)},${Math.round(p[1] * 3000)}`)); return s; };
  const repeat = P => { const T = GEO.sample(P, 25), seen = new Map(); let n = 0; T.forEach((p, i) => { const k = `${Math.round(p[0] * 4000)},${Math.round(p[1] * 4000)}`; if (seen.has(k) && i - seen.get(k) > 6) n++; else seen.set(k, i); }); return n / T.length; };
  const side = d => ['al norte', 'al noreste', 'al este', 'al sureste', 'al sur', 'al suroeste', 'al oeste', 'al noroeste'][Math.round(d / 45) % 8];
  async function loop(from, meters, deg, net) {
    // Hasta 11 km la salida queda en el borde de la vuelta; más larga, en el centro, para no alejarte tanto
    const wide = meters > 11000; let r = wide ? meters / 7.6 : meters / (2 * Math.PI) * .74, best = null;
    for (let i = 0; i < (net ? 5 : 2); i++) {
      const c = GEO.move(from, deg, r), via = wide ? [0, 80, 160].map(a => GEO.move(from, deg + a, r)) : [120, 240].map(a => GEO.move(c, deg + 180 + a, r)); let x; try { x = await path([from, ...via, from], net); } catch (e) { if (best || net) break; throw e; }
      const off = Math.abs(x.dist - meters) / meters; if (!best || off < best.off) best = { ...x, off, dup: repeat(x.pts) }; if (off < .07) break; r *= Math.min(1.5, Math.max(.55, meters / x.dist));
    }
    return best && { ...best, name: `Vuelta ${side(deg)}`, about: 'Propuesta por calles y senderos tranquilos' };
  }
  const bad = r => !r.mix ? .12 : (r.mix[2] * .25 + r.mix[3] + r.mix[4] * 4) / r.dist; // cuánto pasa por tráfico
  const worth = r => (r.safe ? (100 - r.safe.score) / 60 : bad(r) * 3) + r.off + r.dup, rank = l => l.sort((a, b) => worth(a) - worth(b));
  // Con las calles ya en el celular, revisar la seguridad no cuesta nada: se hace antes de ordenar
  async function vet(l, net) { if (net) for (const r of l) { if (net.covers(r.pts)) r.safe = await SAFE.check(r.pts).catch(() => undefined); await NET.wait(); } return l; }
  function distinct(l) { const out = []; for (const r of l) { r.set ||= cells(r.pts); if (!out.some(q => { let n = 0; r.set.forEach(k => q.set.has(k) && n++); return n / Math.min(r.set.size, q.set.size) > .72; })) out.push(r); } return out; }
  const reach = m => m > 11000 ? m * .2 + 500 : m * .3 + 300;
  async function around(from, meters, seed = Math.random() * 30) {
    const net = await NET.load(from, reach(meters)).catch(() => null), res = [];
    if (net) for (let i = 0; i < 12; i++) { res.push(await loop(from, meters, (seed + i * 30) % 360, net).catch(() => null)); await NET.wait(); }
    else res.push(...(await Promise.allSettled([0, 1, 2, 3].map(i => loop(from, meters, (seed + i * 90) % 360)))).map(x => x.value));
    const l = distinct(rank(await vet(res.filter(x => x && x.off < .25 && x.dup < .45), net))).slice(0, 6); await climb(l); return l;
  }

  /* Lo que ya está publicado cerca: parques y rutas señalizadas */
  const area = P => { let s = 0; const k = 111195 ** 2 * Math.cos(P[0][1] * Math.PI / 180); for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += (a[0] - P[0][0]) * (b[1] - P[0][1]) - (b[0] - P[0][0]) * (a[1] - P[0][1]); } return Math.abs(s) / 2 * k; };
  const ll = g => g.map(p => [p.lon, p.lat]);
  function stitch(W) { // une los tramos de una ruta publicada en una sola línea
    const L = W.map(ll).filter(x => x.length > 1); if (!L.length) return null; const out = [...L.shift()];
    while (L.length) { let b = null; L.forEach((s, i) => [[out.at(-1), s[0], 0, 0], [out.at(-1), s.at(-1), 1, 0], [out[0], s.at(-1), 0, 1], [out[0], s[0], 1, 1]].forEach(([p, q, rev, front]) => { const d = GEO.hyp(p, q); if (!b || d < b.d) b = { d, i, rev, front }; })); if (b.d > 60) break; const s = L.splice(b.i, 1)[0]; if (b.rev) s.reverse(); b.front ? out.unshift(...s.slice(0, -1)) : out.push(...s.slice(1)); }
    return out;
  }
  async function published(from, meters) {
    const R = Math.round(Math.min(4000, Math.max(1200, reach(meters) - 100))), at = `${from[1].toFixed(4)},${from[0].toFixed(4)}`;
    const [E, net] = await Promise.all([over(`[out:json][timeout:25];(way(around:${R},${at})[leisure=park][name];relation(around:${R},${at})[leisure=park][name];)->.p;.p out geom 90;relation(around:${R},${at})[type=route][route~"^(foot|hiking|walking|running|fitness_trail)$"][name];out geom 25;`), NET.load(from, reach(meters)).catch(() => null)]);
    const parks = [], signed = [];
    for (const e of E) {
      if (e.tags.leisure) { const g = e.geometry ? ll(e.geometry) : stitch(e.members?.filter(m => m.role !== 'inner' && m.geometry).map(m => m.geometry) || []); if (g?.length > 3) { const A = area(g); if (A > 20000) { const c = [g.reduce((t, p) => t + p[0], 0) / g.length, g.reduce((t, p) => t + p[1], 0) / g.length]; parks.push({ name: e.tags.name, g, A, d: GEO.hyp(from, c) }); } } }
      else { const g = stitch(e.members?.filter(m => m.geometry).map(m => m.geometry) || []); if (!g) continue; const d = GEO.length(g); if (d > 800 && d < 26000) signed.push({ name: e.tags.name, g, d }); }
    }
    const jobs = [];
    parks.filter(p => p.d < meters * .55).sort((a, b) => Math.sqrt(b.A) / (400 + b.d) - Math.sqrt(a.A) / (400 + a.d)).slice(0, 5).forEach(p => {
      const L = GEO.length([...p.g, p.g[0]]), near = p.g.reduce((b, q, i) => GEO.hyp(from, q) < GEO.hyp(from, p.g[b]) ? i : b, 0), ring = [...p.g.slice(near), ...p.g.slice(0, near)], T = GEO.sample(ring, Math.max(60, L / 6)).slice(0, 6), laps = Math.max(1, Math.min(6, Math.round((meters - GEO.hyp(from, ring[0]) * 2.6) / (L * 1.1))));
      jobs.push(path([from, ...Array.from({ length: laps }, () => T).flat(), T[0], from], net || undefined).then(x => ({ ...x, name: p.name, about: laps > 1 ? `Vas al parque y le das ${laps} vueltas` : 'Vas al parque, lo rodeas y vuelves', park: true })));
    });
    signed.filter(s => s.d < meters * 1.6).sort((a, b) => Math.abs(a.d - meters) - Math.abs(b.d - meters)).slice(0, 5).forEach(s => { // sigue el trazado publicado, entrando por el punto más cercano
      const i = s.g.reduce((b, q, i) => GEO.hyp(from, q) < GEO.hyp(from, s.g[b]) ? i : b, 0), closed = GEO.hyp(s.g[0], s.g.at(-1)) < 80, g = closed ? [...s.g.slice(i), ...s.g.slice(0, i + 1)] : i > s.g.length / 2 ? [...s.g].reverse() : s.g, T = GEO.sample(g, Math.max(150, s.d / 12));
      jobs.push(path([from, ...T, ...(closed ? [g.at(-1)] : []), from], net || undefined).then(x => ({ ...x, name: s.name, about: 'Ruta señalizada, publicada en OpenStreetMap', signed: true })));
    });
    const l = (await Promise.allSettled(jobs)).map(x => x.value).filter(Boolean).map(x => ({ ...x, off: Math.abs(x.dist - meters) / meters, dup: 0 })).filter(x => x.off < .45);
    const out = distinct(rank(await vet(l, net))).slice(0, 7); await climb(out); return out;
  }
  const box = P => { const X = P.map(p => p[0]), Y = P.map(p => p[1]), c = [(Math.min(...X) + Math.max(...X)) / 2, (Math.min(...Y) + Math.max(...Y)) / 2]; return [c, Math.max(...P.map(p => GEO.hyp(c, p)))]; };
  async function fit(P) { let n = NET.covering(P); if (!n) { const [c, d] = box(P); if (d > 4300) return null; n = await NET.load(c, d + 700); } return n.fit(P); }
  return { path, around, published, over, bad, climb, fit, prepare: (from, meters) => NET.load(from, reach(meters)).catch(() => { }) };
})();

/* ───────── Seguridad de una ruta ───────── */
const SAFE = (() => {
  const BIG = /^(motorway|trunk|primary|secondary)(_link)?$/, FAST = /^(motorway|trunk)/;
  async function check(pts) {
    const S = GEO.sample(pts, 10), o = S[0], kx = 111195 * Math.cos(o[1] * Math.PI / 180), xy = p => [(p[0] - o[0]) * kx, (p[1] - o[1]) * 111195], X = S.map(xy);
    const ln = GEO.sample(pts, pts.length > 1 && S.length > 900 ? 110 : 60).map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(',');
    const net = NET.covering(S), E = net ? net.nearby(S) : await ROUTER.over(`[out:json][timeout:25];way(around:28,${ln})[highway~"^(motorway|trunk|primary|secondary)(_link)?$"];out tags geom;way(around:7,${ln})[highway][highway!~"^(motorway|trunk|primary|secondary)(_link)?$"];out tags geom;node(around:32,${ln})[highway~"^(crossing|traffic_signals)$"];out;`);
    const ways = [], nodes = [], G = new Map(), C = 40, cell = (x, y) => Math.floor(x / C) + ',' + Math.floor(y / C);
    for (const e of E) { if (e.type === 'node') { nodes.push({ p: xy([e.lon, e.lat]), t: e.tags }); continue; } if (!e.geometry) continue; const w = { t: e.tags, big: BIG.test(e.tags.highway) }; ways.push(w); const g = e.geometry.map(q => xy([q.lon, q.lat])); for (let i = 1; i < g.length; i++) { const s = { a: g[i - 1], b: g[i], w }, L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), n = Math.ceil(L / 25) || 1, used = new Set(); for (let j = 0; j <= n; j++) { const k = cell(s.a[0] + (s.b[0] - s.a[0]) * j / n, s.a[1] + (s.b[1] - s.a[1]) * j / n); if (!used.has(k)) { used.add(k); (G.get(k) || G.set(k, []).get(k)).push(s); } } } }
    const near = p => { const out = new Set(), i = Math.floor(p[0] / C), j = Math.floor(p[1] / C); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const s of G.get((i + a) + ',' + (j + b)) || []) out.add(s); return out; };
    const dist = (p, s) => { const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], k = Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - s.a[0] - dx * k, p[1] - s.a[1] - dy * k); };
    const angle = (u, v) => { const a = Math.abs(Math.atan2(u[1], u[0]) - Math.atan2(v[1], v[0])) % Math.PI; return Math.min(a, Math.PI - a) * 180 / Math.PI; };
    const label = t => t.name || t.ref || (FAST.test(t.highway) ? 'una vía rápida' : 'una avenida sin nombre'), level = t => (parseFloat(t.layer) || 0) + (t.bridge && t.bridge !== 'no' ? .5 : 0) - (t.tunnel && t.tunnel !== 'no' ? .5 : 0);
    const lit = { yes: 0, no: 0, unk: 0 }, run = [], cross = [];
    for (let i = 0; i < X.length; i++) {
      const p = X[i], q = X[Math.min(X.length - 1, i + 1)], r = X[Math.max(0, i - 1)], dir = [q[0] - r[0], q[1] - r[1]]; let on = null, side = null, bo = 9, bs = 24;
      for (const s of near(p)) { const d = dist(p, s), par = angle(dir, [s.b[0] - s.a[0], s.b[1] - s.a[1]]) < 28; if (par && d < bo) { bo = d; on = s; } if (s.w.big && par && d < bs) { bs = d; side = s; } }
      const t = on?.w.t, L = t?.lit; L && L !== 'no' ? lit.yes++ : L === 'no' ? lit.no++ : lit.unk++;
      // "Por" la avenida: el camino más cercano es la propia avenida. "Junto": va por acera o sendero pegado a ella.
      run.push(side && Math.abs(level(side.w.t) - level(t || {})) < .5 ? { n: label(side.w.t), por: on === side || on?.w.big, fast: FAST.test(side.w.t.highway), walk: on?.w.big ? /both|left|right|yes|separate/.test([t.sidewalk, t['sidewalk:both'], t['sidewalk:left'], t['sidewalk:right']].join()) : true } : null);
      if (i) for (const s of near(p)) if (s.w.big) { // cruce geométrico entre mi paso y la avenida
        const a = r, d1 = [p[0] - a[0], p[1] - a[1]], d2 = [s.b[0] - s.a[0], s.b[1] - s.a[1]], den = d1[0] * d2[1] - d1[1] * d2[0]; if (Math.abs(den) < 1e-6 || angle(d1, d2) < 25) continue; const u = ((s.a[0] - a[0]) * d2[1] - (s.a[1] - a[1]) * d2[0]) / den, v = ((s.a[0] - a[0]) * d1[1] - (s.a[1] - a[1]) * d1[0]) / den; if (u < 0 || u >= 1 || v < 0 || v > 1) continue;
        const c = [a[0] + d1[0] * u, a[1] + d1[1] * u], mine = [...near(c)].filter(z => !z.w.big && dist(c, z) < 9).sort((y, z) => dist(c, y) - dist(c, z))[0]; let st = 'sin';
        if (Math.abs(level(s.w.t) - level(mine?.w.t || {})) >= .5) st = 'puente'; else for (const n of nodes) { const d = Math.hypot(n.p[0] - c[0], n.p[1] - c[1]), k = n.t; if (d > 32) continue; if (k.crossing === 'traffic_signals' || k['crossing:signals'] === 'yes' || k.highway === 'traffic_signals' && k.crossing !== 'no') { st = 'semaforo'; break; } if (d < 24 && k.highway === 'crossing' && !/unmarked|no/.test(k.crossing || '') && k['crossing:markings'] !== 'no') st = 'cebra'; }
        cross.push({ n: label(s.w.t), st, i, fast: FAST.test(s.w.t.highway), p: S[i].slice(0, 2).map(x => +x.toFixed(6)) });
      }
    }
    // Las dos calzadas de una avenida son un solo cruce: se queda el peor dato
    const W = { sin: 3, cebra: 2, semaforo: 1, puente: 0 }, X2 = []; for (const c of cross) { const l = X2.at(-1); if (l && (c.i - l.i) * 10 < 50) { if (W[c.st] > W[l.st]) l.st = c.st; if (/sin nombre|vía rápida/.test(l.n)) l.n = c.n; l.i = c.i; l.fast ||= c.fast; } else X2.push({ ...c }); }
    // Tramos seguidos junto a la misma avenida, de 60 m o más
    const T = []; let cur = null, gap = 0; run.forEach((v, i) => { if (v && cur && cur.n === v.n && gap < 4) { cur.b = i; cur.por += v.por ? 1 : 0; cur.nowalk += v.walk ? 0 : 1; gap = 0; } else if (v) { if (cur) T.push(cur); cur = { n: v.n, a: i, b: i, por: v.por ? 1 : 0, nowalk: v.walk ? 0 : 1, fast: v.fast }; gap = 0; } else if (cur && ++gap >= 4) { T.push(cur); cur = null; } }); if (cur) T.push(cur);
    const av = T.map(t => ({ n: t.n, m: (t.b - t.a + 1) * 10, at: t.a * 10, por: t.por > (t.b - t.a + 1) / 2, nowalk: t.nowalk > 3, fast: t.fast })).filter(t => t.m >= 60), D = GEO.length(pts), k5 = Math.max(1, D / 5000);
    const por = av.filter(t => t.por).reduce((s, t) => s + t.m, 0), jun = av.filter(t => !t.por).reduce((s, t) => s + t.m, 0), xs = X2.map(({ i, ...c }) => ({ ...c, at: i * 10 })), n = st => xs.filter(c => c.st === st).length;
    const score = Math.round(Math.max(0, 100 - por / D * 160 - jun / D * 90 - av.filter(t => t.nowalk).length * 6 / k5 - av.filter(t => t.fast).length * 5 / k5 - (n('sin') * 9 + n('cebra') * 3 + n('semaforo') * 1.2) / k5)), tl = lit.yes + lit.no + lit.unk;
    return { v: 1, score, av, xs, por, jun, lit: { yes: Math.round(lit.yes / tl * 100), no: Math.round(lit.no / tl * 100) }, few: ways.length < 5 };
  }
  const level = r => { const s = r.safe?.score ?? Math.round(100 - ROUTER.bad(r) * 160); return s >= 78 ? ['good', 'Tranquila'] : s >= 55 ? ['mid', 'Con precaución'] : ['low', 'Con mucho tráfico']; };
  return { check, level };
})();
