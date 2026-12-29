import { createFileRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { BookOpen, Check, Download, LayoutPanelTop, Link2, Pencil, Refrigerator, Share2, ShieldQuestion, Sunrise, TriangleAlert, Users } from "lucide-react";

import { cn } from "@/lib/utils";
import { SitePage } from "@/components/landing-extras";
import { ButtonLink, Cutout, Strips } from "@/components/paper";
import { CATEGORIES, type Tool, type ToolKind } from "@/lib/tools";

// The screenshots are shared with the home page: <name>-light.png and <name>-dark.png, taken from the real views (apps/mcp/scripts).
const shotFiles = import.meta.glob<string>("../assets/*-{light,dark}.png", { eager: true, import: "default" });
const SIZES: Record<string, [number, number]> = {
  food: [796, 880],
  warmup: [796, 1520],
  swap: [796, 1644],
  "guide-squat": [796, 1040],
  muscles: [796, 1010],
  dashboard: [796, 1832],
  lift: [796, 1852],
  shopping: [796, 1518],
  review: [796, 1216],
  energy: [796, 680],
  milestone: [796, 1034],
  crew: [796, 1672],
  today: [796, 2264],
  mealplan: [796, 1268],
  household: [796, 1238],
  coach: [796, 1298],
  sharecard: [1080, 1350],
  results: [796, 1836],
  week: [796, 1478],
};

const TITLE = "Fitwell tools: everything your assistant can do";
const DESC =
  "Every tool your assistant can use in Fitwell: what it is called, what it does, what to say to use it, and how it looks. Food, workouts, progress, meals, streaks, friends and your data.";
const OG_IMAGE = "https://fitwell.fyi/og.png";

export const Route = createFileRoute("/tools")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://fitwell.fyi/tools" },
      { property: "og:image", content: OG_IMAGE },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESC },
      { name: "twitter:image", content: OG_IMAGE },
    ],
    links: [{ rel: "canonical", href: "https://fitwell.fyi/tools" }],
  }),
  component: Tools,
});

const KIND: Record<ToolKind, { label: string; icon: typeof Check }> = {
  reads: { label: "Looks only", icon: BookOpen },
  saves: { label: "Saves or changes", icon: Pencil },
  opens: { label: "Opens a page", icon: LayoutPanelTop },
};

function Shot({ name, alt }: { name: string; alt: string }) {
  const light = shotFiles[`../assets/${name}-light.png`];
  const dark = shotFiles[`../assets/${name}-dark.png`];
  const [width, height] = SIZES[name] ?? [796, 1200];
  const card = name === "sharecard";
  return (
    <figure className={cn("w-full overflow-hidden rounded-[1.5rem] border bg-muted p-1.5", card ? "max-w-[300px]" : "max-w-[300px]")}>
      <img src={light} alt={alt} width={width} height={height} loading="lazy" decoding="async" className="shot-light block h-auto w-full rounded-[1.1rem]" />
      <img src={dark} alt="" aria-hidden width={width} height={height} loading="lazy" decoding="async" className="shot-dark block h-auto w-full rounded-[1.1rem]" />
    </figure>
  );
}

function ToolCard({ tool }: { tool: Tool }) {
  const kind = KIND[tool.kind];
  const Icon = kind.icon;
  return (
    <li className={cn("sheet p-5 sm:p-6", tool.shots && "md:col-span-2")}>
      <div className={cn(tool.shots && "grid gap-6 md:grid-cols-[1fr_auto] md:items-start md:gap-8")}>
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-x-3 gap-y-2 text-base font-bold">
            <code className="rounded-md bg-muted px-2 py-0.5 font-mono text-sm font-semibold">{tool.name}</code>
            <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold text-muted-foreground">
              <Icon className="size-3" aria-hidden />
              {kind.label}
            </span>
            {tool.asks && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber bg-amber/10 px-2 py-0.5 text-xs font-semibold">
                <ShieldQuestion className="size-3" aria-hidden />
                Asks first
              </span>
            )}
          </h3>
          <p className="mt-3 leading-relaxed text-muted-foreground">{tool.what}</p>
          <p className="mt-3 text-sm">
            <span className="font-semibold">Try: </span>
            <q className="text-muted-foreground">{tool.ask}</q>
          </p>
        </div>
        {tool.shots && (
          <div className="flex flex-wrap justify-center gap-4 md:justify-end">
            {tool.shots.map((s) => (
              <Shot key={s.name} name={s.name} alt={s.alt} />
            ))}
          </div>
        )}
      </div>
    </li>
  );
}

