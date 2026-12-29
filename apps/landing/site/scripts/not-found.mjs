// After `vite build` with FITWELL_STATIC=1: turn the prerendered /404 page into 404.html, which Cloudflare shows for every address that does not
// exist (not_found_handling in ../wrangler.jsonc). The page is shown under other addresses than its own, where the app's scripts would look for a
// route that is not there, so it ships without them: it is a picture, a sentence and links.
import { readFileSync, rmSync, writeFileSync } from "node:fs";

const from = new URL("../.output/public/404/index.html", import.meta.url);
const html = readFileSync(from, "utf8")
  .replace(/<script(?![^>]*application\/ld)[^>]*>([\s\S]*?)<\/script>/g, (tag, body) => (body.includes("fitwell-theme") ? tag : "")) // keeps only the chosen theme
  .replace(/<link[^>]*rel="modulepreload"[^>]*>/g, "")
  .replace(/<button[^>]*aria-label="(Colour theme|Back to top)[\s\S]*?<\/button>/g, ""); // these two need scripts
if (!html.includes("I tripped.")) throw new Error("the 404 page is not what was expected");
writeFileSync(new URL("../.output/public/404.html", import.meta.url), html);
rmSync(new URL("../.output/public/404/", import.meta.url), { recursive: true });
console.log("404.html written");
