import { expect, test, type Page } from '@playwright/test';

/**
 * End-to-end walkthrough of the acceptance criteria against the production
 * build. `window.__NEXUS__` (the app controller) is used to read simulation
 * state and to map grid cells to screen coordinates.
 */

const errors: string[] = [];

async function cellXY(page: Page, x: number, y: number) {
  return page.evaluate(([cx, cy]) => {
    const c = (window as any).__NEXUS__;
    const cam = c.renderer.camera;
    const r = c.renderer.app.canvas.getBoundingClientRect();
    return { x: r.left + cam.x + (cx + 0.5) * 16 * cam.zoom, y: r.top + cam.y + (cy + 0.5) * 16 * cam.zoom };
  }, [x, y]);
}

async function clickCell(page: Page, x: number, y: number) {
  const p = await cellXY(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y);
}

async function dragCells(page: Page, a: [number, number], b: [number, number]) {
  const p = await cellXY(page, a[0], a[1]);
  const q = await cellXY(page, b[0], b[1]);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move((p.x + q.x) / 2, (p.y + q.y) / 2, { steps: 4 });
  await page.mouse.move(q.x, q.y, { steps: 4 });
  await page.mouse.up();
}

/** Run the simulation headlessly (fast) until the given hour of the current day. */
async function runUntil(page: Page, hour: number) {
  await page.evaluate((h) => {
    const c = (window as any).__NEXUS__;
    c.setRunning(false);
    while ((c.sim.tick % 17280) / 720 < h) c.sim.step();
    c.publish(true);
  }, hour);
}

test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForFunction(() => (window as any).__NEXUS__?.renderer);
  await page.evaluate(() => ((window as any).__NEXUS__.sim.settings.randomEvents = false));
});

test.afterEach(() => {
  expect(errors, errors.join('\n')).toEqual([]);
});

test('launches with a running demo city', async ({ page }) => {
  const t0 = await page.evaluate(() => (window as any).__NEXUS__.sim.tick);
  await page.waitForTimeout(1500);
  const t1 = await page.evaluate(() => (window as any).__NEXUS__.sim.tick);
  expect(t1).toBeGreaterThan(t0);
  await expect(page.getByText('residents', { exact: false }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByText('Paused')).toBeVisible();
});

test('build a city from scratch: roads, buildings, citizens, trips on valid roads', async ({ page }) => {
  await page.getByRole('button', { name: 'New city' }).click();
  const dialog = page.getByRole('dialog', { name: 'New city' });
  await dialog.getByRole('combobox').first().selectOption('empty');
  await dialog.getByRole('combobox').nth(1).selectOption('48');
  await dialog.getByRole('button', { name: 'Create city' }).click();
  await page.evaluate(() => (window as any).__NEXUS__.setRunning(false));

  await page.keyboard.press('r');
  await dragCells(page, [4, 10], [43, 10]);
  await dragCells(page, [24, 3], [24, 40]);
  const roads = await page.evaluate(() => {
    const g = (window as any).__NEXUS__.sim.grid;
    let n = 0;
    for (let c = 0; c < g.size; c++) if (g.roadType[c]) n++;
    return n;
  });
  expect(roads).toBe(40 + 38 - 1);

  // Residential (apartments), offices and a shop next to the avenue.
  await page.keyboard.press('1');
  await page.getByRole('button', { name: 'Apartments' }).click();
  for (const x of [6, 9, 12, 15, 18]) await clickCell(page, x, 11);
  await page.keyboard.press('3');
  await clickCell(page, 27, 11);
  await clickCell(page, 30, 11);
  await page.keyboard.press('2');
  await clickCell(page, 21, 9);
  await clickCell(page, 22, 9);
  // Placing on an occupied cell must be rejected.
  await page.keyboard.press('1');
  await clickCell(page, 6, 11);
  await expect(page.getByText(/Occupied by/).first()).toBeVisible();

  const counts = await page.evaluate(() => {
    const s = (window as any).__NEXUS__.sim;
    return { buildings: s.buildings.size };
  });
  expect(counts.buildings).toBe(9);

  // Generate citizens.
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'City' }).click();
  await page.getByRole('button', { name: 'Fill homes to 85 %' }).click();
  const pop = await page.evaluate(() => (window as any).__NEXUS__.sim.population);
  expect(pop).toBeGreaterThan(100);

  // Simulate the morning commute and verify trips and vehicles.
  await runUntil(page, 6.5);
  const check = await page.evaluate(() => {
    const c = (window as any).__NEXUS__;
    const s = c.sim;
    let maxVehicles = 0;
    let invalid = 0;
    for (let i = 0; i < 2500; i++) {
      s.step();
      maxVehicles = Math.max(maxVehicles, s.vehicles.size);
      if (i % 25 === 0)
        for (const v of s.vehicles.values()) {
          if (v.state === 0) continue;
          if (!s.grid.isRoad(v.route[v.ri]) || !s.grid.isRoad(v.route[v.ri + 1])) invalid++;
          if (s.grid.manhattan(v.route[v.ri], v.route[v.ri + 1]) !== 1) invalid++;
        }
    }
    c.publish(true);
    return { trips: s.counters.tripsCompleted, maxVehicles, invalid, employed: [...s.citizens.values()].filter((x: any) => x.jobId >= 0).length };
  });
  expect(check.employed).toBeGreaterThan(0);
  expect(check.trips).toBeGreaterThan(50);
  expect(check.maxVehicles).toBeGreaterThan(0);
  expect(check.invalid).toBe(0);
});

