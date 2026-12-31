// Микрофон → распознавание в отдельном потоке. Звук живёт только в памяти и нигде не сохраняется.
import { Transcript } from './words.js';

const ENGINE_CACHE = 'diary-engine-1'; // то же имя в sw.js; смени при обновлении модели
const FILES = {
  wasm: 'engine/tinyasr-relaxed.wasm', wasmPlain: 'engine/tinyasr.wasm',
  model: 'engine/en-ru-uk.tzf.gz', vad: 'engine/silero_vad.onnx.gz', para: 'engine/tinypar.tpar.gz',
};
const MODEL_BYTES = 33_400_935;

let worker, loading, onEvents = null, onFail = null, stopped = null;

async function fetchCached(url, onProgress) {
  const cache = await caches.open(ENGINE_CACHE);
  const hit = await cache.match(url);
  if (hit) return hit.arrayBuffer();
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Не удалось загрузить ${url} (${r.status})`);
  const parts = [], reader = r.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length; onProgress?.(got);
  }
  const blob = new Blob(parts);
  await cache.put(url, new Response(blob, { headers: { 'content-type': 'application/octet-stream' } }));
  return blob.arrayBuffer();
}
async function gunzip(buf) {
  const b = new Uint8Array(buf);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf; // сервер уже распаковал
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export function load(onProgress) {
  return loading ??= start(onProgress).catch((e) => { loading = null; worker?.terminate(); throw e; });
}
async function start(onProgress) {
  // Обе сборки движка кладём в кэш: после обновления браузера может понадобиться другая.
  const [fast, plain, model, vad, para] = await Promise.all([
    fetchCached(FILES.wasm), fetchCached(FILES.wasmPlain),
    fetchCached(FILES.model, (n) => onProgress?.(Math.min(1, n / MODEL_BYTES))).then(gunzip),
    fetchCached(FILES.vad).then(gunzip), fetchCached(FILES.para).then(gunzip),
  ]);
  const wasm = WebAssembly.validate(fast) ? fast : plain;
  worker = new Worker('js/speech-worker.js');
  await new Promise((resolve, reject) => {
    worker.onerror = (e) => reject(new Error(e.message || 'Не удалось запустить распознавание'));
    worker.onmessage = ({ data }) => data.type === 'ready' ? resolve() : reject(new Error(data.text));
    worker.postMessage({ type: 'init', wasm, model, vad, para }, [wasm, model, vad, para]);
  });
  worker.onerror = (e) => fail(new Error(e.message || 'Распознавание остановилось'));
  worker.onmessage = ({ data }) => {
    if (data.type === 'events') onEvents?.(data.events);
    else if (data.type === 'stopped') { stopped?.resolve(); stopped = null; }
    else if (data.type === 'error') fail(new Error(data.text));
  };
}
function fail(err) {
  worker.terminate(); loading = null; // следующий load() поднимет движок заново из кэша
  if (stopped) { stopped.reject(err); stopped = null; } else onFail?.(err);
}

export class Recording {
  // onText(текст, готовая часть), onLevel(0..1), onEnd() если микрофон отключился сам, onError(err)
  constructor({ onText, onLevel, onEnd, onError }) {
    Object.assign(this, { onText, onLevel, onEnd, onError, transcript: new Transcript() });
  }
  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    try {
      this.ctx = new AudioContext();
      await this.ctx.audioWorklet.addModule('js/mic-worklet.js');
      onEvents = (ev) => { this.transcript.apply(ev); this.onText(this.transcript.live, this.transcript.final); };
      onFail = (e) => { this.closeMic(); this.onError(e); };
      worker.postMessage({ type: 'start' });
      const node = new AudioWorkletNode(this.ctx, 'mic');
      node.port.onmessage = ({ data }) => {
        if (this.closed) return;
        let sum = 0;
        for (const v of data) sum += v * v;
        this.onLevel(Math.min(1, Math.sqrt(sum / data.length) * 6));
        worker.postMessage({ type: 'audio', pcm: data }, [data.buffer]);
      };
      this.source = this.ctx.createMediaStreamSource(this.stream);
      this.source.connect(node);
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      this.stream.getTracks()[0].onended = () => this.onEnd();
      this.ctx.onstatechange = () => { if (!this.closed && this.ctx.state !== 'running') this.onEnd(); };
      this.wake = await navigator.wakeLock?.request('screen').catch(() => null);
    } catch (e) { this.closeMic(); throw e; }
  }
  closeMic() {
    if (this.closed) return;
    this.closed = true;
    this.stream.getTracks().forEach((t) => t.stop());
    this.ctx?.close();
    this.wake?.release();
  }
  // Возвращает окончательный текст, когда движок дослушал всё сказанное.
  async stop() {
    this.closeMic();
    await new Promise((resolve, reject) => { stopped = { resolve, reject }; worker.postMessage({ type: 'stop' }); });
    onEvents = onFail = null;
    return this.transcript.final;
  }
}
