// "What did I just lift?" (ui/shared/liftedAs.ts): a weight is only compared with something that really weighs about as much, and always with the same thing.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { IN_A_SET, liftedAs, liftedInSet, liftedInTotal, liftedText, PLANET, THINGS } from '../ui/shared/liftedAs';

const loads = readFileSync('ui/workout/loads.ts', 'utf8');

const says = (kg: number) => { const l = liftedAs(kg); return l && liftedText(l); };

describe('liftedAs', () => {
  it('finds one thing that weighs about as much', () => {
    expect(says(105)).toBe('one panda');
    expect(says(40)).toBe('one toilet');
    expect(says(62.5)).toBe('one fridge');
    expect(says(20)).toBe('four well-fed cats');
    expect(says(240)).toBe('one piano');
    expect(says(1630)).toBe('one hippo');
  });

  it('counts several of the same when one does not fit, the fewest that do', () => {
    expect(says(27.5)).toBe('one standard poodle');
    expect(says(140)).toBe('five standard poodles');
    expect(says(50)).toBe('two sacks of potatoes');
    expect(says(1675)).toBe('seven pianos');
    expect(says(120)).toBe('three toilets');
    expect(says(132.5)).toBe('two fridges');
  });

  it('says nothing rather than something that is wrong', () => {
    for (const kg of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, 1, 7.5, 1e6]) expect(liftedAs(kg), String(kg)).toBeNull();
  });

  it('never strays more than 15 % from the real weight, or 5 % for several, and never counts past twelve', () => {
    for (let kg = 1; kg <= 12000; kg += 0.5) {
      const l = liftedAs(kg);
      if (!l) continue;
      expect(l.count).toBeGreaterThanOrEqual(1);
      expect(l.count).toBeLessThanOrEqual(12);
      const off = l.count === 1 ? Math.abs(kg - l.thing.kg) / l.thing.kg : Math.abs(kg - l.count * l.thing.kg) / kg;
      expect(off, `${kg} kg as ${liftedText(l)}`).toBeLessThanOrEqual(l.count === 1 ? 0.15 : 0.05);
    }
  });

  it('has something for every weight people lift in a set', () => {
    const plates = Array.from({ length: 117 }, (_, i) => 10 + i * 2.5); // 10 to 300 kg
    expect(plates.filter((kg) => !liftedInSet(kg))).toEqual([]);
  });

  it('puts only things on the board that a set can reach and the player has a picture of', () => {
    expect(IN_A_SET.map((t) => t.key)).toEqual(['cat', 'watermelon', 'potatoes', 'dog', 'toilet', 'fridge', 'washer', 'panda', 'motorbike', 'piano', 'car', 'cow']);
    for (const t of IN_A_SET) expect(loads, t.key).toMatch(new RegExp(`^  ${t.key}: \\{ src:`, 'm'));
  });

  it('says half of something after a set, only when nothing whole fits', () => {
    const set = (kg: number) => { const l = liftedInSet(kg); return l && liftedText(l); };
    expect(set(14)).toBe('half a standard poodle');
    expect(set(47.5)).toBe('half a panda');
    expect(set(12.5)).toBe('half a sack of potatoes');
    expect(set(105)).toBe('one panda');
    expect(set(50)).toBe('two sacks of potatoes');
    expect(set(20)).toBe('four well-fed cats');
    expect(set(32.5)).toBe('half a fridge');
    expect(set(7.5)).toBeNull();
    for (let kg = 1; kg < 400; kg += 0.5) {
      const l = liftedInSet(kg);
      if (l?.half) expect(Math.abs(kg * 2 - l.thing.kg) / l.thing.kg, `${kg} kg`).toBeLessThanOrEqual(0.1);
    }
  });

  it('never compares anything with the planet', () => {
    expect(THINGS).not.toContain(PLANET);
    expect(liftedText(liftedInTotal(9e23)!)).toMatch(/ rockets$/);
  });

  it('gives every thing its words', () => {
    expect(new Set(THINGS.map((t) => t.key)).size).toBe(THINGS.length);
    for (const t of THINGS) expect(t.aside.endsWith('.'), t.key).toBe(true);
  });
});

describe('liftedInTotal', () => {
  const total = (kg: number) => { const l = liftedInTotal(kg); return l && liftedText(l); };

  it('uses the big things, any number of elephants when none fits, and rockets past twelve of them', () => {
    expect(total(1630)).toBe('one hippo');
    expect(total(182_400)).toBe('46 elephants');
    expect(total(7_000)).toBe('one truck');
    expect(total(43_000)).toBe('one plane');
    expect(total(560_000)).toBe('one rocket');
    expect(total(5_000_000)).toBe('nine rockets');
    expect(total(20_000_000)).toBe('36 rockets');
    expect(total(60)).toBeNull();
  });

  it('is never far off, and always finds something from 50 tonnes on', () => {
    for (let kg = 400; kg <= 400_000; kg += 130) {
      const l = liftedInTotal(kg);
      if (kg >= 50_000) expect(l, String(kg)).not.toBeNull();
      if (l) expect(Math.abs(kg - l.count * l.thing.kg) / kg, `${kg} kg`).toBeLessThanOrEqual(0.18);
    }
  });
});