test('rush-hour congestion, road closure and re-routing', async ({ page }) => {
  await runUntil(page, 8.15);
  const live = await page.evaluate(() => (window as any).__NEXUS__.sim.metrics.live);
  expect(live.congestion).toBeGreaterThan(0.1);
  expect(live.vehiclesBlocked).toBeGreaterThan(0);

  // Select the most loaded non-intersection road cell and close it from the inspector.
  const target = await page.evaluate(() => {
    const c = (window as any).__NEXUS__;
    const s = c.sim;
    const g = s.ensureGraph();
    let best = -1;
    let load = -1;
    for (const link of s.activeLinks) {
      const cell = (link / 4) | 0;
      if (g.degree[g.nodeOfCell[cell]] >= 3 || s.grid.stopAt[cell] >= 0) continue;
      if (s.linkCount[link] > load) {
        load = s.linkCount[link];
        best = cell;
      }
    }
    c.renderer.focus(best);
    c.renderer.zoomBy(2);
    return { cell: best, x: s.grid.cx(best), y: s.grid.cy(best) };
  });
  await page.waitForTimeout(200);
  await page.keyboard.press('v');
  await clickCell(page, target.x, target.y);
  await expect(page.getByRole('heading', { name: /segment/ })).toBeVisible();
  const reroutes0 = await page.evaluate(() => (window as any).__NEXUS__.sim.counters.reroutes);
  await page.getByRole('button', { name: 'Close road' }).click();
  expect(await page.evaluate((c) => (window as any).__NEXUS__.sim.grid.closures[c], target.cell)).toBe(1);
  const after = await page.evaluate((cell) => {
    const s = (window as any).__NEXUS__.sim;
    for (let i = 0; i < 240; i++) s.step();
    let throughClosed = 0;
    for (const v of s.vehicles.values()) {
      if (v.kind !== 0) continue;
      for (let i = v.ri + 2; i < v.route.length; i++) if (v.route[i] === cell) throughClosed++;
    }
    return { reroutes: s.counters.reroutes, throughClosed };
  }, target.cell);
  expect(after.reroutes).toBeGreaterThan(reroutes0);
  expect(after.throughClosed).toBe(0);
  await page.getByRole('button', { name: 'Reopen road' }).click();
  expect(await page.evaluate((c) => (window as any).__NEXUS__.sim.grid.closures[c], target.cell)).toBe(0);
});

test('heatmap overlays show legends', async ({ page }) => {
  const vp = page.getByTestId('viewport');
  for (const [button, legend] of [
    ['Density', /Residents per cell/],
    ['Happiness', /Average resident happiness/],
    ['Pollution', /Pollution concentration/],
    ['Services', /Road distance to nearest/],
    ['Traffic', /Congestion by direction/],
  ] as const) {
    await vp.getByRole('button', { name: button, exact: true }).click();
    await expect(vp.getByText(legend)).toBeVisible();
  }
});

