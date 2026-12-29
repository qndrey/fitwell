import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables, type McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import type { ExerciseGuide } from '../../src/exercises/guide';
import { EFFORT_LABELS, type PlannedCardio, type PlannedExercise, type PlannedSet, type WorkoutPlan } from '../../src/workout/plan';
import { muscleLabel, muscleProgress, targetValues, recordCue, backTarget, loggedTotals, buildOverview, nextSet, cardPosition, cardioClosed, cardioText, muscleSetsText, drainQueue, draftFor, finishState, firstOpenStep, supersetRound, formatLastTime, formatSets, isFresh, lastTimeForSet, nextPlatesText, kg, nextTarget, openingCard, stepName, stepOpen, stepsOf, supersetHandoff, WEIGHT_STEP, plateText as plateTextFor, setName, setValues, type Draft, type OverviewRow, type PagerIntent, type Rest, type Step, bestToday, topSet } from './cards';
import { h, type Child } from '../shared/dom';
import { createCardPager, type CardPager, type StripState } from '../shared/cardPager';
import { APP_CAPABILITIES, fullscreenControl, type DisplayMode } from '../shared/fullscreen';
import { renderGuide } from '../shared/guide';
import { icon, type IconName } from '../shared/icons';
import { liftedInSet, liftedText, type Lifted } from '../shared/liftedAs';
import { moment, tripped } from '../shared/moment';
import { halfPicture, picture } from '../shared/picture';
import { bits } from '../shared/paper';
import { door, hold, spill, star } from '../shared/pictures';
import { LOADS } from './loads';
import { recordCardPanel } from './recordCard';
import { createMotionPlayer, isDarkTheme, type MotionPlayer } from '../shared/motionView';
import { cssHex, FIGURE_MIN_MUSCLES, LIST_SHOWN, sessionColour, sessionColours, sessionLevel } from '../shared/sessionHeat';

interface FinishSummary {
  minutes: number;
  volumeKg: number;
  exercises: {
    name: string;
    done: string;
    personalRecord?: string;
    effort?: string;
    notes?: string;
  }[];
  cardio?: {
    activity: string;
    when: string;
    minutes: number;
    distanceKm?: number;
    kcal?: number;
  }[];
  /** Working sets per muscle in this session, most first (the muscle map's credit). */
  muscles?: { muscle: string; sets: number }[];
  /** What to rest and what is due: muscle names, and strength sessions in the last 7 days. */
  next?: { recover: string[]; due: string[]; weekSessions: number };
  /** The person's very first finished workout. */
  first?: boolean;
  /** The first workout after two weeks or more without one. */
  back?: boolean;
}

/** One step of the workout: a warm-up, an exercise or a finisher, in the order they are done. */
type Item = { kind: 'ex'; ex: PlannedExercise } | { kind: 'cardio'; c: PlannedCardio };

interface AddResults {
  exercises: { id: string; name: string; equipment: string; flagged?: boolean }[];
  templates: { id: string; name: string; exercises: number }[];
}

type Kind = 'reps' | 'weight' | 'seconds' | 'minutes' | 'km';
type Scope = 'zone' | 'edit';

const state = {
  plan: null as WorkoutPlan | null,
  /** Card position in the pager (0 is the Overview), read from the track's scroll position. */
  pos: 0,
  /** One set of stepper values per step, kept while the view is open. */
  drafts: [] as Draft[],
  /** The logged set whose editor is open (one at a time), with the values being edited. */
  edit: null as {
    stepIndex: number;
    uid: string;
    setId: string;
    draft: Draft;
  } | null,
  /** The stepper whose value is being typed, if any. */
  editing: null as { scope: Scope; kind: Kind } | null,
  /** Timed sets: the countdown before the hold, the running hold (0 when stopped) and the step that owns them. */
  holdUntil: 0,
  /** When the running hold began, for the seconds held so far. */
  holdStart: 0,
  readyUntil: 0,
  timerStep: -1,
  /** The step whose hold ran to zero and has not been logged yet ("Time" shows in its zone). */
  timerDone: -1,
  /** The working set just logged that offers the "How hard?" tap (one at a time; ignoring it logs nothing). */
  effortOffer: null as { uid: string; setId: string; cue: string | null } | null,
  /** The one running rest of the workout. */
  rest: null as Rest | null,
  /** The next set's steppers are shown in the rest zone. */
  restChange: false,
  /** A rest that just ran out: its card says "Rest over" with "Start set n" for 3 s, then shows the set. */
  restOver: null as { stepIndex: number; until: number } | null,
  /** The exercise card that shows the "Weight moves in ..." hint: the first one the person opens; the others carry it as a description of the weight value. */
  hintUid: '',
  /** The exercise whose note is being edited; the textarea exists only then (see notesPanel). */
  noteEditing: '',
  noteSaved: '',
  /** The report lists every muscle, not just the top few. */
  reportAll: false,
  guideOpen: false,
  /** The guide shows its animation only after "Show the animation". */
  animationOpen: false,
  /** Exercises (uid) whose finished warm-ups are shown row by row instead of folded into one. */
  warmupsOpen: new Set<string>(),
  guides: new Map<string, ExerciseGuide>(),
  guideFailed: false,
  /** Swapping the current exercise: substitutes per exercise uid (fetched when the panel opens). */
  swapOpen: false,
  swapAll: false,
  swaps: new Map<string, { id: string; name: string; equipment: string }[]>(),
  swapNote: '',
  swapFailed: false,
  /** The alternative a failed swap was trying, for Try again. */
  swapTry: null as { id: string; name: string } | null,
  /** The exercise a slot had before a swap, by slot uid, until the first set is logged (undo). */
  swappedFrom: new Map<string, { id: string; name: string }>(),
  /** The cardio block being edited (with the distance it cannot go below), and the one asking "Skip cardio?". */
  cardioEdit: null as { id: string; kmFloor: number } | null,
  cardioAsk: '',
  /** Moved straight on inside a superset round (no rest): the card it moved to, shown until the first stepper tap or `until`. */
  straight: null as { step: number; until: number } | null,
  /** Where the pager goes by itself after a log, until a manual move cancels it. */
  intent: null as PagerIntent | null,
  /** Primary actions are ignored for a moment after the screen changes (a double tap must not log twice). */
  lockUntil: 0,
  confirmFinish: false,
  /** The picture of the new best is being made (the finish card). */
  sharing: false,
  finished: null as FinishSummary | null,
  finishing: false,
  /** The finished workout's summary is told to the chat only when the person asks for it. */
  send: '' as '' | 'sending' | 'sent' | 'failed',
  /** What was added last, so it can be taken back while nothing of it is logged. */
  added: null as { uids: string[]; setId?: string; label: string } | null,
  /** The saved workout that was tapped once: a second tap adds it. */
  confirmTemplate: '',
  /** The overview's list is being reordered; and the exercise whose Remove was tapped once. */
  editList: false,
  /** The exercise (uid) whose "Edit exercise" menu is open: add a set, add an exercise, remove it. */
  menu: '',
  wentFull: false,
  confirmRemove: '',
  editFailed: '',
  /** "Add exercise": the open panel (on the Overview or in an exercise's menu), what was typed and what came back. */
  add: null as { at: string; query: string; results: AddResults | null; busy: boolean; error: string } | null,
  /** The exercise (uid) a set is being added to, and the one whose last try failed. */
  addingSet: '',
  addSetFailed: '',
  /** The summary could not be loaded from the server: what is shown comes from the stored plan. */
  summaryNote: '',
  /** A finished workout was reopened and its summary refetch failed (Try again). */
  summaryFailed: false,
};

/** Changes that did not reach the server yet, by what they change; retried until they do. */
const pending = new Map<string, () => Promise<boolean>>();
/** The ones among them whose last try failed: only these are shown to the person (a save in flight is not news). */
const failed = new Set<string>();
let flushing = false;

/** "1 set", "2 sets" when only sets failed to save, else "1 change", "3 changes": what the header and the announcement say is not saved. */
function unsavedText(): string {
  const sets = [...failed].every((k) => k === 'finish' || k.startsWith('set:')) && !(failed.size === 1 && failed.has('finish'));
  const word = sets ? 'set' : 'change';
  return `${unsavedCount()} ${word}${unsavedCount() === 1 ? '' : 's'}`;
}
/** A finish that only waits for the sets before it is not a change of its own. */
const unsavedCount = () => failed.size - (failed.size > 1 && failed.has('finish') ? 1 : 0);
/** True while the save of this set (logged, skipped or edited) is failing. */
const setUnsaved = (ex: PlannedExercise, set: PlannedSet) => failed.has(`set:${set.id}:${ex.uid}`);
let lastFlushAt = 0;

const root = document.getElementById('app')!;
const statusEl = document.getElementById('status');
/** Created the first time "How to do it" opens (a WebGL context is not free on a phone); null when the device has none. */
let motion: MotionPlayer | null | undefined;
let motionFor = '';
const LOADING = 'Loading the summary…';
const app = new App({ name: 'Fitwell workout', version: '0.3.0' }, APP_CAPABILITIES, { autoResize: true });

// Full screen, where the host offers it: an icon beside the clock in the title bar. Inline, the player grows with its card and the chat scrolls it. Full
// screen has a frame of its own: the header stays at the top, each card scrolls by itself under it, and the dock sticks to the bottom of the screen
// (see html.fullscreen in style.css). All of that is CSS, switched on by this class.
function fitFullScreen(on: boolean) {
  document.documentElement.classList.toggle('fullscreen', on);
}
const fullscreen = fullscreenControl(app, {
  buttonClass: 'navbtn',
  iconClass: 'icon',
  onMode: (mode: DisplayMode) => {
    fitFullScreen(mode === 'fullscreen');
    // Left by the app's own ×: the handles go, and there is nothing to go back from.
    if (mode === 'inline') state.wentFull = false;
    if (state.editList) queueMicrotask(render);
  },
});

const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const r1 = (n: number) => Math.round(n * 10) / 10;
const closed = (s: PlannedSet) => s.done || !!s.skipped;
const items = (): Item[] => {
  const plan = state.plan!;
  return [...plan.cardio.filter((c) => c.when === 'before').map((c): Item => ({ kind: 'cardio', c })), ...plan.exercises.map((ex): Item => ({ kind: 'ex', ex })), ...plan.cardio.filter((c) => c.when === 'after').map((c): Item => ({ kind: 'cardio', c }))];
};
const itemOpen = (it: Item) => stepOpen(it);

const plateText = (ex: PlannedExercise, weight: number) => plateTextFor(ex, weight, state.plan?.gym);

const lock = () => {
  state.lockUntil = Date.now() + 600;
};
const locked = () => Date.now() < state.lockUntil;

function startHold(i: number) {
  state.timerStep = i;
  state.holdStart = Date.now();
  state.holdUntil = state.holdStart + state.drafts[i]!.seconds * 1000;
  state.timerDone = -1;
}

/** Whole seconds held so far in the running hold (never more than the target). */
const heldSeconds = () => clamp(Math.floor((Date.now() - state.holdStart) / 1000), 0, state.drafts[state.timerStep]?.seconds ?? 3600);
const timerRunning = (i: number) => state.timerStep === i && (state.holdUntil > Date.now() || state.readyUntil > Date.now());

// A short beep when a rest or a hold ends. A browser only allows sound after the person has touched the page, so the audio context is
// created on the first tap or key press; until then the screen change and the status announcement are the only cues.
let audio: AudioContext | null = null;
function wakeAudio() {
  try {
    audio ??= new AudioContext();
    void audio.resume();
  } catch {
    audio = null;
  }
}
window.addEventListener('pointerdown', wakeAudio, { capture: true });
window.addEventListener('keydown', wakeAudio, { capture: true });
// The network is back: no need to wait for the next try.
window.addEventListener('online', () => failed.size > 0 && void flush());

function beep(times = 1) {
  if (!audio || audio.state !== 'running') return;
  const start = audio.currentTime;
  for (let i = 0; i < times; i++) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    const at = start + i * 0.28;
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + 0.22);
  }
}

/** Tells a screen reader what just happened, once (the view itself is not a live region). */
function announce(text: string) {
  if (!statusEl) return;
  statusEl.textContent = '';
  window.setTimeout(() => {
    statusEl.textContent = text;
  }, 50);
}

// ---------- saving: every change is kept locally at once and retried until the server has it ----------
function enqueue(key: string, run: () => Promise<boolean>) {
  pending.set(key, run);
  void flush();
}

async function flush() {
  if (flushing) return;
  flushing = true;
  lastFlushAt = Date.now();
  try {
    await drainQueue(pending, failed);
  } finally {
    flushing = false;
  }
  if (failed.size > 0) announce(`${unsavedText()} not saved.`);
  render();
}

const call = async (name: string, args: Record<string, unknown>) => !(await app.callServerTool({ name, arguments: args })).isError;
/**
 * Whether the host has a chat with a model behind it. Claude and ChatGPT do: the finished workout is told to it and a few links ask it for something.
 * The Telegram Mini App says it has none (hostContext fitwellChat: false): there nothing is sent, and those links are not shown.
 */
const hasChat = () => (app.getHostContext() as { fitwellChat?: boolean } | undefined)?.fitwellChat !== false;

// ---------- workout logic ----------
/** The tool result may be a replay (chat reopened): fetch the stored state first, falling back to the result. */
async function open(plan: WorkoutPlan) {
  if (state.plan?.workoutId === plan.workoutId) return; // the host may resend the result; keep local progress
  try {
    const res = await app.callServerTool({
      name: 'get_workout',
      arguments: { workoutId: plan.workoutId },
    });
    const fresh = (res.structuredContent as { workout?: WorkoutPlan } | undefined)?.workout;
    if (!res.isError && fresh) plan = fresh;
  } catch {
    /* offline: use what the tool result carried */
  }
  load(plan);
}

function load(plan: WorkoutPlan) {
  if (state.plan?.workoutId === plan.workoutId) return;
  plan.cardio ??= []; // a workout saved before cardio blocks existed
  state.plan = plan;
  state.finished = null;
  state.reportAll = false;
  state.summaryNote = '';
  state.summaryFailed = false;
  state.send = '';
  state.add = null;
  state.added = null;
  state.confirmTemplate = '';
  state.editList = false;
  state.wentFull = false;
  state.confirmRemove = '';
  state.editFailed = '';
  state.addingSet = '';
  state.addSetFailed = '';
  state.swappedFrom.clear();
  state.effortOffer = null;
  state.rest = null;
  state.restOver = null;
  state.restChange = false;
  state.edit = null;
  state.editing = null;
  state.timerStep = -1;
  state.timerDone = -1;
  state.holdUntil = 0;
  state.readyUntil = 0;
  state.straight = null;
  state.intent = null;
  const card = openingCard(plan);
  const steps = stepsOf(plan);
  state.pos = cardPosition(card);
  resumeRest(plan, steps);
  state.drafts = steps.map((step) => draftFor(step, plan.gym));
  resetSecondary();
  stepHeight = 0;
  buildShell();
  render();
  ui?.pager.snap(state.pos);
  if (plan.finished) {
    // A finished workout opens on its summary at once, from the stored plan; the server's summary fills it in.
    state.finished = summaryFromPlan();
    state.summaryNote = LOADING;
    render();
    void finish();
  }
}

/**
 * A rest the server still had running when the plan was read: the time left is the server's (relative to now, so this clock's offset
 * does not matter), the card is the one that held it, and a rest that ended under 3 s ago shows "Rest over" for what is left of the 3 s.
 */
function resumeRest(plan: WorkoutPlan, steps: Step[]) {
  const r = plan.rest;
  if (!r || plan.finished) return;
  const i = steps.findIndex((s) => s.kind === 'ex' && s.ex.uid === r.exerciseUid);
  const step = steps[i];
  if (!step || step.kind !== 'ex' || !nextSet(step.ex)) return;
  const now = Date.now();
  if (r.remainingMs > 0) state.rest = { stepIndex: i, untilMs: now + r.remainingMs, totalMs: Math.max(r.totalMs, r.remainingMs) };
  else state.restOver = { stepIndex: i, until: now + 3000 + r.remainingMs };
  const handoff = step.ex.supersetId ? supersetHandoff(steps, i) : null;
  // Inside a superset the rest follows the round and the pager stays on the exercise that is next; otherwise it opens on the card that holds the rest.
  if (handoff?.kind === 'rest') state.intent = { target: { kind: 'step', index: handoff.returnTo }, cancelled: false };
  else state.pos = i + 1;
}

