// What the app around a view allows: each feature we might build on is tried here, on the person's own device, and the results can be sent to the chat.
// Nothing recorded or located is kept or sent: camera and microphone are stopped at once, and only "works" or the refusal is noted.
import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables, type McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import { h } from '../shared/dom';

const app = new App({ name: 'fitwell-hostcheck', version: '1' }, { availableDisplayModes: ['inline', 'fullscreen', 'pip'] });
const results = new Map<string, string>();
let clockAt = Date.now();

const message = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e)).slice(0, 160);
const within = <T>(p: Promise<T>, ms = 15_000) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('no answer')), ms))]);

function applyTheme(ctx: McpUiHostContext | undefined) {
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx?.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}

async function stream(c: MediaStreamConstraints) {
  const s = await within(navigator.mediaDevices.getUserMedia(c));
  s.getTracks().forEach((t) => t.stop());
  return 'works';
}

async function display(mode: 'pip' | 'fullscreen') {
  const res = await within(app.requestDisplayMode({ mode }));
  return res.mode === mode ? 'works' : `refused (stayed ${res.mode})`;
}

function speech() {
  const w = window as unknown as Record<string, new () => { lang: string; start(): void; abort(): void; onresult: (e: { results: { transcript: string }[][] }) => void; onerror: (e: { error: string }) => void; onend: () => void }>;
  const Recognition = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Recognition) return Promise.resolve('not available');
  return within(
    new Promise<string>((done) => {
      const r = new Recognition();
      r.lang = 'en-US';
      r.onresult = (e) => done(`works (heard "${e.results[0]![0]!.transcript}")`);
      r.onerror = (e) => done(`refused: ${e.error}`);
      r.onend = () => done('started, heard nothing');
      r.start();
    }),
  );
}

const PROBES: [string, string, () => Promise<string> | string][] = [
  ['pip', 'Picture-in-picture', () => display('pip')],
  ['fullscreen', 'Full screen', () => display('fullscreen')],
  [
    'sampling',
    'Ask the model from a view',
    async () => {
      const res = await within(app.createSamplingMessage({ messages: [{ role: 'user', content: { type: 'text', text: 'Reply with the single word: yes' } }], maxTokens: 10 }), 30_000);
      return `works (${JSON.stringify(res.content).slice(0, 60)})`;
    },
  ],
  [
    'context',
    'Tell the chat what is on screen',
    async () => {
      await within(app.updateModelContext({ content: [{ type: 'text', text: 'The Fitwell app check code word is "kettlebell".' }] }));
      return 'sent: ask "what is the code word?" to see if Claude got it';
    },
  ],
  ['microphone', 'Microphone', () => stream({ audio: true })],
  ['speech', 'Speech to text (say something)', speech],
  ['camera', 'Camera', () => stream({ video: true })],
  ['location', 'Location', () => within(new Promise<string>((done) => navigator.geolocation.getCurrentPosition(() => done('works'), (e) => done(`refused: ${e.message}`), { timeout: 10_000 })))],
  [
    'sound',
    'Sound',
    async () => {
      const ac = new AudioContext();
      await within(ac.resume(), 3000);
      const o = ac.createOscillator();
      o.connect(ac.destination);
      o.start();
      o.stop(ac.currentTime + 0.3);
      return `played (${ac.state}): did you hear a beep?`;
    },
  ],
  ['vibrate', 'Vibration', () => (navigator.vibrate ? (navigator.vibrate(300) ? 'accepted: did it buzz?' : 'refused') : 'not available')],
  [
    'wakelock',
    'Keep the screen awake',
    async () => {
      if (!navigator.wakeLock) return 'not available';
      await (await within(navigator.wakeLock.request('screen'))).release();
      return 'works';
    },
  ],
  ['clipboard', 'Copy to clipboard', async () => (await within(navigator.clipboard.writeText('Fitwell app check')), 'works')],
];

function host(): string[] {
  const ctx = app.getHostContext();
  const v = app.getHostVersion();
  return [
    `app: ${v?.name ?? '?'} ${v?.version ?? ''}`.trim(),
    `platform: ${ctx?.platform ?? '?'}`,
    `display modes: ${ctx?.availableDisplayModes?.join(', ') ?? 'not said'}`,
    `capabilities: ${Object.keys(app.getHostCapabilities() ?? {}).join(', ') || 'none'}`,
  ];
}

const report = () => ['Fitwell app check', ...host(), ...PROBES.map(([id, label]) => `${label}: ${results.get(id) ?? 'not tried'}`), `Drag with a finger: ${results.get('drag') ?? 'not tried'}`].join('\n');

async function run(id: string, probe: () => Promise<string> | string) {
  results.set(id, 'trying…');
  render();
  try {
    results.set(id, await probe());
  } catch (e) {
    results.set(id, `failed: ${message(e)}`);
  }
  render();
}

// Made once: a redraw in the middle of a drag would end it.
const pad = h('div', { className: 'pad' }, 'Drag your finger down across this box');
pad.addEventListener('pointerdown', (e) => {
  const from = e.clientY;
  let far = 0;
  const move = (m: PointerEvent) => (far = Math.max(far, Math.abs(m.clientY - from)));
  const end = (u: PointerEvent) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    results.set('drag', u.type === 'pointercancel' ? `the app took the swipe after ${Math.round(far)} px` : far > 40 ? 'works' : 'too short, drag further');
    render();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
});

function render() {
  const clock = h('p', { className: 'muted small' }, `Open for ${Math.round((Date.now() - clockAt) / 1000)} s. In picture-in-picture, check that this keeps counting.`);
  clock.id = 'clock';
  document.getElementById('app')!.replaceChildren(
    h('header', {}, h('h1', {}, 'App check')),
    h('section', { className: 'card' }, ...host().map((line) => h('p', { className: 'small' }, line)), clock),
    ...PROBES.map(([id, label, probe]) =>
      h('section', { className: 'card probe' }, h('strong', {}, label), h('button', { type: 'button', className: 'quiet action', 'aria-label': `Try ${label}`, onclick: () => void run(id, probe) }, 'Try'), results.has(id) ? h('p', { className: 'result small' }, results.get(id)!) : null),
    ),
    h('section', { className: 'card' }, pad, results.has('drag') ? h('p', { className: 'small' }, `Drag with a finger: ${results.get('drag')}`) : null),
    h('button', { type: 'button', className: 'quiet action', onclick: () => void app.sendMessage({ role: 'user', content: [{ type: 'text', text: report() }] }) }, 'Send results to chat'),
  );
}

app.onhostcontextchanged = (ctx) => {
  applyTheme(ctx);
  render();
};
void app.connect().then(() => {
  applyTheme(app.getHostContext());
  clockAt = Date.now();
  render();
  setInterval(() => {
    const el = document.getElementById('clock');
    if (el) el.textContent = `Open for ${Math.round((Date.now() - clockAt) / 1000)} s. In picture-in-picture, check that this keeps counting.`;
  }, 1000);
});
