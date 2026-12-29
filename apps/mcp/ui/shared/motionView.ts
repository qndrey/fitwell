// The animated paper figure for the exercise guide and the workout player: a 3D body drawn flat, like cut paper, so it can still be turned. One player per view (phones limit how many
// WebGL contexts a page may hold); `show` swaps the exercise. Drag to turn the figure around. Returns null when WebGL is not
// available, so callers simply leave the figure out.
import { CircleGeometry, Color, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, WebGLRenderer, type Vector3 } from 'three';
import { defaultSide, SKIN, TINT } from './sessionHeat';
import { BREATH_SECONDS, handsFor, progressAt, relaxed, skeletonAt, type MotionSpec, type Skeleton } from '../../src/exercises/motion';
import bodyGz from '../assets/body.glb.gz';
import { h } from './dom';
import { icon, iconButton, type IconName } from './icons';
import { distanceToFit, FOV, framePoints, framingFor, type View } from './framing';
import { loadHumanBody, type HumanBody } from './humanBody';
import { buildProps, buildStandingProps, makeMaterials, setPalette, type Palette, type Props } from './props';

/** Unzips the embedded model. Needs `DecompressionStream`; rejects when the browser has none (the caller then leaves the animation out). */
async function unzip(gz: Uint8Array): Promise<ArrayBuffer> {
  if (typeof DecompressionStream === 'undefined') throw new Error('no DecompressionStream');
  const stream = new Blob([gz as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export interface MotionPlayer {
  /** Put this in the page. It stays the same element for the life of the view. */
  element: HTMLElement;
  /** Show an exercise's movement with its muscles lit up; with no movement, the standing figure with the muscles lit. */
  show(spec: MotionSpec | null, label: string, muscles?: { primary: string[]; secondary: string[] }): void;
  /** The standing figure with each muscle group in its own colour (hex by group name); groups not listed keep the skin colour. */
  showHeat(colours: Map<string, number>, label: string): void;
  /**
   * The standing figure for one workout, from the front and from the back beside each other, with each muscle group in its own colour: a still picture
   * with nothing to drag or press. Another `show` / `showHeat` brings the one turning figure and its controls back.
   */
  showSession(colours: Map<string, number>, label: string): void;
  /** Extra buttons for the muscle map, shown beside "Colours" while the heat map is on and dropped when an exercise is shown. */
  setMapControls(buttons: HTMLElement[]): void;
  /** Stop animating (the panel is closed or the exercise changed). */
  stop(): void;
  /** Re-read the colours after the host theme changed. */
  setTheme(): void;
}

const EL_MIN = -0.35;
const EL_MAX = 1.1;

const LIGHT: Palette = { tint: TINT.light, body: SKIN.light, load: 0x55514b, steel: 0x8b9094, furniture: 0xa59a88 };
const DARK: Palette = { tint: TINT.dark, body: SKIN.dark, load: 0xb8b2a8, steel: 0x8b9094, furniture: 0x776e62 };

/** A colour variable as the browser paints it: a chat may send `light-dark(#fff, #212121)`, which only an element resolves. */
function cssColor(name: string): Color | null {
  const probe = document.createElement('i');
  probe.style.cssText = `display: none; color: var(${name}, transparent)`;
  document.documentElement.append(probe);
  const c = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(getComputedStyle(probe).color);
  probe.remove();
  return c && c[4] !== '0' ? new Color(`rgb(${c[1]}, ${c[2]}, ${c[3]})`) : null;
}

/** Whether the view is dark: from the background it is painted on, else what the chat says, else the system setting. */
export function isDarkTheme(): boolean {
  const bg = cssColor('--bg') ?? cssColor('--surface');
  if (bg) return bg.getHSL({ h: 0, s: 0, l: 0 }).l < 0.45;
  const theme = document.documentElement.dataset.theme;
  return theme ? theme === 'dark' : window.matchMedia?.('(prefers-color-scheme: dark)').matches === true;
}

/** Colours follow the theme: kraft paper for the figure, the text colour for the load (never a brand colour). */
function readPalette(): Palette {
  const base = isDarkTheme() ? DARK : LIGHT;
  const ink = cssColor('--text');
  return ink ? { ...base, load: ink.getHex() } : base;
}

export function createMotionPlayer(): MotionPlayer | null {
  const canvas = document.createElement('canvas');
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    return null;
  }
  if (!renderer.getContext()) return null;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));

  const scene = new Scene();
  // A flat shadow on the floor under the figure, so it stands on something.
  const shadow = new Mesh(new CircleGeometry(1, 40), new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: isDarkTheme() ? 0.35 : 0.1, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.004;
  shadow.renderOrder = 1;
  shadow.visible = false;
  scene.add(shadow);
  /** Puts the shadow under the figure: as long and as wide as the body is over the floor. */
  function castShadow(k: Skeleton): void {
    const over = [k.headTop, k.hipL, k.hipR, k.ankleL, k.ankleR, k.toeL, k.toeR, k.shoulderL, k.shoulderR];
    const xs = over.map((j) => j.x);
    const zs = over.map((j) => j.z);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    shadow.position.x = (x0 + x1) / 2;
    shadow.position.z = (z0 + z1) / 2;
    shadow.scale.set((x1 - x0) / 2 + 0.2, (z1 - z0) / 2 + 0.16, 1);
    shadow.visible = true;
  }
  const camera = new PerspectiveCamera(FOV, 4 / 3, 0.1, 30);
  const materials = makeMaterials(readPalette());
  let props: Props | null = null;
  /** What must stay in the picture through the movement on show (nothing extra for the standing figure). */
  let reach: Vector3[] = [];
  const propsHolder = new Group();
  scene.add(propsHolder);

  // The body loads on first use. When it cannot (no DecompressionStream, a bad file) the figure is left out.
  let human: HumanBody | null = null;
  let humanState: 'idle' | 'loading' | 'failed' = 'idle';
  let worked: { primary: string[]; secondary: string[] } = { primary: [], secondary: [] };
  /** The heat map on show instead of the worked muscles; null for an exercise. */
  let heat: Map<string, number> | null = null;
  function loadHuman(): void {
    if (humanState !== 'idle') return;
    humanState = 'loading';
    unzip(bodyGz)
      .then((buf) => loadHumanBody(buf, readPalette()))
      .then((body) => {
        human = body;
        human.setHighlight(worked.primary, worked.secondary);
        human.setHeat(heat);
        human.setHighlightVisible(musclesOn);
        scene.add(human.group);
        if (current && props) reach = framePoints(current, props, human.body);
        frame();
        draw(currentP());
      })
      .catch(() => {
        humanState = 'failed';
        current = null;
        element.hidden = true;
      });
  }

  /** The movement on show; null while the standing figure is shown. */
  let current: MotionSpec | null = null;
  let label = '';
  let view: View = { az: 0, el: 0.06 };
  /** A camera target chosen from a script (`look`), for close-ups. */
  let closeup: { x: number; y: number; d: number } | null = null;
  let musclesOn = true;
  /** Width over height of the picture: 4:3 for the guide, nearly square for the two figures of the workout report (`showSession`). */
  let aspect = 4 / 3;
  /** Front and back beside each other, still, in place of the one figure that turns. */
  let bothSides = false;
  /** The canvas in CSS pixels. */
  let size = { w: 320, h: 240 };
  let paused = false;
  let visible = true;
  let started = 0;
  let frozenAt = 0;
  let raf = 0;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

  // ----- controls -----
  // Icon-only quiet buttons: the glyph and the name change together (pause and play, eye and eye-off); the name is also the tooltip.
  const play = iconButton('pause', 'Pause', () => setPaused(!paused), { className: 'motion-play', pressed: false });
  const muscleButton = iconButton('eye', 'Highlight', () => setMuscles(!musclesOn), { className: 'motion-muscles', pressed: true });
  const resetButton = iconButton('crosshair', 'Reset view', () => turnTo(defaultView()), { className: 'motion-reset' });
  const relabel = (b: HTMLElement, glyph: IconName, label: string) => {
    b.replaceChildren(icon(glyph));
    b.setAttribute('aria-label', label);
    b.title = label;
  };
  const syncPlay = () => relabel(play, paused ? 'play' : 'pause', paused ? 'Play' : 'Pause');
  const syncMuscles = () => relabel(muscleButton, musclesOn ? 'eye' : 'eye-off', heat !== null && !current ? 'Colours' : 'Highlight');
  const hint = h('p', { className: 'muted small' });
  const controls = h('div', { className: 'motion-controls', role: 'group', 'aria-label': 'Figure controls' }, play, muscleButton, resetButton);
  let mapControls: HTMLElement[] = [];
  const placeMapControls = (on: boolean) => {
    for (const b of mapControls) b.remove();
    if (on) muscleButton.after(...mapControls);
  };
  const element = h(
    'div',
    { className: 'motion', hidden: true },
    canvas,
    controls,
    hint,
  );

  const sideView = (side: 'front' | 'back'): View => ({ az: side === 'front' ? Math.PI / 2 : -Math.PI / 2, el: 0.06 });

  /**
   * The side for a movement (a lying figure is first seen from the side too). The standing figure is seen from the front, or
   * from behind when the muscles it shows are mostly there (the main ones count double).
   */
  const defaultView = (): View => {
    if (current) return { az: 0, el: 0.06 };
    const shown = [...worked.primary.map((muscle) => ({ muscle, sets: 2 })), ...worked.secondary.map((muscle) => ({ muscle, sets: 1 }))];
    return sideView(heat ? 'front' : defaultSide(shown));
  };

  /** Draws the scene: once, or the front in the left half and the back in the right half. */
  function render(): void {
    if (!bothSides) return renderer.render(scene, camera);
    const w = size.w / 2;
    const hgt = size.h;
    renderer.setScissorTest(true);
    for (const [i, side] of (['front', 'back'] as const).entries()) {
      view = sideView(side);
      frame();
      renderer.setViewport(i * w, 0, w, hgt);
      renderer.setScissor(i * w, 0, w, hgt);
      renderer.render(scene, camera);
    }
    renderer.setScissorTest(false);
  }

  function frame(): void {
    const where = framingFor(current);
    const target = closeup ?? where;
    // Never closer than the movement's own distance, and further back where the bar would leave the picture (its near end, when the figure is turned).
    const d = closeup?.d ?? Math.max(where.d, distanceToFit(reach, where, view, aspect));
    props?.setCamera(view.az);
    const flat = Math.cos(view.el);
    camera.position.set(target.x + d * Math.sin(view.az) * flat, target.y + d * Math.sin(view.el), d * Math.cos(view.az) * flat);
    camera.lookAt(target.x, target.y, 0);
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', bothSides ? `${label}, from the front and the back` : `${current ? `Animation of ${label}` : heat ? label : `The muscles worked by ${label}`}. Drag or use the arrow keys to turn it.`);
  }

  function draw(p: number): void {
    if (!human) return; // nothing to draw until the body has loaded
    if (!current) {
      // At ease: the arms hang, and the figure breathes.
      const seconds = reduced || bothSides ? 0 : now();
      const at = relaxed(human.body, seconds);
      human.update(at, handsFor(null, at));
      castShadow(at);
      human.setBreath(reduced || bothSides ? 0 : Math.sin((2 * Math.PI * seconds) / BREATH_SECONDS));
      render();
      return;
    }
    const k = skeletonAt(current, p, human.body);
    human.update(k, handsFor(current, k));
    castShadow(k);
    props?.update(k);
    render();
  }

  const now = () => performance.now() / 1000;
  /** A position chosen from a script (`seek`); while set, redraws (a resize, a turn) keep it. */
  let forced: number | null = null;
  const currentP = () => (current ? (forced ?? progressAt((paused ? frozenAt : now() - started) % 1000, current)) : 0);

  function tick(): void {
    raf = 0;
    if (!running()) return;
    draw(currentP());
    raf = requestAnimationFrame(tick);
  }
  /** The figure moves while it is on screen: the movement when there is one (unless paused), the breathing at ease. */
  let stopped = false;
  const running = () => !stopped && visible && !document.hidden && (current ? !paused : !reduced && !bothSides);
  function kick(): void {
    if (!raf && running() && !element.hidden) raf = requestAnimationFrame(tick);
  }

  function setPaused(next: boolean): void {
    if (next === paused) return;
    forced = null;
    if (next) frozenAt = now() - started;
    else started = now() - frozenAt;
    paused = next;
    syncPlay();
    play.setAttribute('aria-pressed', String(paused));
    if (paused) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    } else kick();
  }

  function setMuscles(on: boolean): void {
    musclesOn = on;
    human?.setHighlightVisible(on);
    muscleButton.setAttribute('aria-pressed', String(on));
    syncMuscles();
    draw(currentP());
  }

  function turnTo(next: View): void {
    view = { az: next.az, el: Math.min(EL_MAX, Math.max(EL_MIN, next.el)) };
    frame();
    draw(currentP());
  }

  // Drag to turn: sideways turns the figure around, up and down tilts the view. On a touch screen the page still scrolls
  // up and down (`touch-action: pan-y`), so only the sideways part reaches the figure there.
  canvas.style.touchAction = 'pan-y';
  canvas.style.cursor = 'grab';
  canvas.tabIndex = 0;
  let drag: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (bothSides) return;
    drag = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture?.(e.pointerId);
    canvas.style.cursor = 'grabbing';
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag = { x: e.clientX, y: e.clientY };
    turnTo({ az: view.az - dx * 0.012, el: view.el + dy * 0.008 });
  });
  const release = () => {
    drag = null;
    canvas.style.cursor = 'grab';
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('keydown', (e) => {
    if (bothSides) return;
    const step = 0.15;
    const next = e.key === 'ArrowLeft' ? { az: view.az + step, el: view.el } : e.key === 'ArrowRight' ? { az: view.az - step, el: view.el } : e.key === 'ArrowUp' ? { az: view.az, el: view.el - step } : e.key === 'ArrowDown' ? { az: view.az, el: view.el + step } : null;
    if (!next) return;
    e.preventDefault();
    turnTo(next);
  });

  function setBothSides(on: boolean): void {
    bothSides = on;
    aspect = on ? 0.84 : 4 / 3;
    canvas.style.cursor = on ? '' : 'grab';
    canvas.style.touchAction = on ? '' : 'pan-y';
    canvas.tabIndex = on ? -1 : 0;
  }

  function resize(): void {
    const w = Math.max(160, Math.round(element.clientWidth || canvas.clientWidth || 320));
    const hgt = Math.round(w / aspect);
    size = { w, h: hgt };
    renderer.setSize(w, hgt, false); // the whole canvas again, after the two halves
    camera.aspect = (bothSides ? w / 2 : w) / hgt;
    camera.updateProjectionMatrix();
    draw(currentP());
  }

  new ResizeObserver(resize).observe(element);
  new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    if (visible) kick();
  }).observe(element);
  document.addEventListener('visibilitychange', () => kick());
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    element.hidden = true;
  });

  const player: MotionPlayer = {
    element,
    setMapControls(buttons) {
      mapControls = buttons;
      placeMapControls(heat !== null && !current);
    },
    showHeat(colours, name) {
      // A new period on the map only recolours: the figure keeps the angle the person turned it to.
      if (heat && !current && !element.hidden) {
        heat = colours;
        human?.setHeat(heat);
        draw(currentP());
        return;
      }
      player.show(null, name);
      heat = colours;
      human?.setHeat(heat);
      syncMuscles();
      hint.textContent = 'Drag to turn the figure. Colours shows or hides the colour of each muscle group.';
      placeMapControls(true);
      frame();
      draw(currentP());
    },
    showSession(colours, name) {
      player.show(null, name);
      heat = colours;
      human?.setHeat(heat);
      setBothSides(true);
      controls.hidden = true;
      hint.hidden = true;
      syncMuscles();
      resize();
    },
    show(spec, name, muscles) {
      setBothSides(false);
      controls.hidden = false;
      hint.hidden = false;
      if (humanState === 'failed') {
        element.hidden = true;
        return;
      }
      current = spec;
      forced = null;
      stopped = false;
      heat = null;
      human?.setHeat(null);
      syncMuscles();
      placeMapControls(false);
      worked = { primary: muscles?.primary ?? [], secondary: muscles?.secondary ?? [] };
      human?.setHighlight(worked.primary, worked.secondary);
      human?.setHighlightVisible(musclesOn);
      loadHuman();
      label = name;
      propsHolder.clear();
      props = spec ? buildProps(spec, materials) : buildStandingProps();
      propsHolder.add(props.group);
      reach = spec ? framePoints(spec, props, human?.body) : [];
      view = defaultView();
      play.hidden = !spec;
      hint.textContent = spec ? 'Drag to turn the figure. Schematic animation: follow the written cues for detail.' : 'Drag to turn the figure.';
      started = now();
      paused = false;
      syncPlay();
      play.setAttribute('aria-pressed', 'false');
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      element.hidden = false;
      frame();
      resize();
      // Under reduced motion the figure waits at the bottom of the movement until the person starts it.
      if (spec && reduced) {
        paused = true;
        frozenAt = 0;
        syncPlay();
        play.setAttribute('aria-pressed', 'true');
        draw(1);
      } else kick();
    },
    stop() {
      stopped = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (!paused) setPaused(true);
    },
    setTheme() {
      shadow.material.opacity = isDarkTheme() ? 0.35 : 0.1;
      setPalette(materials, readPalette());
      human?.setPalette(readPalette());
      draw(currentP());
    },
  };

  // For checking the pose and the camera from a script (screenshots, tests in a browser).
  (globalThis as unknown as { fitwellMotion?: unknown }).fitwellMotion = {
    seek(p: number) {
      setPaused(true);
      forced = Math.min(1, Math.max(0, p));
      draw(forced);
    },
    /** Turns the camera: `side`, `front`, `angle` or `back` for a standing or lifting figure (a lying one is seen from its head for `front`). */
    view(name: 'side' | 'front' | 'angle' | 'back') {
      const sign = current?.pattern === 'bench' || current?.pattern === 'incline' ? -1 : 1;
      turnTo({ side: { az: 0, el: 0.06 }, front: { az: sign * (Math.PI / 2), el: 0.06 }, back: { az: -sign * (Math.PI / 2), el: 0.06 }, angle: { az: sign * (Math.PI / 4), el: 0.3 } }[name]);
    },
    rotate(az: number, el: number) {
      turnTo({ az, el });
    },
    pause() {
      setPaused(true);
    },
    look(x?: number, y?: number, d?: number) {
      closeup = x === undefined ? null : { x, y: y ?? 0.88, d: d ?? 1 };
      frame();
      draw(currentP());
    },
    /** The side of a standing figure the camera is on. */
    side() {
      return Math.sin(view.az) > 0 ? 'front' : 'back';
    },
    /** Whether the body has loaded. */
    bodyReady() {
      return human !== null;
    },
    /** The parts the body's muscles are divided into (empty until the body has loaded). */
    heads() {
      return human?.heads ?? [];
    },
  };
  return player;
}
