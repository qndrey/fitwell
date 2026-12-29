import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, Play } from "lucide-react";

import { cn } from "@/lib/utils";
import { FAQS } from "@/lib/help";
import { CHATGPT_URL, EMAIL, GITHUB_URL, MCP_URL, OG_ALT, OG_IMAGE, PRIVACY_URL } from "@/lib/site";
import { SitePage } from "@/components/landing-extras";
import { ButtonLink, CopyBox, Cutout, Questions, Screen, Squat, Strips, reelCover } from "@/components/paper";

const TITLE = "Fitwell: track workouts and food inside ChatGPT and Claude";
const DESC =
  "You don't need another gym app. You need one text. Fitwell runs your workouts, logs your food and shows your progress right in the chat. Records stored in the EU.";

/**
 * Where people can chip in towards the running costs. Add each account's link as its `url`: a provider with no URL is not shown,
 * and with none set the whole section stays hidden, so there is never a dead link on the page.
 */
const SUPPORT: { name: string; kind: string; url: string }[] = [
  { name: "Liberapay", kind: "A little every month", url: "https://liberapay.com/fitwell.fyi" },
  { name: "Ko-fi", kind: "Once, or every month", url: "https://ko-fi.com/fitwellfyi" },
  { name: "GitHub Sponsors", kind: "Monthly or just once", url: "" },
];
const supportLinks = SUPPORT.filter((s) => s.url !== "");

// The questions most people have before they join; the Help page has all of them.
const HOME_QUESTIONS = ["Is Fitwell free?", "Is this medical advice?", "Can I rely on the allergy checks?", "Where does the food data come from?", "What can my friends see?", "Will Fitwell email me?", "Which devices does it work on?"];
const homeFaqs = FAQS.filter((f) => HOME_QUESTIONS.includes(f.q));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://fitwell.fyi/" },
      { property: "og:image", content: OG_IMAGE },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: OG_ALT },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESC },
      { name: "twitter:image", content: OG_IMAGE },
      { name: "twitter:image:alt", content: OG_ALT },
    ],
    links: [{ rel: "canonical", href: "https://fitwell.fyi/" }],
    // Structured data for search engines and AI crawlers: what Fitwell is and who makes it. The questions are on /help.
    scripts: [{ type: "application/ld+json", children: homeJsonLd() }],
  }),
  component: Index,
});

function homeJsonLd(): string {
  const graph = [
    {
      "@type": "SoftwareApplication",
      name: "Fitwell",
      url: "https://fitwell.fyi/",
      applicationCategory: "HealthApplication",
      operatingSystem: "Any (inside Claude, ChatGPT and Cursor)",
      description: DESC,
      image: OG_IMAGE,
      author: { "@type": "Person", name: "Andrii Balokha" },
    },
    { "@type": "Organization", name: "Fitwell", url: "https://fitwell.fyi/", logo: "https://fitwell.fyi/icon-512.png", email: EMAIL },
  ];
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
}

// Sections that moved to a page of their own: old links to them still arrive here.
const MOVED: Record<string, string> = { "#roadmap": "/roadmap", "#troubleshooting": "/help#troubleshooting", "#walkthrough": "/tools#walkthrough" };

const WRAP = "relative mx-auto max-w-6xl px-5 sm:px-8";