/** The notes editor, swap list and guide belong to the card in view; they close when another card comes in. */
function resetSecondary() {
  state.noteEditing = '';
  state.noteSaved = '';
  state.guideOpen = false;
  state.animationOpen = false;
  state.swapOpen = false;
  state.swapAll = false;
  state.swapNote = '';
  state.swapFailed = false;
  state.swapTry = null;
  state.cardioEdit = null;
  state.cardioAsk = '';
  state.confirmFinish = false;
  state.add = null;
  state.menu = '';
  state.edit = null;
  state.editing = null;
  state.restChange = false;
  motion?.stop();
  motionFor = '';
}

/** Carries out the pending automatic move, unless a manual move cancelled it. */
function followIntent() {
  const intent = state.intent;
  state.intent = null;
  if (!intent || intent.cancelled || !intent.target) return;
  const pos = intent.target.kind === 'finish' ? 0 : intent.target.index + 1;
  goTo(pos, { auto: true });
  // The pager only moves sideways: a card longer than the screen would stay scrolled to the rest dock it came from, so bring the
  // top of the card it moved to (the title bar and strip) into view.
  ui?.header.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: scrollBehavior() });
}

/** Exercises (as step indices) of the superset `ex` belongs to, in order; just `ex` when it is in none. */
function supersetSteps(ex: PlannedExercise): number[] {
  const all = items();
  if (!ex.supersetId) return [all.findIndex((x) => x.kind === 'ex' && x.ex === ex)];
  return all.flatMap((x, i) => (x.kind === 'ex' && x.ex.supersetId === ex.supersetId ? [i] : []));
}

const restRunning = () => !!state.rest && state.rest.untilMs > Date.now();

/** Whole seconds of the running rest of this step for the server (0 when there is none: the new set clears the stored one). */
const restSecFor = (i: number) => (state.rest?.stepIndex === i && restRunning() ? Math.ceil((state.rest.untilMs - Date.now()) / 1000) : 0);

/** Tells the server how the running rest stands (changed, skipped, over); the server stamps its own end time from the seconds left. */
function syncRest() {
  enqueue('rest', () => {
    const r = state.rest;
    const left = r && restRunning() ? Math.ceil((r.untilMs - Date.now()) / 1000) : 0;
    return call('set_rest', { workoutId: state.plan!.workoutId, restSec: left, ...(r && left > 0 ? { totalSec: Math.ceil(r.totalMs / 1000) } : {}) });
  });
}

/** Queues the save of one set; the arguments are read when it runs, so the latest values go out. `rest`: the set was just logged, so the rest it starts goes with it (and a rest that was running and is not any more is cleared). */
function enqueueSet(ex: PlannedExercise, set: PlannedSet, skip: boolean, rest?: { step: number; hadRest: boolean }) {
  enqueue(`set:${set.id}:${ex.uid}`, () => {
    const args = {
      workoutId: state.plan!.workoutId,
      setId: set.id,
      reps: skip ? 0 : (set.reps ?? 0),
      skip,
      ...(ex.bodyweight || skip ? {} : { weightKg: set.weightKg }),
      ...(ex.timed && !skip ? { seconds: set.seconds ?? 0 } : {}),
      ...(set.effort && !skip && !set.warmup ? { effort: set.effort } : {}),
      ...(rest && !skip && (rest.hadRest || restSecFor(rest.step) > 0) ? { restSec: restSecFor(rest.step) } : {}),
    };
    return call('log_set', args);
  });
}

function writeValues(ex: PlannedExercise, set: PlannedSet, d: Draft) {
  set.reps = ex.timed ? 0 : d.reps;
  if (ex.timed) set.seconds = d.seconds;
  if (!ex.bodyweight) set.weightKg = d.weight;
}

function logSet(i: number, skip = false) {
  if (locked()) return;
  lock();
  const plan = state.plan!;
  const it = items()[i];
  if (!it || it.kind !== 'ex' || plan.finished) return;
  const ex = it.ex;
  const set = nextSet(ex);
  if (!set) return;
  const d = state.drafts[i]!;
  if (d.noWeight && !skip) return; // Log set asks for the weight first (logButton)
  const hadRest = restRunning();
  if (state.timerStep === i) {
    state.holdUntil = 0;
    state.readyUntil = 0;
  }
  if (state.timerDone === i) state.timerDone = -1;
  state.swappedFrom.delete(ex.uid);
  state.restOver = null;
  state.straight = null;
  state.intent = null;
  state.confirmFinish = false;
  state.restChange = false;
  state.edit = null;
  state.editing = null;
  if (skip) set.skipped = true;
  else {
    set.done = true;
    delete set.skipped;
    writeValues(ex, set, d);
  }
  state.effortOffer = !skip && !set.warmup ? { uid: ex.uid, setId: set.id, cue: recordCue(ex, set) } : null;
  const handoff = ex.supersetId ? supersetHandoff(stepsOf(plan), i) : null;
  const partner = handoff?.kind === 'partner' ? handoff.index : -1;
  if (partner !== -1) state.rest = null;
  else if (!skip && nextSet(ex)) {
    // A warm-up needs only a short breather.
    const sec = set.warmup ? Math.min(ex.restSec, 60) : ex.restSec;
    if (sec > 0)
      state.rest = {
        stepIndex: i,
        untilMs: Date.now() + sec * 1000,
        totalMs: sec * 1000,
      };
    if (state.rest?.stepIndex === i && handoff?.kind === 'rest') state.intent = { target: { kind: 'step', index: handoff.returnTo }, cancelled: false };
  }
  state.drafts[i] = draftFor(stepsOf(plan)[i]!, plan.gym);
  announce(skip ? `Skipped ${setName(ex, set)}.` : `Logged ${setValues(ex, set)}.${state.effortOffer?.cue ? ` New best: ${state.effortOffer.cue}.` : ''}${restRunning() ? ` Rest ${mmss(state.rest!.untilMs - Date.now())}.` : ''}`);
  enqueueSet(ex, set, skip, { step: i, hadRest });
  void shareProgress();
  if (partner !== -1) {
    state.straight = { step: partner, until: Date.now() + 5000 };
    state.intent = { target: { kind: 'step', index: partner }, cancelled: false };
    followIntent();
    render();
    return;
  }
  if (!nextSet(ex)) {
    state.intent = { target: nextTarget(stepsOf(plan), i), cancelled: false };
    followIntent();
  }
  render();
}

/** The "How hard?" tap: saved at once with the set, nothing else changes (no rest, no move). */
function setEffort(ex: PlannedExercise, set: PlannedSet, effort: number) {
  if (state.plan?.finished || !set.done || set.warmup) return;
  set.effort = effort;
  enqueueSet(ex, set, false);
  announce(`${EFFORT_LABELS[effort - 1]} noted for ${setName(ex, set)}.`);
  render();
}

/** Writes the values of an open editor into the plan and saves them again; no rest starts. */
function saveEdit() {
  const e = state.edit;
  const it = e && items()[e.stepIndex];
  if (!e || !it || it.kind !== 'ex' || state.plan?.finished) return;
  const set = it.ex.sets.find((x) => x.id === e.setId);
  if (!set) return;
  writeValues(it.ex, set, e.draft);
  state.edit = null;
  state.editing = null;
  enqueueSet(it.ex, set, false);
  void shareProgress();
  announce(`Saved changes to ${it.ex.name} ${setName(it.ex, set)}: ${setValues(it.ex, set)}.`);
  render();
}

/** Mark as not done, and Undo skip: the set is open again, the rest stops, and the set is the current one. */
function reopenSet(i: number, set: PlannedSet) {
  const it = items()[i];
  const plan = state.plan;
  if (!it || it.kind !== 'ex' || !plan || plan.finished) return;
  const ex = it.ex;
  const d = state.drafts[i]!;
  d.reps = set.reps || set.targetReps;
  d.weight = set.weightKg ?? d.weight;
  d.seconds = set.seconds ?? set.targetSec ?? d.seconds;
  set.done = false;
  delete set.skipped;
  delete set.effort;
  if (state.effortOffer?.setId === set.id) state.effortOffer = null;
  state.rest = null;
  state.restOver = null;
  state.intent = null;
  state.restChange = false;
  state.edit = null;
  state.editing = null;
  enqueue(`set:${set.id}:${ex.uid}`, () =>
    call('log_set', {
      workoutId: plan.workoutId,
      setId: set.id,
      reps: 0,
      skip: false,
      reopen: true,
    }),
  );
  void shareProgress();
  announce(`${ex.name} ${setName(ex, set)} is open again.`);
  render();
}

function logCardio(i: number, skip = false) {
  if (locked()) return;
  lock();
  const it = items()[i];
  if (!it || it.kind !== 'cardio' || state.plan!.finished) return;
  const c = it.c;
  const d = state.drafts[i]!;
  const wasClosed = cardioClosed(c);
  const floor = state.cardioEdit?.id === c.id ? state.cardioEdit.kmFloor : 0;
  const km = Math.max(d.km, floor);
  state.cardioEdit = null;
  state.cardioAsk = '';
  // The server's estimate is linear in minutes: carry its rate over to the new minutes until the stored figure comes back.
  const kcalPerMin = c.estKcal ? c.estKcal / c.plannedMin : c.kcal && c.minutes ? c.kcal / c.minutes : 0;
  if (skip) c.skipped = true;
  else {
    c.done = true;
    c.minutes = clamp(d.minutes, 1, 240);
    if (kcalPerMin) c.kcal = Math.round(kcalPerMin * c.minutes);
    if (km > 0) c.distanceKm = km;
    delete c.skipped;
  }
  enqueue(`cardio:${c.id}`, () =>
    call('log_cardio_block', {
      workoutId: state.plan!.workoutId,
      blockId: c.id,
      ...(skip
        ? { skip: true }
        : {
            minutes: c.minutes ?? c.plannedMin,
            ...(c.distanceKm ? { distanceKm: c.distanceKm } : {}),
          }),
    }),
  );
  announce(skip ? `Skipped ${c.name}.` : `${wasClosed ? 'Saved' : 'Logged'} ${c.name}, ${c.minutes} min${c.distanceKm ? `, ${kg(c.distanceKm)} km` : ''}.`);
  void shareProgress();
  if (!wasClosed) {
    state.intent = { target: nextTarget(stepsOf(state.plan!), i), cancelled: false };
    followIntent();
  }
  render();
}

function adjustRest(delta: number) {
  const r = state.rest;
  if (!r) return;
  const now = Date.now();
  if (delta < 0) {
    const until = Math.max(now + 1000, r.untilMs + delta);
    r.totalMs = Math.max(until - now, r.totalMs - (r.untilMs - until));
    r.untilMs = until;
  } else {
    r.untilMs += delta;
    r.totalMs += delta;
  }
  syncRest();
  render();
}

function skipRest() {
  if (locked()) return;
  lock();
  state.rest = null;
  state.restChange = false;
  syncRest();
  followIntent();
  render();
}

function endRest() {
  const ended = state.rest!;
  state.rest = null;
  state.restChange = false;
  // Counted from the moment the rest ran out, so a rest that ended while the page was in the background shows the set at once.
  const until = ended.untilMs + 3000;
  state.restOver = until > Date.now() ? { stepIndex: ended.stepIndex, until } : null;
  lock();
  announce('Rest over.');
  beep(2);
  try {
    navigator.vibrate?.(200);
  } catch {
    /* not allowed in this frame */
  }
  followIntent();
  render();
}

/** Saved when the person leaves the note field; the text is kept locally at once so a redraw never loses it. */
function saveNote(ex: PlannedExercise) {
  enqueue(`note:${ex.uid}`, () =>
    call('set_exercise_note', {
      workoutId: state.plan!.workoutId,
      exerciseId: ex.uid,
      notes: ex.notes ?? '',
    }),
  );
}

/** Lets Claude know where the workout stands (and how it ended), so "how am I doing?" works. It is context, not a message: nothing is answered. */
async function shareProgress() {
  try {
    await app.updateModelContext({
      content: [{ type: 'text', text: state.finished ? summaryText(state.finished) : `Workout in progress. ${progressText()}` }],
    });
  } catch {
    /* the host may not support it */
  }
}

function progressText(): string {
  const plan = state.plan!;
  const parts = items().map((it) => {
    if (it.kind === 'cardio') return it.c.done ? `${it.c.name} ${it.c.minutes ?? it.c.plannedMin} min${it.c.distanceKm ? `, ${kg(it.c.distanceKm)} km` : ''}` : `${it.c.name}: ${it.c.skipped ? 'skipped' : 'not done'}`;
    const ex = it.ex;
    const done = ex.sets.filter((x) => x.done);
    const note = ex.notes ? ` (note: ${ex.notes})` : '';
    if (!done.length) return `${ex.name}: not done${note}`;
    return `${ex.name}: ${done.filter((x) => !x.warmup).map((x) => (ex.timed ? `${x.seconds ?? 0} s` : ex.bodyweight ? `${x.reps}` : `${x.reps}×${kg(x.weightKg ?? 0)} kg`)).join(', ')}${note}`;
  });
  return `${plan.name} (${mmss(Date.now() - plan.startedAt)}). ${parts.join('; ')}.`;
}

async function finish() {
  if (state.finishing || (state.plan && !state.plan.finished && locked())) return;
  lock();
  const reopened = !!state.plan!.finished;
  state.confirmFinish = false;
  state.rest = null;
  if (reopened) {
    // Reopened or retried: the summary stays on screen while it loads (no "Saving…").
    state.summaryNote = LOADING;
    state.summaryFailed = false;
  } else state.finishing = true;
  render();
  // Tried again now, by this call.
  const waiting = pending.delete('finish');
  failed.delete('finish');
  if (pending.size > 0) await flush(); // what is still unsaved gets one more try before the workout is closed
  let summary: FinishSummary | null = null;
  try {
    const res = await app.callServerTool({
      name: 'finish_workout',
      arguments: { workoutId: state.plan!.workoutId },
    });
    if (!res.isError) summary = res.structuredContent as unknown as FinishSummary;
  } catch {
    /* the summary below is built from the stored plan */
  }
  state.summaryFailed = !summary && reopened;
  state.summaryNote = summary ? '' : 'Could not load the full summary.'; // the Try again button follows it, so the text does not say it
  state.finished = summary ?? summaryFromPlan();
  state.finishing = false;
  lock(); // Send to agent is drawn where Finish was: a double tap on Finish must not send
  // Without a network the workout is not closed yet, or closed short of the sets still waiting: finish again once they are through.
  if ((!reopened || waiting) && (!summary || pending.size > 0)) finishLater(state.plan!.workoutId, !summary);
  render();
  if (reopened) return; // reopened a finished workout: nothing new to tell your agent
  state.plan!.finished = true;
  render();
  ui?.header.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: scrollBehavior() }); // the results start at the top of the card
  announce('Workout finished.');
  void shareProgress();
}

/** Keeps finishing (it is safe to repeat) until every earlier change is saved too, so the server's summary counts them all. */
function finishLater(workoutId: string, notClosed: boolean) {
  pending.set('finish', async () => {
    const res = await app.callServerTool({ name: 'finish_workout', arguments: { workoutId } });
    if (res.isError) return false;
    if (state.plan?.workoutId === workoutId) {
      state.finished = res.structuredContent as unknown as FinishSummary;
      state.summaryNote = '';
      state.summaryFailed = false;
    }
    return pending.size === 1;
  });
  if (notClosed) failed.add('finish');
}

/** What the plan itself knows, when the server's summary is not available (or not here yet): time, volume, the sets that were logged and the cardio. */
function summaryFromPlan(): FinishSummary {
  const plan = state.plan!;
  const lines = plan.exercises.flatMap((ex) => {
    const done = ex.sets.filter((x) => x.done && !x.warmup);
    return done.length ? [{ name: ex.name, done: formatSets(ex, done) }] : [];
  });
  const cardio = plan.cardio.filter((c) => c.done).map((c) => ({ activity: c.name, when: c.when, minutes: c.minutes ?? c.plannedMin, ...(c.distanceKm ? { distanceKm: c.distanceKm } : {}) }));
  const minutes = Math.round((Date.now() - plan.startedAt) / 60000);
  return { minutes, volumeKg: loggedTotals(stepsOf(plan)).volumeKg, exercises: lines, ...(cardio.length ? { cardio } : {}) };
}

