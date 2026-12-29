// "What did I just lift?": a weight as something from real life. Pure (no DOM), so the tests can reach it. The words come from fixed rules, not from an AI.
// Only for weights that were lifted: never for calories, a person's own weight or a bodyweight exercise.

export interface Thing {
  key: 'cat' | 'watermelon' | 'potatoes' | 'dog' | 'toilet' | 'fridge' | 'washer' | 'panda' | 'motorbike' | 'piano' | 'car' | 'cow' | 'hippo' | 'elephant' | 'truck' | 'plane' | 'rocket' | 'planet';
  one: string;
  many: string;
  kg: number;
  /** A dry remark after the comparison, true for one and for many. */
  aside: string;
}

/** Typical weights, checked on 2026-12-29. The sources are in UI-REDESIGN.md. */
export const THINGS: readonly Thing[] = [
  { key: 'cat', one: 'well-fed cat', many: 'well-fed cats', kg: 5, aside: 'No approval given.' },
  { key: 'watermelon', one: 'watermelon', many: 'watermelons', kg: 9, aside: 'Seeds included.' },
  { key: 'potatoes', one: 'sack of potatoes', many: 'sacks of potatoes', kg: 25, aside: 'Unpeeled.' },
  { key: 'dog', one: 'standard poodle', many: 'standard poodles', kg: 28, aside: 'Haircut included.' },
  { key: 'toilet', one: 'toilet', many: 'toilets', kg: 40, aside: 'Never used.' },
  { key: 'fridge', one: 'fridge', many: 'fridges', kg: 65, aside: 'Door still open.' },
  { key: 'washer', one: 'washing machine', many: 'washing machines', kg: 75, aside: 'Empty, luckily.' },
  { key: 'panda', one: 'panda', many: 'pandas', kg: 100, aside: 'Still eating.' },
  { key: 'motorbike', one: 'motorbike', many: 'motorbikes', kg: 190, aside: 'Engine off.' },
  { key: 'piano', one: 'piano', many: 'pianos', kg: 240, aside: 'No tuner included.' },
  { key: 'car', one: 'small car', many: 'small cars', kg: 500, aside: 'Dent included.' },
  { key: 'cow', one: 'cow', many: 'cows', kg: 700, aside: 'Mostly bored.' },
  { key: 'hippo', one: 'hippo', many: 'hippos', kg: 1500, aside: 'Scarf included.' },
  { key: 'elephant', one: 'elephant', many: 'elephants', kg: 4000, aside: 'No complaints.' },
  { key: 'truck', one: 'truck', many: 'trucks', kg: 7000, aside: 'Handbrake on.' },
  { key: 'plane', one: 'plane', many: 'planes', kg: 41_000, aside: 'Seat belts fastened.' },
  { key: 'rocket', one: 'rocket', many: 'rockets', kg: 550_000, aside: 'Fuel included.' },
];

/** The last sticker of the album (ui/dashboard/album.ts). Nothing is ever compared with it, and nobody will get it. */
export const PLANET: Thing = { key: 'planet', one: 'planet', many: 'planets', kg: 5.97e24, aside: 'Keep going.' };

/** What can stand on the board after one set; the workout player carries only the pictures of these. */
export const IN_A_SET = THINGS.filter((t) => t.kg <= 700);

export interface Lifted {
  thing: Thing;
  count: number;
  /** Half of one: "half a standard poodle". */
  half?: true;
}

const MOST = 12;
const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** The closest single thing within `share` of the weight. */
const single = (kg: number, share: number, things = THINGS): Lifted | null => {
  const near = things.filter((t) => Math.abs(kg - t.kg) / t.kg <= share).sort((a, b) => Math.abs(kg - a.kg) / a.kg - Math.abs(kg - b.kg) / b.kg)[0];
  return near ? { thing: near, count: 1 } : null;
};

/**
 * What weighs about as much: one thing within 10 %, else two to twelve of the same within 5 % (the fewest), else one within 15 %, else nothing at all:
 * a comparison that does not fit is worse than none. The same weight always gives the same answer.
 */
export function liftedAs(kg: number, things = THINGS): Lifted | null {
  if (!Number.isFinite(kg) || kg <= 0) return null;
  const several = things.map((thing) => ({ thing, count: Math.round(kg / thing.kg) }))
    .filter(({ thing, count }) => count >= 2 && count <= MOST && Math.abs(kg - count * thing.kg) / kg <= 0.05)
    .sort((a, b) => a.count - b.count)[0];
  return single(kg, 0.1, things) ?? several ?? single(kg, 0.15, things);
}

/** After one set: what fits, and when nothing does, half of something within 10 %. "12.5 kg. That's about half a sack of potatoes." */
export function liftedInSet(kg: number): Lifted | null {
  const whole = liftedAs(kg, IN_A_SET);
  if (whole) return whole;
  const near = single(kg * 2, 0.1, IN_A_SET);
  return near ? { ...near, half: true } : null;
}

const BIG = THINGS.filter((t) => t.kg >= 500);

/** The same for what many workouts weigh together: only the big things. When none of them fits, simply as many elephants as it takes, and past twelve rockets as many rockets. */
export function liftedInTotal(kg: number): Lifted | null {
  const few = liftedAs(kg, BIG);
  if (few) return few;
  const rocket = BIG.at(-1)!;
  const thing = kg > MOST * rocket.kg ? rocket : BIG.find((t) => t.key === 'elephant')!;
  const count = Math.round(kg / thing.kg);
  return Number.isFinite(count) && count > MOST ? { thing, count } : null;
}

/** "half a panda". */
export const halfText = (thing: Thing) => `half ${/^[aeiou]/.test(thing.one) ? 'an' : 'a'} ${thing.one}`;
/** "one panda", "seven pianos", "46 elephants", "half a panda". */
export const liftedText = ({ thing, count, half }: Lifted) => half ? halfText(thing) : `${WORDS[count] ?? count.toLocaleString('en-US')} ${count === 1 ? thing.one : thing.many}`;
