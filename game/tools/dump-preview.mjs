// Dev tool: dumps the exact game geometry of a square of chunks as JSON for offline preview renders.
import { writeFileSync } from 'node:fs';
import { generateChunk, WORLD } from '../src/world/WorldData.js';
import { buildChunkGeometry } from '../src/world/ChunkManager.js';
const [,, x0, x1, z0, z1, out, lod = '0'] = process.argv;
const tris = [], cols = [];
for (let cx = +x0; cx <= +x1; cx++) for (let cz = +z0; cz <= +z1; cz++) {
  const d = generateChunk(cx, cz), g = buildChunkGeometry(d, cx, cz, +lod), b = g.toBuffers();
  tris.push(Array.from(b.positions)); cols.push(Array.from(b.colors));
}
const flat = (a) => [].concat(...a);
writeFileSync(out, JSON.stringify({ p: flat(tris).map((v) => +v.toFixed(2)), c: flat(cols).map((v) => +v.toFixed(3)) }));
console.log('triangles', flat(tris).length / 9);
