// The things of the album, each on its own. Made by scripts/paper-pictures.ts.
import cat from '../assets/paper/o-cat.webp';
import watermelon from '../assets/paper/o-watermelon.webp';
import potatoes from '../assets/paper/o-potatoes.webp';
import dog from '../assets/paper/o-dog.webp';
import toilet from '../assets/paper/o-toilet.webp';
import fridge from '../assets/paper/o-fridge.webp';
import washer from '../assets/paper/o-washer.webp';
import panda from '../assets/paper/o-panda.webp';
import motorbike from '../assets/paper/o-motorbike.webp';
import piano from '../assets/paper/o-piano.webp';
import car from '../assets/paper/o-car.webp';
import cow from '../assets/paper/o-cow.webp';
import hippo from '../assets/paper/o-hippo.webp';
import elephant from '../assets/paper/o-elephant.webp';
import truck from '../assets/paper/o-truck.webp';
import plane from '../assets/paper/o-plane.webp';
import rocket from '../assets/paper/o-rocket.webp';
import planet from '../assets/paper/o-planet.webp';
import type { Thing } from '../shared/liftedAs';
import type { Picture } from '../shared/pictures';

export const STICKERS: Record<Thing['key'], Picture> = {
  cat: { src: cat, w: 137, h: 170 },
  watermelon: { src: watermelon, w: 143, h: 170 },
  potatoes: { src: potatoes, w: 132, h: 170 },
  dog: { src: dog, w: 117, h: 170 },
  toilet: { src: toilet, w: 145, h: 170 },
  fridge: { src: fridge, w: 111, h: 170 },
  washer: { src: washer, w: 131, h: 170 },
  panda: { src: panda, w: 135, h: 170 },
  motorbike: { src: motorbike, w: 249, h: 170 },
  piano: { src: piano, w: 160, h: 170 },
  car: { src: car, w: 298, h: 170 },
  cow: { src: cow, w: 242, h: 170 },
  hippo: { src: hippo, w: 172, h: 170 },
  elephant: { src: elephant, w: 155, h: 170 },
  truck: { src: truck, w: 268, h: 170 },
  plane: { src: plane, w: 341, h: 170 },
  rocket: { src: rocket, w: 103, h: 170 },
  planet: { src: planet, w: 171, h: 170 },
};
