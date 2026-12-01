import type { RoadGraph } from '../world/roadGraph';
import { MinHeap } from './binaryHeap';

/**
 * Cost of traversing the directed edge fromCell -> toCell (seconds).
 * Return Infinity to forbid the edge (closures, restrictions).
 */
export type EdgeCost = (fromCell: number, toCell: number, linkId: number) => number;

export interface PathQuery {
  from: number;
  to: number;
  cost: EdgeCost;
  /**
   * Seconds per grid cell of Manhattan distance used by the heuristic. Must be
   * <= the cheapest possible per-cell edge cost for the heuristic to remain
   * admissible (never overestimate) — which guarantees optimal paths.
   * 0 turns A* into Dijkstra's algorithm.
   */
  heuristicScale: number;
  /** Record the order in which nodes were expanded (debug visualisation). */
  trace?: boolean;
}

export interface PathResult {
  found: boolean;
  /** Road cells from `from` to `to` inclusive. */
  cells: Int32Array;
  cost: number;
  /** Nodes removed from the open set and expanded. */
  expanded: number;
  /** Heap insertions (including duplicates). */
  pushed: number;
  /** Expanded cells in order (only when trace = true). */
  explored?: Int32Array;
  /** Cells left in the open set when the search ended (trace only). */
  frontier?: Int32Array;
}

const EMPTY = new Int32Array(0);

/**
 * A* search over the CSR road graph.
 *
 * Optimisations worth noting:
 *  - Scratch arrays (g-scores, parents) are allocated once and re-used. Instead
 *    of clearing them for each query we stamp entries with a generation
 *    counter: an entry is valid only if stamp[node] === generation. This makes
 *    per-query setup O(1) instead of O(V).
 *  - The open set is a typed-array binary heap with lazy deletion.
 */
export class PathFinder {
  private g = new Float64Array(0);
  private parent = new Int32Array(0);
  private stamp = new Uint32Array(0);
  private closed = new Uint32Array(0);
  private generation = 0;
  private heap = new MinHeap(2048);

  private ensure(n: number): void {
    if (this.g.length >= n) return;
    const cap = Math.max(n, this.g.length * 2, 256);
    this.g = new Float64Array(cap);
    this.parent = new Int32Array(cap);
    this.stamp = new Uint32Array(cap);
    this.closed = new Uint32Array(cap);
    this.generation = 0;
  }

  find(graph: RoadGraph, q: PathQuery): PathResult {
    const start = q.from >= 0 && q.from < graph.nodeOfCell.length ? graph.nodeOfCell[q.from] : -1;
    const goal = q.to >= 0 && q.to < graph.nodeOfCell.length ? graph.nodeOfCell[q.to] : -1;
    if (start < 0 || goal < 0) return { found: false, cells: EMPTY, cost: Infinity, expanded: 0, pushed: 0 };
    if (start === goal) {
      return { found: true, cells: Int32Array.of(q.from), cost: 0, expanded: 1, pushed: 1, explored: q.trace ? Int32Array.of(q.from) : undefined };
    }

    this.ensure(graph.nodeCount);
    if (++this.generation === 0xffffffff) {
      this.stamp.fill(0);
      this.closed.fill(0);
      this.generation = 1;
    }
    const gen = this.generation;
    const { g, parent, stamp, closed, heap } = this;
    const { offsets, targets, edgeLink, cellOfNode } = graph;
    const width = graph.width;
    const goalCell = q.to;
    const gx = goalCell % width;
    const gy = (goalCell / width) | 0;
    const hs = q.heuristicScale;
    const h = (cell: number) => hs * (Math.abs((cell % width) - gx) + Math.abs(((cell / width) | 0) - gy));

    heap.clear();
    g[start] = 0;
    stamp[start] = gen;
    parent[start] = -1;
    heap.push(start, h(q.from));
    let pushed = 1;
    let expanded = 0;
    const explored: number[] | null = q.trace ? [] : null;
    let found = false;

    while (heap.size > 0) {
      const u = heap.pop();
      if (closed[u] === gen) continue; // stale duplicate
      closed[u] = gen;
      expanded++;
      const uc = cellOfNode[u];
      if (explored) explored.push(uc);
      if (u === goal) {
        found = true;
        break;
      }
      const gu = g[u];
      for (let e = offsets[u], end = offsets[u + 1]; e < end; e++) {
        const v = targets[e];
        if (closed[v] === gen) continue;
        const vc = cellOfNode[v];
        const c = q.cost(uc, vc, edgeLink[e]);
        if (c === Infinity) continue;
        const ng = gu + c;
        if (stamp[v] !== gen || ng < g[v]) {
          stamp[v] = gen;
          g[v] = ng;
          parent[v] = u;
          heap.push(v, ng + h(vc));
          pushed++;
        }
      }
    }

    let frontier: Int32Array | undefined;
    if (q.trace) {
      const f: number[] = [];
      for (let n = 0; n < graph.nodeCount; n++) if (stamp[n] === gen && closed[n] !== gen) f.push(cellOfNode[n]);
      frontier = Int32Array.from(f);
    }

    if (!found) {
      return { found: false, cells: EMPTY, cost: Infinity, expanded, pushed, explored: explored ? Int32Array.from(explored) : undefined, frontier };
    }

    // Reconstruct by walking parent pointers back from the goal.
    let len = 0;
    for (let n = goal; n !== -1; n = parent[n]) len++;
    const cells = new Int32Array(len);
    let i = len - 1;
    for (let n = goal; n !== -1; n = parent[n]) cells[i--] = cellOfNode[n];
    return {
      found: true,
      cells,
      cost: g[goal],
      expanded,
      pushed,
      explored: explored ? Int32Array.from(explored) : undefined,
      frontier,
    };
  }
}
