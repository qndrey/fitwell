// Makes the small WebP pictures of the paper style (src/assets/paper/) and the sharing pictures in that style:
// the home page (public/og.png) and the blog posts in POST_CARDS (public/blog/<slug>.jpg and -dark.jpg).
// Run it when a cut-out or a screenshot changes:  node scripts/make-paper-images.mjs   (needs Playwright's Chromium; the output is
// committed, so the normal build does not need it).
// The large originals are not in git: they are in the local folder brand-assets/ of the main checkout (or set BRAND_ASSETS).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const { chromium } = createRequire(here("../../../mcp/package.json"))("playwright");
const mainCheckout = dirname(execSync("git rev-parse --path-format=absolute --git-common-dir", { cwd: here(".") }).toString().trim());
const BRAND = process.env["BRAND_ASSETS"] ?? join(mainCheckout, "brand-assets");
if (!existsSync(BRAND)) throw new Error(`${BRAND} not found: the originals are kept locally, not in git`);

const OUT = here("../src/assets/paper/");
mkdirSync(OUT, { recursive: true });
const uri = (f) => `data:image/${f.endsWith("jpg") ? "jpeg" : f.split(".").pop()};base64,${readFileSync(f).toString("base64")}`;
const kit = (f) => uri(join(BRAND, "toolkit", f));
const shot = (n, theme) => uri(here(`../src/assets/${n}-${theme}.png`));

// Cut-outs get their white paper edge here, so the page needs no filter for it. `h` is the height of the file, about twice the shown size.
const CUTOUTS = [
  { out: "phone", src: ["poses/phone.png"], h: 900 },
  { out: "bowl", src: ["instagram/bowl.png"], h: 900 },
  { out: "point", src: ["talk/point_8.png"], h: 860 },
  { out: "cow", src: ["scenes/cow.png"], h: 940 },
  { out: "portrait", src: ["instagram/portrait.png"], h: 860 },
  { out: "team", src: ["poses/team.png"], h: 640 },
  { out: "jump", src: ["poses/jump.png"], h: 640 },
  { out: "squint", src: ["poses/squint.png"], h: 760 },
  { out: "rope", src: ["poses/rope.png"], h: 760 },
  { out: "trip", src: ["poses/trip.png"], h: 760 },
  { out: "spill", src: ["poses/spill.png"], h: 520 },
  { out: "shrug", src: ["poses/shrug.png"], h: 860 },
  // Only on a blog post's picture, so it is not written to the site.
  { out: "tape", src: ["poses/tape.png"], h: 900, card: true },
  // Five frames side by side, from standing to the bottom of the squat: the page moves the strip in steps.
  { out: "squat", src: [1, 2, 3, 4, 5].map((n) => `poses/squat${n}.png`), h: 720 },
];
// App screens for the home page: the width is twice the shown one, `crop` is the part of the height that is ever visible.
const SCREENS = [
  { name: "results", w: 640, crop: 1480 },
  { name: "swap", w: 640, crop: 1480 },
  { name: "food", w: 640, crop: 1480 },
  { name: "dashboard", w: 640, crop: 1480 },
  { name: "crew", w: 720, crop: 520 },
  { name: "coach", w: 720, crop: 520 },
  { name: "household", w: 720, crop: 520 },
];

const browser = await chromium.launch();
const save = (file, dataUrl) => {
  const buf = Buffer.from(dataUrl.split(",")[1], "base64");
  writeFileSync(file, buf);
  return Math.round(buf.length / 1024);
};
const sizes = {}, onCards = {};
const page = await browser.newPage();

