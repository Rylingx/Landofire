// Promise wrapper around chunk.worker.js. Returns null where module workers are unavailable.
export function createWorkerChunkBuilder() {
  if (typeof Worker === 'undefined') return null;
  let worker;
  try { worker = new Worker(new URL('./chunk.worker.js', import.meta.url), { type: 'module' }); } catch { return null; }
  const waiting = new Map();
  let next = 1, dead = null;
  worker.onmessage = (e) => {
    const { id, payload, error } = e.data, w = waiting.get(id);
    if (!w) return;
    waiting.delete(id);
    if (error) w.reject(new Error(error)); else w.resolve(payload);
  };
  worker.onerror = (e) => { dead = new Error(e.message || 'worker failed'); for (const w of waiting.values()) w.reject(dead); waiting.clear(); };
  return {
    build(cx, cz, lod, treeDensity) {
      if (dead) return Promise.reject(dead);
      return new Promise((resolve, reject) => { const id = next++; waiting.set(id, { resolve, reject }); worker.postMessage({ id, cx, cz, lod, treeDensity }); });
    },
    dispose() { worker.terminate(); waiting.clear(); }
  };
}
