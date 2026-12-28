// The camera of the exercise animation: the figure and what it lifts stay in the picture from every side, all through the movement.
import { Mesh, PerspectiveCamera, Vector3, type MeshStandardMaterial, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { MOTIONS, skeletonAt } from '../src/exercises/motion';
import { distanceToFit, FOV, framePoints, framingFor } from '../ui/shared/framing';
import { buildProps, makeMaterials } from '../ui/shared/props';

const mats = makeMaterials({ tint: 0xe4572e, body: 0xc9bfb2, load: 0x2f5d50, steel: 0xb0b0b0, furniture: 0x8a8378, floor: 0xddd6cc });
const ASPECT = 4 / 3;
const TURNS = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);

/** The camera as the player places it. */
function cameraAt(target: { x: number; y: number }, d: number, az: number, el: number): PerspectiveCamera {
  const camera = new PerspectiveCamera(FOV, ASPECT, 0.1, 30);
  camera.position.set(target.x + d * Math.sin(az) * Math.cos(el), target.y + d * Math.sin(el), d * Math.cos(az) * Math.cos(el));
  camera.lookAt(target.x, target.y, 0);
  camera.updateMatrixWorld(true);
  return camera;
}
/** The vertices of the load and the bench (not the floor or a machine's frame), and the ends of the body. */
function inPicture(name: string, p: number): Vector3[] {
  const spec = MOTIONS[name]!;
  const props = buildProps(spec, mats);
  const k = skeletonAt(spec, p);
  props.update(k);
  props.group.updateMatrixWorld(true);
  const out = [k.headTop, k.toeL, k.toeR, k.gripL, k.gripR].map((j) => new Vector3(j.x, j.y, j.z));
  const walk = (o: Object3D) => {
    if (o.userData.backdrop) return;
    if (o instanceof Mesh) {
      const at = o.geometry.getAttribute('position');
      for (let i = 0; i < at.count; i++) out.push(new Vector3().fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld));
    }
    o.children.forEach(walk);
  };
  walk(props.group);
  return out;
}

describe('the camera distance', () => {
  it('keeps the figure, the whole bar and the bench in the picture for every movement, from every side', () => {
    const cropped: string[] = [];
    for (const [name, spec] of Object.entries(MOTIONS)) {
      const where = framingFor(spec);
      const reach = framePoints(spec, buildProps(spec, mats));
      const seen = [0, 0.5, 1].flatMap((p) => inPicture(name, p));
      for (const el of [0.06, 0.3]) {
        for (const az of TURNS) {
          const camera = cameraAt(where, Math.max(where.d, distanceToFit(reach, where, { az, el }, ASPECT)), az, el);
          if (seen.some((v) => { const s = v.clone().project(camera); return Math.abs(s.x) > 1 || Math.abs(s.y) > 1; })) cropped.push(`${name} at ${az.toFixed(2)}, ${el}`);
        }
      }
    }
    expect(cropped).toEqual([]);
  });

  it('is not needlessly far: the bench press moves back when the bar is across the picture, and stays close from the side', () => {
    const spec = MOTIONS['Barbell Bench Press - Medium Grip']!;
    const reach = framePoints(spec, buildProps(spec, mats));
    const at = (az: number) => distanceToFit(reach, framingFor(spec), { az, el: 0.06 }, ASPECT);
    expect(at(0)).toBeLessThan(4);
    expect(at(-Math.PI / 2)).toBeGreaterThan(at(0));
    expect(at(-Math.PI / 2)).toBeLessThan(5);
  });
});

describe('the plates between the camera and the figure', () => {
  const plates = (azimuth: number) => {
    const props = buildProps(MOTIONS['Barbell Squat']!, mats);
    props.update(skeletonAt(MOTIONS['Barbell Squat']!, 0));
    props.setCamera(azimuth);
    const found: { z: number; opacity: number; visible: boolean }[] = [];
    props.group.traverse((o) => {
      if (o.userData.screen && o instanceof Mesh) found.push({ z: o.getWorldPosition(new Vector3()).z, opacity: (o.material as MeshStandardMaterial).opacity, visible: o.visible });
    });
    return found;
  };
  it('are always there: see-through from the side, solid from 45 degrees on, and the far ones always solid', () => {
    for (const az of TURNS) expect(plates(az).every((p) => p.visible)).toBe(true);
    const side = plates(0);
    expect(side.filter((p) => p.z > 0).every((p) => p.opacity < 0.3)).toBe(true);
    expect(side.filter((p) => p.z < 0).every((p) => p.opacity === 1)).toBe(true);
    expect(plates(Math.PI / 4).every((p) => p.opacity === 1)).toBe(true);
    expect(plates(Math.PI / 2).every((p) => p.opacity === 1)).toBe(true);
  });
});
