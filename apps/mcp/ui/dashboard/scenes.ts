// The paper person with the big things of shared/liftedAs.ts, for what all the workouts weigh together: in each picture the hands really touch the thing.
// Made by scripts/paper-pictures.ts.
import car from '../assets/paper/with-car.webp';
import cow from '../assets/paper/with-cow.webp';
import hippo from '../assets/paper/with-hippo.webp';
import elephant from '../assets/paper/with-elephant.webp';
import truck from '../assets/paper/with-truck.webp';
import plane from '../assets/paper/with-plane.webp';
import rocket from '../assets/paper/with-rocket.webp';
import planet from '../assets/paper/with-planet.webp';
import type { Thing } from '../shared/liftedAs';
import type { Picture } from '../shared/pictures';

export const SCENES: Partial<Record<Thing['key'], Picture>> = {
  car: { src: car, w: 493, h: 360 },
  cow: { src: cow, w: 371, h: 360 },
  hippo: { src: hippo, w: 520, h: 360 },
  elephant: { src: elephant, w: 346, h: 420 },
  truck: { src: truck, w: 467, h: 330 },
  plane: { src: plane, w: 339, h: 420 },
  rocket: { src: rocket, w: 276, h: 420 },
};

/** The empty album. */
export const WITH_PLANET: Picture = { src: planet, w: 250, h: 420 };
