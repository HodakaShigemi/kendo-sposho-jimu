import {readdir, readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const root = new URL('../web/dist/', import.meta.url);
async function walk(dir, prefix = '') {
  const entries = await readdir(dir, {withFileTypes: true});
  const all = await Promise.all(entries.map(item => item.isDirectory() ? walk(new URL(item.name + '/', dir), prefix + item.name + '/') : [prefix + item.name]));
  return all.flat().sort();
}
const files = (await walk(root)).filter(name => name !== 'sw.js');
const hash = createHash('sha256');
for (const file of files) {hash.update(file); hash.update(await readFile(new URL(file, root)));}
const template = await readFile(new URL('../web/service-worker.js', import.meta.url), 'utf8');
const code = template.replace('__CACHE_NAME__', JSON.stringify(`kamiken-static-${hash.digest('hex').slice(0, 20)}`)).replace('__STATIC_URLS__', JSON.stringify(files.map(file => '/' + file)));
await writeFile(new URL('sw.js', root), code);
