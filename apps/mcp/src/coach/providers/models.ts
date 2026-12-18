// What a person on their own key can choose. A fixed list, never a free-text model name: a model gets on it only after it has passed the evals
// (tests/coach-evals), because a small model that skips an allergy warning is a safety problem, not a cost one.
//
// NOTE: the evals have not been run yet (they need a paid run with a key, `npm run coach:eval -- --run`). The three choices below are the
// models the coach was written and routed for; run the evals before opening this to people.

export interface OwnModel {
  /** 'auto' is our routing: a fast model for everyday messages and a smart one for photos and plans. */
  id: 'auto' | 'claude-sonnet-5-5' | 'claude-haiku-5-5';
  label: string;
  detail: string;
  /** Per month, for someone who logs four or five meals a day, trains three times a week and asks one other question a day: an estimate, not a quote. */
  approxMonthlyUsd: string;
  /** The model the key check sends its one-token call to: the cheapest the choice can use. */
  checkWith: string;
}

export const OWN_MODELS: readonly OwnModel[] = [
  { id: 'auto', label: 'Automatic (recommended)', detail: 'Claude Haiku for everyday messages, Claude Sonnet for photos and plans', approxMonthlyUsd: '2 to 5', checkWith: 'claude-haiku-5-5' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet for everything', detail: 'The most careful on every message', approxMonthlyUsd: '15 to 18', checkWith: 'claude-sonnet-5-5' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku for everything', detail: 'The cheapest; less careful with plans and photos', approxMonthlyUsd: 'about 1', checkWith: 'claude-haiku-5-5' },
];

export const ownModel = (id: string): OwnModel | undefined => OWN_MODELS.find((m) => m.id === id);