/** The finished workout in one message, as the person would tell it. */
function summaryText(summary: FinishSummary): string {
  const prs = summary.exercises.filter((e) => e.personalRecord).map((e) => `${e.name}: ${e.personalRecord}`);
  const unsaved = failed.size > 0 ? ` ${unsavedCount()} change${unsavedCount() === 1 ? ' was' : 's were'} not saved to Fitwell.` : '';
  const muscles = muscleSetsText(state.plan!);
  return `I finished my workout "${state.plan!.name}" in ${summary.minutes} min (volume ${summary.volumeKg} kg). ${summary.exercises.map((e) => `${e.name}: ${e.done}${e.effort ? ` (effort: ${e.effort})` : ''}${e.notes ? ` (note: ${e.notes})` : ''}`).join('; ')}.${summary.cardio?.length ? ` Cardio: ${summary.cardio.map((c) => `${c.minutes} min ${c.activity}${c.distanceKm ? ` ${kg(c.distanceKm)} km` : ''}`).join('; ')}.` : ''}${prs.length ? ` Personal records: ${prs.join('; ')}.` : ''}${muscles ? ` Muscles: ${muscles}.` : ''}${unsaved}`;
}

/** "Send to agent": posts the summary as the person's message, only when they tap it. */
async function sendSummary() {
  if (!state.finished || locked() || state.send === 'sending' || state.send === 'sent') return;
  state.send = 'sending';
  render();
  try {
    const res = await app.sendMessage({ role: 'user', content: [{ type: 'text', text: summaryText(state.finished) }] });
    state.send = res.isError ? 'failed' : 'sent';
  } catch {
    state.send = 'failed';
  }
  announce(state.send === 'sent' ? 'Sent to agent.' : 'Could not send to your agent.');
  render();
}

// ---------- view ----------
interface StepperSpec {
  label: string;
  noun: string;
  text: (d: Draft) => string;
  change: (d: Draft, dir: 1 | -1) => void;
  set: (d: Draft, n: number) => void;
  raw: (d: Draft) => string;
  decimal: boolean;
}

const STEPPERS: Record<Kind, StepperSpec> = {
  reps: {
    label: 'Reps',
    noun: 'reps',
    text: (d) => String(d.reps),
    change: (d, dir) => void (d.reps = clamp(d.reps + dir, 0, 100)),
    set: (d, n) => void (d.reps = clamp(Math.round(n), 0, 100)),
    raw: (d) => String(d.reps),
    decimal: false,
  },
  weight: {
    label: 'Weight kg',
    noun: 'weight',
    text: (d) => (d.noWeight ? '–' : kg(d.weight)),
    change: (d, dir) => {
      d.weight = clamp(r1(d.weight + dir * d.weightStep), 0, 500);
      d.noWeight = false;
    },
    set: (d, n) => {
      d.weight = clamp(r1(n), 0, 500);
      d.noWeight = false;
    },
    raw: (d) => (d.noWeight ? '' : kg(d.weight)),
    decimal: true,
  },
  seconds: {
    label: 'Seconds',
    noun: 'seconds',
    text: (d) => String(d.seconds),
    change: (d, dir) => void (d.seconds = clamp(d.seconds + dir * 5, 0, 3600)),
    set: (d, n) => void (d.seconds = clamp(Math.round(n), 0, 3600)),
    raw: (d) => String(d.seconds),
    decimal: false,
  },
  minutes: {
    label: 'Minutes',
    noun: 'minutes',
    text: (d) => String(d.minutes),
    change: (d, dir) => void (d.minutes = clamp(d.minutes + dir, 1, 240)),
    set: (d, n) => void (d.minutes = clamp(Math.round(n), 1, 240)),
    raw: (d) => String(d.minutes),
    decimal: false,
  },
  km: {
    label: 'Distance km',
    noun: 'distance',
    text: (d) => (d.km > 0 ? kg(d.km) : '–'),
    change: (d, dir) => void (d.km = clamp(r1(d.km + dir * 0.5), state.cardioEdit?.kmFloor ?? 0, 500)),
    set: (d, n) => void (d.km = clamp(r1(n), state.cardioEdit?.kmFloor ?? 0, 500)),
    raw: (d) => (d.km > 0 ? kg(d.km) : ''),
    decimal: true,
  },
};

/** The field of the value being typed. Every card with an open set draws one, so it is the one on the card in view. */
const valueField = () => ui?.cards[state.pos]?.querySelector<HTMLInputElement>('.value-field') ?? null;

/** The values a stepper changes: the card's draft, or the editor's copy for a logged set. */
const draftOf = (scope: Scope): Draft | undefined => (scope === 'edit' ? state.edit?.draft : state.drafts[state.pos - 1]);

/**
 * A tap changes the value once, when the finger lifts; holding repeats it. Nothing changes when the finger goes down, so a swipe or a
 * scroll that starts on a button never changes a value, and a repeat that lost its "finger up" (a host page that took over the
 * gesture) stops by itself: on a move, on the page being hidden, or after a few seconds. The output text is updated in place while
 * held, so the button under the finger stays.
 */
function pressable(btn: HTMLButtonElement, kind: Kind, dir: 1 | -1, out: HTMLElement, scope: Scope) {
  const MAX_HOLD_MS = 4000;
  const MOVE_PX = 10;
  let delay: number | undefined;
  let repeat: number | undefined;
  let repeating = false;
  let changed = false;
  let startX = 0;
  let startY = 0;
  const step = () => {
    const d = draftOf(scope);
    if (!d) return;
    // A typed value that was not committed yet (this press blurred the field) counts first, so the step starts from it.
    if (state.editing) {
      const field = valueField();
      const target = draftOf(state.editing.scope);
      if (field && target) {
        const n = Number.parseFloat(field.value.replace(',', '.'));
        if (Number.isFinite(n) && n >= 0) STEPPERS[state.editing.kind].set(target, n);
      }
      state.editing = null;
    }
    STEPPERS[kind].change(d, dir);
    changed = true;
    if (state.straight) {
      state.straight = null;
      const cue = root.querySelector('[data-straight]'); // the line keeps its place, so nothing moves
      cue?.removeAttribute('data-straight');
      if (cue) cue.textContent = '';
    }
    out.textContent = STEPPERS[kind].text(d);
    out.parentElement?.setAttribute('aria-label', `${STEPPERS[kind].label}: ${STEPPERS[kind].text(d)}. Tap to type a value.`);
  };
  const release = () => {
    window.clearTimeout(delay);
    window.clearInterval(repeat);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('blur', cancel);
    document.removeEventListener('visibilitychange', cancel);
    repeating = false;
    if (changed) {
      changed = false;
      render();
    }
  };
  const up = () => {
    if (!repeating) step();
    release();
  };
  const cancel = () => release();
  const move = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - startX, e.clientY - startY) > MOVE_PX) {
      release();
    }
  };
  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    release();
    startX = e.clientX;
    startY = e.clientY;
    delay = window.setTimeout(() => {
      repeating = true;
      step();
      const until = Date.now() + MAX_HOLD_MS;
      repeat = window.setInterval(() => (Date.now() > until ? release() : step()), 90);
    }, 450);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('pointermove', move);
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
  });
  // A keyboard press arrives as a click without a pointer; touch and mouse clicks are already handled above.
  btn.addEventListener('click', (e) => {
    if (e.detail !== 0) return;
    step();
    changed = false;
    render();
  });
}

/** Typing replaces tapping: the value becomes a field until it is left. */
function commitValue(scope: Scope, kind: Kind, raw: string) {
  const n = Number.parseFloat(raw.replace(',', '.'));
  const d = draftOf(scope);
  if (d && Number.isFinite(n) && n >= 0) STEPPERS[kind].set(d, n);
  state.editing = null;
  render();
}

/** Turns a value into a field and puts the cursor in it. */
function typeValue(scope: Scope, kind: Kind) {
  state.editing = { scope, kind };
  render();
  // Still inside the tap, so iOS opens the keyboard.
  const field = valueField();
  field?.focus();
  field?.select();
}

/** `description` (the weight stepper only): read out with the value, in place of a visible hint. */
function stepper(kind: Kind, d: Draft, scope: Scope, description?: string) {
  const spec = STEPPERS[kind];
  const key = `${scope}-${kind}`;
  const out = h('output', { 'data-key': `${key}-value` }, spec.text(d));
  const by = kind === 'weight' ? ` by ${kg(d.weightStep)} kg` : '';
  const dec = h(
    'button',
    {
      type: 'button',
      'aria-label': `Decrease ${spec.noun}${by}`,
      'data-key': `${key}-dec`,
    },
    '−',
  );
  const inc = h(
    'button',
    {
      type: 'button',
      'aria-label': `Increase ${spec.noun}${by}`,
      'data-key': `${key}-inc`,
    },
    '+',
  );
  pressable(dec, kind, -1, out, scope);
  pressable(inc, kind, 1, out, scope);
  let value: HTMLElement;
  if (state.editing?.scope === scope && state.editing.kind === kind) {
    value = h('input', {
      type: 'text',
      inputMode: spec.decimal ? 'decimal' : 'numeric',
      value: spec.raw(d),
      'aria-label': spec.label,
      className: 'value-field',
      onkeydown: (e: KeyboardEvent) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          state.editing = null;
          render();
        }
      },
      onblur: (e: FocusEvent) => {
        if (state.editing?.scope === scope && state.editing.kind === kind) commitValue(scope, kind, (e.target as HTMLInputElement).value);
      },
    });
  } else {
    value = h(
      'button',
      {
        type: 'button',
        className: 'value',
        'aria-label': `${spec.label}: ${spec.text(d)}. Tap to type a value.`,
        ...(description ? { 'aria-description': description } : {}),
        'data-key': `${key}-edit`,
        onclick: () => typeValue(scope, kind),
      },
      out,
    );
  }
  return h('div', { className: 'stepper', role: 'group', 'aria-label': spec.label }, h('span', { className: 'muted small' }, spec.label), h('div', { className: 'row' }, dec, value, inc));
}

/** "Superset with Triceps Pushdown · round 1 of 2": where an exercise sits in its superset (one round count for the group; warm-ups read "Warm-up 1 of 4"). */
function supersetLabel(ex: PlannedExercise): string | null {
  if (!ex.supersetId) return null;
  const others = supersetSteps(ex)
    .map((i) => items()[i]!)
    .flatMap((x) => (x.kind === 'ex' && x.ex !== ex ? [x.ex.name] : []));
  const at = supersetRound(stepsOf(state.plan!), items().findIndex((x) => x.kind === 'ex' && x.ex === ex));
  return `Superset with ${others.join(' and ')}${at ? ` · ${at.text}` : ''}`;
}

const EQUIPMENT: Record<string, string> = {
  'body only': 'bodyweight',
  other: 'other',
};
const equipmentName = (e: string) => EQUIPMENT[e.toLowerCase()] ?? e;

/**
 * Brings a panel that opened under the action row into view; the rows above keep their place in the card. A card never scrolls by
 * itself, so this scrolls the page the view is in, where the host lets it (as far as needed and no further).
 */
function reveal(selector: string) {
  const el = ui?.cards[state.pos]?.querySelector<HTMLElement>(selector);
  el?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: scrollBehavior() });
}

/** The note for one exercise: shown as a line, edited in a panel under the action row. The textarea exists only while editing. */
function notesPanel(ex: PlannedExercise) {
  if (state.noteEditing !== ex.uid) return null;
  let before = ex.notes ?? '';
  const area = h('textarea', {
    rows: 2,
    maxLength: 300,
    value: before,
    placeholder: 'e.g. seat 4, slow on the way down',
    'aria-label': `Note for ${ex.name}`,
    oninput: (e: Event) => {
      ex.notes = (e.target as HTMLTextAreaElement).value;
    },
    // No redraw here: a tap on another button blurs the field first, and redrawing now would swallow that tap.
    onblur: () => {
      if ((ex.notes ?? '') === before) return;
      before = ex.notes ?? '';
      saveNote(ex);
    },
  });
  return h(
    'div',
    { className: 'panel notes' },
    area,
    h(
      'button',
      {
        type: 'button',
        onclick: () => {
          state.noteEditing = '';
          state.noteSaved = ex.uid;
          saveNote(ex);
          render();
        },
      },
      'Save note',
    ),
  );
}

/** Asks the host to open a link; false when it cannot (the guide then shows the search words to copy). */
async function openLink(url: string): Promise<boolean> {
  try {
    const res = await app.openLink({ url });
    return !res.isError;
  } catch {
    return false;
  }
}

async function loadGuide(id: string) {
  try {
    const res = await app.callServerTool({
      name: 'get_exercise_guide',
      arguments: { id },
    });
    const g = (res.structuredContent as { guide?: ExerciseGuide } | undefined)?.guide;
    if (res.isError || !g) throw new Error('no guide');
    state.guides.set(id, g);
    state.guideFailed = false;
  } catch {
    state.guideFailed = true;
  }
  render();
  reveal('.guide');
}

/** The animation element for an open guide, created on first use and started once per exercise. */
function animation(g: ExerciseGuide): HTMLElement | null {
  if (!state.guideOpen || !state.animationOpen) return null;
  if (motion === undefined) motion = createMotionPlayer();
  if (!motion) return null;
  if (motionFor !== g.ref) {
    motion.show(g.motion, g.name, {
      primary: g.primary,
      secondary: g.secondary,
    });
    motionFor = g.ref;
  }
  return motion.element;
}

/** "How to do it": animation, muscles, steps and machine setup, fetched the first time it is opened. */
function guidePanel(ex: PlannedExercise) {
  if (!state.guideOpen) return null;
  const g = state.guides.get(ex.id);
  return h(
    'div',
    { className: 'panel guidebox' },
    g
      ? renderGuide(g, openLink, null, animationSlot(g))
      : state.guideFailed
        ? h(
            'p',
            { className: 'muted small' },
            'Could not load the guide. ',
            h(
              'button',
              {
                type: 'button',
                className: 'link',
                onclick: () => ((state.guideFailed = false), void loadGuide(ex.id), render()),
              },
              'Try again',
            ),
          )
        : h('p', { className: 'muted small' }, 'Loading…'),
    h('button', { type: 'button', className: 'link', onclick: () => toggleGuide(ex) }, 'Close the guide'),
    hasChat() && h('button', { type: 'button', className: 'link', 'data-key': 'guide-chat', onclick: () => void askGuide(ex) }, 'Open the full guide in the chat'),
  );
}

/** Where the animation goes in the player's guide: a button first, the figure (and a way to hide it) once asked for. */
function animationSlot(g: ExerciseGuide): Node {
  const figure = animation(g);
  return h(
    'div',
    { className: 'animation' },
    figure,
    h(
      'button',
      {
        type: 'button',
        'data-key': 'guide-animation',
        'aria-expanded': String(!!figure),
        onclick: () => {
          state.animationOpen = !state.animationOpen;
          if (!state.animationOpen) {
            motion?.stop();
            motionFor = '';
          }
          render();
          if (state.animationOpen) reveal('.guide .animation');
        },
      },
      figure ? 'Hide the animation' : 'Show the animation',
    ),
  );
}

/** Asks Claude to open the full guide (`show_exercise`) in the chat; the player stays as it is. */
async function askGuide(ex: PlannedExercise) {
  try {
    const res = await app.sendMessage({ role: 'user', content: [{ type: 'text', text: `Show me the full guide for ${ex.name} (show_exercise, id ${ex.id}).` }] });
    announce(res.isError ? 'Could not ask your agent.' : `Asked your agent for the ${ex.name} guide. It will reply below.`);
  } catch {
    announce('Could not ask your agent.');
  }
}

function toggleGuide(ex: PlannedExercise) {
  state.guideOpen = !state.guideOpen;
  state.animationOpen = false;
  if (state.guideOpen && !state.guides.has(ex.id)) void loadGuide(ex.id);
  if (!state.guideOpen) {
    motion?.stop();
    motionFor = '';
  }
  render();
  if (state.guideOpen) reveal('.guide');
}

