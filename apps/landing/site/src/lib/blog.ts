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

export const POSTS: Post[] = [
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
];

export const postBySlug = (slug: string) => POSTS.find((p) => p.slug === slug);

export const fmtDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
