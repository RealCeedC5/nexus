import { runScenario, type ScenarioJob, type ScenarioSummary } from '../../engine';

export interface ScenarioRun {
  promise: Promise<ScenarioSummary[]>;
  cancel: () => void;
}

/** Run scenarios in a Web Worker; fall back to time-sliced main-thread execution. */
export function runScenarios(jobs: ScenarioJob[], hours: number, seed: number, onProgress: (index: number, p: number) => void): ScenarioRun {
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('./scenario.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }
  if (worker) {
    const w = worker;
    let cancelled = false;
    const promise = new Promise<ScenarioSummary[]>((resolve, reject) => {
      const results: ScenarioSummary[] = [];
      w.onmessage = (e: MessageEvent) => {
        const m = e.data;
        if (m.type === 'progress') onProgress(m.index, m.progress);
        else if (m.type === 'result') results[m.index] = m.summary;
        else if (m.type === 'done') {
          w.terminate();
          resolve(results);
        } else if (m.type === 'error') {
          w.terminate();
          reject(new Error(m.message));
        }
      };
      w.onerror = (e) => {
        w.terminate();
        if (!cancelled) runOnMainThread(jobs, hours, seed, onProgress).promise.then(resolve, reject);
        e.preventDefault();
      };
      w.postMessage({ jobs, hours, seed });
    });
    return {
      promise,
      cancel: () => {
        cancelled = true;
        w.terminate();
      },
    };
  }
  return runOnMainThread(jobs, hours, seed, onProgress);
}

function runOnMainThread(jobs: ScenarioJob[], hours: number, seed: number, onProgress: (index: number, p: number) => void): ScenarioRun {
  let cancelled = false;
  const promise = new Promise<ScenarioSummary[]>((resolve) => {
    const results: ScenarioSummary[] = [];
    let i = 0;
    let it = jobs.length ? runScenario(jobs[0], hours, seed, 180) : null;
    const pump = () => {
      if (cancelled || !it) return;
      const end = performance.now() + 12;
      while (performance.now() < end) {
        const r = it.next();
        if (r.done) {
          results[i] = r.value;
          i++;
          if (i >= jobs.length) return resolve(results);
          it = runScenario(jobs[i], hours, seed, 180);
        } else onProgress(i, r.value);
      }
      setTimeout(pump, 0);
    };
    setTimeout(pump, 0);
  });
  return { promise, cancel: () => (cancelled = true) };
}
