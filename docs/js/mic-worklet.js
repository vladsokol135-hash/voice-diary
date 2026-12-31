// Частота микрофона → 16 кГц моно, кусками по 40 мс. Пересчёт взят из демо TinyASR (Apache 2.0).
registerProcessor('mic', class extends AudioWorkletProcessor {
  constructor() { super(); this.ratio = sampleRate / 16000; this.t = 0; this.prev = 0; this.prevX = 0; this.out = []; }
  process(inputs) {
    const c = inputs[0][0];
    if (!c) return true;
    const n = c.length, r = this.ratio, x = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      const a = j > 0 ? c[j - 1] : this.prev, d = j + 1 < n ? c[j + 1] : c[j];
      x[j] = r >= 2 ? (a + c[j] + d) / 3 : c[j];
    }
    let t = this.t;
    while (t < n - 1) {
      const k = Math.floor(t), a = k < 0 ? this.prevX : x[k];
      this.out.push(a + (x[k + 1] - a) * (t - k));
      t += r;
    }
    this.t = t - n; this.prev = c[n - 1]; this.prevX = x[n - 1];
    if (this.out.length >= 640) {
      const o = Float32Array.from(this.out);
      this.out = [];
      this.port.postMessage(o, [o.buffer]);
    }
    return true;
  }
});
