// Draws a milestone card (F4) on a canvas in the person's own view, in the paper style. The server never renders, stores or posts it.
import type { Celebration } from '../../src/analytics/celebrationTypes';
import { drawCutout, drawGym, drawStrip, LOOK, wrapText } from './paperCard';
import type { Art } from './shareArt';
import { cardText, FORMATS, type CardContent, type CardOptions } from './shareCardText';

export interface CardPictures {
  gym: Art | null;
  /** The paper person; none on the goal weight card, where no joke belongs. */
  person: Art | null;
}

/** Per format: where the round badge starts, its radius, where the person stands and how tall they are. A story keeps clear of the bars over its top and bottom. */
const PLAN = {
  story: { top: 260, radius: 165, ground: 1590, person: 800, foot: 1500 },
  feed: { top: 90, radius: 140, ground: 1290, person: 700, foot: 1200 },
  square: { top: 60, radius: 105, ground: 1040, person: 560, foot: 955 },
} as const;

/** Draws the card at full size (1080 wide); the view shows it scaled down, so the preview is the saved image. */
export function drawCard(canvas: HTMLCanvasElement, c: Celebration, o: CardOptions, pictures: CardPictures): CardContent {
  const { width, height } = FORMATS[o.format];
  canvas.width = width;
  canvas.height = height;
  const content = cardText(c, o);
  const ctx = canvas.getContext('2d')!;
  const look = LOOK[o.theme];
  const plan = PLAN[o.format];
  const left = 70;
  drawGym(ctx, o.theme, pictures.gym);

  // The number on a round piece of paper, with the ring of the milestone page.
  const cx = left + plan.radius;
  const cy = plan.top + plan.radius;
  ctx.save();
  ctx.shadowColor = look.shadow;
  ctx.shadowBlur = 20;
  ctx.shadowOffsetX = 6;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = look.sheet;
  ctx.beginPath();
  ctx.arc(cx, cy, plan.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = look.hot;
  ctx.lineWidth = plan.radius * 0.09;
  ctx.beginPath();
  ctx.arc(cx, cy, plan.radius * 0.82, 0, Math.PI * 2);
  ctx.stroke();
  if (content.big === null) {
    const r = plan.radius / 230;
    ctx.lineWidth = 30 * r;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 80 * r, cy + 5 * r);
    ctx.lineTo(cx - 20 * r, cy + 65 * r);
    ctx.lineTo(cx + 85 * r, cy - 60 * r);
    ctx.stroke();
  } else {
    ctx.fillStyle = look.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${plan.radius * (content.big.length > 3 ? 0.46 : content.big.length > 2 ? 0.7 : 0.9)}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
    ctx.fillText(content.big, cx, cy + plan.radius * 0.04);
  }

  let y = plan.top + plan.radius * 2 + 30;
  const title = o.format === 'square' ? 70 : 82;
  wrapText(ctx, content.title, title, 800, 940 - title).forEach((line, i) => (y += drawStrip(ctx, o.theme, line, left, y, { size: title, hot: true, tilt: i % 2 ? 0.6 : -1 }) + 10));
  // Beside the person there is room for about half the card.
  const room = pictures.person ? 610 : 940;
  const small = o.format === 'square' ? 32 : 38;
  if (content.detail) wrapText(ctx, content.detail, small, 650, (y < plan.ground - plan.person ? 940 : room) - small).forEach((line) => (y += drawStrip(ctx, o.theme, line, left, y + 6, { size: small, weight: 650, tilt: 0.4 }) + 8));
  y += 22;
  content.lines.forEach((line, i) => (y += drawStrip(ctx, o.theme, line, left, y, { size: small, weight: 700, tilt: i % 2 ? 0.7 : -0.7, max: room }) + 12));

  if (pictures.person) drawCutout(ctx, o.theme, pictures.person, 865, plan.ground, plan.person);
  const foot = [content.name, content.brand].filter(Boolean).join(' · ');
  if (foot) drawStrip(ctx, o.theme, foot, left, Math.max(y + 10, plan.foot), { size: 38, weight: 750, tilt: -0.5, max: room });
  return content;
}