for (const c of CUTOUTS) {
  const r = await page.evaluate(
    async ({ srcs, h }) => {
      const mk = (w, y) => Object.assign(document.createElement("canvas"), { width: Math.round(w), height: Math.round(y) });
      const imgs = await Promise.all(srcs.map(async (s) => { const i = new Image(); i.src = s; await i.decode(); return i; }));
      const edge = Math.max(5, Math.round(h / 90)), pad = edge + 3;
      const k = (h - pad * 2) / imgs[0].height, w = Math.round(imgs[0].width * k) + pad * 2;
      const out = mk(w * imgs.length, h), g = out.getContext("2d");
      imgs.forEach((img, n) => {
        const cut = mk(w, h), a = cut.getContext("2d");
        a.imageSmoothingQuality = "high";
        a.drawImage(img, pad, pad, w - pad * 2, h - pad * 2);
        const paper = mk(w, h), b = paper.getContext("2d");
        b.drawImage(cut, 0, 0);
        b.globalCompositeOperation = "source-in";
        b.fillStyle = "#fffdf8";
        b.fillRect(0, 0, w, h);
        for (let q = 0; q < 48; q++) g.drawImage(paper, n * w + Math.cos((q * Math.PI) / 24) * edge, Math.sin((q * Math.PI) / 24) * edge);
        g.drawImage(cut, n * w, 0);
      });
      return { w: out.width, h: out.height, url: out.toDataURL("image/webp", 0.84) };
    },
    { srcs: c.src.map(kit), h: c.h },
  );
  if (c.card) onCards[c.out] = r.url;
  else sizes[c.out] = [r.w, r.h, save(`${OUT}${c.out}.webp`, r.url)];
}

const scaled = (src, w, crop, x = 0.5, quality = 0.8) =>
  page.evaluate(
    async ([src, w, crop, x, quality]) => {
      const i = new Image(); i.src = src; await i.decode();
      const c = document.createElement("canvas"), g = c.getContext("2d");
      const fill = Math.max(w / i.width, crop.min ? crop.h / i.height : 0), h = crop.min ? crop.h : Math.min(crop.h, Math.round(i.height * fill));
      c.width = w; c.height = h; g.imageSmoothingQuality = "high";
      g.drawImage(i, (w - i.width * fill) * x, crop.min ? h - i.height * fill : 0, i.width * fill, i.height * fill);
      return { w, h, url: c.toDataURL("image/webp", quality) };
    },
    [src, w, crop, x, quality],
  );
for (const s of SCREENS)
  for (const theme of ["light", "dark"]) {
    const r = await scaled(shot(s.name, theme), s.w, { h: s.crop });
    sizes[`screen-${s.name}-${theme}`] = [r.w, r.h, save(`${OUT}screen-${s.name}-${theme}.webp`, r.url)];
  }
for (const [theme, file] of [["light", "gym.jpg"], ["dark", "gym-night.jpg"]]) {
  const wide = await scaled(kit(file), 1920, { h: 1080 }, 0.5, 0.8);
  sizes[`gym-${theme}`] = [wide.w, wide.h, save(`${OUT}gym-${theme}.webp`, wide.url)];
  const phone = await scaled(kit(file), 860, { h: 1000, min: true }, 0.72, 0.8);
  sizes[`gym-phone-${theme}`] = [phone.w, phone.h, save(`${OUT}gym-phone-${theme}.webp`, phone.url)];
}
const cover = await scaled(uri(join(BRAND, "instagram-posts/posts/reel-cover.png")), 640, { h: 1200 });
sizes["reel-cover"] = [cover.w, cover.h, save(`${OUT}reel-cover.webp`, cover.url)];

