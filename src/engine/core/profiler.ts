/**
 * Per-system timing with exponential moving averages. The clock is injectable
 * so the engine never touches browser globals directly; timings are
 * observational only and never feed back into simulation logic (determinism).
 */
export interface SystemTiming {
  name: string;
  /** EMA of milliseconds per call. */
  avgMs: number;
  /** Max over the current reporting window. */
  maxMs: number;
  calls: number;
}

const now: () => number =
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? () => performance.now()
    : () => Date.now();

export class Profiler {
  enabled = true;
  readonly timings = new Map<string, SystemTiming>();
  tickAvgMs = 0;
  pathCalls = 0;
  pathTimeMs = 0;
  pathAvgMs = 0;

  now(): number {
    return now();
  }

  record(name: string, ms: number): void {
    let t = this.timings.get(name);
    if (!t) {
      t = { name, avgMs: ms, maxMs: ms, calls: 0 };
      this.timings.set(name, t);
    }
    t.avgMs = t.avgMs * 0.95 + ms * 0.05;
    if (ms > t.maxMs) t.maxMs = ms;
    t.calls++;
  }

  recordTick(ms: number): void {
    this.tickAvgMs = this.tickAvgMs * 0.95 + ms * 0.05;
  }

  recordPath(ms: number): void {
    this.pathCalls++;
    this.pathTimeMs += ms;
    this.pathAvgMs = this.pathAvgMs === 0 ? ms : this.pathAvgMs * 0.98 + ms * 0.02;
  }

  resetWindow(): void {
    for (const t of this.timings.values()) t.maxMs = t.avgMs;
  }

  snapshot(): SystemTiming[] {
    return [...this.timings.values()].map((t) => ({ ...t }));
  }
}
