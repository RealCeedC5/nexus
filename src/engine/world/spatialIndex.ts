/**
 * Uniform-grid spatial hash for k-nearest-neighbour queries by category.
 * Used for destination choice ("the 10 nearest shops") so candidate search is
 * O(k + buckets visited) instead of O(all buildings).
 */
export class SpatialIndex {
  private readonly bw: number;
  private readonly bh: number;
  private readonly buckets: number[][][]; // [category][bucket] -> ids
  private readonly pos = new Map<number, number>(); // id -> packed x,y

  constructor(
    readonly width: number,
    readonly height: number,
    readonly categories: number,
    readonly bucketSize = 8,
  ) {
    this.bw = Math.ceil(width / bucketSize);
    this.bh = Math.ceil(height / bucketSize);
    this.buckets = [];
    for (let c = 0; c < categories; c++) {
      const list: number[][] = [];
      for (let b = 0; b < this.bw * this.bh; b++) list.push([]);
      this.buckets.push(list);
    }
  }

  clear(): void {
    for (const cat of this.buckets) for (const b of cat) b.length = 0;
    this.pos.clear();
  }

  insert(category: number, id: number, x: number, y: number): void {
    const bx = Math.min(this.bw - 1, Math.floor(x / this.bucketSize));
    const by = Math.min(this.bh - 1, Math.floor(y / this.bucketSize));
    this.buckets[category][by * this.bw + bx].push(id);
    this.pos.set(id, x * 65536 + y);
  }

  /**
   * Up to k ids of `category` nearest (Manhattan) to (x, y) that pass `accept`,
   * sorted by distance then id. Ring search over buckets with an exact stop bound.
   */
  nearest(category: number, x: number, y: number, k: number, accept?: (id: number) => boolean): number[] {
    const found: Array<[number, number]> = [];
    const qbx = Math.min(this.bw - 1, Math.max(0, Math.floor(x / this.bucketSize)));
    const qby = Math.min(this.bh - 1, Math.max(0, Math.floor(y / this.bucketSize)));
    const maxRing = Math.max(this.bw, this.bh);
    const cat = this.buckets[category];
    for (let r = 0; r <= maxRing; r++) {
      for (let by = qby - r; by <= qby + r; by++) {
        if (by < 0 || by >= this.bh) continue;
        for (let bx = qbx - r; bx <= qbx + r; bx++) {
          if (bx < 0 || bx >= this.bw) continue;
          if (Math.max(Math.abs(bx - qbx), Math.abs(by - qby)) !== r) continue;
          for (const id of cat[by * this.bw + bx]) {
            if (accept && !accept(id)) continue;
            const p = this.pos.get(id)!;
            const px = Math.floor(p / 65536);
            const py = p % 65536;
            found.push([Math.abs(px - x) + Math.abs(py - y), id]);
          }
        }
      }
      if (found.length >= k) {
        found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        // Anything in ring r+1 is at least r * bucketSize away.
        if (found[k - 1][0] <= r * this.bucketSize) break;
      }
    }
    found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return found.slice(0, k).map((f) => f[1]);
  }
}