// The sharing pictures: the gym, two strips, a sentence, the paper person and something they say.
const font = `data:font/woff2;base64,${readFileSync(here("../node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2")).toString("base64")}`;
const LOOK = {
  light: { gym: "gym.jpg", shade: "transparent", sheet: "#fffdf8", ink: "#1f1d1a", hot: "#b9532f", onHot: "#fffdf8" },
  dark: { gym: "gym-night.jpg", shade: "rgb(28 21 14 / .3)", sheet: "#3b342b", ink: "#f7f0e3", hot: "#ec9a76", onHot: "#241f19" },
};
const paperCard = ({ lines, text, man, say, manCss, sayCss, theme = "light" }) => {
  const c = LOOK[theme];
  return `<style>@font-face{font-family:F;src:url(${font});font-weight:300 900}*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;overflow:hidden;position:relative;font-family:F;color:${c.ink};background:linear-gradient(${c.shade},${c.shade}),url(${kit(c.gym)}) 60% 100%/1500px auto}
.t{position:absolute;left:64px;top:92px}.t span{display:table;background:${c.sheet};font-weight:850;font-size:74px;letter-spacing:-.03em;line-height:1.05;padding:8px 24px 14px;border-radius:8px;box-shadow:6px 9px 16px #0003;transform:rotate(-1deg)}
.t .hot{background:${c.hot};color:${c.onHot};transform:rotate(.7deg);margin-top:8px}.t p{display:table;background:${c.sheet};font-weight:650;font-size:29px;line-height:1.3;margin-top:30px;padding:14px 22px;border-radius:12px;box-shadow:6px 9px 16px #0002}
.b{position:absolute;left:64px;bottom:54px;display:flex;align-items:center;gap:14px;font-weight:850;font-size:34px;letter-spacing:-.02em;background:${c.sheet};border-radius:14px;padding:10px 20px 10px 12px;box-shadow:6px 9px 16px #0002}.b img{width:48px;border-radius:11px}
.man{position:absolute;filter:drop-shadow(8px 12px 10px #0004);${manCss}}.say{position:absolute;background:${c.hot};color:${c.onHot};font-weight:750;font-size:30px;padding:12px 24px 15px;border-radius:26px 26px 6px 26px;box-shadow:6px 9px 14px #0003;${sayCss}}</style>
<div class="t"><span>${lines[0]}</span><span class="hot">${lines[1]}</span><p>${text}</p></div><div class="b"><img src="${uri(here("../public/icon-512.png"))}">fitwell.fyi</div><img class="man" src="${man}"><div class="say">${say}</div>`;
};
const POST_CARDS = {
  "fitwell-is-made-of-paper-now": { lines: ["Fitwell is made", "of paper now"], text: "Same app. New website.<br>More tape than planned.", man: onCards.tape, say: "It holds. Mostly.", manCss: "right:52px;top:30px;height:960px", sayCss: "right:436px;top:478px" },
};
const cards = await browser.newPage({ viewport: { width: 1200, height: 630 } });
const shoot = async (card, path) => {
  await cards.setContent(paperCard(card));
  await cards.evaluate(() => document.fonts.ready);
  await cards.waitForTimeout(300);
  await cards.screenshot({ path, ...(path.endsWith("jpg") && { type: "jpeg", quality: 88 }) });
};
await shoot({ lines: ["You don't need", "another gym app"], text: "You need one text. Workouts and food,<br>right inside ChatGPT and Claude.", man: uri(`${OUT}phone.webp`), say: "Start my workout", manCss: "right:92px;top:44px;height:640px", sayCss: "right:262px;top:470px" }, here("../public/og.png"));
for (const [slug, card] of Object.entries(POST_CARDS))
  for (const theme of ["light", "dark"]) await shoot({ ...card, theme }, here(`../public/blog/${slug}${theme === "dark" ? "-dark" : ""}.jpg`));

// The colour along the top of the wall: the torn edge above a gym section needs it (.gym.torn::before in styles.css).
for (const [theme, file] of [["light", "gym.jpg"], ["dark", "gym-night.jpg"]])
  sizes[`wall top ${theme}`] = [
    await page.evaluate(async (src) => {
      const i = new Image(); i.src = src; await i.decode();
      const c = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }), g = c.getContext("2d");
      g.imageSmoothingQuality = "high"; g.drawImage(i, 0, i.height * 0.12, i.width, i.height * 0.06, 0, 0, 1, 1);
      return `rgb(${[...g.getImageData(0, 0, 1, 1).data].slice(0, 3).join(" ")})`;
    }, kit(file)), "", 0,
  ];
await browser.close();

for (const [n, [w, h, kb]] of Object.entries(sizes)) console.log(`${n.padEnd(24)} ${w}x${h}  ${kb} KB`);
