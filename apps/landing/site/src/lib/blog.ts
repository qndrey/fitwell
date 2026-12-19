/**
 * The blog: one object per post, written in plain blocks so the pages are prerendered as ordinary HTML
 * (good for search engines and for AI crawlers, which read the HTML and do not run scripts).
 *
 * To add a post: add an object to POSTS (newest first). `slug` becomes /blog/<slug>; it is prerendered, put in the
 * sitemap and in llms.txt automatically (vite.config.ts and scripts/seo-files.mjs read this file). Keep claims true to
 * what Fitwell does today; the facts below come from packages/core (energy.ts, progression.ts).
 * This file must not import anything with the `@/` alias: vite.config.ts and the seo script load it directly.
 */

export type Block =
  | { t: "p"; text: string }
  | { t: "h2"; text: string }
  | { t: "ul"; items: string[] }
  | { t: "ol"; items: string[] }
  | { t: "say"; text: string } // something to say to the assistant, shown as a quote card
  | { t: "note"; text: string };

export interface Post {
  slug: string;
  /** "Guide" (default) or "Release notes": shown as a label on the blog index. */
  tag?: "Guide" | "Release notes";
  title: string;
  /** The <meta description> and the card text: one or two plain sentences. */
  description: string;
  /** ISO date. */
  date: string;
  updated?: string;
  minutes: number;
  /** Short answer to the question in the title, shown first: this is what assistants tend to quote. */
  answer: string;
  body: Block[];
  /** Questions for the FAQ block at the bottom (also emitted as FAQPage structured data). */
  faq?: { q: string; a: string }[];
}

export const SITE = "https://fitwell.fyi";