const little = [
  { icon: Link2, title: "Recipes from a link", text: "Paste a link to a recipe and it is saved to your recipes." },
  { icon: Refrigerator, title: "What can I cook?", text: "Ranks your recipes by what is in the fridge." },
  { icon: TriangleAlert, title: "Allergen warnings", text: "Warnings for packaged foods that contain your allergens." },
  { icon: Sunrise, title: "A morning brief", text: "Set up a scheduled task in your assistant for a daily summary." },
  { icon: Users, title: "Friends by nickname", text: "Connect without sharing an email, and share only what you choose." },
  { icon: Share2, title: "Share cards", text: "Save a picture of a milestone in feed, story or square size." },
  { icon: Download, title: "Export or delete", text: "Take everything with you, or delete your account any time." },
];

function Tools() {
  const total = CATEGORIES.reduce((n, c) => n + c.tools.length, 0);
  return (
    <SitePage page="/tools" demo>
        <section className="mx-auto max-w-6xl px-5 pb-10 pt-12 sm:px-8 md:pb-14 md:pt-20">
          <div className="flex items-end justify-between gap-6">
            <Strips as="h1" boxClass="min-w-0 flex-1 md:mb-6" lines={[{ text: "Every tool," }, { text: "explained", tone: "hot" }]} />
            <Cutout name="spill" priority className="hidden h-[230px] w-auto md:block" />
          </div>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
            Fitwell is a set of {total} things your assistant can do for you. You never type their names: just say what you want, and the assistant picks the right one. This page shows what each one is called, what it does and what to say.
          </p>
          <ul className="mt-6 grid max-w-3xl gap-3 text-sm text-muted-foreground sm:grid-cols-3">
            {(Object.keys(KIND) as ToolKind[]).map((k) => {
              const { label, icon: I } = KIND[k];
              return (
                <li key={k} className="flex items-start gap-2 sheet rounded-xl p-4">
                  <I className="mt-0.5 size-4 shrink-0 text-amber" aria-hidden />
                  <span>
                    <strong className="text-foreground">{label}</strong>
                    {k === "reads" ? ": nothing changes." : k === "saves" ? ": something of yours is added or changed." : ": a page shows up in the chat."}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-4 max-w-3xl text-sm text-muted-foreground">
            <strong className="text-foreground">Asks first</strong> means the assistant checks with you before it changes or removes something. Screenshots show made-up demo data.
          </p>
          <nav aria-label="Categories" className="mt-8">
            <ul className="flex flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <li key={c.id}>
                  <a href={`#${c.id}`} className="sheet inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-bold underline-offset-4 hover:underline">
                    {c.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </section>

        {/* Walkthrough: recorded by apps/mcp/scripts/demo-walkthrough.ts into public/demo */}
        <section id="walkthrough" className="torn scroll-mt-16 bg-background">
          <div data-reveal className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-14 sm:px-8 md:grid-cols-[1fr_auto] md:gap-16 md:py-20">
            <div>
              <h2 className="max-w-xl text-3xl sm:text-4xl">A minute in the real views</h2>
              <p className="mt-5 max-w-xl leading-relaxed text-muted-foreground">
                Each opened by one plain request shown above it: the progress dashboard, a logged meal, a workout in the player, next week's shopping list and an exercise guide.
              </p>
              <p className="mt-4 max-w-xl text-sm text-muted-foreground">
                Recorded with a made-up demo person; your assistant's wording will differ.{" "}
                <a className="underline underline-offset-4" href="/demo/fitwell-walkthrough.webm">Open the video file</a>.
              </p>
            </div>
            <video
              controls
              playsInline
              preload="none"
              poster="/demo/fitwell-walkthrough-poster.png"
              width={398}
              height={784}
              aria-label="Walkthrough of Fitwell: progress dashboard, logging a meal, a workout, the shopping list and an exercise guide"
              className="mx-auto h-auto w-full max-w-[320px] rounded-[22px] border-[10px] border-card shadow-phone"
            >
              <source src="/demo/fitwell-walkthrough.webm" type="video/webm" />
            </video>
          </div>
        </section>

        <section className="torn bg-floor">
          <div data-reveal className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-14 sm:px-8 md:grid-cols-[1fr_auto] md:gap-16 md:py-20">
            <div>
              <h2 className="max-w-xl text-3xl sm:text-4xl">See streaks and friends work</h2>
              <p className="mt-5 max-w-xl leading-relaxed text-muted-foreground">
                Half a minute in the real pages, each opened by one plain request shown above it: a milestone, the share card you can make from it (story size, dark, with a name you chose to add), and the crew feed with a kudos tap.
              </p>
              <p className="mt-4 max-w-xl text-sm text-muted-foreground">
                Recorded with made-up people and numbers; your assistant's wording will differ.{" "}
                <a className="underline underline-offset-4" href="/demo/fitwell-friends.webm">Open the video file</a>.
              </p>
            </div>
            <video
              controls
              playsInline
              preload="none"
              poster="/demo/fitwell-friends-poster.png"
              width={398}
              height={664}
              aria-label="Fitwell streaks and friends: a milestone page, making a share card in story size and dark, and the crew feed with a kudos tap"
              className="mx-auto h-auto w-full max-w-[320px] rounded-[22px] border-[10px] border-card shadow-phone"
            >
              <source src="/demo/fitwell-friends.webm" type="video/webm" />
            </video>
          </div>
        </section>

        {CATEGORIES.map((c, i) => (
          <section key={c.id} id={c.id} className={cn("torn scroll-mt-16", i % 2 === 1 ? "bg-floor" : "bg-background")}>
            <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 md:py-20">
              <div data-reveal>
                <h2 className="text-3xl sm:text-4xl">{c.title}</h2>
                <p className="mt-4 max-w-3xl leading-relaxed text-muted-foreground">{c.blurb}</p>
              </div>
              <ul className="mt-8 grid gap-4 md:grid-cols-2">
                {c.tools.map((t) => (
                  <ToolCard key={t.name} tool={t} />
                ))}
              </ul>
            </div>
          </section>
        ))}

        {/* Little things */}
        <section className={cn("torn", CATEGORIES.length % 2 === 1 ? "bg-floor" : "bg-background")}>
          <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 md:py-20">
            <h2 className="text-3xl sm:text-4xl">And a few small things</h2>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {little.map(({ icon: Icon, title, text }) => (
                <li key={title} className="sheet flex gap-4 p-5 sm:block">
                  <Icon className="size-6 shrink-0 text-amber" aria-hidden />
                  <div>
                    <h3 className="font-bold sm:mt-3">{title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className={cn("torn", CATEGORIES.length % 2 === 1 ? "bg-background" : "bg-floor")}>
          <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 md:py-20">
            <h2 className="text-3xl sm:text-4xl">Emails, if you want them</h2>
            <p className="mt-4 max-w-3xl leading-relaxed text-muted-foreground">
              Four optional emails, each off until you ask your assistant to turn it on: a Sunday summary of your week, one nudge after a few quiet days, a morning reminder when a workout your coach assigned is due, and a Monday summary of your trainees if you coach. They arrive at a sensible hour in your own day, say plainly what happened, never what you should have done, and every one has an unsubscribe link.
            </p>
            <p className="mt-6">
              <ButtonLink href="/#join">Add Fitwell</ButtonLink>
            </p>
          </div>
        </section>
    </SitePage>
  );
}