type StoryProps = { id?: string; lines: Parameters<typeof Strips>[0]["lines"]; points: string[]; more: { href: string; label: string }; className?: string; flip?: boolean; children: ReactNode };
/** One thing Fitwell does: the words on one side, a real screen with the character in front of it on the other. */
function Story({ id, lines, points, more, className, flip = false, children }: StoryProps) {
  return (
    <section id={id} className={cn("scroll-mt-20", className)}>
      <div className={cn(WRAP, "grid items-end gap-x-12 pt-20 md:grid-cols-2 md:pt-24")}>
        <div className={cn("self-center pb-10 md:pb-24", flip && "md:order-2")}>
          <div data-reveal>
            <Strips lines={lines} />
          </div>
          <ul className="bits mt-7 max-w-md space-y-3 text-lg font-semibold leading-snug sm:text-xl">
            {points.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <a href={more.href} className="mt-6 inline-flex min-h-11 items-center text-lg font-bold underline decoration-2 underline-offset-4">
            {more.label}
          </a>
        </div>
        <div className="relative mx-auto h-[430px] w-full max-w-[370px] overflow-hidden sm:h-[600px] sm:max-w-[500px] md:h-[490px] lg:h-[600px]">{children}</div>
      </div>
    </section>
  );
}

// What is said in the Reel, for people who cannot or do not want to listen.
const REEL_TEXT =
  "You don't need another gym app. You need one text. “Start my workout.” Boom. It opens right in the chat. It remembers my last squat. Sadly, so do my knees. So today, two and a half kilos more. Rude. One tap. Logged. These are the muscles I just hit. They'll complain tomorrow. New best! Nobody saw it. But it's in the app. I built this. It's called Fitwell. It won't lift the weight for you. I asked.";

/** The Reel: only a picture until someone presses play, so nobody downloads a video they did not ask for. */
function Reel() {
  const [playing, setPlaying] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!playing) return;
    video.current?.focus();
    void video.current?.play().catch(() => undefined);
  }, [playing]);
  return (
    <div className="relative mx-auto w-full max-w-[300px] rounded-[22px] bg-card p-2.5 shadow-phone">
      <div className="relative aspect-[9/16] overflow-hidden rounded-[14px] bg-night">
        {playing ? (
          <video ref={video} controls playsInline preload="auto" poster={reelCover()} src="/demo/fitwell-reel.mp4" width={720} height={1280} aria-label="A 37-second film: a workout in Fitwell, told by a paper person" className="h-full w-full" />
        ) : (
          <button type="button" onClick={() => setPlaying(true)} aria-label="Play the 37-second film, with sound" className="group block h-full w-full">
            <img src={reelCover()} alt="" width={640} height={1138} loading="lazy" decoding="async" className="h-full w-full object-cover" />
            <span aria-hidden className="absolute left-1/2 top-1/2 flex size-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[#fffdf8] text-[#b9532f] shadow-xl transition-transform group-hover:scale-105">
              <Play className="ml-1 size-9 fill-current" />
            </span>
          </button>
        )}
      </div>
    </div>
  );
}

function Step({ n, id, title, className, children }: { n: number; id?: string; title: string; className?: string; children: ReactNode }) {
  return (
    <li id={id} data-reveal className="scroll-mt-28">
      <div className={cn("sheet taped relative h-full p-6 pt-7", className)}>
        <h3 className="flex items-baseline gap-3 text-2xl leading-tight">
          <span className="sr-only">Step </span>
          <span className="text-4xl font-extrabold leading-none text-amber">{n}</span>
          {title}
        </h3>
        <div className="mt-2 space-y-3 leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </li>
  );
}

const WONT = ["Lift it for you", "Judge the pizza", "Make up your calories", "Play doctor", "Make you install another app"];

const PEOPLE: { screen: "crew" | "coach" | "household"; title: string; text: string; alt: string }[] = [
  { screen: "crew", title: "Friends", text: "Streaks and kudos. You choose what each friend sees, and it starts with nothing.", alt: "The crew feed: three friends with the streaks they share" },
  { screen: "coach", title: "A coach", text: "Someone you trust plans your workouts. You decide how much they see.", alt: "The coaching page: a trainee with 75 % of what came due done and one workout overdue" },
  { screen: "household", title: "Your household", text: "One meal plan, one shopping list, your own portions.", alt: "A household's shopping list with 5 of 7 items left" },
];

