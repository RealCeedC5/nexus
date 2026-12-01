# NEXUS — Real-Time Urban Simulation & Intelligence Engine

NEXUS is an agent-based city simulator that runs entirely in the browser. Every resident is an agent with a home, a job or school, a daily schedule and needs. Agents choose where to go and how to get there, then drive, ride the bus or walk along A\* routes through a road network with real queues, traffic signals and spill-back. Everything on screen is computed from that simulated world: traffic, commute times, the city budget, coverage, pollution and every chart.

![NEXUS at the morning rush hour with the directional traffic overlay](docs/overview.png)

| Rush hour, zoomed in | A\* versus Dijkstra |
|---|---|
| ![Queues at signals, a selected car and its remaining route](docs/rush-hour.png) | ![Explored nodes, frontier and optimal path](docs/pathfinding.png) |

---

## Contents

- [The problem it explores](#the-problem-it-explores)
- [Quick start](#quick-start)
- [Deploy to GitHub Pages](#deploy-to-github-pages)
- [A five-minute tour](#a-five-minute-tour)
- [Simulation architecture](#simulation-architecture)
- [Agent behaviour](#agent-behaviour)
- [A\* pathfinding](#a-pathfinding)
- [Traffic model](#traffic-model)
- [Economy, services and environment](#economy-services-and-environment)
- [Events](#events)
- [Scenario experiments](#scenario-experiments)
- [Deterministic simulation](#deterministic-simulation)
- [Data structures](#data-structures)
- [Performance](#performance)
- [Testing](#testing)
- [Computer Science Concepts Demonstrated](#computer-science-concepts-demonstrated)
- [Technical limitations](#technical-limitations)
- [Future development](#future-development)
- [Project structure](#project-structure)

---

## The problem it explores

City-scale outcomes such as congestion, commute times, service coverage and budgets come from millions of small individual decisions interacting through shared, capacity-limited infrastructure. NEXUS asks how far a small set of explainable rules gets you:

- If a road closes, a bridge opens, or bus fares drop, what happens to commutes, congestion and happiness, and how sure can we be that the change caused it?
- How do bottlenecks such as bridges, intersections and parking-garage exits create queues that spill back across a network?
- How do local placement decisions (a hospital here, a factory there) shape city-wide metrics?

The answer is an engine where every metric is traceable: tooltips state the formula, the citizen inspector shows the happiness factors one by one, and the pathfinding debugger shows every node A\* expanded.

## Quick start

Requirements: Node.js 20.19 or newer (22 recommended, see `.nvmrc`).

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # 84 unit tests (Vitest)
npm run build        # type-check + production build into dist/
npm run test:e2e     # 9 Playwright end-to-end tests against the production build
npm run bench        # headless engine benchmark (prints a Markdown table)
```

For `test:e2e`, run `npx playwright install chromium` once. To use an existing Chrome instead, set `PW_CHROME_PATH=/path/to/chrome`.

## Deploy to GitHub Pages

The repository ships with two GitHub Actions workflows:

| Workflow | Trigger | What it does |
|---|---|---|
| `.github/workflows/ci.yml` | push to `main`, pull requests | type-check, unit tests, build, engine benchmark (written to the job summary), Playwright E2E tests |
| `.github/workflows/deploy.yml` | push to `main`, manual | unit tests, build, publish `dist/` to GitHub Pages |

1. Create an empty repository on GitHub (for example `nexus`).
2. Push this project:
   ```bash
   git remote add origin https://github.com/<your-username>/nexus.git
   git push -u origin main
   ```
3. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
4. The *Deploy to GitHub Pages* workflow runs on every push to `main`. The site appears at `https://<your-username>.github.io/nexus/`.

The Vite build uses relative asset paths (`base: './'`), so the same build works for project pages, user pages and any other static host without configuration. No backend is needed.

## A five-minute tour

The app opens on a seeded demo city, *Riverside*: 64 × 64 cells (6.4 × 6.4 km), about 5,100 residents, a river with three bridges and two bus lines. The clock starts at 05:30 on Monday.

1. **Watch the morning commute.** Switch the overlay to **Traffic** (top right). Around 08:00 the office commute builds queues; red segments are directions whose links are full or delayed. Zoom in to see cars stop at signals and queues spill back across intersections.
2. **Inspect anything.** With the select tool (`V`), click a car to see its route, speed, waiting time and driver. Click a resident to see home, job, needs and the happiness breakdown. Click a road to see per-direction occupancy, speed, delay and flow.
3. **Close a road.** In the road inspector, choose **Close road**. Affected cars re-plan with A\*; cars facing the closed cell make U-turns. Compare the *Travel time index* and *Avg. commute* in the City tab and the bottom chart.
4. **Trigger events.** The Events tab has accidents (police/fire units are dispatched along A\* routes), roadworks, power outages, heavy rain, heatwaves, disease outbreaks (SIR model), business closures and transit disruptions.
5. **Run an experiment.** In Scenarios: capture a baseline, build a fourth bridge, save it as scenario B, reset, and run the comparison. Each scenario is simulated headlessly in a Web Worker with the same random seed, and you get a table of differences and charts.
6. **Look under the hood.** Use the pathfinding tool (`P`) and click two road cells to compare A\* with Dijkstra. Turn on developer overlays in the Debug tab for the road graph, routes, destinations, agent states and blockages, plus per-system timings and the live state hash.

You can also build a city from scratch: **New city → Empty flat land**, draw roads (`R`, drag), place zones (`1`–`9`), then **City → Fill homes**. Press `?` in the app for all shortcuts.

## Simulation architecture

The engine (`src/engine`) is plain TypeScript with no dependency on React, PixiJS or the DOM. The same code runs the live city on the main thread, scenario comparisons in a Web Worker, and tests and benchmarks in Node.

```mermaid
flowchart LR
  subgraph UI["React UI (src/features, src/components)"]
    TB[Top bar & tools] --> C
    P[Panels & charts] -- read snapshots --> S[(Zustand stores)]
  end
  C[Controller<br/>fixed-timestep loop · undo/redo · persistence] -- step() --> E
  C -- publish 5 Hz --> S
  C -- render(alpha) --> R[PixiJS renderer<br/>layers · culling · overlays]
  R -- reads --> E
  subgraph E["Simulation engine (src/engine)"]
    W[(World state<br/>typed arrays · maps)]
    SYS[Ordered systems]
  end
  C -- serialize --> IDB[(IndexedDB / JSON export)]
  C -- snapshots --> WK[Web Worker<br/>scenario runs]
```

**Fixed timestep.** One tick advances the world by exactly 5 simulated seconds (720 ticks per hour, 17,280 per day). The controller's `requestAnimationFrame` loop accumulates real time × speed and runs whole ticks within an 11 ms budget per frame. If the device can't keep up, it drops backlog rather than spiralling. Rendering interpolates agent positions between the previous and current tick (`alpha`), so motion stays smooth at any speed.

**Systems run in a fixed order every tick** (`src/engine/systems/index.ts`):

| # | System | Responsibility |
|---|---|---|
| 1 | `time` | advance the clock |
| 2 | `needs` | hunger, energy, social, health, happiness; wages and output for workers (1/12 of agents per tick) |
| 3 | `destinations` | rule-based decisions: what to do next, where to go (same bucket) |
| 4 | `trips` | mode choice (car / bus / walk), queue path requests |
| 5 | `pathfinding` | re-route requests first, then new requests (count-limited budget); transit route maintenance |
| 6 | `traffic` | vehicles, buses, emergency units, pedestrians; signals; link travel-time learning |
| 7 | `activities` | arrivals become activities: shifts, purchases, leisure, treatment |
| 8 | `services` | coverage BFS (hourly or when dirty), energy and pollution every 10 min |
| 9 | `economy` | rolling 24 h ledger, nightly close (rent, upkeep, bankruptcies) |
| 10 | `population` | immigration, emigration, labour market, school places |
| 11 | `statistics` | live statistics every simulated minute |
| 12 | `recorder` | hourly metric samples (the time series behind every chart) |
| 13 | `events` | incident lifecycle, random events, epidemic spread |

Systems communicate through shared state and a small typed **event bus** (`networkChanged`, `buildingsChanged`, `incidentStarted`…). For example, a road edit invalidates the road graph and routing caches, marks vehicles with now-invalid routes for re-routing, and flags bus routes for rebuilding.

## Agent behaviour

Each citizen (`src/engine/core/types.ts`) has an age group, education, income level (from job tier), home, job or school, money, a car (and where it is parked), six needs (happiness, health, energy, hunger, social, groceries), schedule traits (wake and sleep times, shift jitter, sociability) and an expected commute time.

**Decision rules** (`src/engine/agents/behavior.ts`) form a priority-ordered state machine, evaluated once per simulated minute:

1. health below 30 → go to the nearest operating hospital;
2. continue the current activity until it ends (workers may take a lunch trip);
3. night → go home and sleep;
4. hungry → eat at home if there are groceries, otherwise eat out;
5. work or school schedule → commute. **Departure = shift start − expected commute − 10 min**, and the expectation is an exponential moving average of experienced commutes, so agents adapt to congestion;
6. low groceries → shopping trip;
7. low social need → leisure (parks, recreation, commercial);
8. otherwise go home.

**Destination choice** is a multinomial logit model, the standard tool of transport demand modelling. Candidates are the *k* nearest operating, open, reachable buildings of the right category, found with a spatial hash. Each gets a utility U = ln(attractiveness) − β·travel time − crowding − weather penalties, and is sampled with P(j) = e^{U_j} / Σ e^{U_k} using the seeded RNG.

**Mode choice** is a logit over car (only if the agent owns one *and* it is parked at the origin), bus (best single route with stops within walking distance; walk + expected wait (headway / 2) + ride time + fare) and walking (with a penalty beyond 15 minutes).

**Agents never teleport.** Every trip is a vehicle or a pedestrian moving along an A\* path. A trip between road networks that aren't connected fails, and the agent waits and retries.

## A\* pathfinding

`src/engine/pathfinding/astar.ts`, graph in `src/engine/world/roadGraph.ts`.

- **Graph.** Road cells are nodes; 4-neighbour road adjacencies are directed edges stored in **Compressed Sparse Row** form (`offsets`, `targets`, `edgeLink`). Each edge carries a stable `linkId = cell × 4 + direction`, so per-link traffic state survives graph rebuilds. Connected components come from **union–find**; segments (maximal chains between intersections) from a flood fill.
- **Search.** A\* with a typed-array **binary heap** (lazy deletion instead of decrease-key) and **generation-stamped** scratch arrays, so starting a search is O(1) instead of clearing O(V) arrays.
- **Costs.** Car edges cost the link's routing travel time (seconds). Closed cells cost ∞. The heuristic is Manhattan distance × (100 m ÷ max speed). No edge can be faster than that, so the heuristic is **admissible** and A\* returns optimal paths. The unit tests check this against Dijkstra on random weighted graphs.
- **Congestion-aware, cache-safe.** Observed link travel times feed an exponential moving average, frozen into a routing-cost snapshot every 15 simulated minutes. Between snapshots A\* is a pure function of (from, to, mode), so an **LRU path cache** keyed by `(mode, from, to)` is invisible to results. It clears whenever the routing version changes (new snapshot, edits, closures).
- **Dynamic re-routing.** Closures mark affected vehicles. A vehicle re-plans from the end of its current link; if that cell is closed it performs a **U-turn** onto the opposite link. Cars stuck for three minutes also re-plan (up to three times).
- **Debug view.** Explored nodes coloured by expansion order, the frontier, the final path, cost, path length, nodes expanded, heap pushes and timings, side by side for A\* and Dijkstra.

## Traffic model

`src/engine/systems/traffic.ts` implements a **mesoscopic link-queue model**, the family used by large agent-based transport simulators:

- Each directed link holds a **FIFO queue** and a storage capacity: lanes × 100 m ÷ 7.5 m per vehicle (buses count double).
- Speed on a link follows the **Greenshields fundamental diagram**, v = v_free·(1 − 0.85·k), where k is the density of *other* vehicles. A vehicle can't pass the vehicle `lanes` positions ahead of it.
- A vehicle at the end of a link moves on only if (0) its **traffic signal** is green, (a) the next cell isn't closed, (b) the next link has free storage (otherwise the queue **spills back** upstream), and (c) the intersection still has capacity this tick (a **token bucket**: 0.5 vehicles/s/lane, × 0.62 at junctions).
- **Signals.** Every intersection runs a fixed-time 60 s, two-phase cycle with staggered offsets. Avenues get the longer green split (65/35). Waiting at a red light is normal operation and is *not* counted as congestion.
- **Capacity calibration.** As in MATSim's flow and storage capacity factors for sampled populations, link capacities are scaled by 0.25. A few thousand agents then load a 6 km city the way roughly four times as many trips would.
- Links are processed in ascending id order every tick. This makes results independent of insertion history, which save/load relies on.
- Emergency vehicles use sirens: free-flow speed × 1.25, unaffected by queues and signals.
- **Public transport.** Stops on road cells, routes as closed loops computed with A\* between consecutive stops, buses driving in the same traffic (and blocking the lane while dwelling), boarding and alighting (40 seats, fares, waiting-time statistics), riders giving up after 30 minutes, and route suspension and recovery.

Road metrics are defined precisely in the in-app tooltips. **Congestion** is the mean delay state of cars on the road (blocked = 1, moving = 1 − v/v_free, red light = 0). **Travel time index** is Σ actual car trip time ÷ Σ free-flow time including expected signal delay. **Road utilisation** is vehicles ÷ storage.

## Economy, services and environment

- **Households and businesses.** Workers earn hourly wages by job tier (income tax withheld). Adults pay daily rent (the city keeps a property-tax share). Shops, markets and centres earn from purchases (with sales tax); offices and industry produce output per worker-hour (business tax). Businesses pay wages and upkeep; **seven loss-making days close a business** and lay off its staff. It may reopen later.
- **City budget.** A per-category ledger: income tax, sales tax, property tax, business tax, fares and fees against road upkeep, public building upkeep, public-sector wages, unemployment welfare, bus operations, emergency dispatches and construction. Tax rates and the bus fare are adjustable policy. Taxes above the defaults lower happiness and residential demand.
- **Demand indicators.** Residential (job availability, happiness, tax burden → immigration), commercial (expected visits ÷ visits needed for every shop to break even) and workplace (job seekers ÷ open positions).
- **Services.** Coverage is the road-network distance from every road cell to the nearest *operating* (powered, staffed) service, computed with one **multi-source BFS** per service type. It drives healthcare and education coverage, happiness and health targets, and the service heatmaps.
- **Pollution.** A grid field updated every 10 minutes. Industry (scaled by activity) and vehicles on links emit; parks absorb; the field decays (faster in rain) and **diffuses** with an explicit Euler step of the heat equation (5-point Laplacian stencil, no-flux boundaries).
- **Energy.** Residents at home (time-of-day profile), businesses scaled by staff and customers when open, public services constant, and cooling load during heatwaves. It is integrated into MWh per day.
- **Heatmaps.** Population density (kernel-smoothed with box blurs), traffic (per-direction congestion), happiness by neighbourhood (resident-weighted, scaled to the observed spread), pollution, and coverage by service. Each is drawn as one canvas texture with one pixel per cell, scaled up with linear filtering: a single sprite regardless of city size.

## Events

Nine event types, triggerable from the Events tab or sampled hourly from the seeded RNG:

| Event | Consequences |
|---|---|
| Road accident | closes a cell; the nearest police/fire unit drives there along an A\* route; the road reopens 20 min after it arrives (3 h if no unit can reach it); queues and re-routing |
| Road closure | closes a cell until reopened; every affected vehicle re-plans, with U-turns |
| Road construction | halves lanes, speed and storage on part of a segment for 36 h; costs $8,000 |
| Power outage | buildings within 6 cells stop operating; no work output or services; residents unhappy; energy demand drops |
| Heavy rain | road speeds −25 %, accident risk × 2.5, parks less attractive, pollution washes out |
| Heatwave | +35 % cooling energy, lower health targets (seniors most), more hospital trips |
| Disease outbreak | **SIR** epidemic: P(infection per hour) = 1 − e^{−β·I/N} among people in the same building; hospitals speed recovery |
| Business closure | business shuts for 3 days; staff lose their jobs |
| Transit disruption | a route is suspended; waiting and on-board passengers continue on foot |

## Scenario experiments

![Scenario comparison: baseline, fourth bridge and free buses over 24 simulated hours](docs/scenarios.png)

1. **Capture baseline** serializes the complete world state (and pauses).
2. Modify the city: build roads, bridges, bus lines, services, or change taxes.
3. **Save as scenario**, optionally **Reset to baseline**, and prepare more variants.
4. **Run comparison**: each snapshot is deserialized in a **Web Worker** (falling back to time-sliced main-thread execution) and simulated for 6–72 hours. All scenarios are re-seeded with the **same seed**. This is the *common random numbers* technique from simulation experiment design, so differences come from the change rather than luck.
5. Results: a table of metrics (stocks = final value, rates = window average), absolute values and percentage change against the baseline, coloured by whether the change is good for the city, plus time-series charts per metric and each run's state hash.

## Deterministic simulation

Same seed + same actions ⇒ same city, hash for hash.

- **Seeded PRNG.** sfc32 seeded through splitmix32. Its 128-bit state is saved with the city. Normal variates use the Irwin–Hall sum of uniforms rather than Box–Muller, avoiding `Math.log`/`Math.cos`.
- **No wall-clock in the logic.** Per-tick budgets (pathfinding) are counts, not milliseconds. Timings are only observed by the profiler.
- **Canonical iteration order.** Maps iterate in insertion order, which serialization preserves. Link queues are rebuilt from vehicle sequence numbers, and active links are processed in sorted order.
- **Pure caching.** The path cache can't change outcomes (see above).
- **Proven by tests.** `tests/unit/persistence.test.ts` runs a city 1,600 ticks straight, and separately runs 800 ticks, saves to JSON, loads, and runs 800 more. The two state hashes must be identical. `tests/unit/determinism.test.ts` checks that two runs with the same seed have identical hashes, metric histories and counters.
- **Caveat.** Logit choices use `Math.exp`, which ECMAScript lets engines approximate. Results are bit-identical on the same JavaScript engine; across engines they can, rarely, diverge.

The Debug tab shows a live FNV-1a **state hash** over citizens, vehicles, pedestrians, buildings, money and RNG state.

## Data structures

| Structure | Where | Why |
|---|---|---|
| Structure-of-arrays typed arrays (`Uint8Array`, `Int32Array`, `Float32Array`) | grid, link state, pollution, coverage | compact, cache-friendly whole-grid passes |
| CSR adjacency | road graph | compact, fast neighbour iteration for A\* and BFS |
| Binary min-heap on typed arrays | A\* open set | O(log n) push/pop, no object allocation |
| Generation-stamped arrays | A\* g-scores, parents, closed set | O(1) search reset |
| Union–find (path halving, union by size) | road components | near-constant connectivity queries |
| Uniform-grid spatial hash with exact ring-search stop rule | destination and job candidates | k-nearest queries in O(k + buckets) |
| LRU cache (`Map` insertion order) | routes | memoised A\* |
| Per-link FIFO queues + active-link set | traffic | only occupied links are processed |
| Token buckets | intersections | smooth fractional capacities |
| Bucketed agent lists (12 buckets) | needs and decisions | staggered updates spread CPU evenly |
| Ring buffers of hourly aggregates | trip statistics, rolling 24 h finances | O(24) rolling metrics, small saves |
| Command objects with inverses | undo/redo | edit history |

## Performance

Measured with `npm run bench` (Node 22, 2-core Intel Xeon @ 2.3 GHz virtual machine). Window: 06:30–09:30 simulated (morning rush, 2,160 ticks). Your numbers will differ; CI writes a fresh table into each run's summary.

| City | Grid | Agents | Peak vehicles | ms / tick | Ticks / s | Worst tick (ms) | A\* calls | A\* avg (ms) | Path-cache hits |
|---|---|---|---|---|---|---|---|---|---|
| small | 48×48 | 1,522 | 46 | 0.083 | 12,061 | 4.6 | 961 | 0.012 | 25 % |
| demo | 64×64 | 5,140 | 422 | 0.220 | 4,555 | 5.7 | 2,756 | 0.010 | 33 % |
| large | 96×96 | 13,020 | 722 | 0.781 | 1,281 | 13.8 | 5,407 | 0.030 | 27 % |

At the in-app "60×" speed (720 ticks/s), the demo city needs about 0.16 s of simulation work per real second. The slowest ticks (about 6–9 ms) are the once-per-hour bookkeeping ticks (coverage BFS, metric sample, labour market); 99 % of the other ticks take under 1 ms.

Browser rendering was only measured in headless Chrome with software WebGL (SwiftShader), where the demo renders at about 20 FPS at 1600 × 960. That is not representative of a real GPU, so no hardware FPS figure is claimed. The Debug tab shows live FPS, ticks per second (achieved and target), tick and render times, per-system timings, agent and vehicle counts, pathfinding calls, average A\* time, cache hit rate and rendered objects on your own machine.

Techniques: fixed timestep decoupled from rendering, time-budgeted frame loop with backlog dropping, staggered agent updates, count-limited pathfinding per tick, path caching, typed arrays, sprite pooling with one shared texture (no per-agent display-object allocation), viewport culling of agents, static layers rebuilt only on change (version counters and status signatures), heatmaps as single textures, React updates throttled to about 5 Hz with high-frequency hover state in a separate store, and scenario runs in a Web Worker.

## Testing

```bash
npm test          # Vitest, 84 tests in 14 files
npm run test:e2e  # Playwright, 9 tests (production build, real WebGL via SwiftShader in CI)
```

| Area | Tests |
|---|---|
| Grid placement | legal/illegal placement, occupied cells, roads, water, funds, missing road access, L-drags, bulldozing |
| Road connectivity & graph | CSR correctness, intersections/dead ends/segments, components, lazy rebuild, union–find |
| A\* & reconstruction | straight paths, unreachable goals, path validity on random grids, **optimality vs Dijkstra on random weighted graphs**, trace output, closures, admissibility, heap order, LRU cache |
| Traffic | moving cell by cell, free-flow speed when alone, Greenshields slowdown, blocking and resuming, intersection throughput limit, FIFO order, closure re-routing, U-turns, signal phases and splits, red-light waits not counted as congestion |
| Agents | wake → commute → work, return home and sleep, school attendance, eating, seeking care, occupancy counters consistent with activities, logit destination choice (reachable, open), mode choice rules |
| Economy | wages and income tax, rent and property tax, bankruptcy after 7 loss days, ledger consistency |
| Metrics | employment, coverage via BFS, commute and travel time index from trip buckets, congestion baseline, commercial demand, documented formulas, heatmap fields |
| Events | accident dispatch and clearance, closures, construction capacity, heatwave energy, outages, business closure, transit disruption, outbreak |
| Save/load | JSON round trip, **deterministic continuation after load**, rejection of corrupted or foreign files |
| Scenarios & determinism | same seed ⇒ same results, modifications change outcomes, diff and percentage maths, identical runs and layouts |
| Persistence | IndexedDB store (with `fake-indexeddb`) |
| End-to-end | launch, build a city from scratch (roads, zones, citizens, trips on valid roads), rush-hour congestion with closure and re-routing, heatmaps, save/load, export/import, scenario comparison and reset, undo/redo, pathfinding debugger, and zero console errors |

The app exposes `window.__NEXUS__` (the controller) so end-to-end tests can read simulation state and map grid cells to screen positions.

## Computer Science Concepts Demonstrated

| Concept | Where it is implemented |
|---|---|
| **Graph search: A\*, Dijkstra, admissible heuristics** | `pathfinding/astar.ts`; optimality proven by tests against Dijkstra; visual comparison in the debugger |
| **Priority queues** | typed-array binary heap with lazy deletion (`pathfinding/binaryHeap.ts`) |
| **Graph representation** | Compressed Sparse Row adjacency built from a grid (`world/roadGraph.ts`) |
| **Disjoint sets** | union–find with path halving and union by size for road components |
| **Breadth-first search** | multi-source BFS for service coverage in O(V + E) (`systems/services.ts`) |
| **Spatial data structures** | uniform-grid spatial hash with k-nearest-neighbour ring search (`world/spatialIndex.ts`) |
| **Memoisation & cache invalidation** | LRU path cache, correct because costs are frozen per epoch (referential transparency) |
| **Discrete-time simulation** | fixed timestep, ordered systems, decoupled render interpolation |
| **Agent-based modelling** | needs-driven priority state machines, adaptive departure times (EMA learning) |
| **Discrete choice / probability** | multinomial logit for destination and mode choice; weighted sampling |
| **Queueing & traffic flow theory** | link-queue model, Greenshields fundamental diagram, storage spill-back, token-bucket capacities, fixed-time signals |
| **Numerical methods** | explicit Euler diffusion (5-point Laplacian stencil) for pollution; box-blur kernel density estimation |
| **Epidemic modelling** | SIR transmission within shared locations |
| **Pseudo-random number generation & reproducibility** | sfc32 + splitmix32, serializable state, Irwin–Hall normals, common random numbers in experiments |
| **Hashing** | FNV-1a state fingerprints for determinism checks |
| **Greedy approximation algorithms** | greedy maximum-coverage placement of public services in the city generator ((1 − 1/e)-approximation) |
| **Concurrency** | Web Worker scenario runs with progress messages and a time-sliced fallback |
| **Software architecture** | engine separated from rendering and UI; publish/subscribe event bus; command pattern for undo/redo |
| **Serialization & validation** | versioned save format, structural and referential validation, safe handling of corrupted input |
| **Data-oriented design** | structure-of-arrays typed arrays, object pooling, culling, dirty flags |
| **Testing** | unit, property-style randomized and end-to-end tests; deterministic seeds |

## Technical limitations

These are known and deliberate simplifications:

- **Transit** uses single routes without transfers, headway-based service without timetables, and no capacity planning.
- **Households aren't modelled.** Agents are individuals; children pay no rent and get meals at home and school. There are no births, deaths or ageing, and education is fixed.
- **Road capacities are scaled by 0.25** to make a few thousand agents produce urban congestion. Displayed populations are agent counts, not scaled populations.
- **Intersections** are two-phase fixed-time signals without turn lanes, protected turns or adaptive timing. There are no lane changes beyond a simple multi-lane spacing rule.
- **The economy** is closed and stylised: there are no supply chains, and offices and industry "export" their output. Energy is demand-only, with no power plants or grid constraints.
- **The live simulation runs on the main thread** (scenario runs use a worker). Very large cities trade frame rate for simulation speed.
- **Edge cases:** cars on a road that is demolished return to their trip origin. A driver stuck behind a closure for a long time parks and walks, and the car is moved to the destination.
- **Undo** covers construction, demolition and transit creation, not policy changes or events. Demolished buildings come back empty.
- **Saves live in the browser** (IndexedDB). Clearing site data removes them; use *Export* for backups.
- **Determinism** is bit-exact within one JavaScript engine (see the caveat above).
- **Browser performance** has only been measured under software rendering (see Performance).

## Future development

- Run the live simulation in a Web Worker with shared typed arrays for render state.
- Contraction hierarchies or ALT landmarks for faster routing on larger maps, plus incremental re-planning (D\* Lite).
- Traffic-actuated signals, turn lanes and lane-changing; parking capacity.
- Households, life cycles and land-value-driven development.
- Transit transfers (RAPTOR), timetables and on-demand services.
- Calibrating model parameters against real travel-survey data; batch experiments with confidence intervals over many seeds.
- A WebGPU renderer and instanced agents for 50k+ agents.

## Project structure

```
src/
  app/                 App shell, controller (loop, tools, undo, persistence), right panel
  components/          UI kit (tooltips, stat rows, meters, dialogs, toasts)
  features/            topbar, toolbar, viewport, inspector, city, events, scenarios,
                       transit, debug, analytics (charts), dialogs, persistence
  engine/
    core/              Simulation, constants, RNG, clock, event bus, profiler,
                       network (links, signals, routing costs), edits, state hash
    world/             grid, catalog, road graph (CSR), union-find, spatial index, generator
    pathfinding/       A*, binary heap, LRU path cache
    agents/            behaviour rules, logit choice, wellbeing, lifecycle, schedules
    systems/           needs/decisions, trips, paths, traffic, transit, activities,
                       services, economy, population, statistics, incidents
    metrics/           metric definitions (formulas), heatmaps, metric types
    scenarios/         headless runner, comparison maths
    persistence/       serialize / deserialize / validate
  rendering/
    pixi/              CityRenderer (layers, camera, input), palette
    layers/            terrain, roads, buildings, transit, agent sprites
    overlays/          heatmaps, traffic, signals, interaction, debug
  stores/              Zustand stores (UI state, simulation snapshot)
tests/unit/            Vitest suites
tests/e2e/             Playwright acceptance tests
scripts/bench.ts       headless benchmark
```

**Stack:** React 19, TypeScript, Vite, Tailwind CSS 4, Zustand, PixiJS 8, Recharts, Lucide icons, Vitest, Playwright. Typeface: Overpass, an open-source descendant of the US road-sign face Highway Gothic. The map uses urban-planning land-use colour conventions (residential yellow, commercial red, industrial purple, civic blue, parks green), muted so that saturated colours are reserved for data.
