// The paper pictures the views embed, with their sizes in pixels (twice what is shown). Made by scripts/paper-pictures.ts, which prints the sizes;
// tests/ui-paper.test.ts compares them with the files. A view carries only the ones it uses: the build leaves the others out.
import bagsSrc from '../assets/paper/bags.webp';
import benchSrc from '../assets/paper/bench.webp';
import boxSrc from '../assets/paper/box.webp';
import chefSrc from '../assets/paper/chef.webp';
import doorSrc from '../assets/paper/door.webp';
import holdSrc from '../assets/paper/hold.webp';
import ropeSrc from '../assets/paper/rope.webp';
import spillSrc from '../assets/paper/spill.webp';
import starSrc from '../assets/paper/star.webp';
import tapeSrc from '../assets/paper/tape.webp';
import teamSrc from '../assets/paper/team.webp';
import tripSrc from '../assets/paper/trip.webp';
import trophySrc from '../assets/paper/trophy.webp';
import whistleSrc from '../assets/paper/whistle.webp';

export interface Picture {
  src: string;
  w: number;
  h: number;
}

export const bags: Picture = { src: bagsSrc, w: 214, h: 380 };
export const bench: Picture = { src: benchSrc, w: 427, h: 270 };
export const box: Picture = { src: boxSrc, w: 163, h: 360 };
export const chef: Picture = { src: chefSrc, w: 194, h: 370 };
export const door: Picture = { src: doorSrc, w: 139, h: 370 };
export const hold: Picture = { src: holdSrc, w: 202, h: 380 };
export const rope: Picture = { src: ropeSrc, w: 122, h: 340 };
export const spill: Picture = { src: spillSrc, w: 293, h: 300 };
export const star: Picture = { src: starSrc, w: 163, h: 370 };
export const tape: Picture = { src: tapeSrc, w: 164, h: 400 };
export const team: Picture = { src: teamSrc, w: 420, h: 330 };
export const trip: Picture = { src: tripSrc, w: 242, h: 340 };
export const trophy: Picture = { src: trophySrc, w: 150, h: 150 };
export const whistle: Picture = { src: whistleSrc, w: 160, h: 380 };
