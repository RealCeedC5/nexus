/// <reference lib="webworker" />
import { runScenario, type ScenarioJob } from '../../engine/scenarios/runner';

interface Request {
  jobs: ScenarioJob[];
  hours: number;
  seed: number;
}

/**
 * Runs scenario comparisons off the main thread. The engine has no DOM
 * dependency, so the exact same code that drives the live city runs here.
 */
self.onmessage = (e: MessageEvent<Request>) => {
  const { jobs, hours, seed } = e.data;
  try {
    for (let i = 0; i < jobs.length; i++) {
      const it = runScenario(jobs[i], hours, seed);
      for (;;) {
        const r = it.next();
        if (r.done) {
          self.postMessage({ type: 'result', index: i, summary: r.value });
          break;
        }
        self.postMessage({ type: 'progress', index: i, progress: r.value });
      }
    }
    self.postMessage({ type: 'done' });
  } catch (err) {
    self.postMessage({ type: 'error', message: (err as Error).message });
  }
};
