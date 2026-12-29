# Landing page (fitwell.fyi)

The page at https://fitwell.fyi and www.fitwell.fyi: a Cloudflare Worker with static assets only (`fitwell-landing`, see `wrangler.jsonc`). The MCP server stays at mcp.fitwell.fyi.

The page is edited in this repository: `site/` is the source (TanStack Start, React and Tailwind). It started as a Lovable design (project "Fitwell Coach"), but Lovable is no longer the source of truth, so do not import from it: that would overwrite the changes made here. `site/` is not an npm workspace, so it has its own `package-lock.json`.

| Command (from the repository root) | What it does |
|---|---|
| `npm --prefix apps/landing/site ci` | Install the site's dependencies once |
| `npm --prefix apps/landing/site run dev:cf` | Build and serve it on :8789 with the real Cloudflare runtime and headers |
| `npm --prefix apps/landing/site run deploy` | Build and deploy to fitwell.fyi |

## How the static build works

`build:static` sets `FITWELL_STATIC=1`.

- Every page is prerendered to a file in `site/.output/public/`, so no server code runs. `scripts/not-found.mjs` turns the prerendered `/404` into `404.html`, which Cloudflare shows for an address that does not exist.
- Screenshots: plain PNGs in `site/src/assets`, one light and one dark file per view (`<name>-light.png`, `<name>-dark.png`), taken from the real views by `apps/mcp/scripts/screenshots.ts`. `tools.tsx` loads them with `import.meta.glob` and shows the one that matches the visitor's theme; `SIZES` there holds their pixel sizes, so update it when you re-shoot. The home page uses small WebP copies of some of them (see "The paper style"), and the main README uses the copies `apps/mcp/scripts/readme-pictures.ts` makes.
- `site/src/assets/demo-workout-*` (recorded by `apps/mcp/scripts/demo-video.ts`) were in the old hero and are not shown at the moment.
- Images from the Lovable days (`src/assets/*.png.asset.json`, `/__l5e/...`): a small Vite plugin in `vite.config.ts` points those at the PNG beside them. New images are plain PNG imports and need none of this.
- Headers: `scripts/static-headers.mjs` writes `_headers` with the same strict CSP as the rest of Fitwell. TanStack's few inline bootstrap scripts are allowed by their exact hashes, recomputed on every build. **Each prerendered page gets its own rule with its own CSP** (each page has its own inline router state, and Cloudflare allows only 2000 characters per line and 100 rules, which one site-wide list of hashes outgrew once the blog existed; the build fails with a clear message if a line or the rule count gets too big). A page whose scripts are not in its rule is a blank page in the browser. JSON-LD data blocks never run, so they need no hash. Always check a page with the real headers (`npm --prefix apps/landing/site run dev:cf`, then open it and look at the console); a plain file server such as `python3 -m http.server` ignores `_headers` and hides this.

## The paper style

The site looks like cut paper: strips, sheets, tape, a gym on the wall and a paper version of its maker. The plan and the rules (what may be crooked, where jokes stop) are in [REDESIGN.md](REDESIGN.md).

- Colours and shapes: `site/src/styles.css` (tokens at the top, "The paper style" below). Building blocks: `site/src/components/paper.tsx` (`Strips`, `Cutout`, `Screen`, `ButtonLink`, `CopyBox`, `Questions`). Page frame: `SitePage` in `components/landing-extras.tsx`.
- Pictures: `node scripts/make-paper-images.mjs` (in `site/`) writes `src/assets/paper/*.webp` the home page's sharing picture `public/og.png` and the pictures of blog posts in the paper style (`POST_CARDS`). Older posts keep the pictures made by `scripts/make-post-images.mjs`. It reads the large originals from `brand-assets/`, a local folder in the main checkout that is not in git; the small results are committed. Run it again after taking new screenshots. It prints sizes: copy changed ones to `paper.tsx`.
- The Reel on the home page is `public/demo/fitwell-reel.mp4` (720×1280, 4.4 MB, made from the final cut with `brand-assets/toolkit/bin/small`). Nothing is downloaded until someone presses play.
- `apps/mcp/tests/landing-paper.test.ts` checks the contrast of every colour pair in both themes, and that every page is prerendered and in the sitemap.

Questions and troubleshooting live in `site/src/lib/help.ts`: all of them are on `/help`, six on the home page. The roadmap is on `/roadmap`. Old links such as `/#roadmap` and `/#troubleshooting` are sent on by `MOVED` in `routes/index.tsx`.

## The Tools page (/tools)

`site/src/routes/tools.tsx` is a second, prerendered page that explains every tool: its name, what it does, what to say, whether it only looks, saves, or opens a page, and screenshots of the pages it opens. The copy lives in `site/src/lib/tools.ts` (`CATEGORIES`; `UNLISTED_TOOLS` are the ones the pages call with buttons and the owner's, which are not things to ask for). `apps/mcp/tests/landing-tools.test.ts` fails when a tool is added, renamed or removed in the MCP server without this list following, and checks its "looks only" and "asks first" labels against the server's hints.

A page is prerendered only if it is listed under `pages` in `site/vite.config.ts` (`crawlLinks` is off), so a new route needs an entry there. The nav (`NAV` in `components/landing-extras.tsx`) uses `/#section` links so it works from any page.

The milestone page, the share card and the crew feed screenshots come from `apps/mcp/scripts/screenshots-social.ts` (no server or database needed: the built views get fixed sample data; run `npm run build:ui` first, then `npx tsx scripts/screenshots-social.ts` from `apps/mcp`). Add a `SIZES` entry for a new image in `routes/tools.tsx`.

The short video on the Tools page (`site/public/demo/fitwell-friends.webm` and its poster, 27 seconds, about 0.6 MB, served at `/demo/fitwell-friends.webm`) is recorded by `apps/mcp/scripts/demo-friends.ts`: a milestone, the share card made in story size and dark with a name, and the crew feed with a kudos tap, each under the prompt that opens it. Like the screenshots it needs no server or database, only `npm run build:ui` and Playwright's ffmpeg (`npx playwright install ffmpeg`); run `npx tsx scripts/demo-friends.ts` from `apps/mcp`. It is a plain `<video controls preload="none">` with a poster, so nothing is downloaded until someone presses play, and the CSP's `media-src 'self'` covers it.

## Changing the page

**Support section.** `SUPPORT` at the top of `site/src/routes/index.tsx` lists Liberapay, Ko-fi and GitHub Sponsors. A provider is shown once its `url` is set, and with none set the section is hidden, so there is never a dead link. The footer links to it as `/#support`.

Edit `site/src/routes/index.tsx` (copy and layout), `site/src/styles.css` (colours and tokens) and the screenshots (see above). Run `dev:cf` to check it on the real Cloudflare runtime, then `deploy` to publish.
