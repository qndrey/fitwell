# Connectors Directory listing assets

Carousel screenshots for the directory listing ([requirements](https://claude.com/docs/connectors/building/submission#carousel-screenshots-for-mcp-apps)): 3 to 5 PNGs, at least 1,000 px wide, each cropped to the view only, without the prompt. Ours are 1290 px wide, in the dark theme.

The portal takes a web address for each image, from a domain we control. So the files are part of the website, in `apps/landing/site/public/directory`, and are served at `https://fitwell.fyi/directory/<name>.png` once `main` is deployed. The prompt that goes with each one is entered next to its address:

| Screenshot | Paired prompt |
|---|---|
| `1-workout-player.png` | "Start my legs and arms workout" |
| `2-dashboard.png` | "How am I doing?" |
| `3-weekly-review.png` | "How did my week go?" |
| `4-shopping-list.png` | "Show my shopping list for next week, for two people" |
| `5-exercise-guide.png` | "How do I do a barbell squat?" |

The data is the made-up demo person from `scripts/seed-review.ts`: 12 weeks, 84 → 79.5 kg.

## Making them again

```bash
npm run seed:review -w @fitwell/mcp -- --email dev@localhost --apply local
```

Then start the local server (`npm run dev -w @fitwell/mcp`, which needs `.dev.vars` from `.dev.vars.example`) and the dev host (`npm run dev:host -w @fitwell/mcp`), and run, from `apps/mcp`:

```bash
node directory/capture.mjs
```

It writes to the website's folder; give another folder, and `light`, as arguments for a trial. The workout view logs a few sets in the dev host's sample workout ("Legs and arms").
