// Voz grabada: frases neuronales (Kokoro-82M, licencia Apache 2.0) que se encadenan. Si falta una, habla la voz del celular.
const VOICE = (() => {
  let ctx = null, pack = null, name = '', tail = 0, loading = null; const bufs = new Map();
  const unlock = () => { try { if (navigator.audioSession) navigator.audioSession.type = 'transient'; ctx ||= new (self.AudioContext || self.webkitAudioContext)(); if (ctx.state !== 'running') ctx.resume().catch(() => { }); } catch { } };
  // Archivo: 4 bytes con el tamaño del índice, índice JSON { frase: [inicio, largo] } y los MP3 seguidos
  function load(n) {
    if (n === name) return loading; name = n; pack = null; bufs.clear(); if (n === 'sistema') return loading = Promise.resolve();
    return loading = fetch(`voz-${n}.bin`).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(b => { if (name !== n) return; const h = new Uint32Array(b.slice(0, 4))[0]; pack = { idx: JSON.parse(new TextDecoder().decode(b.slice(4, 4 + h))), data: b, at: 4 + h }; }).catch(() => { if (name === n) name = ''; });
  }
  async function buf(k) { if (bufs.has(k)) return bufs.get(k); const [a, l] = pack.idx[k], b = await ctx.decodeAudioData(pack.data.slice(pack.at + a, pack.at + a + l)); bufs.set(k, trim(b)); return bufs.get(k); }
  function trim(b) { const d = b.getChannelData(0); let i = 0, j = d.length - 1; while (i < j && Math.abs(d[i]) < .008) i++; while (j > i && Math.abs(d[j]) < .008) j--; return { b, off: Math.max(0, i / b.sampleRate - .01), len: Math.min(b.duration, (j - i) / b.sampleRate + .05) }; }
  async function say(keys, text) {
    unlock(); await loading; if (ctx && ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => { }), new Promise(r => setTimeout(r, 400))]);
    if (!pack || !ctx || ctx.state !== 'running' || !keys.length || keys.some(k => !pack.idx[k])) return PHONE.say(text);
    try {
      const l = await Promise.all(keys.map(buf)); let t = Math.max(ctx.currentTime + .04, tail);
      l.forEach((x, i) => { const s = ctx.createBufferSource(); s.buffer = x.b; s.connect(ctx.destination); s.start(t, x.off, x.len); t += x.len + (/^(m|h)\d|^total/.test(keys[i]) ? .05 : .2); }); tail = t + .15;
    } catch { PHONE.say(text); }
  }
  const time = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return [...(h ? ['h' + h] : []), ...(m ? ['m' + m] : []), x ? 's' + x : 'exacto']; };
  return { load, unlock, say, time, get ready() { return !!pack; } };
})();