async function loadSwaps(ex: PlannedExercise) {
  try {
    const res = await app.callServerTool({
      name: 'get_substitutes',
      arguments: { workoutId: state.plan!.workoutId, exerciseId: ex.uid },
    });
    const list = (res.structuredContent as { substitutes?: { id: string; name: string; equipment: string }[] } | undefined)?.substitutes;
    if (res.isError || !list) throw new Error('no data');
    state.swaps.set(ex.uid, list);
    state.swapNote = list.length ? '' : 'No similar exercise fits your equipment.';
    state.swapFailed = false;
  } catch {
    state.swapNote = 'Could not load alternatives.';
    state.swapFailed = true;
    state.swapTry = null;
  }
  render();
  reveal('.swapbox');
}

async function swap(ex: PlannedExercise, to: { id: string; name: string }) {
  state.swapNote = `Swapping to ${to.name}…`;
  state.swapFailed = false;
  state.swapTry = to;
  render();
  try {
    const res = await app.callServerTool({
      name: 'swap_exercise',
      arguments: {
        workoutId: state.plan!.workoutId,
        exerciseId: ex.uid,
        newId: to.id,
      },
    });
    const plan = (res.structuredContent as { workout?: WorkoutPlan } | undefined)?.workout;
    const fresh = plan?.exercises.find((x) => x.uid === ex.uid);
    if (res.isError || !plan || !fresh) throw new Error('refused');
    const local = state.plan!;
    const at = local.exercises.findIndex((x) => x.uid === ex.uid);
    // Only this slot comes from the returned plan: sets logged elsewhere may not have reached the server yet.
    local.exercises[at] = fresh;
    const undoing = state.swappedFrom.get(ex.uid)?.id === to.id;
    if (undoing) state.swappedFrom.delete(ex.uid);
    else state.swappedFrom.set(ex.uid, { id: ex.id, name: ex.name });
    state.swaps.delete(ex.uid);
    state.swapOpen = false;
    state.swapAll = false;
    state.swapNote = '';
    state.swapFailed = false;
    state.swapTry = null;
    motion?.stop();
    motionFor = '';
    state.guideOpen = false;
    state.animationOpen = false;
    const step = items().findIndex((it) => it.kind === 'ex' && it.ex.uid === ex.uid);
    state.drafts[step] = draftFor(stepsOf(local)[step]!, local.gym);
    announce(`Swapped to ${to.name}.`);
    render();
  } catch {
    state.swapNote = 'Could not swap the exercise.';
    state.swapFailed = true;
    render();
  }
}

/** "Swap exercise": similar exercises for the same muscles, offered until the first set of this exercise is logged. */
function swapPanel(ex: PlannedExercise) {
  if (!state.swapOpen) return null;
  const list = state.swaps.get(ex.uid);
  const shown = list && !state.swapAll ? list.slice(0, 4) : list;
  return h(
    'div',
    { className: 'panel swapbox' },
    shown ? h('div', { className: 'swaps' }, ...shown.map((x) => h('button', { type: 'button', onclick: () => void swap(ex, x) }, h('span', {}, x.name), h('span', { className: 'muted small' }, equipmentName(x.equipment))))) : !state.swapNote && h('p', { className: 'muted small' }, 'Loading…'),
    list &&
      !state.swapAll &&
      list.length > 4 &&
      h(
        'button',
        {
          type: 'button',
          className: 'link',
          onclick: () => ((state.swapAll = true), render(), reveal('.swapbox')),
        },
        `Show ${list.length - 4} more`,
      ),
    state.swapNote &&
      h(
        'p',
        { className: 'muted small' },
        state.swapNote,
        ' ',
        state.swapFailed &&
          h(
            'button',
            {
              type: 'button',
              className: 'link',
              onclick: () => (state.swapTry ? void swap(ex, state.swapTry) : void loadSwaps(ex)),
            },
            'Try again',
          ),
      ),
  );
}

/** One more set of an exercise: the server makes it, and only the new set is taken from its answer (sets logged here may not be there yet). */
async function addSet(ex: PlannedExercise) {
  if (state.addingSet || state.plan?.finished) return;
  state.addingSet = ex.uid;
  state.addSetFailed = '';
  render();
  try {
    if (pending.size > 0) await flush(); // the server rewrites the exercises: what is logged here goes first
    const res = await app.callServerTool({ name: 'add_set', arguments: { workoutId: state.plan!.workoutId, exerciseId: ex.uid } });
    const { workout, added } = (res.structuredContent ?? {}) as { workout?: WorkoutPlan; added?: string };
    const set = workout?.exercises.find((x) => x.uid === ex.uid)?.sets.find((x) => x.id === added);
    const local = state.plan?.exercises.find((x) => x.uid === ex.uid);
    if (res.isError || !set || !local) throw new Error('refused');
    const wasDone = !nextSet(local);
    local.sets.push(set);
    state.added = { uids: [ex.uid], setId: set.id, label: 'set' };
    state.menu = '';
    if (wasDone) {
      const step = items().findIndex((it) => it.kind === 'ex' && it.ex === local);
      state.drafts[step] = draftFor(stepsOf(state.plan!)[step]!, state.plan!.gym);
    }
    state.intent = null;
    announce(`Added ${setName(local, set)} to ${local.name}.`);
    void shareProgress();
  } catch {
    state.addSetFailed = ex.uid;
  }
  state.addingSet = '';
  render();
}

/** The sets and exercises of the last addition that are still there, or null once something of it is logged. */
function undoable(ex: PlannedExercise) {
  const a = state.added;
  if (!a?.uids.includes(ex.uid) || state.plan?.finished) return null;
  const sets = state.plan!.exercises.filter((x) => a.uids.includes(x.uid)).flatMap((x) => x.sets);
  return sets.some((s) => (a.setId ? s.id === a.setId : true) && (s.done || s.skipped)) ? null : a;
}

/** Puts the exercises in this order (one left out is gone), with their typed values, the running rest and the cards following. */
function applyOrder(uids: string[]) {
  const plan = state.plan!;
  const key = (s: Step) => (s.kind === 'ex' ? s.ex : s.c);
  const before = stepsOf(plan);
  const drafts = new Map(before.map((s, i) => [key(s), state.drafts[i]!]));
  const resting = state.rest ? key(before[state.rest.stepIndex]!) : null;
  const timing = before[state.timerStep] ? key(before[state.timerStep]!) : null;
  plan.exercises = uids.map((uid) => plan.exercises.find((x) => x.uid === uid)!);
  for (const e of plan.exercises) if (e.supersetId && plan.exercises.filter((x) => x.supersetId === e.supersetId).length < 2) delete e.supersetId;
  const after = stepsOf(plan);
  state.drafts = after.map((s) => drafts.get(key(s))!);
  const at = (k: ReturnType<typeof key> | null) => after.findIndex((s) => key(s) === k);
  if (state.rest) state.rest = at(resting) < 0 ? null : { ...state.rest, stepIndex: at(resting) };
  if (at(timing) >= 0) state.timerStep = at(timing);
  state.restOver = null;
  state.intent = null;
  state.pos = Math.min(state.pos, cardCount() - 1);
  ui!.cards = ui!.pager.setCards(Array.from({ length: cardCount() }, (_, pos) => ({ key: String(pos), name: cardName(pos) })), state.pos);
}

/** Moves an exercise some places, or takes it out: the server first, then the list here. */
async function editExercise(ex: PlannedExercise, what: number | 'remove') {
  const plan = state.plan;
  if (!plan || state.addingSet || plan.finished) return;
  state.addingSet = ex.uid;
  state.editFailed = '';
  state.confirmRemove = '';
  render();
  try {
    if (pending.size > 0) await flush();
    const res =
      what === 'remove'
        ? await app.callServerTool({ name: 'remove_from_workout', arguments: { workoutId: plan.workoutId, exerciseIds: [ex.uid] } })
        : await app.callServerTool({ name: 'move_exercise', arguments: { workoutId: plan.workoutId, exerciseId: ex.uid, by: what } });
    const { workout } = (res.structuredContent ?? {}) as { workout?: WorkoutPlan };
    if (res.isError || !workout) throw new Error('refused');
    applyOrder(workout.exercises.map((x) => x.uid));
    state.added = null;
    announce(what === 'remove' ? `Removed ${ex.name}.` : `Moved ${ex.name} ${what < 0 ? 'up' : 'down'}.`);
    void shareProgress();
  } catch {
    state.editFailed = ex.uid;
  }
  state.addingSet = '';
  render();
}

/** An exercise can be taken out while nothing of it is logged, and is not the only one. */
const removable = (ex: PlannedExercise) => !state.plan?.finished && state.plan!.exercises.length > 1 && !ex.sets.some((s) => s.done || s.skipped);

/** Remove, asked twice. */
function removeButton(ex: PlannedExercise, label: string): Node {
  const sure = state.confirmRemove === ex.uid;
  return h('button', { type: 'button', className: 'link', 'data-key': `remove-${ex.uid}`, 'aria-label': sure ? `Remove ${ex.name}: tap again` : `Remove ${ex.name}`, disabled: !!state.addingSet, onclick: () => (sure ? void editExercise(ex, 'remove') : ((state.confirmRemove = ex.uid), render())) }, sure ? 'Tap again to remove' : label);
}

/** The rows of the list, one group per thing that moves: an exercise, or a superset together. */
function rowGroups(list: Element): HTMLElement[][] {
  const groups: HTMLElement[][] = [];
  let last = '';
  for (const li of list.querySelectorAll<HTMLElement>('li[data-ex]')) {
    const ss = state.plan!.exercises.find((x) => x.uid === li.dataset.ex)?.supersetId ?? '';
    if (ss && ss === last) groups.at(-1)!.push(li);
    else groups.push([li]);
    last = ss;
  }
  return groups;
}

