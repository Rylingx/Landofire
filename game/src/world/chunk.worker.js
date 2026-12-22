// Builds chunk geometry off the main thread so streaming never stalls a frame.
import { buildChunkPayload, payloadTransferables } from './ChunkManager.js';

self.onmessage = (e) => {
  const { id, cx, cz, lod, treeDensity } = e.data;
  try {
    const payload = buildChunkPayload(cx, cz, lod, treeDensity);
    self.postMessage({ id, payload }, payloadTransferables(payload));
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message ? err.message : err) });
  }
};