const ALL: Post[] = [
  {
    slug: "track-calories-with-claude-or-chatgpt",
    title: "How to track calories with Claude or ChatGPT",
    description:
      "You can log meals by describing them in plain words to Claude or ChatGPT. Here is how it works, what to say, and how to keep the numbers honest.",
    date: "2026-12-19",
    minutes: 6,
    answer:
      "Connect a food-tracking connector such as Fitwell to Claude or ChatGPT, then describe what you ate. The assistant turns your words into grams, looks each food up in a nutrition database and saves calories, protein, carbs and fat. A chat on its own does not remember your days; the connector is what keeps the records.",
    body: [
      { t: "p", text: "Asking an AI assistant \"how many calories are in two eggs and toast?\" is easy. Keeping a running log across weeks is the part a plain chat cannot do: it forgets, and it guesses the numbers. The fix is a connector, a small service the assistant can call to look foods up and save entries." },
      { t: "h2", text: "What changes when the assistant has a connector" },
      { t: "ul", items: [
        "Foods come from a database, not from the model's memory. Fitwell uses 1,381 everyday foods from Frida (DTU National Food Institute) and packaged products by barcode through Open Food Facts.",
        "Entries are saved. Tomorrow you can ask for \"the same breakfast as yesterday\" and it is logged in one step.",
        "Totals are computed, not remembered: the day's calories and macros against your goal, plus fibre, sugars, saturated fat and salt when the source has them.",
      ] },
      { t: "h2", text: "How to log a meal" },
      { t: "p", text: "Say it the way you would tell a friend. The assistant converts household amounts to grams and picks the foods." },
      { t: "say", text: "Breakfast: two scrambled eggs, a slice of sourdough with butter, and a black coffee." },
      { t: "p", text: "For packaged food, give the product name or the barcode number. For a meal with no label, such as a restaurant dish, ask for an estimate range:" },
      { t: "say", text: "Dinner out: a chicken burrito bowl, about 600 to 900 calories. Log it as an estimate." },
      { t: "p", text: "Fitwell stores an estimate as the middle of the range, marks it as an estimate and shows the range. The weekly review tells you what share of your calories were estimates, so you can see how much to trust the totals." },
      { t: "h2", text: "Keeping the numbers honest" },
      { t: "ul", items: [
        "If a food is not found, a good tracker says so instead of inventing macros. Fitwell logs a guess only when it is labelled as one, or you can save a custom food from a package label.",
        "Weigh what you can. \"A bowl of rice\" can be 150 g or 400 g. Telling the assistant the grams removes the biggest source of error.",
        "Log the same day, not at the end of the week. Memory is the weakest link in any food diary.",
      ] },
      { t: "h2", text: "Which assistants work" },
      { t: "p", text: "Fitwell works in Claude (add it under Settings, Connectors, Add custom connector), in ChatGPT, where it is listed as an app, and in Cursor. You sign in with a six-digit code sent to your email; there is no password. Your records are stored in a database restricted to the EU, and you can export or delete everything by asking the assistant." },
      { t: "note", text: "Calorie numbers from any tool are estimates. They are for planning and awareness, not medical advice." },
    ],
    faq: [
      { q: "Can ChatGPT or Claude track calories on their own?", a: "They can estimate calories in a single message, but they do not keep a reliable log across days and their numbers come from the model, not a food database. A connector such as Fitwell adds a real food database and saved records." },
      { q: "Is Fitwell free?", a: "Yes, it is free during early access." },
      { q: "Where is my food data stored?", a: "In a database restricted to the EU. It is never sold or shared, and you can export or delete it by asking your assistant." },
    ],
  },
  {
    slug: "set-up-fitwell-in-claude-and-chatgpt",
    title: "How to set up Fitwell in Claude, ChatGPT or Cursor (3 steps)",
    description:
      "Add the Fitwell connector, sign in with an emailed code and say hello. A step-by-step guide for Claude, ChatGPT and Cursor, with fixes for the common problems.",
    date: "2026-12-19",
    minutes: 4,
    answer:
      "In Claude, open Settings, then Connectors, then Add custom connector, and paste https://mcp.fitwell.fyi/mcp. In ChatGPT, add Fitwell from its app listing. Sign in with the six-digit code emailed to you, then say \"Set up my Fitwell profile\".",
    body: [
      { t: "p", text: "Fitwell is a fitness and nutrition tracker that lives inside your AI assistant. There is nothing to install and no separate app to open: you talk to the assistant you already use, and small pages (a workout player, a progress dashboard, a shopping list) appear in the chat when they help." },
      { t: "h2", text: "Step 1: add the connector" },
      { t: "p", text: "In Claude: go to Settings, then Connectors, then Add custom connector, and paste this address:" },
      { t: "say", text: "https://mcp.fitwell.fyi/mcp" },
      { t: "p", text: "Once added it also shows up in the Claude app on your phone. In ChatGPT, Fitwell is listed as an app, so you can add it from there without pasting anything. In Cursor, add it as a remote MCP server with the same address." },
      { t: "h2", text: "Step 2: sign in" },
      { t: "p", text: "Your assistant opens the sign-in page. Enter your email, tick the consent box and type the six-digit code that arrives by email. There is no waiting list and no password: your account is created the first time you enter the code." },
      { t: "h2", text: "Step 3: start talking" },
      { t: "p", text: "A good first message is:" },
      { t: "say", text: "Set up my Fitwell profile" },
      { t: "p", text: "The assistant asks for your goals, equipment, diet and any allergies, then suggests calorie and macro targets. It saves them only after you agree." },
      { t: "h2", text: "Things to try next" },
      { t: "ul", items: [
        "\"Log breakfast: oats with milk and a banana.\"",
        "\"Start a 45 minute upper body workout.\"",
        "\"Plan next week's dinners and give me the shopping list.\"",
        "\"Show my weekly review.\"",
      ] },
      { t: "p", text: "Every capability is listed, with what to say and how it looks, on the tools page." },
      { t: "h2", text: "If something does not work" },
      { t: "ul", items: [
        "The connector does not appear: restart the assistant app after adding it, and check that connectors are enabled for your plan.",
        "No code arrives: check spam, then request a new one. Codes expire quickly.",
        "Still stuck: email hello@fitwell.fyi with what you see.",
      ] },
    ],
    faq: [
      { q: "What is the Fitwell connector address?", a: "https://mcp.fitwell.fyi/mcp" },
      { q: "Do I need a password?", a: "No. You sign in with a six-digit code sent to your email." },
      { q: "Does it work on my phone?", a: "Yes. A connector added in Claude on the web or desktop also shows up in the mobile app." },
    ],
  },
  {
    slug: "calorie-goal-from-your-real-burn",
    title: "Why your calorie goal should come from your real burn, not a formula",
    description:
      "Calorie calculators guess your maintenance from age, height and weight. After a few weeks of data you can measure it instead. Here is how that works and what it takes.",
    date: "2026-12-19",
    minutes: 5,
    answer:
      "A formula such as Mifflin-St Jeor estimates your maintenance calories from age, sex, height and weight, and it can be off by several hundred calories a day. If you log food and weigh in for a few weeks, your real maintenance is what you ate on average minus the energy in the weight you gained or lost. Fitwell does exactly that calculation.",
    body: [
      { t: "p", text: "Most calorie calculators work in two steps: estimate your basal metabolic rate from a formula, then multiply by an activity factor. The formulas are fine on average and wrong for individuals. Two people of the same age, height and weight can differ by hundreds of calories a day, and \"moderately active\" means something different to everyone." },
      { t: "h2", text: "The measured way" },
      { t: "p", text: "Your weight is a running account of energy. If you ate 2,400 kcal a day on average for three weeks and your weight stayed flat, your maintenance is about 2,400. If you ate the same and lost 0.5 kg a week, you burned about 550 kcal more than you ate each day (0.5 kg is roughly 3,850 kcal, spread over seven days)." },
      { t: "p", text: "Fitwell uses the usual planning figure of 7,700 kcal per kg of body weight and fits a straight line through your weigh-ins, so one salty dinner or a hydration swing does not move the answer much. Days where you logged less than half of your usual intake are left out, because a forgotten dinner would otherwise look like a slow metabolism." },
      { t: "h2", text: "What you need to give it" },
      { t: "ul", items: [
        "At least 10 days of counted food logs.",
        "At least 4 weigh-ins spread across at least 10 days.",
        "Honest logging. The result is only as good as the intake numbers, which is why estimates for restaurant meals are marked and counted in your weekly review.",
      ] },
      { t: "p", text: "Until you have that, Fitwell uses the formula (Mifflin-St Jeor times an activity factor) and says so. Once there is enough data it shows the measured number and suggests targets from it." },
      { t: "h2", text: "How a target is built" },
      { t: "ul", items: [
        "A weekly rate you choose (for example 0.5 kg to lose) sets the deficit or surplus. A deficit is capped at 25% of maintenance and never goes below your basal rate.",
        "Protein is 1.6 g per kg of body weight, or 2.0 g per kg when losing weight to help keep muscle.",
        "Fat is 25% of calories but not less than 0.6 g per kg; carbohydrate takes the rest.",
      ] },
      { t: "p", text: "Nothing changes on its own. The weekly review proposes a new goal and your assistant saves it only when you agree." },
      { t: "say", text: "Show my weekly review, and tell me if my calorie goal still fits." },
      { t: "note", text: "These are planning estimates, not medical advice. If you have a medical condition or a history of disordered eating, talk to a professional before cutting calories." },
    ],
    faq: [
      { q: "How long before I get a measured maintenance?", a: "About two weeks of logging at minimum: 10 counted days and 4 weigh-ins over at least 10 days. A month gives a steadier number." },
      { q: "Why does my weight swing day to day?", a: "Water, salt, food in the gut and hormones move the scale by a kilo or more. Fitwell fits a trend line through your weigh-ins, so single readings matter little." },
    ],
  },
  {
    slug: "progressive-overload-without-a-spreadsheet",
    title: "Progressive overload without a spreadsheet: a simple rule that works",
    description:
      "How much weight should you add next session? A simple, explainable rule: add a step when every set hits its target, hold when one falls short, deload after two misses.",
    date: "2026-12-19",
    minutes: 5,
    answer:
      "Add one small step of weight (2.5 kg for barbells, 2 kg per hand for dumbbells) when every working set reached its target reps. If a set fell short, repeat the weight. If you fell short at the same weight two sessions in a row, drop about 10% and build back up.",
    body: [
      { t: "p", text: "Getting stronger comes down to asking slightly more of your muscles over time. The usual advice is to keep a log and adjust, and the usual failure is that the log lives in a notes app you stop opening. A fixed rule, applied to your actual history, removes the guesswork." },
      { t: "h2", text: "The rule Fitwell uses" },
      { t: "p", text: "Looking at your last session of an exercise, newest first:" },
      { t: "ul", items: [
        "Every working set reached its target reps at one weight: add one step. That is 2.5 kg, or 2 kg per hand for dumbbells and kettlebells. Bodyweight moves add a rep instead.",
        "Some set fell short: keep the weight and try again.",
        "Short at the same weight in the session before as well: deload by 10% (rounded to the step) and rebuild.",
        "Mixed weights across sets, or no completed working sets: no suggestion, because the picture is not clear enough to automate.",
      ] },
      { t: "h2", text: "Effort taps adjust it" },
      { t: "p", text: "In the workout player you can tap how each set felt: Easy, Solid, Hard or Max. If every set was Easy, the next jump is two steps. If any set was Max, the weight holds even though you hit the reps. Solid or Hard adds one step. No taps at all keeps the plain rule." },
      { t: "h2", text: "Why a plain rule beats a clever one" },
      { t: "ul", items: [
        "You can always see why a number was suggested; the reason is shown in words.",
        "It is hard to overreach: small steps, and a hold or deload when the data says so.",
        "It works with whatever you actually did, including missed weeks.",
      ] },
      { t: "h2", text: "How to use it in the chat" },
      { t: "say", text: "Start a push workout. Use my usual progression." },
      { t: "p", text: "Leave the weights out and Fitwell fills them in from your history. The assistant opens the workout player with big buttons for sets and reps, a rest timer, warm-up ramps and plates per side, and sends back a summary with any personal records when you finish." },
      { t: "note", text: "This is general training information, not personalised medical advice. If something hurts, stop and see a professional." },
    ],
    faq: [
      { q: "How much weight should I add each week?", a: "The smallest step your equipment allows, only when every working set hit its target reps. Fitwell uses 2.5 kg for barbells and 2 kg per hand for dumbbells." },
      { q: "What should I do when I cannot hit my reps?", a: "Repeat the same weight. If you miss at the same weight two sessions running, reduce it by about 10% and build back." },
    ],
  },
  {
    slug: "what-is-an-mcp-fitness-app",
    title: "What is an MCP app? Fitness tracking inside your AI assistant, explained",
    description:
      "MCP (Model Context Protocol) lets AI assistants use real tools. Here is what that means for fitness and nutrition tracking, and what to check about privacy.",
    date: "2026-12-19",
    minutes: 4,
    answer:
      "MCP, the Model Context Protocol, is an open standard that lets an AI assistant call outside tools and show their results. A fitness MCP app such as Fitwell gives Claude or ChatGPT a real food database, saved workout and weight records, and small interactive pages, so you track by chatting instead of in a separate app.",
    body: [
      { t: "p", text: "An AI model on its own can talk about nutrition and training but cannot remember your meals or open a workout timer. The Model Context Protocol (MCP) is the standard way to connect it to services that can: the assistant sends a request to a server, the server does the work and returns the result." },
      { t: "h2", text: "What a fitness MCP app adds" },
      { t: "ul", items: [
        "A real database to look foods up in, instead of the model recalling numbers from training.",
        "Persistent records of food, workouts, weight, sleep and goals, tied to your account.",
        "Small interactive pages (MCP Apps) that appear in the chat: a workout player, a progress dashboard, a weekly review, a grocery checklist, an exercise guide with a 3D body.",
        "Rules that stay the same from one day to the next, such as how a calorie goal is calculated or when to add weight to the bar.",
      ] },
      { t: "h2", text: "What to check before you connect one" },
      { t: "ul", items: [
        "Where your health data is stored and whether it is sold or shared. Fitwell stores records in a database restricted to the EU, never sells or shares them, and uses no ads or analytics.",
        "Whether you can export and delete everything. In Fitwell you ask your assistant to do either.",
        "How sign-in works. Fitwell uses a six-digit emailed code and no password.",
        "What the assistant company sees. What you type in the chat is handled by the assistant's provider under your account with them; the app stores its own records separately.",
      ] },
      { t: "h2", text: "Try one" },
      { t: "p", text: "Fitwell is free during early access. Setup takes a few minutes: see the setup guide, then say hello." },
      { t: "say", text: "Set up my Fitwell profile" },
    ],
    faq: [
      { q: "What does MCP stand for?", a: "Model Context Protocol, an open standard for connecting AI assistants to tools and data." },
      { q: "Which assistants support MCP connectors?", a: "Claude, ChatGPT and Cursor can all use remote MCP servers; Fitwell works in all three." },
    ],
  },
  // ---- Release notes and history, dated by the day each change reached the main branch (see git history). ----
  {
    slug: "fitwell-timeline-october-to-december-2026",
    tag: "Release notes",
    title: "Fitwell timeline: what we shipped from October to December 2026",
    description:
      "A dated timeline of Fitwell's releases: the ChatGPT submission, friends and the Today view, coaching, open sign-up and the chat coach.",
    date: "2026-12-18",
    minutes: 5,
    answer:
      "Between 27 October and 18 December 2026 Fitwell went from a first submission to ChatGPT to open sign-up for everyone, adding friends, a Today view, household meal plans, restaurant estimates, injury-aware workouts, coaching and a Telegram chat coach along the way.",
    body: [
      { t: "p", text: "Fitwell is a fitness and nutrition coach that lives inside your AI assistant. This is the order things reached production, taken from the project's change history. Each entry links to a longer note where there is one." },
      { t: "h2", text: "October 2026" },
      { t: "ul", items: [
        "16 October: the earlier local-only web app was retired. Fitwell became a connector for Claude and ChatGPT; old backups can still be imported.",
        "27 October: the first submission package for ChatGPT's plugin directory (terms, support page, manifest, test cases and a walkthrough video). Every tool also got explicit read-only, destructive and open-world hints, and invitation tools became one tool per action.",
      ] },
      { t: "h2", text: "November 2026" },
      { t: "ul", items: [
        "3 November: the biggest day. Friends with per-kind consent, nicknames, sending a workout or recipe to a friend, the crew feed with kudos, opt-in email digests, the Today view, restaurant meals logged as calorie ranges, injuries remembered, household meal plans, a saved water goal, and the Tools page on this site.",
        "4 November: household members see each other's portions side by side, and the Today view's workout button names the exact template.",
        "10 and 11 November: tool hints corrected after ChatGPT review feedback, and the 3D exercise figure rebuilt with 29 muscle parts, hands that grip handles and hinged joints.",
        "23 November: coach and trainee. A friend can coach a friend with assigned workouts, programs and food targets. The ChatGPT package was also resubmitted under the verified developer name.",
      ] },
      { t: "h2", text: "December 2026" },
      { t: "ul", items: [
        "11 December: sign-up opened to everyone (no waiting list), with a robot check on the email step. The website linked to the ChatGPT listing. The first version of the chat coach arrived, starting with Telegram.",
        "18 December: Telegram follow-ups (/workout and /week), your own API key for the chat coach, a fix for allergy matching of plural names, and faster automated tests.",
      ] },
      { t: "h2", text: "How releases happen" },
      { t: "p", text: "Every change is a pull request that has to pass automated checks, and merged changes are deployed to production by the pipeline. The process is described in how Fitwell is released." },
    ],
  },
  {
    slug: "how-fitwell-is-released",
    tag: "Release notes",
    title: "How Fitwell is released: from pull request to production",
    description:
      "Every Fitwell change goes through a pull request, automated type checks, lint and tests (including real browser tests), and is deployed by the pipeline. Here is the process.",
    date: "2026-12-18",
    minutes: 4,
    answer:
      "Each change is a pull request. Typecheck, lint and the unit tests run, then the server tests run on four parallel runners, including headless-browser tests of the interactive pages. When a change is merged to main and the checks pass, the pipeline deploys the Fitwell server and this website to Cloudflare.",
    body: [
      { t: "p", text: "Fitwell handles health data, so the release process is deliberately boring: small changes, automated checks, and one path to production." },
      { t: "h2", text: "1. A small pull request" },
      { t: "p", text: "Changes are shipped one at a time, each with a plain description of what changed and why. A new feature that touches data gets a database migration, and the export and account-deletion tools are updated to cover it." },
      { t: "h2", text: "2. Automated checks" },
      { t: "ul", items: [
        "Typecheck and lint across every part of the repository.",
        "Unit tests for the shared logic: calorie maths, progression, streaks, food search.",
        "The server tests, split across four runners that run side by side. They include tests that open the real workout player and dashboards in a headless Chromium browser. On 18 December the split was rebalanced by measured test duration to make them faster.",
        "Tests that check the public tool list: this website's Tools page fails the build if a tool is added, renamed or removed without the page being updated.",
      ] },
      { t: "p", text: "Third-party actions in the pipeline are pinned to exact commits, and dependency updates arrive as their own pull requests." },
      { t: "h2", text: "3. Deploy" },
      { t: "p", text: "When a change is merged to the main branch and the checks pass, the deploy step publishes the Fitwell server and then this website, one deploy at a time so two releases never overlap. Both run on Cloudflare, with the database restricted to the EU. The site is built as plain prerendered files with a strict content security policy." },
      { t: "h2", text: "4. Directory reviews" },
      { t: "p", text: "Listing in ChatGPT involved an external review of its own. Reviewers sign in to a demo account with sample data, and their feedback (for example about how each tool is labelled read-only or destructive) became regular changes through the same process. See the full story in the ChatGPT review post." },
      { t: "h2", text: "Rolling out new features" },
      { t: "p", text: "Some features are switched on only when their configuration is present. For example, the chat coach's tools are registered only where a chat app is set up, so existing listings keep the tools they were approved with until the feature is turned on." },
    ],
  },
  {
    slug: "fitwell-in-chatgpt-the-review-step-by-step",
    tag: "Release notes",
    title: "Fitwell in ChatGPT: what the review asked for, step by step",
    description:
      "From the first submission on 27 October to the public ChatGPT listing: the category, tool hints, screenshots and developer name that reviewers asked us to change.",
    date: "2026-12-11",
    minutes: 4,
    answer:
      "Fitwell was first submitted to ChatGPT's plugin directory on 27 October 2026 and went through several review rounds: tool hints had to match behaviour, the category had to be Productivity, screenshots had to be removed from the manifest and the developer name had to match a verified individual. By 11 December the website linked to the ChatGPT listing.",
    body: [
      { t: "p", text: "Getting into a directory is a release in its own right. This is what happened, in order, and what changed in Fitwell as a result." },
      { t: "h2", text: "27 October: the first package" },
      { t: "p", text: "A submission package with terms, a support page, a domain challenge, a manifest, test cases and a walkthrough video. The portal refused the Health & Fitness category, so Fitwell was listed under Productivity. The scan wanted every tool to say whether it only reads, whether it can be destructive and whether it reaches outside Fitwell, so those hints were added to every tool in one place. Invitation tools became one tool per operation, and tools that send emails were marked destructive, because an email cannot be unsent." },
      { t: "h2", text: "10 November: hints must match behaviour" },
      { t: "p", text: "The first submission was rejected because some hints did not match what the tools do. Six more tools that overwrite or expose saved data were marked destructive, the profile tool stopped claiming to be read-only (it records a setup flag on a new account's first call), and a new test calls every read-only tool against a fresh database and fails if any row changes. Every hint is now explained in a document kept with the package." },
      { t: "h2", text: "23 November: a name reviewers could verify" },
      { t: "p", text: "Version 0.1.1 was rejected because the developer name \"Fitwell\" could not be linked to the verified individual on the account. Version 0.1.2 names Andrii Balokha as developer and author, and the terms, privacy notice, support page and website footers say who operates Fitwell. The portal also refused a screenshots field in the manifest, so it was removed and the package check now fails if it returns. Three coaching tools were marked destructive." },
      { t: "h2", text: "11 December: listed" },
      { t: "p", text: "The website now links to the ChatGPT listing, and ChatGPT is marked as shipped on the roadmap. You can add Fitwell from ChatGPT without pasting a connector address." },
      { t: "h2", text: "What stayed the same" },
      { t: "p", text: "Sign-in is by emailed code, health data is stored in the EU, and you can export or delete everything by asking your assistant." },
    ],
  },
  {
    slug: "release-notes-3-november-2026",
    tag: "Release notes",
    title: "Release notes, 3 November 2026: friends, Today view, households, restaurant estimates and injuries",
    description:
      "Friends with per-kind consent, nicknames, a crew feed with kudos, email digests, a Today view, household meal plans, restaurant calorie ranges and injury-aware workouts.",
    date: "2026-11-03",
    minutes: 5,
    answer:
      "On 3 November 2026 Fitwell added friends (nothing is shared until you say yes, per kind of data), sending templates and recipes, a crew feed with kudos, opt-in email digests, a Today view, household meal plans, restaurant meals logged as calorie ranges and injuries that steer workouts.",
    body: [
      { t: "h2", text: "Friends, with consent per kind of data" },
      { t: "p", text: "Connecting with a friend shares nothing. Each kind of data (workouts, consistency, templates, body) is a separate yes per friend and one way, and every grant and withdrawal is recorded. Nicknames are unique across Fitwell, so you can find a friend by nickname instead of sharing an email address. Removing a friend stops all sharing between you." },
      { t: "ul", items: [
        "Send a saved workout template or a recipe to a friend. They get a copy when they accept it; it never replaces something of theirs.",
        "The crew feed shows friends' recent finished workouts and streaks, only for the kinds they share, with a kudos button. It never shows weights, reps, calories or body data.",
        "Share cards: make a card from a milestone to post elsewhere.",
      ] },
      { t: "h2", text: "A Today view" },
      { t: "p", text: "One screen for what is left: calories and protein against your goals, planned meals with a one-tap \"eaten\", foods you eat often to log again, water and steps, and the training you have done with a suggested workout. A water goal can be saved and shows as a bar." },
      { t: "h2", text: "Meals out as ranges" },
      { t: "p", text: "A restaurant meal is logged as a range (say 600 to 900 calories) with best guesses for the macros. The middle is stored and marked as an estimate, and the weekly review says what share of your calories were estimated." },
      { t: "h2", text: "Households" },
      { t: "p", text: "Friends who cook together can share one meal plan and one grocery list, each with their own portion. Goals, allergies and the food log are never shared, and each person's own week is checked against their own allergies." },
      { t: "h2", text: "Injuries" },
      { t: "p", text: "Tell your assistant about an injury and exercises that load that area are flagged with the reason, and swaps rank the unflagged ones first. A flag never says an exercise is safe or unsafe." },
      { t: "h2", text: "Email digests, opt-in" },
      { t: "p", text: "A Sunday summary of your week and one reminder after three quiet days, both off until you turn them on, sent in your own evening, each with an unsubscribe link." },
      { t: "p", text: "This website also got its Tools page the same day, explaining every tool." },
    ],
  },
  {
    slug: "release-notes-4-to-11-november-2026",
    tag: "Release notes",
    title: "Release notes, 4 to 11 November 2026: household portions and a rebuilt 3D figure",
    description:
      "Household members see each other's portions, the Today workout button names the template, tool hints are corrected, and the 3D exercise figure is rebuilt with 29 muscle parts.",
    date: "2026-11-11",
    minutes: 3,
    answer:
      "Between 4 and 11 November 2026 Fitwell showed household members' portions side by side, made the Today workout button start exactly the suggested template, corrected tool hints after review feedback and rebuilt the 3D exercise figure with 29 muscle parts.",
    body: [
      { t: "ul", items: [
        "4 November: a household's week shows each member's name and portion with each meal's calories at that portion, and nothing else about them.",
        "4 November: the Today view's suggested-workout button names the template, so the assistant starts exactly that one.",
        "4 November: the public roadmap gained its next phase: programs, challenges, strength mode and muscle verdicts.",
        "10 November: tool hints corrected to match behaviour after ChatGPT review feedback (see the ChatGPT review post).",
        "11 November: the 3D figure in exercise guides was rebuilt. Hands now grip handles and lie flat in a push-up, main and helping muscles are clearly different with crisp outlines, elbows and knees bend about their own hinge, and the body has 29 muscle parts.",
      ] },
    ],
  },
  {
    slug: "release-notes-23-november-2026-coaching",
    tag: "Release notes",
    title: "Release notes, 23 November 2026: a friend can coach a friend",
    description:
      "Coach and trainee: assign workouts and programs, send food targets and meal plans, and see what was done, with the trainee in control of what is shared.",
    date: "2026-11-23",
    minutes: 3,
    answer:
      "On 23 November 2026 Fitwell added coaching between friends: a coach can assign workouts, programs, calorie and macro targets and meal plans, and the trainee decides what the coach sees.",
    body: [
      { t: "ul", items: [
        "A friend offers to coach a friend; the trainee accepts once and chooses whether the coach also sees sets, effort and notes of assigned workouts.",
        "An assigned workout waits on the trainee's Today view and opens in their own player with weights from their own history.",
        "Food is a separate yes. With it, a coach sees daily calorie and macro totals for up to 14 days, never food names, amounts or meals.",
        "Target proposals change nothing until the trainee takes them.",
        "Programs can be assigned as a whole and accepted as the trainee's own.",
        "A coach roster shows each trainee's assigned-versus-done share and what is overdue, and an optional Monday email summarises trainees.",
      ] },
      { t: "p", text: "Either side can end coaching at any time, and ending the friendship ends it too. Everything is covered by export and account deletion." },
    ],
  },
  {
    slug: "release-notes-11-december-2026-open-sign-up-and-chat-coach",
    tag: "Release notes",
    title: "Release notes, 11 December 2026: open sign-up and the first chat coach",
    description:
      "The waiting list is gone: anyone can sign up with an emailed code. Also new: a first version of a chat coach that starts with Telegram.",
    date: "2026-12-11",
    minutes: 3,
    answer:
      "On 11 December 2026 Fitwell opened sign-up to everyone and removed the waiting list. An account is created only once the emailed code is proven, with a robot check and rate limits. The first version of a chat coach, starting with Telegram, also landed.",
    body: [
      { t: "h2", text: "Open sign-up" },
      { t: "ul", items: [
        "Anyone can start a sign-in. An address with no account gets the same page and email as one that has, so nobody can use the form to find out who has an account.",
        "No account exists until the code is proven.",
        "A robot check protects the email step, and there are limits per address, per network and per day.",
        "The invitation tools and request-access page were removed.",
      ] },
      { t: "h2", text: "The chat coach, first version" },
      { t: "p", text: "A coach you can talk to in a chat app, starting with Telegram, that uses the same tools as the connector, shows the interactive pages in a Mini App and asks before anything that could overwrite or remove data. It is offered only where a chat app is set up, so existing listings are unchanged." },
      { t: "p", text: "The website also linked to the ChatGPT listing the same day." },
    ],
  },
  {
    slug: "release-notes-18-december-2026",
    tag: "Release notes",
    title: "Release notes, 18 December 2026: Telegram commands, your own API key and allergy fixes",
    description:
      "Start a workout with /workout, see your week with /week, bring your own API key for the chat coach, and a fix for matching plural allergies.",
    date: "2026-12-18",
    minutes: 3,
    answer:
      "On 18 December 2026 Fitwell added /workout and /week to the Telegram coach, let people add their own Anthropic API key for the chat coach with /key (stored encrypted), fixed allergy matching so a plural allergy such as \"peanuts\" matches a singular food name, and sped up automated tests.",
    body: [
      { t: "ul", items: [
        "/workout opens the workout player in the Mini App; /week shows the weekly review.",
        "/key opens a one-time page that checks your own Anthropic key with one call and stores it encrypted, showing only the last four characters. A key pasted into the chat is deleted.",
        "Allergies: a plural allergy now matches a singular food name.",
        "People who are not connected to the bot are told so every time, and failed sends are logged.",
        "The coach now always includes your allergies and dislikes with each turn and always answers in words after running a tool, following the first automated evaluations on a smaller model.",
        "Tests: the server test suite runs its shards side by side and retries a timing flake once.",
      ] },
    ],
  },
];

/** Newest first. */
export const POSTS: Post[] = [...ALL].sort((a, b) => b.date.localeCompare(a.date));

export const postBySlug = (slug: string) => POSTS.find((p) => p.slug === slug);

export const fmtDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