function Index() {
  useEffect(() => {
    const go = () => {
      const to = MOVED[window.location.hash];
      if (to) window.location.replace(to);
    };
    go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, []);
  return (
    <SitePage demo>
      {/* Hero: starts under the header */}
      <section className="gym -mt-[72px] overflow-hidden pt-[72px]">
        <div className={cn(WRAP, "grid gap-x-8 md:min-h-[610px] lg:min-h-[700px] md:grid-cols-[1.12fr_1fr]")}>
          <div className="pt-9 md:self-center md:pb-24 md:pt-12">
            <Strips as="h1" lines={[{ text: "You don't need" }, { text: "another gym app", tone: "hot" }]} />
            <p className="sheet mt-5 max-w-[30rem] rounded-xl px-4 py-3 text-lg font-semibold leading-snug sm:text-xl sm:leading-snug">You need one text. Fitwell tracks your workouts and food right inside ChatGPT and Claude.</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <ButtonLink href={CHATGPT_URL} external className="px-4 text-base lg:px-6 lg:text-lg">
                Add to ChatGPT
              </ButtonLink>
              <ButtonLink href="#connect" tone="paper" className="px-4 text-base lg:px-6 lg:text-lg">
                Add to Claude
              </ButtonLink>
            </div>
            <p className="sheet mt-6 hidden w-fit rounded-lg px-3 py-1.5 text-sm font-semibold lg:block">Open source · your records stay in the EU · nothing to install</p>
          </div>
          <div className="relative mx-auto mt-4 h-[400px] w-full max-w-[370px] md:mt-0 overflow-hidden md:overflow-visible md:h-auto md:max-w-none">
            <Screen name="results" priority className="absolute left-1.5 top-10 w-[210px] -rotate-[1.4deg] md:left-0 md:top-20 md:w-[245px] lg:left-10 lg:w-[300px]" alt="A workout in progress in Fitwell: 3 of 7 sets done, a paper body from the front and the back with the muscles worked, and a new best on the squat" />
            <Cutout name="phone" priority className="absolute bottom-3 right-3 h-[338px] w-auto md:bottom-7 md:right-0 md:h-[420px] lg:h-[540px]" />
            <p className="absolute right-1 top-0 z-10 rounded-[20px_20px_5px_20px] bg-hot-bubble px-4 pb-2.5 pt-2 text-lg font-bold shadow-lg md:right-10 md:top-9 md:px-5 md:text-xl">Start my workout</p>
          </div>
        </div>
      </section>

      {/* Join */}
      <section id="join" className="torn scroll-mt-16 bg-brick text-on-brick">
        <div className={cn(WRAP, "pb-24 pt-14 md:pt-16")}>
          <div data-reveal>
            <Strips lines={[{ text: "Three steps.", tone: "contrast" }, { text: "No waiting list." }]} />
          </div>
          <ol className="mt-12 grid grid-cols-1 gap-8 lg:grid-cols-3 lg:gap-6">
            <Step n={1} id="connect" title="Add Fitwell" className="tilt-a">
              <p>
                <strong className="text-foreground">ChatGPT:</strong>{" "}
                <a href={CHATGPT_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-foreground underline underline-offset-4">
                  open Fitwell in ChatGPT
                </a>{" "}
                and add it.
              </p>
              <p>
                <strong className="text-foreground">Claude:</strong> go to Settings, Connectors, Add custom connector, and paste this:
              </p>
              <CopyBox value={MCP_URL} label="connector address" />
              <p className="text-sm">Do it once on the web or a computer. It then shows up on your phone too.</p>
            </Step>
            <Step n={2} title="Sign in with a code" className="tilt-b">
              <p>Type your email, tick the consent box and enter the 6 digits we send you. No password.</p>
              <p>New here? Your account is made at that moment.</p>
            </Step>
            <Step n={3} title="Say hello" className="tilt-a">
              <p>A good first message:</p>
              <CopyBox value="Set up my Fitwell profile" label="first message" />
              <p>It asks a few questions, and nothing is saved until you agree.</p>
            </Step>
          </ol>
        </div>
      </section>

      <Story
        id="features"
        className="torn bg-background"
        lines={[{ text: "It remembers" }, { text: "your last squat", tone: "hot" }]}
        points={["Weights filled in from last time", "One tap logs the set and starts the rest", "Rack taken? Swap to a similar exercise", "See what you trained, front and back"]}
        more={{ href: "/tools#workouts", label: "All workout tools →" }}
      >
        <Screen name="swap" className="absolute left-1.5 top-3 w-[230px] -rotate-[1.2deg] sm:left-2 sm:w-[312px] md:w-[250px] lg:w-[312px]" alt="The workout player with the barbell squat and a list of similar exercises to swap to, such as dumbbell lunges and leg press" />
        <Squat className="absolute bottom-2 right-0 h-[290px] sm:h-[400px] md:h-[310px] lg:h-[400px]" />
      </Story>

      <Story
        flip
        className="torn bg-sage text-on-sage [--bit:var(--contrast)]"
        lines={[{ text: "You say lunch." }, { text: "It does the math.", tone: "contrast" }]}
        points={["Say it, snap it or scan the barcode", "Calories, protein, and what's left today", "If it's an estimate, it says so", "Meal plan in, shopping list out"]}
        more={{ href: "/tools#food", label: "All food tools →" }}
      >
        <Screen name="food" className="absolute right-1.5 top-3 w-[270px] rotate-[1.2deg] sm:right-2 sm:top-6 sm:w-[370px] md:w-[290px] lg:w-[370px]" alt="A logged lunch: calories today against the goal, protein, carbs and fat, and the two foods" />
        <Cutout name="bowl" className="absolute bottom-0 left-0 h-[318px] w-auto sm:h-[455px] md:h-[365px] lg:h-[455px]" />
      </Story>

      <Story
        className="torn bg-night text-on-night"
        lines={[{ text: "How am I doing?" }, { text: "Just ask.", tone: "hot" }]}
        points={["Weight as a trend, not one bad morning", "A calorie goal from what you really burn", "Every new best, lift by lift", "A weekly review that doesn't shout"]}
        more={{ href: "/tools#progress", label: "All progress tools →" }}
      >
        <Screen name="dashboard" className="absolute left-1.5 top-3 w-[230px] -rotate-1 sm:left-2 sm:w-[312px] md:w-[250px] lg:w-[312px]" alt="The progress page: weight trend 79.7 kg, down 4.2 kg, with the goal on a chart and the calories eaten and burned below it" />
        <Cutout name="point" className="absolute -right-3 bottom-2 h-[330px] w-auto sm:right-0 sm:h-[470px] md:-right-2 md:h-[370px] lg:right-0 lg:h-[470px]" />
      </Story>

      {/* The Reel */}
      <section id="reel" className="torn scroll-mt-20 bg-floor">
        <div className={cn(WRAP, "grid items-center gap-12 py-20 md:grid-cols-[320px_1fr] md:gap-20 md:py-24")}>
          <Reel />
          <div className="order-first md:order-none">
            <div data-reveal>
              <Strips lines={[{ text: "37 seconds." }, { text: "Sound on.", tone: "hot" }]} />
            </div>
            <p className="mt-7 max-w-md text-xl font-semibold leading-snug">A whole workout, one new best, and a pair of knees with opinions.</p>
            <details className="mt-5 max-w-md">
              <summary className="inline-flex min-h-11 cursor-pointer items-center font-bold underline underline-offset-4">Read it instead</summary>
              <p className="mt-2 leading-relaxed">{REEL_TEXT}</p>
            </details>
          </div>
        </div>
      </section>

      {/* What it won't do */}
      <section className="torn gym">
        <div className={cn(WRAP, "grid items-end gap-x-6 pt-20 md:grid-cols-2 md:pt-24")}>
          <div className="pb-8 md:self-center md:pb-24">
            <div data-reveal>
              <Strips lines={[{ text: "What it won't do", tone: "hot" }]} />
            </div>
            <div className="strips-box mt-6">
              <ol className="strips fit-32 gap-[0.4em]">
                {WONT.map((w, i) => (
                  <WontLine key={w} n={i + 1} text={w} last={i === WONT.length - 1} />
                ))}
              </ol>
            </div>
          </div>
          <Cutout name="cow" className="mx-auto mb-5 h-auto w-full max-w-[350px] sm:max-w-[500px]" />
        </div>
      </section>

      {/* People */}
      <section id="people" className="torn scroll-mt-20 bg-background">
        <div className={cn(WRAP, "py-20 md:py-24")}>
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div data-reveal className="min-w-0 flex-1 basis-72">
              <Strips lines={[{ text: "Better with people." }, { text: "Only if you want.", tone: "contrast" }]} />
            </div>
            <Cutout name="team" className="h-[190px] w-auto sm:h-[230px]" />
          </div>
          <ul className="mt-9 grid gap-7 md:grid-cols-3">
            {PEOPLE.map((p, i) => (
              <li key={p.title} data-reveal className={cn("sheet overflow-hidden", i === 1 && "md:translate-y-3")}>
                <div className="p-6 pb-5">
                  <h3 className="text-2xl">{p.title}</h3>
                  <p className="mt-1.5 leading-relaxed text-muted-foreground">{p.text}</p>
                </div>
                <Screen name={p.screen} alt={p.alt} className="max-h-60 rounded-none border-t shadow-none" />
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* The maker and privacy */}
      <section id="maker" className="torn scroll-mt-16 bg-sage text-on-sage">
        <div className={cn(WRAP, "grid items-end gap-x-14 pt-20 md:grid-cols-[0.8fr_1fr]")}>
          <div className="order-last flex justify-center md:order-none">
            <Cutout name="portrait" className="h-[300px] w-auto md:h-[430px]" />
          </div>
          <div className="pb-10 md:pb-20">
            <div data-reveal>
              <Strips lines={[{ text: "Built by one person." }, { text: "That's me, in paper.", tone: "contrast" }]} />
            </div>
            <div className="mt-7 max-w-xl space-y-4 text-lg font-medium leading-relaxed">
              <p>
                Your food, workouts and weigh-ins live in a database restricted to the EU. Never sold or shared, not used for ads or analytics. Ask your assistant to export or delete everything, whenever you like.
              </p>
              <p>
                What you say in the chat is handled by the company behind your assistant, such as OpenAI or Anthropic.{" "}
                <a href={PRIVACY_URL} className="font-bold underline underline-offset-4">
                  Read the privacy notice
                </a>
                , or{" "}
                <a href={GITHUB_URL} className="font-bold underline underline-offset-4">
                  read all the code
                </a>
                .
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Support */}
      {supportLinks.length > 0 && (
        <section id="support" className="torn scroll-mt-16 bg-floor">
          <div className={cn(WRAP, "grid items-end gap-x-14 pt-20 md:grid-cols-[1fr_0.6fr] md:pt-24")}>
            <div className="pb-10 md:self-center md:pb-24">
              <div data-reveal>
                <Strips lines={[{ text: "Paper is cheap." }, { text: "Servers aren't.", tone: "hot" }]} />
              </div>
              <p className="mt-7 max-w-xl text-lg font-medium leading-relaxed">
                Hosting, sign-in emails and the domain cost me money. If Fitwell is useful to you and you'd like to help keep it running, you can chip in. It's optional and changes nothing about what you can use.
              </p>
              <ul className="mt-7 grid max-w-xl gap-4 sm:grid-cols-2">
                {supportLinks.map((l) => (
                  <li key={l.name}>
                    <a href={l.url} target="_blank" rel="noopener noreferrer" className="sheet flex h-full items-center justify-between gap-4 rounded-2xl p-5 transition-transform hover:-translate-y-0.5 active:translate-y-0">
                      <span>
                        <span className="block text-xl font-extrabold">{l.name}</span>
                        <span className="mt-0.5 block text-muted-foreground">{l.kind}</span>
                      </span>
                      <ArrowUpRight className="size-6 shrink-0 text-amber" aria-hidden />
                    </a>
                  </li>
                ))}
              </ul>
              <p className="mt-5 max-w-xl leading-relaxed text-muted-foreground">Each link opens the provider's own page, and they handle the payment. Fitwell never sees your payment details.</p>
            </div>
            <Cutout name="shrug" className="mx-auto mb-5 h-[300px] w-auto md:h-[430px]" />
          </div>
        </section>
      )}

      {/* Questions */}
      <section id="questions" className="torn scroll-mt-20 bg-background">
        <div className={cn(WRAP, "py-20 md:py-24")}>
          <div data-reveal>
            <Strips lines={[{ text: "Good questions" }]} />
          </div>
          <div className="mt-9 grid items-start gap-3 md:grid-cols-2 md:gap-x-6">
            <Questions items={homeFaqs.slice(0, 4)} />
            <Questions items={homeFaqs.slice(4)} />
          </div>
          <p className="mt-7 text-lg font-semibold">
            Something else, or something broken?{" "}
            <a href="/help" className="font-bold underline underline-offset-4">
              The Help page
            </a>{" "}
            knows more.
          </p>
        </div>
      </section>

      {/* Once more */}
      <section className="torn bg-brick text-on-brick">
        <div className={cn(WRAP, "flex flex-col items-center gap-9 pb-24 pt-20 text-center md:flex-row md:justify-center md:gap-16 md:pb-20")}>
          <Cutout name="jump" className="h-[250px] w-auto md:h-[300px]" />
          <div className="flex w-full flex-col items-center md:max-w-[520px] md:items-start">
            <Strips className="mid-on-phone" lines={[{ text: "One text." }, { text: "That's the gym app.", tone: "contrast" }]} />
            <ButtonLink href="#join" tone="paper" className="mt-8">
              Add Fitwell
            </ButtonLink>
          </div>
        </div>
      </section>
    </SitePage>
  );
}

function WontLine({ n, text, last }: { n: number; text: string; last: boolean }) {
  return (
    <li>
      <span className={cn("strip-line", last && "contrast")}>
        {n}. {text}
      </span>
    </li>
  );
}
