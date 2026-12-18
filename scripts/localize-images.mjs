// Downloads every image and video that the site loads from cynergypt.com (and the hero videos on CloudFront)
// into /public, then rewrites the code to use the local copies.
//
// Run on your own computer (it needs internet access to cynergypt.com):
//   node scripts/localize-images.mjs --dry     (only list what it would do)
//   node scripts/localize-images.mjs           (download + rewrite)
// Then run:  npx astro check   and   git add -A && git commit
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';

const ROOT = process.cwd();
const DRY = process.argv.includes('--dry');
const MEDIA = /\.(jpe?g|png|webp|avif|gif|svg|mp4|webm|mov)$/i;
const HOSTS = ['cynergypt.com', 'd216ujrdi95jbi.cloudfront.net'];

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|astro|md|mdx)$/.test(f)) out.push(p);
  }
  return out;
}

// Where a remote URL is saved, and the path the website uses for it.
function localFor(url) {
  const u = new URL(url);
  let path = decodeURIComponent(u.pathname);
  if (u.hostname.includes('cloudfront')) return { file: `public/videos${path.replace(/\+/g, '-')}`, web: `/videos${path.replace(/\+/g, '-')}` };
  path = path.replace(/^\/wp-content\/uploads\//, '/');
  return { file: `public/images/site${path}`, web: `/images/site${encodeURI(path)}` };
}

const files = walk(join(ROOT, 'src'));
const found = new Map(); // url -> local
const edits = new Map(); // file -> new text

for (const p of files) {
  let s = readFileSync(p, 'utf8');
  const orig = s;
  // 1) const U = 'https://host/base/';  then  U + 'file.jpg'
  const bases = [...s.matchAll(/const (\w+)\s*=\s*'(https?:\/\/[^']+\/)'\s*;?/g)];
  for (const [line, name, base] of bases) {
    if (!HOSTS.some((h) => base.includes(h))) continue;
    s = s.replace(new RegExp(`\\b${name}\\s*\\+\\s*'([^']+)'`, 'g'), (m, rest) => {
      if (!MEDIA.test(rest.split('?')[0])) return m;
      const url = base + rest;
      const l = localFor(url);
      found.set(url, l);
      return `'${l.web}'`;
    });
    if (!new RegExp(`\\b${name}\\b`).test(s.replace(line, ''))) s = s.replace(line, '');
  }
  // 2) full URLs written out
  s = s.replace(/https?:\/\/[^'"\s)`<>]+\.(?:jpe?g|png|webp|avif|gif|svg|mp4|webm|mov)(?:\?[^'"\s)`<>]*)?/gi, (m) => {
    if (!HOSTS.some((h) => m.includes(h))) return m;
    const url = m.split('?')[0];
    const l = localFor(url);
    found.set(url, l);
    return l.web;
  });
  if (s !== orig) edits.set(p, s);
}

console.log(`Found ${found.size} files to download, in ${edits.size} source files.`);
if (DRY) {
  for (const [u, l] of [...found].slice(0, 12)) console.log(' ', u, '->', l.web);
  console.log('  ...');
  process.exit(0);
}

async function get(url, file) {
  if (existsSync(join(ROOT, file))) return 'skip';
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      mkdirSync(dirname(join(ROOT, file)), { recursive: true });
      writeFileSync(join(ROOT, file), buf);
      return 'ok';
    } catch (e) {
      if (i === 2) return 'FAIL ' + e.message;
    }
  }
}

const list = [...found];
const failed = [];
let done = 0;
async function worker() {
  while (list.length) {
    const [url, l] = list.shift();
    const r = await get(url, l.file);
    done++;
    if (r.startsWith('FAIL')) { failed.push(url); console.log(`✗ ${url} ${r}`); }
    else if (done % 10 === 0) console.log(`  ${done} done`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));

if (failed.length) {
  console.log(`\n${failed.length} downloads failed. Nothing was rewritten. Check your internet and run again (finished files are skipped).`);
  process.exit(1);
}
for (const [p, s] of edits) writeFileSync(p, s);
console.log(`\nDone. ${found.size} files saved in public/images/site and public/videos. ${edits.size} source files updated.`);
console.log('Next: npx astro check, then git add -A && git commit -m "Host images locally" && git push');
