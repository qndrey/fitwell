// How far back the camera stands from the figure of the exercise animation, so that the whole figure, its bar or dumbbells and the
// bench are in the picture from every side (a machine's tall frame may run out of it). Plain vector maths on three.js objects; no WebGL, so tests can check every movement in Node.
import { Box3, Matrix4, Vector3, type Mesh, type Object3D } from 'three';
import { skeletonAt, type Body, type MotionSpec, type Skeleton } from '../../src/exercises/motion';
import type { Props } from './props';

/** The camera's vertical field of view, in degrees. */
export const FOV = 28;

/** Where the camera is: `az` turns it around the figure (0 is the side, π/2 the front of a standing figure), `el` lifts it. */
export interface View {
  az: number;
  el: number;
}
/** Where the camera looks and how far back it stands, per movement (the figure is 1.7 m tall; a pull-up bar is 2.3 m up). */
const FRAMING: Record<string, { x: number; y: number; d: number }> = {
  rest: { x: 0.02, y: 0.88, d: 3.7 },
  squat: { x: 0.02, y: 0.88, d: 3.9 },
  bench: { x: -0.2, y: 0.8, d: 3.3 },
  incline: { x: -0.2, y: 0.9, d: 3.5 },
  press: { x: 0.02, y: 1.12, d: 5.0 },
  row: { x: 0.0, y: 0.8, d: 3.9 },
  curl: { x: 0.02, y: 0.88, d: 3.9 },
  pull: { x: 0.0, y: 1.25, d: 5.8 },
  pullup: { x: 0.0, y: 1.3, d: 6.4 },
  lunge: { x: -0.3, y: 0.88, d: 4.1 },
  pushup: { x: 0.6, y: 0.5, d: 3.6 },
  legpress: { x: 0.35, y: 0.7, d: 4.8 },
  kneemachine: { x: 0.1, y: 0.6, d: 3.9 },
  lyingcurl: { x: 0.1, y: 0.55, d: 4.0 },
  chestpress: { x: 0.1, y: 0.85, d: 4.2 },
  machinerow: { x: 0.2, y: 0.85, d: 4.2 },
  pecdeck: { x: 0.0, y: 0.85, d: 5.2 },
  armmachine: { x: 0.0, y: 0.8, d: 4.0 },
  calf: { x: 0.0, y: 0.95, d: 4.4 },
  hipmachine: { x: 0.0, y: 0.7, d: 4.0 },
  seatedrow: { x: 0.6, y: 0.7, d: 5.0 },
  pushdown: { x: 0.2, y: 1.15, d: 5.0 },
  facepull: { x: 0.5, y: 1.0, d: 4.6 },
  straightarm: { x: 0.3, y: 1.15, d: 5.0 },
  crossover: { x: 0.1, y: 1.05, d: 5.4 },
};

/** The point looked at and the closest the camera comes, for a movement (null: the standing figure). */
export function framingFor(spec: MotionSpec | null): { x: number; y: number; d: number } {
  if (!spec) return FRAMING.rest!;
  const base = FRAMING[spec.pattern === 'pull' && !spec.variant.seated ? 'pullup' : spec.pattern] ?? FRAMING.squat!;
  // A Smith machine is 2.3 m tall: stand further back so its frame shows.
  return spec.variant.rails ? { ...base, y: Math.max(base.y, 1.05), d: base.d + 0.9 } : base;
}

/** How far the body reaches around its joints. */
const FLESH = 0.12;
/** Where in the movement the reach is measured. */
const SAMPLES = [0, 0.25, 0.5, 0.75, 1];

/** The corners of everything that must be in the picture, all through the movement: the body, the load and the bench (not the floor, nor a machine's frame). */
export function framePoints(spec: MotionSpec, props: Props, body?: Body): Vector3[] {
  const points: Vector3[] = [];
  const corners = (b: Box3, m?: Matrix4) => {
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) points.push(m ? new Vector3(x, y, z).applyMatrix4(m) : new Vector3(x, y, z));
  };
  for (const p of SAMPLES) {
    const k = skeletonAt(spec, p, body);
    props.update(k);
    props.group.updateMatrixWorld(true);
    const reach = (o: Object3D) => {
      if (o.userData.backdrop) return;
      const mesh = o as Mesh;
      if (mesh.isMesh) {
        mesh.geometry.computeBoundingBox();
        corners(mesh.geometry.boundingBox!, mesh.matrixWorld);
      }
      o.children.forEach(reach);
    };
    reach(props.group);
    for (const [name, j] of Object.entries(k as unknown as Record<string, Partial<Skeleton['bar']> | undefined>)) {
      if (name === 'bar' || typeof j?.x !== 'number' || typeof j.y !== 'number' || typeof j.z !== 'number') continue;
      const at = new Vector3(j.x, j.y, j.z);
      const b = new Box3(at.clone().subScalar(FLESH), at.clone().addScalar(FLESH));
      b.min.y = Math.max(0, b.min.y);
      if (name === 'headTop') b.max.y = j.y + 0.02; // nothing above it
      corners(b);
    }
  }
  return points;
}

/** The room left free at each edge of the picture, as a share of half its size. */
const MARGIN = 0.04;

/** The distance from the target at which every point is in a picture of this shape, seen from `view`. */
export function distanceToFit(points: Vector3[], target: { x: number; y: number }, view: View, aspect: number): number {
  const tanV = Math.tan((FOV * Math.PI) / 360) * (1 - MARGIN);
  const tanH = tanV * aspect;
  const [sa, ca, se, ce] = [Math.sin(view.az), Math.cos(view.az), Math.sin(view.el), Math.cos(view.el)];
  let d = 0;
  for (const q of points) {
    const x = q.x - target.x;
    const y = q.y - target.y;
    // Towards the camera, to the right and up, as the camera sees it.
    const near = x * sa * ce + y * se + q.z * ca * ce;
    const right = x * ca - q.z * sa;
    const up = -x * sa * se + y * ce - q.z * ca * se;
    d = Math.max(d, near + Math.abs(right) / tanH, near + Math.abs(up) / tanV);
  }
  return d;
}