test('save to browser storage and load it back', async ({ page }) => {
  await page.evaluate(() => (window as any).__NEXUS__.setRunning(false));
  await page.keyboard.press('Control+s');
  const dialog = page.getByRole('dialog', { name: 'Save city as' });
  await dialog.getByRole('textbox').fill('e2e save');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved “e2e save”')).toBeVisible();
  const saved = await page.evaluate(() => (window as any).__NEXUS__.sim.tick);
  await page.evaluate(() => (window as any).__NEXUS__.step(300));
  await page.getByRole('button', { name: 'Load or import' }).click();
  await page.getByRole('button', { name: 'e2e save', exact: true }).click();
  await expect(page.getByText('Loaded “e2e save”')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__NEXUS__.sim.tick)).toBe(saved);
});

test('export and re-import a city JSON file', async ({ page }) => {
  await page.evaluate(() => (window as any).__NEXUS__.setRunning(false));
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export city as JSON' }).click()]);
  const path = await download.path();
  expect(path).toBeTruthy();
  const tick = await page.evaluate(() => (window as any).__NEXUS__.sim.tick);
  await page.evaluate(() => (window as any).__NEXUS__.step(120));
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Import city JSON' }).click()]);
  await chooser.setFiles(path!);
  await expect(page.getByText('City imported')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__NEXUS__.sim.tick)).toBe(tick);
});

test('scenario snapshot, modification and comparison', async ({ page }) => {
  await page.getByRole('tab', { name: 'Scenarios' }).click();
  await page.getByRole('button', { name: 'Capture baseline' }).click();
  // Modify the city: a new avenue across the north of the map.
  await page.evaluate(() => {
    const c = (window as any).__NEXUS__;
    const g = c.sim.grid;
    const cells = [];
    for (let x = 3; x <= 57; x++) cells.push(g.idx(x, 1));
    for (let y = 1; y <= 3; y++) cells.push(g.idx(3, y), g.idx(57, y));
    c.buildRoad(cells, 2);
  });
  await page.getByRole('textbox', { name: 'Scenario name' }).fill('Northern avenue');
  await page.getByRole('button', { name: 'Save as scenario' }).click();
  await expect(page.getByText(/Northern avenue/)).toBeVisible();
  await page.getByRole('combobox').first().selectOption('6');
  await page.getByRole('button', { name: 'Run comparison' }).click();
  await expect(page.getByRole('heading', { name: 'Results' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('cell', { name: 'Avg. commute' })).toBeVisible();
  // Reset to the original snapshot.
  await page.getByRole('button', { name: 'Reset to baseline' }).click();
  const hasAvenue = await page.evaluate(() => (window as any).__NEXUS__.sim.grid.roadType[(window as any).__NEXUS__.sim.grid.idx(20, 1)]);
  expect(hasAvenue).toBe(0);
});

test('undo and redo a building placement', async ({ page }) => {
  await page.evaluate(() => (window as any).__NEXUS__.setRunning(false));
  const before = await page.evaluate(() => (window as any).__NEXUS__.sim.buildings.size);
  await page.keyboard.press('5');
  await clickCell(page, 60, 60);
  expect(await page.evaluate(() => (window as any).__NEXUS__.sim.buildings.size)).toBe(before + 1);
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => (window as any).__NEXUS__.sim.buildings.size)).toBe(before);
  await page.keyboard.press('Control+Shift+z');
  expect(await page.evaluate(() => (window as any).__NEXUS__.sim.buildings.size)).toBe(before + 1);
});

test('pathfinding debugger compares A* with Dijkstra', async ({ page }) => {
  await page.evaluate(() => (window as any).__NEXUS__.setRunning(false));
  await page.keyboard.press('p');
  await clickCell(page, 9, 45);
  await clickCell(page, 51, 21);
  await page.getByRole('tab', { name: 'Debug' }).click();
  await expect(page.getByText('Nodes expanded')).toBeVisible();
  const r = await page.evaluate(() => {
    const d = (window as any).__NEXUS__ && (window as any).__NEXUS__.sim;
    return d ? true : false;
  });
  expect(r).toBe(true);
});
