import { describe, expect, it } from 'vitest';
import { chooseTier, FAILED_CALLS_BEFORE_ESCALATING, LONG_MESSAGE, nextRouteState, PLANNING_TOOLS, signalsFrom, type RouteState, type Tier } from '../src/coach/router';
import type { Msg } from '../src/coach/types';

const route = (text: string, over: { hasImage?: boolean; isAnswer?: boolean; state?: RouteState } = {}) => chooseTier({ text, hasImage: false, isAnswer: false, state: {}, ...over });

describe('what goes to the fast model', () => {
  const everyday = [
    'had 2 eggs and toast for breakfast',
    'log 200 g chicken breast and 150 g rice',
    'ate a banana',
    'how many calories do I have left today?',
    'how much protein is in an egg?',
    "what's my streak?",
    "what's my calorie goal",
    'I weighed 79.5 kg this morning',
    'ran 5 km in 28 minutes',
    'I did squats today, 5 sets of 5 at 100 kg',
    'how is my week going?',
    'show me my dashboard',
    'delete my last food entry',
    'set my calorie goal to 2200',
    "I'm allergic to peanuts",
    'add 250 ml of water',
    'thanks!',
    'ok',
    '[Voice note, transcribed by machine and possibly inexact] two eggs and a slice of toast',
    'what is my plan for today?',
    'send me a summary every Sunday',
  ];
  for (const text of everyday) it(`"${text}"`, () => expect(route(text)).toEqual({ tier: 'fast', reason: 'everyday' }));
});

describe('what goes to the smart model, and why', () => {
  const smart: [string, string][] = [
    ['give me a 45 minute push workout, I have a barbell', 'asks for a suggestion'],
    ['suggest a meal plan for the week', 'planning'],
    ['build me a 4 day split', 'planning'],
    ['can you make a training programme for strength', 'planning'],
    ['make day 2 lighter', 'planning'],
    ['create a menu for next week', 'planning'],
    ['what should I eat for dinner?', 'asks for a suggestion'],
    ['I need ideas for lunch', 'asks for a suggestion'],
    ['I hurt my shoulder yesterday', 'injury'],
    ['my knee is sore after squats', 'injury'],
    ['there is pain in my lower back', 'injury'],
    ['why am I not losing weight?', 'why'],
    ['why is my protein so low this week', 'why'],
    ['explain progressive overload', 'why'],
    ['should I eat before training?', 'why'],
    ['is it ok to train with a cold', 'why'],
    ['invite ben as a friend', 'social'],
    ['send my push day workout to ben@example.com', 'send to someone'],
    ['share this recipe with my sister', 'social'],
    ['forward the plan to my brother', 'send to someone'],
    ['send my workout to my coach', 'social'],
    ['join the challenge', 'social'],
    ['had a burger and fries at a restaurant', 'meal out'],
    ['we got a takeaway, no idea what was in it', 'meal out'],
    ['import this recipe https://example.com/pasta', 'link'],
    ['x'.repeat(LONG_MESSAGE + 1), 'long message'],
  ];
  for (const [text, reason] of smart) it(`"${text.slice(0, 50)}"`, () => expect(route(text)).toEqual({ tier: 'smart', reason }));

  it('a photo, whatever the words, and a photo alone', () => {
    expect(route('had 2 eggs', { hasImage: true })).toEqual({ tier: 'smart', reason: 'photo' });
    expect(route('', { hasImage: true }).tier).toBe('smart');
  });
});

describe('what the conversation remembers', () => {
  it('keeps a follow-up on a plan or a photo on the smart model, even for words that would be everyday', () => {
    expect(route('thanks, and lighter on day 2', { state: { stayOnSmart: true } })).toEqual({ tier: 'smart', reason: 'follow-up on a plan or a photo' });
    expect(route('thanks, and lighter on day 2').tier).toBe('fast');
  });

  it('goes to the smart model after a failed fast turn, over everything else', () => {
    expect(route('ate a banana', { state: { failedFast: true } })).toEqual({ tier: 'smart', reason: 'after a failed fast turn' });
    expect(route('yes', { isAnswer: true, state: { failedFast: true, lastTier: 'fast' } }).tier).toBe('smart');
  });

  it('gives a Yes or No to the tier that asked, smart when that is not known', () => {
    expect(route('yes', { isAnswer: true, state: { lastTier: 'fast' } })).toEqual({ tier: 'fast', reason: 'answer to a confirmation' });
    expect(route('yes', { isAnswer: true, state: { lastTier: 'smart' } }).tier).toBe('smart');
    expect(route('yes', { isAnswer: true }).tier).toBe('smart');
  });

  it('is not held on the smart model for ever: the follow-up flag is set again by each turn, and lasts one', () => {
    const plain: Msg[] = [{ role: 'assistant', content: [{ type: 'text', text: 'ok' }] }];
    expect(nextRouteState('smart', plain, false, false).stayOnSmart).toBe(false);
  });
});

describe('what a turn leaves behind', () => {
  const use = (name: string, id = name): Msg => ({ role: 'assistant', content: [{ type: 'tool_use', id, name, input: {} }] });
  const result = (id: string, isError = false): Msg => ({ role: 'user', content: [{ type: 'tool_result', toolUseId: id, text: isError ? 'failed' : 'ok', ...(isError ? { isError: true } : {}) }] });

  it('notices a planning tool, and every planning tool is a real one', () => {
    expect(signalsFrom([use('save_meal_plan'), result('save_meal_plan')]).usedPlanning).toBe(true);
    expect(signalsFrom([use('log_food'), result('log_food')]).usedPlanning).toBe(false);
    expect(PLANNING_TOOLS.size).toBeGreaterThanOrEqual(10);
  });

  it('counts failed calls', () => {
    expect(signalsFrom([use('a'), result('a', true), use('b'), result('b', true), use('c'), result('c')]).failedCalls).toBe(2);
  });

  it('stays smart after a plan, a photo or a hand-over, and not after everyday logging', () => {
    const plan = [use('create_program'), result('create_program')];
    expect(nextRouteState('smart', plan, false, false)).toEqual({ stayOnSmart: true, failedFast: false, lastTier: 'smart' });
    expect(nextRouteState('smart', [], true, false).stayOnSmart).toBe(true);
    expect(nextRouteState('smart', [], false, true).stayOnSmart).toBe(true);
    expect(nextRouteState('fast', [use('log_food'), result('log_food')], false, false)).toEqual({ stayOnSmart: false, failedFast: false, lastTier: 'fast' });
  });

  it('sends the next turn to the smart model after repeated failures on the fast one, but not after one, and not after failures on the smart one', () => {
    const fails = (n: number) => Array.from({ length: n }, (_, i) => [use(`t${i}`), result(`t${i}`, true)]).flat();
    expect(nextRouteState('fast', fails(FAILED_CALLS_BEFORE_ESCALATING), false, false).failedFast).toBe(true);
    expect(nextRouteState('fast', fails(1), false, false).failedFast).toBe(false);
    expect(nextRouteState('smart', fails(3), false, false).failedFast).toBe(false);
    const tier: Tier = 'smart';
    expect(nextRouteState(tier, [], false, false).lastTier).toBe('smart');
  });
});
