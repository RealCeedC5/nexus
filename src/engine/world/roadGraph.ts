import { CELL_METERS } from '../core/constants';
import type { Grid } from './grid';
import { UnionFind } from './unionFind';

export interface RoadSegment {
  id: number;
  /** Cells of degree <= 2 that form one continuous stretch of road. */
  cells: number[];
  /** Intersection cells (degree >= 3) the segment connects to. */
  ends: number[];
  lengthM: number;
}

/**
 * Road network graph derived from the grid.
 *
 * Nodes are road cells; edges connect 4-adjacent road cells in both directions.
 * Adjacency is stored in Compressed Sparse Row (CSR) form — `offsets` +
 * `targets` — which is compact and cache friendly for A*.
 *
 * Every directed edge also carries a stable `linkId = fromCell * 4 + dir`,
 * so traffic state (vehicle queues, observed travel times) survives graph
 * rebuilds when unrelated roads are edited.
 */
export interface RoadGraph {
  version: number;
  width: number;
  height: number;
  nodeCount: number;
  edgeCount: number;
  nodeOfCell: Int32Array;
  cellOfNode: Int32Array;
  offsets: Int32Array;
  targets: Int32Array; // target node index
  edgeLink: Int32Array; // directed link id
  degree: Uint8Array; // per node
  componentOfCell: Int32Array; // -1 for non-road cells
  componentSizes: number[];
  intersections: number[]; // cells with degree >= 3
  deadEnds: number[]; // cells with degree 1
  segments: RoadSegment[];
  segmentOfCell: Int32Array; // -1 for intersections / non-road
}

const DIRS = [0, 1, 2, 3];

export function buildRoadGraph(grid: Grid, version: number): RoadGraph {
  const size = grid.size;
  const nodeOfCell = new Int32Array(size).fill(-1);
  const cells: number[] = [];
  for (let c = 0; c < size; c++) {
    if (grid.roadType[c] !== 0) {
      nodeOfCell[c] = cells.length;
      cells.push(c);
    }
  }
  const nodeCount = cells.length;
  const cellOfNode = Int32Array.from(cells);
  const offsets = new Int32Array(nodeCount + 1);
  const degree = new Uint8Array(nodeCount);

  // First pass: degrees -> CSR offsets.
  for (let n = 0; n < nodeCount; n++) {
    const c = cellOfNode[n];
    let d = 0;
    for (const dir of DIRS) {
      const nb = grid.neighbor(c, dir);
      if (nb >= 0 && grid.roadType[nb] !== 0) d++;
    }
    degree[n] = d;
    offsets[n + 1] = offsets[n] + d;
  }
  const edgeCount = offsets[nodeCount];
  const targets = new Int32Array(edgeCount);
  const edgeLink = new Int32Array(edgeCount);
  const uf = new UnionFind(Math.max(1, nodeCount));

  // Second pass: fill CSR arrays and union connected cells.
  for (let n = 0; n < nodeCount; n++) {
    const c = cellOfNode[n];
    let k = offsets[n];
    for (const dir of DIRS) {
      const nb = grid.neighbor(c, dir);
      if (nb >= 0 && grid.roadType[nb] !== 0) {
        const m = nodeOfCell[nb];
        targets[k] = m;
        edgeLink[k] = c * 4 + dir;
        k++;
        uf.union(n, m);
      }
    }
  }

  // Normalise component ids to 0..k-1 in order of first appearance (deterministic).
  const componentOfCell = new Int32Array(size).fill(-1);
  const rootToComp = new Map<number, number>();
  const componentSizes: number[] = [];
  for (let n = 0; n < nodeCount; n++) {
    const r = uf.find(n);
    let comp = rootToComp.get(r);
    if (comp === undefined) {
      comp = componentSizes.length;
      rootToComp.set(r, comp);
      componentSizes.push(0);
    }
    componentSizes[comp]++;
    componentOfCell[cellOfNode[n]] = comp;
  }

  const intersections: number[] = [];
  const deadEnds: number[] = [];
  for (let n = 0; n < nodeCount; n++) {
    if (degree[n] >= 3) intersections.push(cellOfNode[n]);
    else if (degree[n] === 1) deadEnds.push(cellOfNode[n]);
  }

  // Segments: flood fill over cells with degree <= 2.
  const segmentOfCell = new Int32Array(size).fill(-1);
  const segments: RoadSegment[] = [];
  const stack: number[] = [];
  for (let n = 0; n < nodeCount; n++) {
    const c = cellOfNode[n];
    if (degree[n] >= 3 || segmentOfCell[c] !== -1) continue;
    const seg: RoadSegment = { id: segments.length, cells: [], ends: [], lengthM: 0 };
    segmentOfCell[c] = seg.id;
    stack.push(n);
    while (stack.length) {
      const u = stack.pop()!;
      seg.cells.push(cellOfNode[u]);
      for (let e = offsets[u]; e < offsets[u + 1]; e++) {
        const v = targets[e];
        const vc = cellOfNode[v];
        if (degree[v] >= 3) {
          if (!seg.ends.includes(vc)) seg.ends.push(vc);
        } else if (segmentOfCell[vc] === -1) {
          segmentOfCell[vc] = seg.id;
          stack.push(v);
        }
      }
    }
    seg.cells.sort((a, b) => a - b);
    seg.ends.sort((a, b) => a - b);
    seg.lengthM = seg.cells.length * CELL_METERS;
    segments.push(seg);
  }

  return {
    version,
    width: grid.width,
    height: grid.height,
    nodeCount,
    edgeCount,
    nodeOfCell,
    cellOfNode,
    offsets,
    targets,
    edgeLink,
    degree,
    componentOfCell,
    componentSizes,
    intersections,
    deadEnds,
    segments,
    segmentOfCell,
  };
}

export function degreeOfCell(graph: RoadGraph, cell: number): number {
  const n = graph.nodeOfCell[cell];
  return n < 0 ? 0 : graph.degree[n];
}

export function sameComponent(graph: RoadGraph, a: number, b: number): boolean {
  if (a < 0 || b < 0) return false;
  const ca = graph.componentOfCell[a];
  return ca >= 0 && ca === graph.componentOfCell[b];
}
