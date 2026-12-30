// Puente con el celular: GPS, voz, vibración y copia de seguridad. En un navegador usa lo que haya disponible.
const PHONE = (() => {
  const C = self.capacitorExports?.Capacitor || self.Capacitor, native = !!C?.isNativePlatform?.(), os = native ? C.getPlatform() : 'web';
  const plug = n => native ? (self.capacitorExports?.registerPlugin || C.registerPlugin)(n) : null;
  const BG = plug('BackgroundGeolocation'), TTS = plug('TextToSpeech'), HAP = plug('Haptics'), PREF = plug('Preferences'), NOTE = os === 'android' ? plug('LocalNotifications') : null;

  // Entrega lecturas { p:[lng,lat], acc, alt, t }. Con background sigue con la pantalla apagada.
  function watch(cb, fail, background) {
    let off = false, id;
    if (native) {
      BG.addWatcher({ requestPermissions: true, stale: false, distanceFilter: 0, ...(background ? { backgroundTitle: 'Gymbros Run', backgroundMessage: 'Grabando tu carrera' } : {}) }, (l, e) => {
        if (off) return; if (e) return fail(e.code === 'NOT_AUTHORIZED' ? 'denied' : 'error');
        if (l) cb({ p: [l.longitude, l.latitude], acc: l.accuracy ?? 99, alt: l.altitude, t: l.time || Date.now() });
      }).then(x => { id = x; if (off) BG.removeWatcher({ id }); }).catch(() => fail('error'));
      return () => { off = true; if (id) BG.removeWatcher({ id }); };
    }
    if (!navigator.geolocation) { setTimeout(() => fail('none')); return () => { }; }
    id = navigator.geolocation.watchPosition(l => cb({ p: [l.coords.longitude, l.coords.latitude], acc: l.coords.accuracy, alt: l.coords.altitude, t: l.timestamp }), e => { if (e.code !== 3) fail(e.code === 1 ? 'denied' : 'error'); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    return () => navigator.geolocation.clearWatch(id);
  }
  const once = () => new Promise((ok, no) => { let best, stop; const end = () => { clearTimeout(t); clearTimeout(soon); stop?.(); best ? ok(best) : no('error'); }, t = setTimeout(end, 9000), soon = setTimeout(() => { if (best?.acc < 150) end(); else soon2 = true; }, 2500); let soon2 = false; stop = watch(f => { if (!best || f.acc < best.acc) best = f; if (f.acc < 40 || soon2 && f.acc < 150) setTimeout(end); }, e => { clearTimeout(t); clearTimeout(soon); setTimeout(() => stop?.()); no(e); }); });
  const askNotify = async () => { try { await NOTE?.requestPermissions(); } catch { } };
  const settings = () => native ? BG.openSettings() : null;
  function say(text) {
    if (TTS) return void TTS.speak({ text, lang: 'es-ES', rate: 1.05, category: 'playback', queueStrategy: 1 }).catch(() => { });
    try { const u = new SpeechSynthesisUtterance(text); u.lang = 'es'; speechSynthesis.speak(u); } catch { }
  }
  function buzz(p) { if (HAP) return void HAP.vibrate({ duration: Array.isArray(p) ? 300 : Math.max(20, p) }).catch(() => { }); try { navigator.vibrate?.(p); } catch { } }
  // iOS puede vaciar localStorage si falta espacio; Preferences no.
  const backup = (k, v) => { PREF?.set({ key: k, value: v }).catch(() => { }); };
  const restore = async k => { try { return (await PREF?.get({ key: k }))?.value || null; } catch { return null; } };
  return { native, os, watch, once, askNotify, settings, say, buzz, backup, restore };
})();

// Medidor: convierte lecturas ruidosas del GPS en distancia, tiempo y recorrido.
// Trabaja sobre el objeto de la carrera para poder guardarlo y recuperarlo tal cual.
const METER = (() => {
  const STEP = 40, MAXV = 9; // m entre puntos guardados; m/s que ya no son de alguien corriendo
  const fresh = () => ({ dist: 0, time: 0, seg: 0, acc: 0, track: [], v: 0, h: 0, a: null, k: null, pos: null, alt: null, odd: 0, gps: 'wait' });
  function smooth(L, f) { // filtro de Kalman en una dimensión, suficiente para posición
    const K = L.k, q = 3; if (!K || f.t - K.t > 15000) { L.k = { p: f.p, v: f.acc ** 2, t: f.t }; return f.p; }
    const dt = Math.max(0, (f.t - K.t) / 1000), v = K.v + dt * q * q, g = v / (v + f.acc ** 2);
    L.k = { p: [K.p[0] + (f.p[0] - K.p[0]) * g, K.p[1] + (f.p[1] - K.p[1]) * g], v: v * (1 - g), t: f.t }; return L.k.p;
  }
  function fix(L, f, auto) {
    L.gps = f.acc <= 12 ? 'good' : f.acc <= 35 ? 'ok' : 'bad'; if (f.acc > 35 || L.a && f.t <= L.a.t) return false;
    if (L.k && GEO.hyp(L.k.p, f.p) > Math.max(1, (f.t - L.k.t) / 1000) * MAXV + f.acc * 2) { // salto imposible: se ignora salvo que insista
      if (++L.odd < 5) return false; L.k = null; L.a = null;
    }
    L.odd = 0; const p = smooth(L, f); L.pos = p; if (f.alt != null) L.alt = L.alt == null ? f.alt : L.alt * .85 + f.alt * .15;
    const alt = L.alt == null ? null : Math.round(L.alt * 10) / 10;
    if (!L.a) { L.a = { p, t: f.t }; if (!L.track.length) L.track.push([...p, 0, alt]); return true; }
    const d = GEO.hyp(L.a.p, p), dt = (f.t - L.a.t) / 1000, min = Math.max(4, Math.min(10, f.acc * .5));
    if (d < min) { if (auto && dt > 7 && L.state === 'run') { L.state = 'auto'; L.v = 0; } return false; }
    // Al volver de una parada solo cuenta el tiempo que tomó ese primer tramo
    const eff = auto && (L.state === 'auto' || d / dt < .6) ? Math.min(dt, d / 2) : dt, a = L.a.p; let used = 0;
    while (L.seg + d - used >= STEP) {
      const k = STEP - L.seg, q = (used += k) / d; L.track.push([+(a[0] + (p[0] - a[0]) * q).toFixed(6), +(a[1] + (p[1] - a[1]) * q).toFixed(6), Math.round((L.acc + eff * k / d) * 100) / 100, alt]); L.acc = 0; L.seg = 0;
    }
    L.seg += d - used; L.acc += eff * (d - used) / d; L.dist += d; L.time += eff; L.v = L.v ? L.v * .65 + d / eff * .35 : d / eff; L.h = GEO.bearing(a, p); L.a = { p, t: f.t }; if (L.state === 'auto') L.state = 'run';
    return true;
  }
  // Tiempo en pantalla: incluye lo que va desde la última lectura
  const clock = (L, auto) => L.time + (L.state === 'run' && L.a ? Math.max(0, Math.min((Date.now() - L.a.t) / 1000, auto ? 7 : 1e9)) : 0);
  return { STEP, fresh, fix, clock };
})();
