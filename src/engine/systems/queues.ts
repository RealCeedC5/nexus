import type { Mode, Purpose, WalkStage } from '../core/types';

/** A request to the path system: compute a route and spawn a vehicle or pedestrian. */
export interface PathRequest {
  citizenId: number;
  mode: Mode;
  from: number;
  to: number;
  destBuilding: number;
  purpose: Purpose;
  stage: WalkStage;
}

/** Emitted by the traffic system when a traveller reaches its destination building. */
export interface Arrival {
  citizenId: number;
  building: number;
  cell: number;
  mode: Mode;
}
