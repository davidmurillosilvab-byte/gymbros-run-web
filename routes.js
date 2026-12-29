// Rutas a pie y su seguridad. Datos de OpenStreetMap: BRouter calcula caminos, Overpass da calles, cruces y rutas publicadas.
const ROUTER = (() => {
  // Perfil propio: cuánto "cuesta" cada tipo de vía. Autopistas prohibidas; avenidas solo si no queda otra opción.
  const PROFILE = `---context:global
assign validForFoot true
assign turnInstructionMode 1
---context:way
assign turncost 0
assign initialcost 0
assign noise
 switch estimated_noise_class=6 6
 switch estimated_noise_class=5 4.5
 switch estimated_noise_class=4 2.8
 switch estimated_noise_class=3 1.4
 switch estimated_noise_class=2 0.5
 0
assign gray switch estimated_forest_class= 0.2 0
assign base
 switch foot=no|private 10000
 switch and access=no|private not foot=yes|designated|permissive 10000
 switch highway=motorway|motorway_link 10000
 switch route=ferry 10000
 switch highway=trunk|trunk_link 40
 switch highway=primary|primary_link 14
 switch highway=secondary|secondary_link 8
 switch highway=tertiary|tertiary_link 3
 switch highway=steps 3
 switch highway=service 1.5
 switch highway=residential|unclassified|road 1.2
 switch highway=living_street|pedestrian 1.05
 switch highway=footway|path|track|cycleway|bridleway 1
 10000
assign costfactor add base add noise gray
---context:node
assign initialcost
 switch crossing=traffic_signals 25
 switch highway=crossing 60
 0
`;
  const B = 'https://brouter.de/brouter'; let prof = null;
  const profile = () => prof ||= fetch(B + '/profile', { method: 'POST', body: PROFILE, signal: AbortSignal.timeout(12000) }).then(r => r.json()).then(j => { if (j.error || !j.profileid) throw new Error('perfil'); return j.profileid; }).catch(() => { setTimeout(() => { prof = null; }, 60000); return 'hiking-mountain'; });
  // Como mucho tres peticiones a la vez: es un servicio público
  let active = 0; const line = [];
  const slot = async f => { if (active >= 3) await new Promise(ok => line.push(ok)); active++; try { return await f(); } finally { active--; line.shift()?.(); } };
  const KIND = { motorway: 4, motorway_link: 4, trunk: 4, trunk_link: 4, primary: 3, primary_link: 3, secondary: 3, secondary_link: 3, tertiary: 2, tertiary_link: 2, residential: 1, unclassified: 1, road: 1, service: 1, living_street: 1 };
  async function path(P, again) {
    const id = await profile(), r = await slot(() => fetch(`${B}?lonlats=${P.map(p => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join('|')}&profile=${id}&alternativeidx=0&format=geojson`, { signal: AbortSignal.timeout(20000) }));
    if (!r.ok) { if (!again && id.startsWith('custom')) { const t = await r.text(); if (/profile/i.test(t)) { prof = null; return path(P, true); } } throw new Error('ruta'); }
    const f = (await r.json()).features[0], M = f.properties.messages || [], h = M[0] || [], iD = h.indexOf('Distance'), iW = h.indexOf('WayTags'), mix = [0, 0, 0, 0, 0]; // sendero, calle tranquila, calle con tráfico, avenida, vía rápida
    for (const m of M.slice(1)) mix[KIND[(m[iW]?.match(/(?:^| )highway=(\w+)/) || [])[1]] || 0] += +m[iD];
    return { pts: f.geometry.coordinates.map(p => [+p[0].toFixed(6), +p[1].toFixed(6), p[2] ?? null]), dist: +f.properties['track-length'], gain: Math.max(0, +f.properties['filtered ascend'] || 0), mix };
  }
  const cells = P => { const s = new Set(); GEO.sample(P, 25).forEach(p => s.add(`${Math.round(p[0] * 3000)},${Math.round(p[1] * 3000)}`)); return s; };
  const repeat = P => { const T = GEO.sample(P, 25), seen = new Map(); let n = 0; T.forEach((p, i) => { const k = `${Math.round(p[0] * 4000)},${Math.round(p[1] * 4000)}`; if (seen.has(k) && i - seen.get(k) > 6) n++; else seen.set(k, i); }); return n / T.length; };
  const side = d => ['al norte', 'al noreste', 'al este', 'al sureste', 'al sur', 'al suroeste', 'al oeste', 'al noroeste'][Math.round(d / 45) % 8];
  async function loop(from, meters, deg) {
    let r = meters / (2 * Math.PI) * .72, best = null;
    for (let i = 0; i < 3; i++) {
      const c = GEO.move(from, deg, r), via = [120, 240].map(a => GEO.move(c, deg + 180 + a, r)); let x; try { x = await path([from, ...via, from]); } catch (e) { if (best) break; throw e; }
      const off = Math.abs(x.dist - meters) / meters; if (!best || off < best.off) best = { ...x, off, dup: repeat(x.pts) }; if (off < .1) break; r *= Math.min(1.6, Math.max(.5, meters / x.dist));
    }
    return best && { ...best, name: `Vuelta ${side(deg)}`, about: 'Propuesta por calles y senderos tranquilos' };
  }
  const bad = r => !r.mix ? .12 : (r.mix[2] * .25 + r.mix[3] + r.mix[4] * 4) / r.dist; // cuánto pasa por tráfico
  const rank = l => l.sort((a, b) => bad(a) * 3 + a.off + a.dup - bad(b) * 3 - b.off - b.dup);
  function distinct(l) { const out = []; for (const r of l) { r.set ||= cells(r.pts); if (!out.some(q => { let n = 0; r.set.forEach(k => q.set.has(k) && n++); return n / Math.min(r.set.size, q.set.size) > .72; })) out.push(r); } return out; }
  async function around(from, meters, seed = Math.random() * 45) {
    const res = await Promise.allSettled([0, 1, 2, 3, 4, 5, 6, 7].map(i => loop(from, meters, (seed + i * 45) % 360)));
    return distinct(rank(res.map(x => x.value).filter(x => x && x.off < .25 && x.dup < .45))).slice(0, 6);
  }

  /* Lo que ya está publicado cerca: parques y rutas señalizadas */
  const HOSTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
  // Si un servidor falla o tarda más de 6 s, se pregunta también al siguiente y gana el primero que responda
  function over(q) {
    return new Promise((ok, no) => {
      let i = 0, open = 0, done = false, t; const next = () => {
        clearTimeout(t); if (done) return; if (i >= HOSTS.length) { if (!open) no(new Error('overpass')); return; } open++;
        fetch(HOSTS[i++], { method: 'POST', body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(20000) }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(j => { if (j.remark && !j.elements.length) throw new Error('tiempo'); if (!done) { done = true; clearTimeout(t); ok(j.elements); } }).catch(() => { open--; next(); });
        t = setTimeout(next, 6000);
      }; next();
    });
  }
  const area = P => { let s = 0; const k = 111195 ** 2 * Math.cos(P[0][1] * Math.PI / 180); for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += (a[0] - P[0][0]) * (b[1] - P[0][1]) - (b[0] - P[0][0]) * (a[1] - P[0][1]); } return Math.abs(s) / 2 * k; };
  const ll = g => g.map(p => [p.lon, p.lat]);
  function stitch(W) { // une los tramos de una ruta publicada en una sola línea
    const L = W.map(ll).filter(x => x.length > 1); if (!L.length) return null; const out = [...L.shift()];
    while (L.length) { let b = null; L.forEach((s, i) => [[out.at(-1), s[0], 0, 0], [out.at(-1), s.at(-1), 1, 0], [out[0], s.at(-1), 0, 1], [out[0], s[0], 1, 1]].forEach(([p, q, rev, front]) => { const d = GEO.hyp(p, q); if (!b || d < b.d) b = { d, i, rev, front }; })); if (b.d > 60) break; const s = L.splice(b.i, 1)[0]; if (b.rev) s.reverse(); b.front ? out.unshift(...s.slice(0, -1)) : out.push(...s.slice(1)); }
    return out;
  }
  async function published(from, meters) {
    const R = Math.round(Math.min(5000, Math.max(1800, meters * .45))), at = `${from[1].toFixed(4)},${from[0].toFixed(4)}`;
    const E = await over(`[out:json][timeout:25];(way(around:${R},${at})[leisure=park][name];relation(around:${R},${at})[leisure=park][name];)->.p;.p out geom 90;relation(around:${R},${at})[type=route][route~"^(foot|hiking|walking|running|fitness_trail)$"][name];out geom 25;`);
    const parks = [], signed = [];
    for (const e of E) {
      if (e.tags.leisure) { const g = e.geometry ? ll(e.geometry) : stitch(e.members?.filter(m => m.role !== 'inner' && m.geometry).map(m => m.geometry) || []); if (g?.length > 3) { const A = area(g); if (A > 20000) { const c = [g.reduce((t, p) => t + p[0], 0) / g.length, g.reduce((t, p) => t + p[1], 0) / g.length]; parks.push({ name: e.tags.name, g, A, d: GEO.hyp(from, c) }); } } }
      else { const g = stitch(e.members?.filter(m => m.geometry).map(m => m.geometry) || []); if (!g) continue; const d = GEO.length(g); if (d > 800 && d < 26000) signed.push({ name: e.tags.name, g, d }); }
    }
    const jobs = [];
    parks.filter(p => p.d < meters * .55).sort((a, b) => Math.sqrt(b.A) / (400 + b.d) - Math.sqrt(a.A) / (400 + a.d)).slice(0, 5).forEach(p => {
      const L = GEO.length([...p.g, p.g[0]]), near = p.g.reduce((b, q, i) => GEO.hyp(from, q) < GEO.hyp(from, p.g[b]) ? i : b, 0), ring = [...p.g.slice(near), ...p.g.slice(0, near)], T = GEO.sample(ring, Math.max(60, L / 6)).slice(0, 6), laps = Math.max(1, Math.min(6, Math.round((meters - GEO.hyp(from, ring[0]) * 2.6) / (L * 1.1))));
      jobs.push(path([from, ...Array.from({ length: laps }, () => T).flat(), T[0], from]).then(x => ({ ...x, name: p.name, about: laps > 1 ? `Vas al parque y le das ${laps} vueltas` : 'Vas al parque, lo rodeas y vuelves', park: true })));
    });
    signed.filter(s => s.d < meters * 1.6).sort((a, b) => Math.abs(a.d - meters) - Math.abs(b.d - meters)).slice(0, 5).forEach(s => { // sigue el trazado publicado, entrando por el punto más cercano
      const i = s.g.reduce((b, q, i) => GEO.hyp(from, q) < GEO.hyp(from, s.g[b]) ? i : b, 0), closed = GEO.hyp(s.g[0], s.g.at(-1)) < 80, g = closed ? [...s.g.slice(i), ...s.g.slice(0, i + 1)] : i > s.g.length / 2 ? [...s.g].reverse() : s.g, T = GEO.sample(g, Math.max(150, s.d / 12));
      jobs.push(path([from, ...T, ...(closed ? [g.at(-1)] : []), from]).then(x => ({ ...x, name: s.name, about: 'Ruta señalizada, publicada en OpenStreetMap', signed: true })));
    });
    const l = (await Promise.allSettled(jobs)).map(x => x.value).filter(Boolean).map(x => ({ ...x, off: Math.abs(x.dist - meters) / meters, dup: 0 })).filter(x => x.off < .45);
    return distinct(rank(l)).slice(0, 7);
  }
  return { path, around, published, over, bad };
})();

/* ───────── Seguridad de una ruta ───────── */
const SAFE = (() => {
  const BIG = /^(motorway|trunk|primary|secondary)(_link)?$/, FAST = /^(motorway|trunk)/;
  async function check(pts) {
    const S = GEO.sample(pts, 10), o = S[0], kx = 111195 * Math.cos(o[1] * Math.PI / 180), xy = p => [(p[0] - o[0]) * kx, (p[1] - o[1]) * 111195], X = S.map(xy);
    const ln = GEO.sample(pts, pts.length > 1 && S.length > 900 ? 110 : 60).map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(',');
    const E = await ROUTER.over(`[out:json][timeout:25];way(around:28,${ln})[highway~"^(motorway|trunk|primary|secondary)(_link)?$"];out tags geom;way(around:7,${ln})[highway][highway!~"^(motorway|trunk|primary|secondary)(_link)?$"];out tags geom;node(around:32,${ln})[highway~"^(crossing|traffic_signals)$"];out;`);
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
