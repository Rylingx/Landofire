// Syntax check for every JS module (no execution). Usage: node tools/check-syntax.mjs
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { execFileSync } from 'node:child_process';

const roots = ['src', 'config', 'tests', 'tools'];
let files = 0, bad = 0;
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!['.js', '.mjs'].includes(extname(p))) continue;
    files++;
    try { execFileSync(process.execPath, ['--check', p], { stdio: 'pipe' }); }
    catch (e) { bad++; console.error('SYNTAX ERROR in ' + p + '\n' + e.stderr.toString()); }
  }
};
roots.forEach(walk);
const html = readFileSync('index.html', 'utf8');
if (!html.includes('src/main.js')) { bad++; console.error('index.html does not load src/main.js'); }
console.log(`${files} files checked, ${bad} problems`);
process.exit(bad ? 1 : 0);
