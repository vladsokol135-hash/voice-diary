// TinyASR (WebAssembly). API: https://github.com/dkaraush/tinyasr/blob/main/include/tinyasr.h
const BEAM = 1;
let x, models = 0, session = 0;
const mem = () => new Uint8Array(x.memory.buffer);
const str = (p) => { if (!p) return ''; const m = mem(); return new TextDecoder().decode(m.subarray(p, m.indexOf(0, p))); };
function put(bytes) { const p = x.tinyasr_alloc(bytes.length); mem().set(bytes, p); return [p, bytes.length]; }
const free = ([p, n]) => x.tinyasr_dealloc(p, n);
function withErr(fn) {
  const err = x.tinyasr_alloc(512);
  mem()[err] = 0;
  const r = fn(err, 512), text = str(err);
  x.tinyasr_dealloc(err, 512);
  if (!r) throw new Error(text || 'Ошибка распознавания');
  return r;
}
const events = (p) => postMessage({ type: 'events', events: JSON.parse(str(p) || '[]') });
function drop() { if (session) x.tinyasr_session_free(session); session = 0; }

const on = {
  init({ wasm, model, vad, para }) {
    x = new WebAssembly.Instance(new WebAssembly.Module(wasm), { env: { now: () => performance.now() / 1000 } }).exports;
    const m = put(new Uint8Array(model)), v = put(new Uint8Array(vad));
    models = withErr((e, n) => x.tinyasr_load(...m, ...v, e, n));
    free(m); free(v);
    const p = put(new Uint8Array(para));
    withErr((e, n) => x.tinyasr_set_para(models, ...p, e, n));
    free(p);
    postMessage({ type: 'ready' });
  },
  start() {
    drop();
    const lang = put(new TextEncoder().encode('ru\0'));
    session = withErr((e, n) => x.tinyasr_session_new(models, lang[0], x.tinyasr_clock(), BEAM, 0, e, n));
    free(lang);
  },
  audio({ pcm }) {
    if (!session) return;
    const n = pcm.length * 4, p = x.tinyasr_alloc(n);
    new Float32Array(x.memory.buffer, p, pcm.length).set(pcm);
    const r = x.tinyasr_session_push(session, p, pcm.length);
    x.tinyasr_dealloc(p, n);
    events(r);
  },
  stop() {
    if (session) events(x.tinyasr_session_finish(session));
    drop();
    postMessage({ type: 'stopped' });
  },
};
onmessage = ({ data }) => {
  try { on[data.type](data); } catch (e) { postMessage({ type: 'error', text: String(e?.message ?? e) }); }
};
