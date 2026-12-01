/**
 * Array-backed binary min-heap of (node, priority) pairs using typed arrays.
 * Duplicate pushes are allowed ("lazy deletion"): A* skips stale entries when
 * popped, which is simpler and in practice faster than decrease-key.
 */
export class MinHeap {
  private nodes: Int32Array;
  private prio: Float64Array;
  size = 0;

  constructor(capacity = 1024) {
    this.nodes = new Int32Array(capacity);
    this.prio = new Float64Array(capacity);
  }

  clear(): void {
    this.size = 0;
  }

  push(node: number, priority: number): void {
    if (this.size === this.nodes.length) this.grow();
    let i = this.size++;
    const nodes = this.nodes;
    const prio = this.prio;
    // Sift up.
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (prio[parent] <= priority) break;
      nodes[i] = nodes[parent];
      prio[i] = prio[parent];
      i = parent;
    }
    nodes[i] = node;
    prio[i] = priority;
  }

  peekPriority(): number {
    return this.size > 0 ? this.prio[0] : Infinity;
  }

  /** Removes and returns the node with the smallest priority, or -1 if empty. */
  pop(): number {
    if (this.size === 0) return -1;
    const nodes = this.nodes;
    const prio = this.prio;
    const top = nodes[0];
    const lastNode = nodes[--this.size];
    const lastPrio = prio[this.size];
    let i = 0;
    const n = this.size;
    // Sift down.
    for (;;) {
      const l = 2 * i + 1;
      if (l >= n) break;
      const r = l + 1;
      const c = r < n && prio[r] < prio[l] ? r : l;
      if (prio[c] >= lastPrio) break;
      nodes[i] = nodes[c];
      prio[i] = prio[c];
      i = c;
    }
    nodes[i] = lastNode;
    prio[i] = lastPrio;
    return top;
  }

  private grow(): void {
    const n = new Int32Array(this.nodes.length * 2);
    n.set(this.nodes);
    const p = new Float64Array(this.prio.length * 2);
    p.set(this.prio);
    this.nodes = n;
    this.prio = p;
  }
}
