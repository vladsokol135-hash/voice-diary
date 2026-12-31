// Записывает в docs/sw.js отпечаток файлов приложения. Запускай перед каждой публикацией.
// С ключом --check только проверяет, что отпечаток свежий.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../docs/', import.meta.url);
const read = (f) => readFileSync(new URL(f, root));
const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((d) => d.isFile())
  .map((d) => `${d.parentPath}/${d.name}`.slice(root.pathname.length).replace(/^\/+/, '')).filter((f) => !f.startsWith('engine/') && f !== 'sw.js').sort();
const sw = read('sw.js').toString(), line = /const VERSION = '[^']*';/;
const hash = createHash('sha256').update(sw.replace(line, ''));
for (const f of files) hash.update(f).update(read(f));
const fresh = sw.replace(line, `const VERSION = '${hash.digest('hex').slice(0, 12)}';`);
if (process.argv.includes('--check')) { if (fresh !== sw) { console.error('Запусти: node tools/version.mjs'); process.exit(1); } }
else writeFileSync(new URL('sw.js', root), fresh);
