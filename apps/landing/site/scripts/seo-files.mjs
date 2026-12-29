// After `vite build` with FITWELL_STATIC=1: write sitemap.xml, llms.txt and llms-full.txt into .output/public.
// They are generated from src/lib/blog.ts so a new post is listed everywhere without anyone remembering to.
// (Node 22.18+ runs the .ts file directly; blog.ts is plain data with no imports.)
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { POSTS, SITE } = await import("../src/lib/blog.ts");
const out = (name) => fileURLToPath(new URL(`../.output/public/${name}`, import.meta.url));
const today = new Date().toISOString().slice(0, 10);
const newest = POSTS.map((p) => p.updated ?? p.date).sort().at(-1) ?? today;

const urls = [
  { loc: `${SITE}/`, lastmod: today, priority: "1.0" },
  { loc: `${SITE}/tools`, lastmod: today, priority: "0.8" },
  { loc: `${SITE}/help`, lastmod: today, priority: "0.7" },
  { loc: `${SITE}/roadmap`, lastmod: today, priority: "0.5" },
  { loc: `${SITE}/blog`, lastmod: newest, priority: "0.8" },
  ...POSTS.map((p) => ({ loc: `${SITE}/blog/${p.slug}`, lastmod: p.updated ?? p.date, priority: "0.7" })),
];
writeFileSync(
  out("sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${u.loc}</loc><lastmod>${u.lastmod}</lastmod><priority>${u.priority}</priority></url>`)
    .join("\n")}\n</urlset>\n`,
);

// llms.txt: the short, plain-markdown map of the site that AI assistants and their crawlers can read (see llmstxt.org).
writeFileSync(
  out("llms.txt"),
  `# Fitwell

> Fitwell is a fitness and nutrition coach that lives inside your AI assistant (Claude, ChatGPT, Cursor). You log food, plan meals, run workouts and see progress by talking to the assistant. It is a remote MCP server (connector address: https://mcp.fitwell.fyi/mcp). Records are stored in the EU, never sold or shared, and can be exported or deleted by asking the assistant.

## What it does

- Food and macros from plain-language descriptions, using 1,381 everyday foods (Frida, DTU) and packaged products by barcode (Open Food Facts).
- A calorie goal that can be measured from your real food logs and weigh-ins instead of guessed from a formula.
- Workouts started from the chat in an interactive player, with weights that follow your history by a fixed progression rule.
- Exercise guides with a 3D body, a muscle map, meal plans with a shopping list, weekly reviews, streaks and optional friends.

## Pages

- [Home](${SITE}/): overview and how to join (three steps).
- [Tools](${SITE}/tools): every capability, what to say to use it, and screenshots.
- [Help](${SITE}/help): questions and troubleshooting.
- [Roadmap](${SITE}/roadmap): what is done and what comes next.
- [Blog](${SITE}/blog): guides.
- [Privacy notice](https://mcp.fitwell.fyi/privacy)

## Blog posts

${POSTS.map((p) => `- [${p.title}](${SITE}/blog/${p.slug}): ${p.description}`).join("\n")}

## Optional

- [Full text of the blog](${SITE}/llms-full.txt)
- Contact: hello@fitwell.fyi
`,
);

const md = (b) =>
  b.t === "h2" ? `## ${b.text}` : b.t === "p" ? b.text : b.t === "say" ? `> "${b.text}"` : b.t === "note" ? `Note: ${b.text}` : b.items.map((i, n) => (b.t === "ol" ? `${n + 1}. ${i}` : `- ${i}`)).join("\n");
writeFileSync(
  out("llms-full.txt"),
  `# Fitwell blog (full text)\n\n${POSTS.map(
    (p) =>
      `# ${p.title}\n\nURL: ${SITE}/blog/${p.slug}\nPublished: ${p.date}${p.updated ? `, updated ${p.updated}` : ""}\n\nShort answer: ${p.answer}\n\n${p.body.map(md).join("\n\n")}${
        p.faq?.length ? `\n\n## Questions\n\n${p.faq.map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n\n")}` : ""
      }`,
  ).join("\n\n---\n\n")}\n`,
);
console.log(`sitemap.xml (${urls.length} urls), llms.txt and llms-full.txt written`);
