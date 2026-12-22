// Minimal pub/sub used to decouple systems.
export class EventBus {
  constructor() { this._h = new Map(); }
  on(type, fn) {
    if (!this._h.has(type)) this._h.set(type, new Set());
    this._h.get(type).add(fn);
    return () => this.off(type, fn);
  }
  off(type, fn) { this._h.get(type)?.delete(fn); }
  emit(type, data) { this._h.get(type)?.forEach((fn) => fn(data)); }
  clear() { this._h.clear(); }
}
