/** Message/state shapes used by the browser; the server validates incoming data. */
interface FloatMotion {
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  vy: number;
  nx: number;
  nz: number;
}
export type FloatType = "duck" | "donut" | "boat";
export interface SharedFloat extends FloatMotion {
  id: string;
  owner: string;
  kind: FloatType;
  heldBy: string | null;
  revision: number;
}
export type PhysicsFrame = FloatMotion & { id: string; revision: number };
export type ObjectAction =
  | { type: "water_swipe"; x: number; z: number }
  | { type: "pointer"; x: number | null; z: number | null }
  | { type: "add_object"; kind: FloatType }
  | { type: "grab_object" | "release_object"; id: string }
  | { type: "move_object"; id: string; x: number; z: number }
  | { type: "physics_frame"; epoch: number; objects: PhysicsFrame[] };
