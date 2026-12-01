import { Container, Sprite, Texture } from 'pixi.js';
import { VehicleKind, VState, type Simulation } from '../../engine';
import { CELL, COLORS, ROUTE_COLORS, congestionColor } from '../pixi/palette';

interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Vehicles and pedestrians drawn as pooled sprites (one shared white texture,
 * tinted) — thousands of agents without creating React components or
 * re-allocating display objects. Positions are interpolated between the
 * previous and the current simulation tick for smooth motion at any speed.
 */
export class AgentLayer {
  readonly container = new Container();
  private vehicles = new Container();
  private walkers = new Container();
  private vPool: Sprite[] = [];
  private wPool: Sprite[] = [];
  rendered = 0;

  constructor() {
    this.container.addChild(this.walkers, this.vehicles);
  }

  private sprite(pool: Sprite[], parent: Container, i: number): Sprite {
    let s = pool[i];
    if (!s) {
      s = new Sprite(Texture.WHITE);
      s.anchor.set(0.5);
      pool[i] = s;
      parent.addChild(s);
    }
    s.visible = true;
    return s;
  }

  update(
    sim: Simulation,
    alpha: number,
    view: Bounds,
    opts: { vehicles: boolean; pedestrians: boolean; colorByState: boolean; time: number; highlight: number },
  ): void {
    let vi = 0;
    const pad = 1;
    if (opts.vehicles) {
      const wf = sim.weather.rain > 0 ? 0.75 : 1;
      for (const v of sim.vehicles.values()) {
        if (v.state === VState.Entering) continue;
        const x = v.px + (v.x - v.px) * alpha;
        const y = v.py + (v.y - v.py) * alpha;
        if (x < view.x0 - pad || x > view.x1 + pad || y < view.y0 - pad || y > view.y1 + pad) continue;
        const s = this.sprite(this.vPool, this.vehicles, vi++);
        s.position.set(x * CELL, y * CELL);
        s.rotation = v.angle;
        if (v.kind === VehicleKind.Bus) {
          const r = sim.routes.get(v.routeId);
          s.width = 8.5;
          s.height = 3.6;
          s.tint = r ? ROUTE_COLORS[r.colorIndex % ROUTE_COLORS.length] : COLORS.signal;
        } else if (v.kind === VehicleKind.Emergency) {
          s.width = 6;
          s.height = 3.2;
          s.tint = Math.floor(opts.time / 250) % 2 === 0 ? COLORS.emergencyA : COLORS.emergencyB;
        } else {
          s.width = 5.2;
          s.height = 2.8;
          const link = sim.grid.linkId(v.route[v.ri], v.route[Math.min(v.ri + 1, v.route.length - 1)]);
          const vf = sim.linkVf[link] * wf;
          if (opts.colorByState) {
            s.tint = v.state === VState.Blocked ? COLORS.stop : v.state === VState.Moving ? COLORS.go : COLORS.caution;
          } else if (v.state === VState.Signal) {
            s.tint = COLORS.car;
          } else if (v.state === VState.Blocked) {
            s.tint = COLORS.stop;
          } else {
            const slow = vf > 0 ? 1 - v.speed / vf : 0;
            s.tint = slow < 0.3 ? COLORS.car : congestionColor(slow);
          }
        }
        if (v.id === opts.highlight) {
          s.width *= 1.5;
          s.height *= 1.5;
          s.tint = COLORS.signal;
        }
        s.alpha = 1;
      }
    }
    for (let i = vi; i < this.vPool.length; i++) this.vPool[i].visible = false;

    let wi = 0;
    if (opts.pedestrians) {
      for (const w of sim.walkers.values()) {
        const x = w.px + (w.x - w.px) * alpha;
        const y = w.py + (w.y - w.py) * alpha;
        if (x < view.x0 - pad || x > view.x1 + pad || y < view.y0 - pad || y > view.y1 + pad) continue;
        const s = this.sprite(this.wPool, this.walkers, wi++);
        s.position.set(x * CELL, y * CELL);
        s.width = 1.7;
        s.height = 1.7;
        s.tint = w.citizenId === opts.highlight ? COLORS.signal : COLORS.pedestrian;
        s.alpha = 0.85;
      }
    }
    for (let i = wi; i < this.wPool.length; i++) this.wPool[i].visible = false;
    this.rendered = vi + wi;
  }
}
