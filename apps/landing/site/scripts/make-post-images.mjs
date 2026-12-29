// Makes the 1200x630 picture of a blog post (public/blog/<slug>.jpg) from the real screenshots in src/assets, with the post's title: the same
// picture is the sharing card (og:image) and the header image of the post. The home page's picture and the posts in PAPER are made by
// make-paper-images.mjs.
// Run it when a post is added or a title changes:  node scripts/make-post-images.mjs [slug ...]   (all posts without a slug; needs Playwright's Chromium; the output is committed,
// so the normal build does not need it). Screenshots show made-up demo data.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";

// Playwright is installed by apps/mcp (repository root `npm install`) or globally; this site has no dependency on it.
let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  ({ chromium } = createRequire(`${execSync("npm root -g").toString().trim()}/`)("playwright"));
}

const { POSTS } = await import("../src/lib/blog.ts");
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const b64 = (f) => `data:image/png;base64,${readFileSync(f).toString("base64")}`;
const shot = (n, theme) => b64(here(`../src/assets/${n}-${theme}.png`));
const font = pathToFileURL(here("../node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2")).href;
const logo = b64(here("../public/icon-512.png"));

// Which two screenshots show best what each post is about.
const SHOTS = {
  "track-calories-with-claude-or-chatgpt": ["food", "today"],
  "set-up-fitwell-in-claude-and-chatgpt": ["dashboard", "today"],
  "calorie-goal-from-your-real-burn": ["energy", "dashboard"],
  "progressive-overload-without-a-spreadsheet": ["warmup", "lift"],
  "what-is-an-mcp-fitness-app": ["muscles", "guide-squat"],
  "fitwell-is-open-to-everyone": ["milestone", "today"],
  "where-your-fitwell-data-is-stored": ["review", "dashboard"],
  "fitwell-is-open-source": ["mealplan", "muscles"],
  "fitwell-timeline-october-to-december-2026": ["crew", "milestone"],
  "fitwell-in-chatgpt-the-review-step-by-step": ["swap", "food"],
  "release-notes-3-november-2026": ["crew", "today"],
  "release-notes-4-to-11-november-2026": ["household", "guide-squat"],
  "release-notes-23-november-2026-coaching": ["coach", "today"],
  "release-notes-11-december-2026-open-sign-up-and-chat-coach": ["milestone", "coach"],
  "release-notes-18-december-2026": ["warmup", "review"],
  "release-notes-28-december-2026-workout-player": ["results", "guide-squat"],
};

// Posts with a picture in the paper style instead (POST_CARDS in make-paper-images.mjs).
const PAPER = ["fitwell-is-made-of-paper-now"];

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const THEMES = {
  light: { bg: "#faf8f5", fg: "#1f1d1a", card: "#f1ede7", border: "#ddd6cc", muted: "#5a5650", amber: "#c2603f", glow: "#c2603f33" },
  dark: { bg: "#1b1a18", fg: "#f2efe9", card: "#262421", border: "#3a3733", muted: "#b2aba1", amber: "#e8896a", glow: "#e8896a2e" },
};
const card = ({ label, title, foot, shots, theme = "light" }) => {
  const c = THEMES[theme];
  const size = title.length > 80 ? 46 : title.length > 56 ? 52 : title.length > 36 ? 60 : 68;
  return `<!doctype html><meta charset=utf-8><style>
@font-face{font-family:F;src:url(${font});font-weight:100 900}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;background:${c.bg};font-family:F,system-ui,sans-serif;color:${c.fg};position:relative}
.glow{position:absolute;right:-120px;top:-140px;width:760px;height:760px;border-radius:50%;background:radial-gradient(circle,${c.glow},#0000 68%)}
.l{position:absolute;left:72px;top:60px;width:610px;height:510px;display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:16px;font-size:30px;font-weight:700}
.brand img{width:52px;height:52px;border-radius:22%}
.chip{align-self:flex-start;margin-top:44px;padding:7px 16px;border-radius:99px;border:1.5px solid ${c.border};background:${c.card};font-size:20px;font-weight:700;color:${c.amber}}
h1{margin-top:22px;font-size:${size}px;line-height:1.08;font-weight:800;letter-spacing:-.025em}
.foot{margin-top:auto;font-size:24px;font-weight:600;color:${c.muted}}
.ph{position:absolute;width:300px;border-radius:30px;border:2px solid ${c.border};background:${c.card};padding:9px;box-shadow:0 30px 60px -20px #0006}
.ph img{display:block;width:100%;border-radius:22px}
.a{left:740px;top:70px;height:640px;overflow:hidden;transform:rotate(3deg)}
.b{left:915px;top:150px;height:640px;overflow:hidden;transform:rotate(3deg)}
</style><div class=glow></div>
<div class=l><div class=brand><img src="${logo}">Fitwell</div><div class=chip>${esc(label)}</div><h1>${esc(title)}</h1><div class=foot>${esc(foot)}</div></div>
<div class="ph a"><img src="${shot(shots[0], theme)}"></div><div class="ph b"><img src="${shot(shots[1], theme)}"></div>`;
};

mkdirSync(here("../public/blog"), { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
const render = async (html, file, type) => {
  await page.setContent(html, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  writeFileSync(file, await page.screenshot(type === "jpeg" ? { type, quality: 88 } : { type }));
};

const only = process.argv.slice(2);
const todo = POSTS.filter((p) => !PAPER.includes(p.slug) && (only.length === 0 || only.includes(p.slug)));
for (const p of todo) {
  const shots = SHOTS[p.slug];
  if (!shots) throw new Error(`no screenshots chosen for ${p.slug}: add it to SHOTS`);
  // The light card is also the sharing card (og:image); the page shows the dark one in the dark theme.
  const args = { label: p.tag ?? "Guide", title: p.title, foot: "fitwell.fyi", shots };
  await render(card(args), here(`../public/blog/${p.slug}.jpg`), "jpeg");
  await render(card({ ...args, theme: "dark" }), here(`../public/blog/${p.slug}-dark.jpg`), "jpeg");
}
await browser.close();
console.log(`${todo.length} post images written`);