/** Drag an exercise to its new place. The arrows beside it do the same for a keyboard, and where the host takes the swipe for itself. */
function startDrag(e: PointerEvent, ex: PlannedExercise) {
  const li = (e.currentTarget as HTMLElement).closest('li');
  if (!li?.parentElement || state.addingSet || e.button !== 0) return;
  e.preventDefault();
  const groups = rowGroups(li.parentElement);
  const at = groups.findIndex((g) => g.includes(li));
  const own = groups[at]!;
  const mid = (g: HTMLElement[]) => (g[0]!.getBoundingClientRect().top + g.at(-1)!.getBoundingClientRect().bottom) / 2;
  const mids = groups.map(mid);
  const card = li.closest<HTMLElement>('.body')?.parentElement;
  const from = e.clientY + (card?.scrollTop ?? 0);
  let to = at;
  const clear = () => groups.flat().forEach((r) => (r.classList.remove('dragging', 'dropbefore', 'dropafter'), (r.style.transform = '')));
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== e.pointerId) return;
    if (card) {
      const box = card.getBoundingClientRect();
      if (ev.clientY < box.top + 48) card.scrollTop -= 12;
      else if (ev.clientY > box.bottom - 48) card.scrollTop += 12;
    }
    const dy = ev.clientY + (card?.scrollTop ?? 0) - from;
    const centre = mids[at]! + dy;
    to = mids.filter((m, i) => i !== at && m < centre).length;
    clear();
    own.forEach((r) => (r.classList.add('dragging'), (r.style.transform = `translateY(${dy}px)`)));
    if (to < at) groups[to]![0]!.classList.add('dropbefore');
    else if (to > at) groups[to]!.at(-1)!.classList.add('dropafter');
  };
  const end = (ev: PointerEvent) => {
    if (ev.pointerId !== e.pointerId) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    // Redrawn under the finger (a rest ended): nothing to move.
    const moved = ev.type === 'pointerup' && li.isConnected && to !== at;
    clear();
    if (moved) void editExercise(ex, to - at);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

const dragHandle = (ex: PlannedExercise) => h('span', { className: 'draghandle', 'data-drag': ex.uid, 'aria-hidden': 'true', title: 'Drag to reorder', onpointerdown: (e: PointerEvent) => startDrag(e, ex) }, '≡');

/** A chat on a phone takes an upward or downward swipe for itself while the view sits in it, so nothing can be dragged there. */
const chatTakesSwipes = () => app.getHostContext()?.platform === 'mobile' && hasChat() && fullscreen.mode() === 'inline';

/** Opens or closes the list for reordering. Where dragging would not work, it opens full screen, and closing goes back. */
function setEditList(on: boolean) {
  state.editList = on;
  state.confirmRemove = '';
  if (on && chatTakesSwipes() && fullscreen.offered()) {
    state.wentFull = true;
    void fullscreen.request('fullscreen').then(() => render());
  } else if (!on && state.wentFull) {
    state.wentFull = false;
    if (fullscreen.mode() === 'fullscreen') void fullscreen.request('inline').then(() => render());
  }
  render();
}

/** The controls of one row while the list is edited. */
function editRow(ex: PlannedExercise): Node {
  const all = state.plan!.exercises;
  const same = (x: PlannedExercise) => x === ex || (!!ex.supersetId && x.supersetId === ex.supersetId);
  const move = (dir: 'up' | 'down', off: boolean) => h('button', { type: 'button', className: 'move', 'data-key': `${dir}-${ex.uid}`, 'aria-label': `Move ${ex.name} ${dir}`, disabled: off || !!state.addingSet, onclick: () => void editExercise(ex, dir === 'up' ? -1 : 1) }, dir === 'up' ? '↑' : '↓');
  return h(
    'div',
    { className: 'editrow' },
    all.length > 1 && !chatTakesSwipes() && dragHandle(ex),
    move('up', all.findIndex(same) === 0),
    move('down', all.map(same).lastIndexOf(true) === all.length - 1),
    removable(ex) ? removeButton(ex, 'Remove') : h('span', { className: 'muted small' }, all.length > 1 ? 'Logged, stays' : ''),
    state.editFailed === ex.uid && h('p', { className: 'muted small', role: 'alert' }, 'That did not go through. Try again.'),
  );
}

/** Takes the last addition back: the server drops it, then the plan here does. */
async function undoAdd() {
  const a = state.added;
  const plan = state.plan;
  if (!a || !plan || state.addingSet) return;
  state.addingSet = a.uids[0]!;
  state.addSetFailed = '';
  render();
  try {
    if (pending.size > 0) await flush();
    const res = await app.callServerTool({ name: 'remove_from_workout', arguments: { workoutId: plan.workoutId, exerciseIds: a.uids, ...(a.setId ? { setId: a.setId } : {}) } });
    if (res.isError) throw new Error('refused');
    if (a.setId) {
      const local = plan.exercises.find((x) => x.uid === a.uids[0])!;
      local.sets = local.sets.filter((s) => s.id !== a.setId);
    } else {
      applyOrder(plan.exercises.filter((x) => !a.uids.includes(x.uid)).map((x) => x.uid));
    }
    state.added = null;
    state.intent = null;
    announce('Taken back.');
    void shareProgress();
  } catch {
    state.addSetFailed = a.uids[0]!;
  }
  state.addingSet = '';
  render();
}

/** What is done rarely, behind one button under the sets: another set, another exercise, taking this one out. */
function exerciseMenu(ex: PlannedExercise): Node {
  const undo = undoable(ex);
  const open = state.menu === ex.uid;
  return h(
    'div',
    { className: 'exmenu' },
    h(
      'div',
      { className: 'exmenu-head' },
      h('button', { type: 'button', className: 'addbtn', 'aria-expanded': String(open), 'data-key': 'edit-menu', onclick: () => ((state.menu = open ? '' : ex.uid), (state.add = null), (state.confirmRemove = ''), render(), !open && reveal('.exmenu')) }, open ? 'Close' : 'Edit exercise'),
      undo && h('button', { type: 'button', className: 'link', 'data-key': 'undo-add', disabled: !!state.addingSet, onclick: () => void undoAdd() }, `Undo added ${undo.label}`),
    ),
    open && h('button', { type: 'button', className: 'addbtn', 'data-key': 'add-set', disabled: state.addingSet === ex.uid, onclick: () => void addSet(ex) }, state.addingSet === ex.uid ? 'Adding…' : '+ Add set'),
    open && addPanel(`ex:${ex.uid}`),
    open && !(undo && !undo.setId) && removable(ex) && h('div', {}, removeButton(ex, 'Remove exercise')),
    (state.editFailed === ex.uid || state.addSetFailed === ex.uid) && h('p', { className: 'muted small', role: 'alert' }, 'That did not go through. Try again.'),
  );
}

/** The exercises and saved workouts that can be added, for what was typed. */
async function searchToAdd(query: string) {
  const add = state.add;
  if (!add) return;
  add.query = query;
  add.busy = true;
  add.error = '';
  render();
  try {
    const res = await app.callServerTool({ name: 'find_exercises_to_add', arguments: { workoutId: state.plan!.workoutId, query } });
    const found = res.structuredContent as unknown as AddResults | undefined;
    if (res.isError || !found?.exercises) throw new Error('no data');
    add.results = found;
  } catch {
    add.error = 'Could not load exercises.';
  }
  add.busy = false;
  if (state.add !== add) return;
  render();
  reveal('.addbox');
}

/** Appends an exercise, or a saved workout's exercises, after the last one, and goes to the first of them. */
async function addToWorkout(what: { exercise_id: string } | { template_id: string }) {
  const add = state.add;
  if (!add || add.busy || state.plan?.finished) return;
  add.busy = true;
  add.error = '';
  render();
  try {
    if (pending.size > 0) await flush();
    const res = await app.callServerTool({ name: 'add_to_workout', arguments: { workoutId: state.plan!.workoutId, ...what } });
    const { workout, added } = (res.structuredContent ?? {}) as { workout?: WorkoutPlan; added?: string[] };
    const fresh = workout?.exercises.filter((x) => added?.includes(x.uid)) ?? [];
    const plan = state.plan!;
    if (res.isError || !fresh.length) throw new Error(res.isError ? ((res.content?.[0] as { text?: string } | undefined)?.text ?? '') : '');
    // Only the new exercises come from the returned plan. They go before the "after" cardio, so its values move along.
    const at = plan.cardio.filter((c) => c.when === 'before').length + plan.exercises.length;
    plan.exercises.push(...fresh);
    state.drafts.splice(at, 0, ...stepsOf(plan).slice(at, at + fresh.length).map((step) => draftFor(step, plan.gym)));
    state.intent = null;
    state.add = null;
    state.confirmFinish = false;
    state.added = { uids: fresh.map((x) => x.uid), label: fresh.length === 1 ? 'exercise' : `${fresh.length} exercises` };
    ui!.cards = ui!.pager.setCards(Array.from({ length: cardCount() }, (_, pos) => ({ key: String(pos), name: cardName(pos) })), state.pos);
    render();
    announce(`Added ${fresh.map((x) => x.name).join(', ')}.`);
    if (state.editList) setEditList(false);
    goTo(at + 1, { focus: true });
    void shareProgress();
  } catch (e) {
    add.busy = false;
    add.error = (e instanceof Error && e.message) || 'Could not add it.';
    render();
  }
}

/** "+ Add exercise" and, once tapped, its panel: a search over the exercise library and the saved workouts. */
function addPanel(at: string): Node {
  const add = state.add?.at === at ? state.add : null;
  const toggle = h(
    'button',
    {
      type: 'button',
      className: 'addbtn',
      'aria-expanded': String(!!add),
      'data-key': 'add-exercise',
      onclick: () => {
        state.add = add ? null : { at, query: '', results: null, busy: false, error: '' };
        render();
        if (state.add) void searchToAdd('');
      },
    },
    '+ Add exercise',
  );
  if (!add) return h('div', {}, toggle);
  const field = h('input', {
    type: 'search',
    className: 'addq',
    value: add.query,
    placeholder: 'Search, e.g. bench press',
    'aria-label': 'Search exercises',
    'data-key': 'add-query',
    onkeydown: (e: KeyboardEvent) => {
      if (e.key !== 'Enter') return;
      const el = e.target as HTMLInputElement;
      el.blur();
      void searchToAdd(el.value);
    },
  });
  const r = add.results;
  return h(
    'div',
    {},
    toggle,
    h(
      'div',
      { className: 'panel addbox' },
      h('div', { className: 'addsearch' }, field, h('button', { type: 'button', className: 'link', 'data-key': 'add-search', onclick: () => void searchToAdd(root.querySelector<HTMLInputElement>('.addbox input')?.value ?? '') }, 'Search')),
      h('button', { type: 'button', className: 'link addcancel', 'data-key': 'add-cancel', onclick: () => ((state.add = null), (state.confirmTemplate = ''), render()) }, 'Cancel'),
      add.busy && h('p', { className: 'muted small', role: 'status' }, 'Loading…'),
      add.error && h('p', { className: 'muted small', role: 'alert' }, add.error),
      r && add.query.trim() && r.exercises.length === 0 && !add.busy && h('p', { className: 'muted small' }, 'No exercise found.'),
      r && r.exercises.length > 0 && h('div', { className: 'swaps' }, ...r.exercises.map((x) => h('button', { type: 'button', onclick: () => void addToWorkout({ exercise_id: x.id }) }, h('span', {}, x.name), h('span', { className: 'muted small' }, x.flagged ? 'injury flag' : equipmentName(x.equipment))))),
      r && r.templates.length > 0 && h('p', { className: 'muted small' }, 'Saved workouts'),
      r && r.templates.length > 0 && h('div', { className: 'swaps' }, ...r.templates.map((t) => {
        const count = `${t.exercises} ${t.exercises === 1 ? 'exercise' : 'exercises'}`;
        const sure = state.confirmTemplate === t.id;
        const tap = () => {
          if (sure) return void addToWorkout({ template_id: t.id });
          state.confirmTemplate = t.id;
          render();
        };
        return h('button', { type: 'button', 'data-key': `template-${t.id}`, onclick: tap }, h('span', {}, t.name), h('span', { className: 'muted small' }, sure ? `Tap again to add ${count}` : count));
      })),
    ),
  );
}

function setDots(step: Item): { text: string; aria: string; node: Node } {
  if (step.kind === 'cardio') {
    const glyph = step.c.done ? '●' : step.c.skipped ? '–' : '○';
    return {
      text: glyph,
      aria: step.c.done ? 'done' : step.c.skipped ? 'skipped' : 'not done',
      node: h(
        'span',
        {
          className: step.c.done || step.c.skipped ? 'dots done' : 'dots',
          'aria-hidden': 'true',
        },
        ...bits(glyph),
      ),
    };
  }
  const glyph = (x: PlannedSet) => (x.done ? '●' : x.skipped ? '–' : '○');
  const warm = step.ex.sets.filter((x) => x.warmup);
  const working = step.ex.sets.filter((x) => !x.warmup);
  const doneWorking = working.filter((x) => x.done).length;
  const skipped = working.filter((x) => x.skipped).length;
  const aria = `${doneWorking} of ${working.length} sets done${skipped ? `, ${skipped} skipped` : ''}${warm.length ? `, ${warm.filter((x) => x.done).length} of ${warm.length} warm-ups` : ''}`;
  return {
    text: '',
    aria,
    node: h(
      'span',
      {
        className: itemOpen(step) ? 'dots' : 'dots done',
        'aria-hidden': 'true',
      },
      warm.length > 0 && h('span', { className: 'wdots' }, ...bits(warm.map(glyph).join(''))),
      ...bits(working.map(glyph).join('')),
    ),
  };
}

// ---------- pager ----------
// The pager mechanics (swipe, strip, ‹ ›, keys, announcements) are shared/cardPager.ts; what a card holds and what the strip's fill means is here.
interface Shell {
  pager: CardPager;
  header: HTMLElement;
  clock: HTMLElement;
  save: HTMLElement;
  chip: HTMLElement;
  track: HTMLElement;
  cards: HTMLElement[];
}

let ui: Shell | null = null;
let saveShown = '';

const clean = (cs: Child[]) => cs.filter((c): c is Node | string => c !== null && c !== false && c !== undefined);
const cardCount = () => items().length + 1;
const scrollBehavior = (): ScrollBehavior => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
const cardName = (pos: number) => {
  const all = items();
  return pos === 0 ? 'Overview' : stepName(all[pos - 1]!);
};

function buildShell() {
  ui?.pager.destroy();
  const plan = state.plan!;
  const clock = h('span', { className: 'clock' });
  const save = h('p', {
    className: 'status-line',
    role: 'status',
    hidden: true,
  });
  const chip = h('div', { className: 'chip', hidden: true });
  const pager = createCardPager({
    title: plan.name,
    cards: Array.from({ length: cardCount() }, (_, pos) => ({ key: String(pos), name: cardName(pos) })),
    trackLabel: 'Workout cards',
    stripState,
    bar: stripBar,
    onStrip: () => goTo(0, { focus: true }),
    stripLabel: (pos, count) => `Card ${pos + 1} of ${count}. Show the overview.`,
    titleExtra: h('span', { className: 'titleextra' }, clock, fullscreen.element),
    getPos: () => state.pos,
    onSettle: (pos, auto) => {
      if (!auto && state.intent) state.intent.cancelled = true;
      enterCard(pos);
    },
    onManualMove: () => {
      if (state.intent) state.intent.cancelled = true;
    },
    onStale: updateHeader,
    announceText: cardAnnouncement,
    announce,
    focusTarget: (card) => card.querySelector<HTMLElement>('h1'),
  });
  pager.header.append(save, chip);
  ui = { pager, header: pager.header, clock, save, chip, track: pager.track, cards: pager.cards() };
  root.replaceChildren(pager.header, pager.track);
}

/** What a screen reader hears 300 ms after a card settled, once per settled card. */
function cardAnnouncement(pos: number): string {
  const all = items();
  const n = cardCount();
  const step = all[pos - 1];
  if (!step) {
    if (state.finished) return `Workout finished, card 1 of ${n}`;
    const ov = buildOverview(state.plan!);
    return `Overview, card 1 of ${n}, ${ov.workingDone} of ${ov.workingTotal} sets done`;
  }
  return `${stepName(step)}, card ${pos + 1} of ${n}, ${setDots(step).aria}`;
}

function enterCard(pos: number) {
  if (pos !== state.pos) resetSecondary();
  if (state.straight && state.straight.step + 1 !== pos) state.straight = null;
  state.pos = pos;
  render();
}

/** Moves the pager; never while a finger is down on the track (it would fight the swipe). */
function goTo(pos: number, opts: { focus?: boolean; auto?: boolean } = {}) {
  ui?.pager.goTo(pos, opts);
}

const setNumber = (ex: PlannedExercise, set: PlannedSet) => (set.warmup ? `warm-up ${ex.sets.filter((x) => x.warmup).indexOf(set) + 1}` : `set ${ex.sets.filter((x) => !x.warmup).indexOf(set) + 1}`);

/** The fill of one strip segment: how many of the card's sets are closed (the Overview: how far the workout is). */
function stripState(pos: number): StripState {
  const plan = state.plan!;
  const steps = stepsOf(plan);
  if (pos === 0) return plan.finished || state.finished ? 'full' : isFresh(steps) ? 'empty' : 'half';
  const s = steps[pos - 1]!;
  if (s.kind === 'cardio') return cardioClosed(s.c) ? 'full' : 'empty';
  const closedCount = s.ex.sets.filter(closed).length;
  return closedCount === s.ex.sets.length ? 'full' : closedCount > 0 ? 'half' : 'empty';
}

/** With many cards the strip is one continuous bar, filled by the steps that are closed. */
function stripBar(): number | null {
  const steps = stepsOf(state.plan!);
  if (steps.length + 1 <= 8) return null;
  return (steps.filter((s) => !stepOpen(s)).length / Math.max(1, steps.length)) * 100;
}

function updateHeader() {
  if (!ui || !state.plan) return;
  const plan = state.plan;
  ui.clock.replaceChildren(...(state.finished ? [`${state.finished.minutes} min`] : [h('span', { 'data-clock': 'elapsed' }, mmss(Date.now() - plan.startedAt))]));
  if (failed.size === 0 ? saveShown !== '' : saveShown !== unsavedText()) {
    saveShown = failed.size === 0 ? '' : unsavedText();
    ui.save.hidden = failed.size === 0;
    ui.save.replaceChildren(
      ...clean(
        failed.size === 0
          ? []
          : [
              `${unsavedText()} not saved. `,
              h(
                'button',
                {
                  type: 'button',
                  className: 'link',
                  'data-key': 'retry',
                  onclick: () => void flush(),
                },
                'Try again',
              ),
            ],
      ),
    );
  }
  ui.pager.refreshHeader();
  const show = restRunning() && state.pos !== 0 && state.pos !== state.rest!.stepIndex + 1;
  ui.chip.hidden = !show;
  if (!show) {
    ui.chip.replaceChildren();
    return;
  }
  const it = items()[state.rest!.stepIndex]!;
  const set = it.kind === 'ex' ? nextSet(it.ex) : undefined;
  ui.chip.replaceChildren(
    h('span', {}, 'Rest ', h('span', { 'data-clock': 'rest' }, mmss(state.rest!.untilMs - Date.now())), ` · ${stepName(it)}${it.kind === 'ex' && set ? ` · ${setNumber(it.ex, set)} next` : ''}`),
    h(
      'button',
      {
        type: 'button',
        'data-key': 'chip-go',
        onclick: () => goTo(state.rest!.stepIndex + 1, { focus: true }),
      },
      'Go',
    ),
  );
}

/** One line per step: what is planned, then what was logged, with how it compares and a new best. After the workout this is the report. */
function resultRow(row: OverviewRow, record: string | undefined): Node {
  const [done, total] = row.progress.split('/');
  const step = stepsOf(state.plan!)[row.index]!;
  const finished = !!state.finished;
  const best = record ? record.replace(/^new best\s*/i, '') : row.best;
  const line = (...text: Child[]) => h('span', { className: 'line' }, ...text);
  return h(
    'li',
    { className: row.superset ? 'ss' : '', ...(step.kind === 'ex' ? { 'data-ex': step.ex.uid } : {}) },
    h(
      'button',
      {
        type: 'button',
        className: 'ovrow',
        'aria-label': total === undefined ? `${row.name}, ${row.progress}` : `${row.name}, ${done} of ${total} sets done`,
        'aria-describedby': `ov-${row.index}`,
        'data-key': `row-${row.index}`,
        onclick: () => goTo(row.index + 1, { focus: true }),
      },
      h(
        'span',
        { className: 'rowtext' },
        h('span', { className: 'name' }, row.name),
        h(
          'span',
          { className: 'sub', id: `ov-${row.index}` },
          row.superset && line('Superset'),
          row.result && h('span', { className: 'line result' }, row.result),
          row.versus && line(row.versus),
          best && h('span', { className: 'line best' }, `New best · ${best}`),
          !row.result && !finished && row.todayTarget && line(`Today: ${row.todayTarget}`),
          !row.result && !finished && row.lastTime && line(row.lastTime),
          row.skipped && line(`Skipped: ${row.skipped}`),
          finished && row.notDone && line(`Not done: ${row.notDone}`),
          finished && step.kind === 'cardio' && !step.c.done && line(step.c.skipped ? 'Skipped' : 'Not done'),
        ),
      ),
      h('span', { className: row.open ? 'dots' : 'dots done', 'aria-hidden': 'true' }, ...bits(row.dots)),
    ),
    state.editList && !finished && step.kind === 'ex' && state.plan!.exercises.length > 1 && editRow(step.ex),
  );
}

/** The records of the server's summary by exercise, in the plan's order (the same exercise twice takes them in turn). */
function recordsByStep(steps: Step[]): (string | undefined)[] {
  const left = [...(state.finished?.exercises ?? [])];
  return steps.map((s) => {
    const at = s.kind === 'ex' ? left.findIndex((e) => e.name === s.ex.name) : -1;
    return at < 0 ? undefined : left.splice(at, 1)[0]!.personalRecord;
  });
}

/** "12 working sets · 4,890 kg lifted": what is behind the person, in the order they ask for it. */
function statsLine(): Child[] {
  const plan = state.plan!;
  const f = state.finished;
  const t = loggedTotals(stepsOf(plan));
  const volume = f?.volumeKg ?? t.volumeKg;
  const lifted = volume > 0 ? ` · ${volume.toLocaleString('en-US')} kg lifted` : '';
  if (f) return [`${state.summaryNote === LOADING ? '' : `${f.minutes} min · `}${t.sets} working ${t.sets === 1 ? 'set' : 'sets'}${lifted}`];
  const ov = buildOverview(plan);
  return [`${ov.workingDone} of ${ov.workingTotal} sets · ${lifted ? lifted.slice(3) : `${ov.exerciseCount} ${ov.exerciseCount === 1 ? 'exercise' : 'exercises'}`}`];
}

/** " · about one panda" after the live cue, when something weighs about as much; the cue itself says the facts. */
const likeText = (weightKg: number | undefined): string => {
  const like = liftedInSet(weightKg ?? 0);
  return like ? ` · about ${liftedText(like)}` : '';
};

/** The heaviest set of this workout that was a new best and weighs about as much as something from real life. Never a bodyweight or timed exercise. */
function bestLift(records: (string | undefined)[]): { ex: PlannedExercise; set: PlannedSet; like: Lifted } | null {
  const lifts = stepsOf(state.plan!).flatMap((step, k) => {
    if (step.kind !== 'ex' || step.ex.bodyweight || step.ex.timed || !(records[k] || bestToday(step.ex))) return [];
    const set = topSet(step.ex);
    const like = liftedInSet(set?.weightKg ?? 0);
    return set && like ? [{ ex: step.ex, set, like }] : [];
  });
  return lifts.sort((a, b) => b.set.weightKg! - a.set.weightKg!)[0] ?? null;
}

/**
 * The one picture of the finish card: a gold star for the very first workout, else the new best on a board over the paper person's head ("What did I just lift?"), or, without one, the person
 * at the door after a break of two weeks or more, else on the floor. Never more than one: the results are what the card is for. What all the workouts weigh together is on the dashboard.
 */
let recordShare: HTMLElement | undefined;

function finishPicture(records: (string | undefined)[]): Node {
  const best = bestLift(records);
  if (state.finished?.first) return moment(star, 'Day one. Nothing broke.');
  if (!best && state.finished?.back) return moment(door, 'Look who’s back. The bench saved your spot.');
  if (!best) return moment(spill, 'Done. You may lie on the floor now.');
  const { ex, set, like } = best;
  const figure = h(
    'figure',
    { className: 'record' },
    h(
      'div',
      { className: 'board', 'aria-hidden': 'true' },
      h('div', { className: 'load' }, ...Array.from({ length: like.count <= 3 ? like.count : 1 }, () => (like.half ? halfPicture : picture)(LOADS[like.thing.key]!)), like.count > 3 && h('span', { className: 'times' }, `× ${like.count}`)),
      picture(hold),
    ),
    h(
      'figcaption',
      {},
      h('p', { className: 'label' }, 'New best'),
      h('p', { className: 'heavy' }, `${kg(set.weightKg!)} kg`),
      h('p', { className: 'says' }, `That’s about ${liftedText(like)}.`),
      h('p', { className: 'muted small' }, `${ex.name}, ${set.reps} ${set.reps === 1 ? 'rep' : 'reps'}`),
      h('button', { type: 'button', className: 'link', 'data-key': 'share', 'aria-expanded': String(state.sharing), onclick: () => ((state.sharing = !state.sharing), render()) }, state.sharing ? 'Close' : 'Share it'),
    ),
  );
  if (!state.sharing) return figure;
  // Made once and kept: a redraw of the card must not undo the choices.
  recordShare ??= recordCardPanel(app, { weightKg: set.weightKg!, like, exercise: ex.name, reps: set.reps! });
  return h('div', { className: 'recordshare' }, figure, recordShare);
}

/** The first card: the workout before, during and after. The muscles are on top and fill in with each set, then a line per exercise. */
function overviewBody(): Child[] {
  const plan = state.plan!;
  const f = state.finished;
  const ov = buildOverview(plan);
  const records = recordsByStep(stepsOf(plan));
  const rest = restRunning() ? items()[state.rest!.stepIndex] : undefined;
  const restSet = rest?.kind === 'ex' ? nextSet(rest.ex) : undefined;
  return [
    h(
      'div',
      { className: `body overview${f ? ' summary' : ''}` },
      h(
        'div',
        { className: 'ovhead' },
        h('h1', { tabIndex: -1 }, f ? 'Workout finished' : 'Today', h('span', { className: 'sr-only' }, ` · ${plan.name}`)),
        // Shown only when the title bar had to shorten it (see render).
        h('p', { className: 'planname', 'aria-hidden': 'true', hidden: true }, plan.name),
        h('p', { className: 'muted' }, ...statsLine()),
      ),
      f && state.summaryNote && h('p', { className: 'muted small', role: 'status' }, state.summaryNote, ' ', state.summaryFailed && h('button', { type: 'button', className: 'link', 'data-key': 'retry-summary', onclick: () => void finish() }, 'Try again')),
      // A coach's note is another person's text: drawn as text (never markup), and labelled with who wrote it.
      !f && plan.coach && h('div', { className: 'coachnote', role: 'note' }, h('p', { className: 'muted small' }, `Note from ${plan.coach.from}`), h('p', {}, plan.coach.note)),
      rest &&
        h(
          'div',
          { className: 'restrow' },
          h('span', {}, 'Resting ', h('span', { 'data-clock': 'rest' }, mmss(state.rest!.untilMs - Date.now())), rest.kind === 'ex' && restSet ? ` · Next: ${rest.ex.name}, ${setName(rest.ex, restSet)}` : ''),
          h(
            'button',
            {
              type: 'button',
              'aria-label': rest.kind === 'ex' ? `Go to ${rest.ex.name}` : 'Go',
              'data-key': 'rest-go',
              onclick: () => goTo(state.rest!.stepIndex + 1, { focus: true }),
            },
            'Go',
          ),
        ),
      f && finishPicture(records),
      effortRow(null),
      !state.editList && musclesBlock(),
      h('ol', { className: 'list', 'aria-label': f ? 'Results' : 'Workout steps' }, ...ov.rows.map((row, k) => resultRow(row, records[k]))),
      f && nextBlock(f),
      !plan.finished &&
        !f &&
        h(
          'div',
          { className: 'exmenu' },
          h('button', { type: 'button', className: 'addbtn', 'data-key': 'edit-list', 'aria-expanded': String(state.editList), onclick: () => setEditList(!state.editList) }, state.editList ? 'Done editing' : 'Edit workout'),
          state.editList && addPanel('overview'),
          state.editList && isFresh(stepsOf(plan)) && h('button', { type: 'button', className: 'addbtn', 'data-key': 'finish-early', onclick: askFinish }, 'End workout'),
          state.editList && h('p', { className: 'muted small' }, hasChat() ? 'Ask your agent to change the plan.' : 'To change the plan, use Fitwell in Claude or ChatGPT.', h('span', { className: 'hint' }, ' Arrow keys move between cards.')),
        ),
    ),
    overviewDock(ov.action),
  ];
}

function askFinish() {
  if (locked()) return;
  lock();
  state.confirmFinish = true;
  render();
}

/** The dock of the first card: Start, then Continue beside Finish early, then Finish workout, and after that Send to agent. */
function overviewDock(action: { label: string; stepIndex: number } | null): Node | null {
  const steps = stepsOf(state.plan!);
  const fs = finishState(steps);
  const button = (key: string, label: Child, onclick: () => void, primary = true, disabled = false) => h('button', { type: 'button', ...(primary ? { className: 'primary' } : {}), 'data-key': key, disabled, onclick }, label);
  if (state.finished) {
    if (!hasChat()) return null; // nobody to tell here
    if (state.send === 'sent') return dock('', h('p', { className: 'muted center-text' }, 'Sent to agent'));
    return dock('', state.send === 'failed' && h('p', { className: 'muted small center-text' }, `Could not send to your agent. ${failed.size === 0 ? 'Your workout is saved.' : `${unsavedText()} not saved.`}`), button('send', state.send === 'failed' ? 'Send again' : 'Send to agent', () => void sendSummary(), true, state.send === 'sending'));
  }
  if (state.finishing) return dock('', button('finish', 'Saving…', () => undefined, true, true));
  if (state.confirmFinish && !fs.canFinishDirectly) {
    // The confirm pair is stacked at full width: a thumb cannot hit the wrong one by a small miss.
    const open = [fs.workingOpen > 0 && `${fs.workingOpen} ${fs.workingOpen === 1 ? 'set' : 'sets'}`, fs.cardioOpen > 0 && 'cardio'].filter(Boolean).join(' and ');
    return h(
      'div',
      { className: 'dock stack', role: 'group', 'aria-label': 'End the workout?' },
      h('p', { className: 'center-text' }, h('strong', {}, 'End the workout now?'), ` ${open} ${fs.workingOpen + fs.cardioOpen === 1 ? 'is' : 'are'} not done.`),
      button('end', 'End workout', () => void finish()),
      button('keep', 'Keep training', keepTraining, false),
    );
  }
  if (fs.canFinishDirectly) return dock('', button('finish', 'Finish workout', () => void finish()));
  if (!action) return null;
  const go = button('overview-go', action.label, () => void startAt(action.stepIndex + 1));
  return isFresh(steps) ? dock('', go) : dock('split', button('finish-early', 'Finish early', askFinish, false), go);
}

function keepTraining() {
  if (locked()) return;
  lock();
  state.confirmFinish = false;
  render();
  const first = firstOpenStep(stepsOf(state.plan!));
  if (first !== -1) goTo(first + 1, { focus: true });
}

/**
 * Start opens full screen on a phone, once: there the Log button stays at the bottom of the screen and the chat does not take the swipes. Leaving full
 * screen is one tap, and Continue does not ask again.
 */
async function startAt(pos: number) {
  if (isFresh(stepsOf(state.plan!)) && chatTakesSwipes() && fullscreen.offered()) {
    // A host that never answers must not hold the workout back.
    await Promise.race([fullscreen.request('fullscreen'), new Promise((done) => setTimeout(done, 800))]);
    render();
  }
  goTo(pos, { focus: true });
}

const joinNames = (names: string[]) => {
  const l = names.map((m) => muscleLabel(m).toLowerCase());
  return l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`;
};

/**
 * The figure of this workout from the front and the back, shared with the guide (one WebGL context per view): null when there are fewer than three muscles
 * (the list says it all) or the browser has no WebGL; an empty box of the same size while another card is in view. It is coloured again only when the muscles or the theme change.
 */
function reportFigure(rows: MuscleRow[], top: number, dark: boolean): HTMLElement | null {
  if (rows.length < FIGURE_MIN_MUSCLES || motion === null) return null;
  if (state.pos !== 0) return h('div', { className: 'figure-wait' });
  if (motion === undefined) motion = createMotionPlayer();
  if (!motion) return null;
  const key = `report:${dark ? 'd' : 'l'}:${rows.map((m) => `${m.muscle}=${m.sets}`).join(',')}`;
  if (motionFor !== key) {
    motion.showSession(sessionColours(rows, dark, top), state.finished ? 'Muscles worked in this workout' : 'Muscles worked so far');
    motionFor = key;
  }
  return motion.element;
}

/** `planned` is there while the workout runs. */
interface MuscleRow {
  muscle: string;
  sets: number;
  planned?: number;
}

/** During the workout the plan's muscles with what is done of them; after it the server's list (or the plan's, without a network) of what was worked. */
function muscleRows(): MuscleRow[] {
  const f = state.finished;
  if (!f) return muscleProgress(state.plan!);
  return (f.muscles ?? muscleProgress(state.plan!).map(({ muscle, sets }) => ({ muscle, sets }))).filter((m) => m.sets > 0).sort((a, b) => b.sets - a.sets);
}

/**
 * The muscles of this workout: the list is the legend and the accessible version (name, sets, a swatch in the figure's colour; the top few,
 * the rest behind "+n more"), and an upright figure beside it when there are three or more. One colour ramp, built from the same sets.
 */
function musclesBlock(): Node | null {
  const rows = muscleRows();
  if (!rows.length) return null;
  const dark = isDarkTheme();
  const top = Math.max(...rows.map((m) => m.planned ?? m.sets));
  const figure = reportFigure(rows, top, dark);
  const shown = state.reportAll ? rows : rows.slice(0, LIST_SHOWN);
  const swatch = (sets: number) => {
    const s = h('span', { className: 'swatch', 'aria-hidden': 'true' });
    s.style.background = cssHex(sessionColour(sessionLevel(sets, top), dark));
    return s;
  };
  return h(
    'div',
    { className: 'report', role: 'group', 'aria-label': state.finished ? 'Muscles worked' : 'Muscles, working sets done of planned' },
    h('h2', {}, state.finished ? 'Muscles worked' : 'Muscles'),
    h(
      'div',
      { className: `report-body${figure ? '' : ' solo'}` },
      figure && h('div', { className: 'figure' }, figure),
      h(
        'div',
        { className: 'report-rows' },
        h('ul', { className: 'report-list' }, ...shown.map((m) => h('li', {}, swatch(m.sets), muscleLabel(m.muscle), h('b', {}, kg(m.sets), m.planned !== undefined && h('span', { className: 'muted' }, h('span', { 'aria-hidden': 'true' }, ' / '), h('span', { className: 'sr-only' }, ' of '), kg(m.planned)))))),
        rows.length > LIST_SHOWN &&
          h('button', { type: 'button', className: 'link', 'data-key': 'muscles-more', 'aria-expanded': String(state.reportAll), onclick: () => ((state.reportAll = !state.reportAll), render()) }, state.reportAll ? 'Show less' : `+${rows.length - LIST_SHOWN} more`),
      ),
    ),
    !!state.finished && h('p', { className: 'muted small' }, 'Working sets. Helping muscles count half.'),
  );
}

/** What to do with the body now, in one line, and a way to ask Claude for the next session. */
function nextBlock(f: FinishSummary): Node | null {
  const n = f.next;
  if (!n) return null;
  const parts = [n.recover.length > 0 && `Worked hardest: ${joinNames(n.recover)}.`, n.due.length > 0 && `Due next: ${joinNames(n.due)}.`].filter(Boolean);
  return h(
    'div',
    { className: 'next-up' },
    parts.length > 0 && h('p', { className: 'next-line' }, parts.join(' ')),
    hasChat() && h('button', { type: 'button', className: 'link', 'data-key': 'plan-next', onclick: () => void askNext(n) }, 'Plan my next workout'),
  );
}

async function askNext(n: NonNullable<FinishSummary['next']>) {
  const text = `Plan my next workout.${n.recover.length ? ` I just worked ${joinNames(n.recover)} hard.` : ''}${n.due.length ? ` Due next: ${joinNames(n.due)}.` : ''}`;
  try {
    await app.sendMessage({ role: 'user', content: [{ type: 'text', text }] });
  } catch {
    /* the host may not support it */
  }
}

/** The dock: pinned to the bottom of its card, the one fixed place for the card's main action. `split` is a secondary button (1/3) beside the primary (2/3). */
const dock = (kind: '' | 'split' | 'stack', ...children: Child[]) => h('div', { className: `dock ${kind}`.trim() }, ...children);

const stepsHint = (d: Draft) => `Weight moves in ${kg(d.weightStep)} kg steps. Tap the number to type another value.`;

const cap = (t: string) => t.replace(/^./, (c) => c.toUpperCase());

/** Reps (or seconds) and the load: a bodyweight exercise shows "Bodyweight" instead of the weight stepper. */
function setSteppers(ex: PlannedExercise, d: Draft, scope: Scope): Node {
  return h('div', { className: 'steppers' }, ex.timed ? stepper('seconds', d, scope) : stepper('reps', d, scope), ex.bodyweight ? h('div', { className: 'stepper' }, h('span', { className: 'muted small' }, 'Load'), h('p', { className: 'bodyweight' }, 'Bodyweight')) : stepper('weight', d, scope, ex.uid !== state.hintUid && d.weightStep !== WEIGHT_STEP ? stepsHint(d) : undefined));
}

/** "How hard? Easy · Solid · Hard · Max": four text buttons for a logged working set; the chosen one is pressed. */
function effortGroup(ex: PlannedExercise, set: PlannedSet): Node {
  return h(
    'div',
    { className: 'effort', role: 'group', 'aria-label': `How hard was ${setName(ex, set)}?` },
    h('span', { className: 'muted small' }, 'How hard?'),
    ...EFFORT_LABELS.map((label, k) =>
      h(
        'button',
        {
          type: 'button',
          'aria-pressed': String(set.effort === k + 1),
          'data-key': `effort-${k + 1}`,
          onclick: () => setEffort(ex, set, k + 1),
        },
        label,
      ),
    ),
  );
}

/**
 * The offer for the set just logged, until the next set is logged or this one is being edited: under the set list of its exercise, or, when the player
 * has moved on (the last set of an exercise, a superset partner), at the top of the card in view, with the set's name. `ex` is null for the Overview.
 */
function effortRow(ex: PlannedExercise | null): Node | null {
  const offer = state.effortOffer;
  const own = offer ? state.plan!.exercises.find((x) => x.uid === offer.uid) : undefined;
  const set = own?.sets.find((x) => x.id === offer!.setId);
  if (!offer || !own || !set || !set.done || set.warmup || state.plan!.finished || state.finished) return null;
  const moved = own !== ex;
  if (moved && !ex && state.pos !== 0) return null;
  const editing = state.edit?.uid === own.uid && state.edit.setId === set.id;
  // The record cue is plain text (announced once, with the log); it stays with the set until the next one is logged.
  return h(
    'div',
    { className: `afterset${moved ? ' moved' : ''}` },
    moved && h('p', { className: 'small' }, `${own.name} · ${setName(own, set)}`),
    offer.cue && h('p', { className: 'cue', 'data-cue': '' }, `New best: ${offer.cue}`, h('span', { className: 'muted' }, likeText(set.weightKg))),
    !editing && effortGroup(own, set),
  );
}

function openEditor(i: number, ex: PlannedExercise, set: PlannedSet) {
  if (state.edit?.setId === set.id && state.edit.uid === ex.uid) state.edit = null;
  else {
    const base = state.drafts[i]!;
    state.edit = {
      stepIndex: i,
      uid: ex.uid,
      setId: set.id,
      draft: {
        ...base,
        reps: set.reps || set.targetReps,
        weight: set.weightKg ?? base.weight,
        seconds: set.seconds ?? set.targetSec ?? base.seconds,
      },
    };
  }
  state.editing = null;
  render();
}

function editorRow(i: number, ex: PlannedExercise, set: PlannedSet): Node {
  const draft = state.edit!.draft;
  return h(
    'li',
    {
      className: 'editor',
      role: 'group',
      'aria-label': `Edit ${setName(ex, set)}`,
    },
    setSteppers(ex, draft, 'edit'),
    !set.warmup && effortGroup(ex, set),
    h(
      'div',
      { className: 'actions' },
      h(
        'button',
        {
          type: 'button',
          className: 'primary',
          'data-key': 'edit-save',
          onclick: saveEdit,
        },
        'Save changes',
      ),
      h(
        'button',
        {
          type: 'button',
          'data-key': 'edit-cancel',
          onclick: () => ((state.edit = null), (state.editing = null), render()),
        },
        'Cancel',
      ),
    ),
    h(
      'button',
      {
        type: 'button',
        className: 'link',
        'data-key': 'edit-reopen',
        onclick: () => reopenSet(i, set),
      },
      'Mark as not done',
    ),
  );
}

function setRow(i: number, ex: PlannedExercise, set: PlannedSet, readOnly: boolean): Node[] {
  const name = cap(setName(ex, set));
  if (set.skipped && !set.done) {
    return [
      h(
        'li',
        { className: 'srow skipped', 'data-set-id': set.id },
        h('span', { className: 'mark', 'aria-hidden': 'true' }, '–'),
        h('span', { className: 'sname' }, `${name} · skipped`, setUnsaved(ex, set) && h('span', { className: 'unsaved' }, ' · not saved')),
        !readOnly &&
          h(
            'button',
            {
              type: 'button',
              className: 'link',
              'data-key': `undo-${set.id}`,
              onclick: () => reopenSet(i, set),
            },
            'Undo skip',
          ),
      ),
    ];
  }
  if (set.done) {
    const values = setValues(ex, set);
    const editing = state.edit?.setId === set.id && state.edit.uid === ex.uid;
    const unsaved = setUnsaved(ex, set);
    // A set that did not reach the server says so in words, next to its ✓: it must not look like a saved row.
    const body = [h('span', { className: 'mark tick', 'aria-hidden': 'true' }, '✓'), h('span', { className: 'sname' }, name, unsaved && h('span', { className: 'unsaved' }, ' · not saved')), h('span', { className: 'svalues' }, values)];
    if (readOnly) return [h('li', { className: 'srow logged', 'data-set-id': set.id }, ...body)];
    return [
      h(
        'li',
        { className: 'srow logged', 'data-set-id': set.id },
        h(
          'button',
          {
            type: 'button',
            className: 'rowbtn',
            'aria-expanded': String(editing),
            'aria-label': `${name}, ${values}, done${unsaved ? ', not saved' : ''}. Tap to edit.`,
            'data-key': `row-${set.id}`,
            onclick: () => openEditor(i, ex, set),
          },
          ...body,
        ),
      ),
      ...(editing ? [editorRow(i, ex, set)] : []),
    ];
  }
  const target = targetValues(ex, set);
  return [h('li', { className: 'srow open muted', 'data-set-id': set.id }, h('span', { className: 'mark', 'aria-hidden': 'true' }, ...bits('○')), h('span', { className: 'sname' }, name), h('span', { className: 'svalues' }, target))];
}

/**
 * The timer line of a timed set's zone: one slot of fixed height for every phase (the Start button, "Get ready 3", the time left,
 * "Time"), so the zone never changes height. The buttons of a running timer are in the dock (timerDock).
 */
function holdSlot(i: number, d: Draft): Node {
  const mine = state.timerStep === i;
  const holding = mine && state.holdUntil > Date.now();
  const ready = mine && state.readyUntil > Date.now();
  return h(
    'div',
    { className: 'holdslot' },
    ready && h('p', { className: 'time', role: 'timer', 'data-clock': 'ready' }, `Get ready ${Math.max(1, Math.ceil((state.readyUntil - Date.now()) / 1000))}`),
    holding && h('p', { className: 'time', role: 'timer', 'data-clock': 'hold' }, mmss(state.holdUntil - Date.now())),
    !ready && !holding && state.timerDone === i && h('p', { className: 'time' }, 'Time'),
    !ready &&
      !holding &&
      state.timerDone !== i &&
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            if (locked()) return;
            lock();
            state.timerStep = i;
            state.timerDone = -1;
            state.readyUntil = Date.now() + 5000;
            render();
          },
        },
        `Start a ${d.seconds} s timer (5 s to get ready)`,
      ),
  );
}

/** The dock while a timer runs: Cancel (logs nothing) beside Start now (get-ready) or Stop · log m:ss (the seconds held so far, live). */
function timerDock(i: number): Node {
  const holding = state.holdUntil > Date.now();
  return dock(
    'split',
    h(
      'button',
      {
        type: 'button',
        'data-key': 'timer-cancel',
        onclick: () => {
          if (locked()) return;
          lock();
          state.readyUntil = 0;
          state.holdUntil = 0;
          render();
        },
      },
      'Cancel',
    ),
    holding
      ? h(
          'button',
          {
            type: 'button',
            className: 'primary log',
            'data-key': 'timer-go',
            onclick: () => {
              if (locked()) return;
              const held = heldSeconds();
              state.holdUntil = 0;
              if (held < 1) {
                lock();
                render();
                return;
              }
              state.drafts[i]!.seconds = held; // stopped early: log the time actually held
              logSet(i);
            },
          },
          'Stop · log ',
          h('span', { 'data-clock': 'held' }, mmss(heldSeconds() * 1000)),
        )
      : h(
          'button',
          {
            type: 'button',
            className: 'primary log',
            'data-key': 'timer-go',
            onclick: () => {
              if (locked()) return;
              lock();
              state.readyUntil = 0;
              startHold(i);
              render();
            },
          },
          'Start now',
        ),
  );
}

/** The current-set zone: fixed height, in place of the first open row. */
function setZone(i: number, ex: PlannedExercise, set: PlannedSet, d: Draft): Node {
  const warm = ex.sets.filter((x) => x.warmup);
  const working = ex.sets.filter((x) => !x.warmup);
  const which = set.warmup ? `Warm-up ${warm.indexOf(set) + 1} of ${warm.length}` : `Set ${working.indexOf(set) + 1} of ${working.length}`;
  const target = ex.timed ? `target ${set.targetSec ?? 0} s` : `target ${set.targetReps} ${set.targetReps === 1 ? 'rep' : 'reps'}`;
  const plates = d.noWeight ? null : plateText(ex, d.weight);
  const lastForSet = lastTimeForSet(ex, set);
  return h(
    'div',
    { className: set.warmup ? 'zone warmup' : 'zone', 'data-zone': '' },
    // The cue for a partner reached with no rest: the zone's first line (its place is kept in a superset, so nothing moves when it goes).
    ex.supersetId && h('p', { className: 'straight', ...(state.straight?.step === i ? { 'data-straight': '' } : {}) }, state.straight?.step === i ? 'Straight on · no rest' : ''),
    h('p', { className: 'setline' }, `${which} · ${target}`),
    setSteppers(ex, d, 'zone'),
    plates && h('p', { className: 'muted small plates' }, plates),
    lastForSet && h('p', { className: 'muted small' }, `Last time: ${lastForSet}`),
    !set.warmup && ex.note && h('p', { className: 'muted small' }, ex.note),
    ex.timed && holdSlot(i, d),
  );
}

/** Log set, with the values being logged: the primary button of the dock. Without a weight to log it asks for one first. */
function logButton(i: number, ex: PlannedExercise, d: Draft): Node {
  if (d.noWeight) return h('button', { type: 'button', className: 'primary log', 'data-key': 'ask-weight', onclick: () => typeValue('zone', 'weight') }, 'Enter the weight');
  return h(
    'button',
    {
      type: 'button',
      className: 'primary log',
      'aria-label': 'Log set',
      'data-key': 'log',
      onclick: () => logSet(i),
    },
    `Log set · ${setValues(ex, { reps: d.reps, seconds: d.seconds, weightKg: d.weight })}`,
  );
}

/** The dock of a card with a set open: Skip set beside Log set, always at the same place at the bottom of the card. */
function setDock(i: number, ex: PlannedExercise, d: Draft): Node {
  return dock(
    'split',
    h(
      'button',
      {
        type: 'button',
        'data-key': 'skip',
        onclick: () => logSet(i, true),
      },
      'Skip set',
    ),
    logButton(i, ex, d),
  );
}

/** The previous set's weight (the last one logged), for what changes on the bar. */
const lastWeight = (ex: PlannedExercise) => [...ex.sets].reverse().find((x) => x.done && x.weightKg !== undefined)?.weightKg;

/**
 * The rest in the zone, the only clock of the rest: label, the time (or "Rest over" for 3 s once it ran out), the next set with its
 * plates and what changes; Change shows its steppers without stopping the timer.
 */
function restZone(ex: PlannedExercise, set: PlannedSet, d: Draft, over: boolean): Node {
  const rest = state.rest;
  const plates = nextPlatesText(ex, d.weight, lastWeight(ex), state.plan?.gym);
  return h(
    'div',
    { className: 'zone rest', 'data-zone': '' },
    !over && h('p', { className: 'muted' }, 'Rest'), // "Rest over" says it all, so the small label goes
    over || !rest ? h('p', { className: 'time over' }, 'Rest over') : h('p', { className: 'time', role: 'timer', 'data-clock': 'rest' }, mmss(rest.untilMs - Date.now())),
    h(
      'div',
      { className: 'next' },
      h('p', {}, h('strong', {}, 'Next:'), ` ${setName(ex, set)} · ${d.noWeight ? targetValues(ex, set) : setValues(ex, { reps: d.reps, seconds: d.seconds, weightKg: d.weight })}`),
      h(
        'button',
        {
          type: 'button',
          className: 'link',
          'aria-expanded': String(state.restChange),
          'data-key': 'rest-change',
          onclick: () => ((state.restChange = !state.restChange), render()),
        },
        state.restChange ? 'Done' : 'Change',
      ),
    ),
    plates && h('p', { className: 'muted small plates' }, plates),
    state.restChange && setSteppers(ex, d, 'zone'),
  );
}

/** The dock while the card's rest runs: the progress line, then −15 s, +15 s and Skip rest (the time is the zone's). With Change open it is Skip rest and Log set, so Log set is where it always is. */
function restDock(i: number, ex: PlannedExercise, d: Draft): Node {
  return h(
    'div',
    { className: 'dock resting', role: 'group', 'aria-label': 'Rest controls' },
    h('div', { className: 'bar', 'aria-hidden': 'true' }, h('span', { 'data-restbar': '' })),
    state.restChange
      ? h('div', { className: 'restbtns change' }, h('button', { type: 'button', 'data-key': 'rest-skip', onclick: skipRest }, 'Skip rest'), logButton(i, ex, d))
      : h(
      'div',
      { className: 'restbtns' },
      h(
        'button',
        {
          type: 'button',
          'data-key': 'rest-less',
          onclick: () => adjustRest(-15_000),
        },
        '−15 s',
      ),
      h(
        'button',
        {
          type: 'button',
          'data-key': 'rest-more',
          onclick: () => adjustRest(15_000),
        },
        '+15 s',
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'primary',
          'data-key': 'rest-skip',
          onclick: skipRest,
        },
        'Skip rest',
      ),
    ),
  );
}

/** The dock for the 3 s after a rest ran out: "Start set 2" goes to the set at once (the set zone comes by itself after 3 s). */
function restOverDock(set: PlannedSet, ex: PlannedExercise): Node {
  const n = ex.sets.filter((x) => !!x.warmup === !!set.warmup).indexOf(set) + 1;
  return dock(
    '',
    h(
      'button',
      {
        type: 'button',
        className: 'primary log',
        'data-key': 'rest-start',
        onclick: () => {
          if (locked()) return;
          lock();
          state.restOver = null;
          syncRest();
          render();
          ui?.cards[state.pos]?.querySelector<HTMLElement>('[data-key="log"]')?.focus({ preventScroll: true });
        },
      },
      `Start ${set.warmup ? 'warm-up' : 'set'} ${n}`,
    ),
  );
}

/** Nothing left to do on this exercise: where it stands (the way on is in the dock). */
function doneZone(ex: PlannedExercise): Node {
  const working = ex.sets.filter((x) => !x.warmup);
  return h('div', { className: 'zone auto', 'data-zone': '' }, h('p', { className: 'setline' }, `${ex.name} done · ${working.filter(closed).length} of ${working.length} sets`));
}

/** The dock of a finished exercise: the way to the next step. */
function doneDock(i: number): Node {
  const steps = stepsOf(state.plan!);
  const target = nextTarget(steps, i);
  const label = target.kind === 'step' ? `Go to ${stepName(steps[target.index]!)}` : 'See your results';
  const pos = target.kind === 'step' ? target.index + 1 : 0;
  // An earlier step with sets still open: a way back above the forward button.
  const back = backTarget(steps, i);
  return dock(
    back ? 'stack' : '',
    back &&
      h(
        'button',
        {
          type: 'button',
          'data-key': 'go-back',
          onclick: () => {
            if (locked()) return;
            lock();
            goTo(back.index + 1, { focus: true });
          },
        },
        `Back to ${back.name} · ${back.left}`,
      ),
    h(
      'button',
      {
        type: 'button',
        className: 'primary',
        'data-key': 'go-next',
        onclick: () => {
          if (locked()) return;
          lock();
          goTo(pos, { focus: true });
        },
      },
      label,
    ),
  );
}

/** Finished warm-ups in one row ("Warm-ups ✓✓✓✓ 4 done"); a tap shows or hides the individual rows. */
function warmupsRow(ex: PlannedExercise, warmups: PlannedSet[]): Node {
  const open = state.warmupsOpen.has(ex.uid);
  const done = warmups.filter((x) => x.done).length;
  const skipped = warmups.length - done;
  const text = [`${done} done`, skipped ? `${skipped} skipped` : ''].filter(Boolean).join(', ');
  return h(
    'li',
    { className: 'srow logged', 'data-key': 'warmups' },
    h(
      'button',
      {
        type: 'button',
        className: 'rowbtn',
        'aria-expanded': String(open),
        'data-key': 'warmups-toggle',
        onclick: () => {
          if (open) state.warmupsOpen.delete(ex.uid);
          else state.warmupsOpen.add(ex.uid);
          render();
        },
      },
      h('span', { className: 'sname wsum' }, 'Warm-ups ', h('span', { className: 'wdots', 'aria-hidden': 'true' }, ...bits(warmups.map((x) => (x.done ? '✓' : '–')).join(''))), ` ${text}`),
      h('span', { className: 'mark', 'aria-hidden': 'true' }, open ? '▴' : '▾'),
    ),
  );
}

function exerciseBody(i: number, ex: PlannedExercise): Child[] {
  const plan = state.plan!;
  const d = state.drafts[i]!;
  const readOnly = !!plan.finished;
  /** The panels (note editor, swap list, guide) belong to the card in view; the other cards are drawn without them. */
  const current = i === state.pos - 1;
  const first = nextSet(ex);
  const started = ex.sets.some(closed);
  const canSwap = !started && !readOnly;
  // The steps hint is shown once per session, on the first card the person opens; on the others the weight value carries it.
  if (current && !state.hintUid && !started && !readOnly && !ex.bodyweight && !ex.timed && d.weightStep !== WEIGHT_STEP) state.hintUid = ex.uid;
  const showHint = state.hintUid === ex.uid && !started && !readOnly;
  const swappedFrom = state.swappedFrom.get(ex.uid);
  /** The set just logged belongs to another exercise: its "How hard?" goes on top, where a long list of sets does not hide it. */
  const moved = !!state.effortOffer && state.effortOffer.uid !== ex.uid;
  const resting = !!first && !readOnly && restRunning() && state.rest!.stepIndex === i;
  const over = !!first && !readOnly && !resting && state.restOver?.stepIndex === i && state.restOver.until > Date.now();
  const zone = readOnly ? null : first ? (resting || over ? restZone(ex, first, d, over) : setZone(i, ex, first, d)) : doneZone(ex);
  const bottom = readOnly ? null : first ? (resting ? restDock(i, ex, d) : over ? restOverDock(first, ex) : timerRunning(i) ? timerDock(i) : setDock(i, ex, d)) : doneDock(i);
  const warmups = ex.sets.filter((x) => x.warmup);
  const folded = warmups.length > 0 && warmups.every(closed);
  const warmupsShown = !folded || state.warmupsOpen.has(ex.uid);
  const shown = [...(warmupsShown ? warmups : []), ...ex.sets.filter((x) => !x.warmup)];
  const rows = [...(folded ? [warmupsRow(ex, warmups)] : []), ...shown.flatMap((set) => (set === first && zone ? [h('li', { className: 'zonerow' }, zone)] : setRow(i, ex, set, readOnly)))];
  // Note, Swap and How to do it: icon buttons on the title row. Each opens its panel below the sets, and says so with aria-expanded.
  const tool = (glyph: IconName, label: string, key: string, expanded: boolean, onclick: () => void) =>
    h('button', { type: 'button', className: 'tool', 'aria-expanded': String(expanded), 'aria-label': label, title: label, 'data-key': key, onclick }, icon(glyph));
  const tools =
    !readOnly &&
    h(
      'div',
      { className: 'tools' },
      tool('pencil', ex.notes ? 'Edit note' : 'Note', 'note', state.noteEditing === ex.uid, () => {
        state.noteEditing = state.noteEditing === ex.uid ? '' : ex.uid;
        state.noteSaved = '';
        render();
        // Still inside the tap, so iOS opens the keyboard.
        root.querySelector<HTMLTextAreaElement>('.notes textarea')?.focus({ preventScroll: true });
        reveal('.notes');
      }),
      canSwap &&
        tool('swap', 'Swap', 'swap', current && state.swapOpen, () => {
          state.swapOpen = !state.swapOpen;
          if (state.swapOpen && !state.swaps.has(ex.uid)) void loadSwaps(ex);
          render();
          if (state.swapOpen) reveal('.swapbox');
        }),
      tool('book-open', 'How to do it', 'guide', current && state.guideOpen, () => toggleGuide(ex)),
    );
  return [
    h(
      'div',
      { className: 'body exercise' },
      h('div', { className: 'titlerow' }, h('h1', { tabIndex: -1 }, ex.name), tools),
      ex.supersetId && h('p', { className: 'small ss' }, supersetLabel(ex)),
      h('p', { className: 'muted small' }, [equipmentName(ex.equipment), ex.lastTime ? formatLastTime(ex.lastTime) : ''].filter(Boolean).join(' · ')),
      current && moved && effortRow(ex),
      h('ol', { className: 'sets', 'aria-label': 'Sets' }, ...rows, !first && zone && h('li', { className: 'zonerow' }, zone)),
      !readOnly && !moved && effortRow(ex),
      !readOnly && exerciseMenu(ex),
      showHint && h('p', { className: 'muted small' }, stepsHint(d)),
      ex.injury && h('p', { className: 'small injury' }, `Flagged for what you told Fitwell about an injury: ${ex.injury}. ${hasChat() ? 'Swap it or ask your agent for options' : 'Swap it for another exercise'}; Fitwell cannot say whether it is right for you.`),
      ex.lastNotes && !ex.notes && h('p', { className: 'muted small' }, `Last note: ${ex.lastNotes}`),
      (ex.notes || state.noteSaved === ex.uid) && h('p', { className: 'small' }, ex.notes ? `Note: ${ex.notes}` : 'Note removed', state.noteSaved === ex.uid && h('span', { className: 'muted' }, ' · saved')),
      swappedFrom &&
        !started &&
        h(
          'p',
          { className: 'small' },
          `Swapped from ${swappedFrom.name} · `,
          h(
            'button',
            {
              type: 'button',
              className: 'link',
              onclick: () => void swap(ex, swappedFrom),
            },
            'Undo',
          ),
        ),
      current && !readOnly && notesPanel(ex),
      current && canSwap && swapPanel(ex),
      current && guidePanel(ex),
    ),
    bottom,
  ];
}

/** One step's card: every card is drawn in full, so a swipe never shows an empty card on its way in. */
function stepCardBody(i: number): Child[] {
  const all = items();
  const it = all[i]!;
  if (it.kind === 'ex') return exerciseBody(i, it.ex);
  return cardioBody(i, it.c);
}

function cardioBody(i: number, c: PlannedCardio): Child[] {
  const d = state.drafts[i]!;
  const readOnly = !!state.plan!.finished;
  const isClosed = cardioClosed(c);
  const editing = state.cardioEdit?.id === c.id;
  const heading = [h('h1', { tabIndex: -1 }, c.name), h('p', { className: 'muted small' }, c.when === 'before' ? 'Warm-up' : 'Finisher')];
  const planned = h('p', {}, `Planned ${c.plannedMin} min${c.plannedKm ? ` · ${kg(c.plannedKm)} km` : ''}`);
  if (readOnly || (isClosed && !editing && c.done)) {
    return [
      h(
        'div',
        { className: 'body' },
        ...heading,
        c.done ? h('p', { className: 'cardio-done' }, `✓ Logged ${cardioText(c)}${c.kcal ? ` · ~${c.kcal} kcal` : ''}`, failed.has(`cardio:${c.id}`) && h('span', { className: 'unsaved' }, ' · not saved')) : h('p', { className: 'muted' }, 'Skipped'),
        c.done &&
          !readOnly &&
          h(
            'button',
            {
              type: 'button',
              className: 'link',
              'data-key': 'cardio-edit',
              onclick: () => {
                if (locked()) return;
                lock();
                state.drafts[i] = draftFor({ kind: 'cardio', c }, state.plan!.gym);
                state.cardioEdit = { id: c.id, kmFloor: c.distanceKm ?? 0 };
                render();
              },
            },
            'Edit',
          ),
      ),
    ];
  }
  const asking = state.cardioAsk === c.id;
  // The dock: Skip beside Log cardio; Cancel beside Save while a logged block is edited; a skipped block offers Log cardio alone.
  const logCardioButton = h('button', { type: 'button', className: 'primary log', 'data-key': 'log', onclick: () => logCardio(i) }, editing ? 'Save' : 'Log cardio');
  const bottom = asking
    ? h(
        'div',
        { className: 'dock stack', role: 'group', 'aria-label': 'Skip cardio?' },
        h('p', { className: 'center-text' }, 'Skip cardio?'),
        h(
          'div',
          { className: 'actions' },
          h(
            'button',
            {
              type: 'button',
              'data-key': 'skip-keep',
              onclick: () => {
                state.cardioAsk = '';
                render();
              },
            },
            'Keep',
          ),
          h('button', { type: 'button', 'data-key': 'skip-yes', onclick: () => logCardio(i, true) }, 'Skip'),
        ),
      )
    : editing
      ? dock(
          'split',
          h(
            'button',
            {
              type: 'button',
              'data-key': 'cancel-edit',
              onclick: () => {
                state.cardioEdit = null;
                render();
              },
            },
            'Cancel',
          ),
          logCardioButton,
        )
      : isClosed
        ? dock('', logCardioButton)
        : dock(
            'split',
            h(
              'button',
              {
                type: 'button',
                'data-key': 'skip',
                onclick: () => {
                  state.cardioAsk = c.id;
                  render();
                },
              },
              'Skip this',
            ),
            logCardioButton,
          );
  return [
    h(
      'div',
      { className: 'body' },
      ...heading,
      isClosed && !editing && h('p', { className: 'muted' }, 'Skipped'),
      planned,
      c.last && h('p', { className: 'muted small' }, `Last time: ${c.last}`),
      !!c.estKcal && h('p', { className: 'muted small' }, `~${c.estKcal} kcal`),
      h('div', { className: 'zone auto' }, h('div', { className: 'steppers' }, stepper('minutes', d, 'zone'), stepper('km', d, 'zone'))),
    ),
    bottom,
  ];
}

/** The tallest step card so far, up to this: a longer one is as tall as it needs to be. */
const STEP_HEIGHT_MAX = 660;
/** Room for "New best" and "How hard?", which come under the sets once one is logged: kept free from the start, so they push nothing down. */
const AFTERSET_ROOM = 80;
let stepHeight = 0;
/**
 * Inline a card is as tall as its content, so Log set would move with every set, note and rest. The step cards share the height of the tallest one, and
 * keep it, so the dock stays in one place through the workout. An open panel (a note, a guide, a menu) is left out: it closes again.
 */
function keepStepHeight() {
  const panel = !!(state.noteEditing || state.swapOpen || state.guideOpen || state.menu || state.edit || state.restChange || state.cardioAsk);
  for (const [pos, card] of ui!.cards.entries()) {
    const slide = card.parentElement!;
    slide.classList.toggle('stepslide', pos > 0);
    if (pos === 0 || (panel && pos === state.pos)) continue;
    const body = card.querySelector<HTMLElement>(':scope > .body');
    const last = body?.lastElementChild as HTMLElement | null | undefined;
    const first = body?.firstElementChild as HTMLElement | null | undefined;
    if (!body || !first || !last) continue;
    const free = body.clientHeight - (last.offsetTop + last.offsetHeight - first.offsetTop);
    const room = items()[pos - 1]?.kind === 'ex' && !card.querySelector('.afterset') ? AFTERSET_ROOM : 0;
    stepHeight = Math.max(stepHeight, Math.min(STEP_HEIGHT_MAX, slide.offsetHeight - Math.max(0, free) + room));
  }
  ui!.track.style.setProperty('--step-h', `${stepHeight}px`);
}

function render() {
  const plan = state.plan;
  if (!plan || !ui) return;
  // Typing a note or a value: a redraw would drop the cursor, so wait until the field is left.
  const typing = document.activeElement?.tagName;
  if (typing === 'TEXTAREA' || (typing === 'INPUT' && (state.editing || document.activeElement!.classList.contains('addq')))) return;
  const focusKey = document.activeElement?.getAttribute('data-key');
  ui.pager.setCards(ui.cards.map((_, pos) => ({ key: String(pos), name: cardName(pos) })));
  updateHeader();
  ui.cards.forEach((card, pos) => {
    const body = pos === 0 ? overviewBody() : stepCardBody(pos - 1);
    const top = card.scrollTop;
    card.replaceChildren(...clean(body));
    card.scrollTop = top;
  });
  const title = ui.header.querySelector<HTMLElement>('.titlebar strong');
  const planName = ui.cards[0]?.querySelector<HTMLElement>('.planname');
  if (title && planName) planName.hidden = title.scrollWidth <= title.clientWidth;
  keepStepHeight();
  // Labels, inert, the scroll marks, the padding above the dock and the track height.
  ui.pager.refreshCards();
  const shown = ui.cards[state.pos];
  if (shown) {
    shown.style.scrollPaddingTop = `${shown.querySelector<HTMLElement>('.exercise > .titlerow')?.offsetHeight ?? 0}px`;
  }
  // The cards were redrawn: put the focus back on the same control, so a keyboard or switch user keeps their place.
  if (focusKey) {
    const sel = `[data-key="${focusKey}"]`;
    (ui.cards[state.pos]?.querySelector<HTMLElement>(sel) ?? ui.header.querySelector<HTMLElement>(sel))?.focus({ preventScroll: true });
  }
  updateClocks();
}

// ---------- host wiring (handlers before connect, so one-shot notifications are not missed) ----------
function applyHost(ctx: McpUiHostContext | undefined) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}

function showError(text: string) {
  const message = tripped(text);
  if (ui) ui.track.replaceWith(message);
  else root.replaceChildren(message);
  ui = null;
}

/**
 * Claude calls finish_workout to show a finished workout's report again ("show me my last workout"): the result is the summary, which
 * names the workout (workoutId) but is not a plan. Fetch the stored workout; a finished one opens on its summary.
 */
async function openReport(workoutId: string) {
  if (state.plan?.workoutId === workoutId) return;
  try {
    const res = await app.callServerTool({ name: 'get_workout', arguments: { workoutId } });
    const plan = (res.structuredContent as { workout?: WorkoutPlan } | undefined)?.workout;
    if (!res.isError && plan) return load(plan);
  } catch {
    /* offline: the message below */
  }
  showError('The workout report could not be loaded. Your agent will explain why.');
}

app.ontoolresult = (result) => {
  const content = result.structuredContent as { workout?: WorkoutPlan; workoutId?: string } | undefined;
  if (content?.workout) void open(content.workout);
  else if (result.isError) showError('The workout could not be started. Your agent will explain why.');
  else if (typeof content?.workoutId === 'string') void openReport(content.workoutId);
  else showError('This workout could not be shown. Your agent will explain why.');
};
app.onhostcontextchanged = (ctx) => {
  applyHost(ctx);
  motion?.setTheme();
  render();
};

/** The running clocks and the rest bar: only text and a width change, so buttons are never replaced under a finger. */
function updateClocks() {
  if (!state.plan) return;
  const now = Date.now();
  for (const el of document.querySelectorAll<HTMLElement>('[data-clock]')) {
    switch (el.dataset.clock) {
      case 'ready':
        el.textContent = `Get ready ${Math.max(1, Math.ceil((state.readyUntil - now) / 1000))}`;
        break;
      case 'hold':
        el.textContent = mmss(state.holdUntil - now);
        break;
      case 'held':
        el.textContent = mmss(heldSeconds() * 1000);
        break;
      case 'elapsed':
        el.textContent = mmss(now - state.plan.startedAt);
        break;
      case 'rest':
        el.textContent = mmss(state.rest ? state.rest.untilMs - now : 0);
        break;
    }
  }
  const rest = state.rest;
  if (rest) for (const bar of document.querySelectorAll<HTMLElement>('[data-restbar]')) bar.style.width = `${clamp(((rest.untilMs - now) / rest.totalMs) * 100, 0, 100)}%`;
}

// Once a second: update the clocks, and notice a rest or a hold that ran out. Times are absolute, so a throttled tab catches up.
function tick() {
  if (!state.plan) return;
  const now = Date.now();
  // Also after finishing: a set logged without a network is still waiting.
  if (failed.size > 0 && now - lastFlushAt > 15_000) void flush();
  if (state.finished) return;
  if (state.straight && state.straight.until <= now) {
    state.straight = null;
    render();
  }
  if (state.rest && state.rest.untilMs <= now) return endRest();
  if (state.restOver && state.restOver.until <= now) {
    state.restOver = null;
    render();
    return;
  }
  if (state.readyUntil && state.readyUntil <= now) {
    state.readyUntil = 0;
    startHold(state.timerStep);
    announce('Go.');
    beep(1);
    render();
    return;
  }
  if (state.holdUntil && state.holdUntil <= now) {
    state.holdUntil = 0;
    state.timerDone = state.timerStep;
    announce('Time.');
    beep(3);
    try {
      navigator.vibrate?.([200, 100, 200]);
    } catch {
      /* not allowed in this frame */
    }
    render();
    return;
  }
  updateClocks();
}
setInterval(tick, 1000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) tick();
});

await app.connect();
applyHost(app.getHostContext());
fullscreen.sync();
render();
