// Простой ZIP без сжатия: files = [{ name, text }] → Blob.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// Поля записываются как [размер в байтах, значение], порядок байтов little-endian.
function fields(...list) {
  const v = new DataView(new ArrayBuffer(list.reduce((s, [n]) => s + n, 0)));
  let at = 0;
  for (const [n, x] of list) { n === 2 ? v.setUint16(at, x, true) : v.setUint32(at, x, true); at += n; }
  return new Uint8Array(v.buffer);
}
export function zip(files, now = new Date()) {
  const enc = new TextEncoder(), body = [], index = [];
  const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1;
  const date = (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate();
  let offset = 0, indexSize = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.text);
    const common = [[2, 20], [2, 0x0800], [2, 0], [2, time], [2, date], [4, crc32(data)], [4, data.length], [4, data.length], [2, name.length], [2, 0]];
    const local = fields([4, 0x04034b50], ...common);
    const central = fields([4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]);
    body.push(local, name, data); index.push(central, name);
    offset += local.length + name.length + data.length; indexSize += central.length + name.length;
  }
  const end = fields([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, indexSize], [4, offset], [2, 0]);
  return new Blob([...body, ...index, end], { type: 'application/zip' });
}
