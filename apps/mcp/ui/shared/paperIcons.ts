// The tab icons cut from paper. The open tab's is larger, tilted and in full colour (paper.css); the line icons of the same names are in iconShapes.ts.
// Made by scripts/paper-pictures.ts. A view carries only the ones it imports.
import bagSrc from '../assets/paper/i-bag.webp';
import barcodeSrc from '../assets/paper/i-barcode.webp';
import barsSrc from '../assets/paper/i-bars.webp';
import calendarSrc from '../assets/paper/i-calendar.webp';
import dumbbellSrc from '../assets/paper/i-dumbbell.webp';
import heartPulseSrc from '../assets/paper/i-heart-pulse.webp';
import lightbulbSrc from '../assets/paper/i-lightbulb.webp';
import listCheckSrc from '../assets/paper/i-list-check.webp';
import rulerSrc from '../assets/paper/i-ruler.webp';
import trendingUpSrc from '../assets/paper/i-trending-up.webp';
import utensilsSrc from '../assets/paper/i-utensils.webp';
import weightSrc from '../assets/paper/i-weight.webp';
import type { Picture } from './pictures';

export const bag: Picture = { src: bagSrc, w: 63, h: 72 };
export const barcode: Picture = { src: barcodeSrc, w: 96, h: 72 };
export const bars: Picture = { src: barsSrc, w: 78, h: 72 };
export const calendar: Picture = { src: calendarSrc, w: 73, h: 72 };
export const dumbbell: Picture = { src: dumbbellSrc, w: 130, h: 72 };
export const heartPulse: Picture = { src: heartPulseSrc, w: 80, h: 72 };
export const lightbulb: Picture = { src: lightbulbSrc, w: 65, h: 72 };
export const listCheck: Picture = { src: listCheckSrc, w: 56, h: 72 };
export const ruler: Picture = { src: rulerSrc, w: 77, h: 72 };
export const trendingUp: Picture = { src: trendingUpSrc, w: 88, h: 72 };
export const utensils: Picture = { src: utensilsSrc, w: 69, h: 72 };
export const weight: Picture = { src: weightSrc, w: 56, h: 72 };
