/**
 * LRU cache of computed routes keyed by (mode, from, to).
 *
 * Correctness argument: routing costs are frozen in a snapshot that only
 * changes at "cost epochs" or when the network changes; both bump
 * `routingVersion`, which clears the cache. Within one version A* is a pure
 * function of (from, to, mode), so memoisation never changes simulation
 * results — the cache is invisible to determinism.
 *
 * A JavaScript Map preserves insertion order, so deleting and re-inserting
 * on hit moves an entry to the "most recent" end; eviction removes the first key.
 */
export class PathCache {
  private map = new Map<number, Int32Array | null>();
  private version = -1;
  hits = 0;
  misses = 0;

  constructor(private readonly capacity = 4096) {}

  private key(mode: number, from: number, to: number, size: number): number {
    return (mode * size + from) * size + to;
  }

  sync(version: number): void {
    if (version !== this.version) {
      this.map.clear();
      this.version = version;
    }
  }

  get(mode: number, from: number, to: number, size: number): Int32Array | null | undefined {
    const k = this.key(mode, from, to, size);
    const v = this.map.get(k);
    if (v === undefined) {
      this.misses++;
      return undefined;
    }
    this.hits++;
    this.map.delete(k);
    this.map.set(k, v);
    return v;
  }

  set(mode: number, from: number, to: number, size: number, path: Int32Array | null): void {
    const k = this.key(mode, from, to, size);
    if (this.map.size >= this.capacity) {
      const first = this.map.keys().next().value;
      if (first !== undefined) this.map.delete(first);
    }
    this.map.set(k, path);
  }

  get size(): number {
    return this.map.size;
  }

  get hitRate(): number {
    const t = this.hits + this.misses;
    return t === 0 ? 0 : this.hits / t;
  }
}
