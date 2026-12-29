// The paper style on a canvas, for the pictures people share: the gym on the wall, strips of paper with words, cut-outs. Shared by the milestone card and the
// new best card. Everything is drawn in the view; nothing is sent anywhere.
import type { Art } from './shareArt';

export type CardTheme = 'light' | 'dark';

export const LOOK = {
  light: { wall: '#e9e5d7', floor: '#d3bf9f', sheet: '#fffdf8', ink: '#1f1d1a', soft: '#5d574f', hot: '#b04f2f', onHot: '#fffdf8', shadow: 'rgb(60 45 30 / .28)' },
  dark: { wall: '#4b443a', floor: '#3a2d20', sheet: '#3b342b', ink: '#f7f0e3', soft: '#cfc6b8', hot: '#ec9a76', onHot: '#241f19', shadow: 'rgb(0 0 0 / .45)' },
} as const;

const FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";
/** Where the wall meets the floor in the gym picture, counted from its bottom (px at 1080 wide). */
const FLOOR = 628;

export interface StripStyle {
  size: number;
  hot?: boolean;
  weight?: number;
  soft?: boolean;
  /** Degrees; paper is never quite straight. */
  tilt?: number;
  /** The most it may take; longer text is set smaller to fit. */
  max?: number;
  align?: 'left' | 'center';
}

/** Wall and floor: the gym picture when it is there, else plain paper in the same colours. */
export function drawGym(ctx: CanvasRenderingContext2D, theme: CardTheme, gym: Art | null) {
  const { width, height } = ctx.canvas;
  ctx.fillStyle = LOOK[theme].wall;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = LOOK[theme].floor;
  ctx.fillRect(0, height - FLOOR, width, FLOOR);
  if (gym) ctx.drawImage(gym, 0, gym.height - height, width, height, 0, 0, width, height); // shorter cards show the lower part
}

/** Lines of at most `max` px at this size. */
export function wrapText(ctx: CanvasRenderingContext2D, text: string, size: number, weight: number, max: number): string[] {
  ctx.font = `${weight} ${size}px ${FONT}`;
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > max) {
      out.push(line);
      line = word;
    } else line = next;
  }
  return line ? [...out, line] : out;
}

/** A strip of paper with one line of words, its top left corner (or the middle of its top edge) at x, y. Returns its height. */
export function drawStrip(ctx: CanvasRenderingContext2D, theme: CardTheme, text: string, x: number, y: number, s: StripStyle): number {
  const look = LOOK[theme];
  const weight = s.weight ?? 800;
  let size = s.size;
  ctx.font = `${weight} ${size}px ${FONT}`;
  const pad = Math.min(size, 84); // both sides together: large letters need less paper around them
  const room = (s.max ?? 960) - pad;
  const wide = ctx.measureText(text).width;
  if (wide > room) size = Math.floor((size * room) / wide);
  ctx.font = `${weight} ${size}px ${FONT}`;
  const w = ctx.measureText(text).width + pad;
  const h = Math.round(size + Math.min(size * 0.5, 44));
  ctx.save();
  ctx.translate(s.align === 'center' ? x : x + w / 2, y + h / 2);
  ctx.rotate(((s.tilt ?? 0) * Math.PI) / 180);
  ctx.shadowColor = look.shadow;
  ctx.shadowBlur = 18;
  ctx.shadowOffsetX = 5;
  ctx.shadowOffsetY = 9;
  ctx.fillStyle = s.hot ? look.hot : look.sheet;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 6);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = s.hot ? look.onHot : s.soft ? look.soft : look.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, size * 0.04);
  ctx.restore();
  return h;
}

/** Half of a cut-out: the lower half in colour, the rest as a pale outline of paper. */
export function drawHalf(ctx: CanvasRenderingContext2D, theme: CardTheme, art: Art, x: number, bottom: number, h: number) {
  const w = (art.width / art.height) * h;
  const flat = Object.assign(document.createElement('canvas'), { width: Math.ceil(w), height: Math.ceil(h) });
  const g = flat.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(art, 0, 0, w, h);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = LOOK[theme].sheet;
  g.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = 0.72;
  ctx.drawImage(flat, x - w / 2, bottom - h);
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.rect(x - w / 2 - 30, bottom - h / 2, w + 60, h / 2 + 30);
  ctx.clip();
  drawCutout(ctx, theme, art, x, bottom, h);
  ctx.restore();
}

/** A cut-out standing on `bottom`, its middle at x, `h` px tall. */
export function drawCutout(ctx: CanvasRenderingContext2D, theme: CardTheme, art: Art, x: number, bottom: number, h: number) {
  const w = (art.width / art.height) * h;
  ctx.save();
  ctx.shadowColor = LOOK[theme].shadow;
  ctx.shadowBlur = 20;
  ctx.shadowOffsetX = 7;
  ctx.shadowOffsetY = 11;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(art, x - w / 2, bottom - h, w, h);
  ctx.restore();
}
