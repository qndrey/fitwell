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
  tag?: "Guide" | "Release notes" | "News";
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

/** The post's picture (1200x630, made by scripts/make-post-images.mjs from the real screenshots, or by scripts/make-paper-images.mjs in the paper style): sharing card and header image. */
export const postImage = (slug: string, dark = false) => `/blog/${slug}${dark ? "-dark" : ""}.jpg`;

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
      { t: "p", text: "Fitwell turns weight change into calories with the usual rule of thumb (about 7,700 kcal per kg) and looks at the trend of your weigh-ins, so one salty dinner or a hydration swing does not move the answer much. Days where you logged less than half of your usual intake are left out, because a forgotten dinner would otherwise look like a slow metabolism." },
      { t: "h2", text: "What you need to give it" },
      { t: "ul", items: [
        "At least 10 days of counted food logs.",
        "At least 4 weigh-ins spread across at least 10 days.",
        "Honest logging. The result is only as good as the intake numbers, which is why estimates for restaurant meals are marked and counted in your weekly review.",
      ] },
      { t: "p", text: "Until you have that, Fitwell uses a standard formula and says so. Once there is enough data it shows the measured number and suggests targets from it." },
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
      { t: "p", text: "Leave the weights out and Fitwell fills them in from your history. The assistant opens the workout player with big buttons for sets and reps, a rest timer, warm-up ramps and plates per side. Your results and any personal records fill in while you train, and when you finish you can send the summary to the assistant." },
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
      { t: "p", text: "Setup takes a few minutes: see the setup guide, then say hello." },
      { t: "say", text: "Set up my Fitwell profile" },
    ],
    faq: [
      { q: "What does MCP stand for?", a: "Model Context Protocol, an open standard for connecting AI assistants to tools and data." },
      { q: "Which assistants support MCP connectors?", a: "Claude, ChatGPT and Cursor can all use remote MCP servers; Fitwell works in all three." },
    ],
  },
  // ---- Plain-language posts about where the data lives and the open code ----
  {
    slug: "fitwell-is-open-to-everyone",
    tag: "News",
    title: "Fitwell is open to everyone: no invite, no waiting list",
    description:
      "Anyone can now use Fitwell. Add the connector, sign in with an emailed code and start talking. Your records are stored in the EU.",
    date: "2026-12-19",
    minutes: 3,
    answer:
      "Fitwell is open to everyone. There is no invitation and no waiting list: add the connector to Claude, ChatGPT or Cursor, sign in with the six-digit code emailed to you and your account is created.",
    body: [
      { t: "p", text: "Until recently Fitwell was invite-only. Since 11 December 2026 it is not: anyone can sign up, with no invitation to ask for and no one to approve you." },
      { t: "h2", text: "How to join" },
      { t: "ol", items: [
        "Add the Fitwell connector in your assistant. In Claude: Settings, Connectors, Add custom connector, and paste https://mcp.fitwell.fyi/mcp. In ChatGPT, add Fitwell from its listing.",
        "Sign in. Enter your email, tick the consent box and type the six-digit code we send you. No password.",
        "Say \"Set up my Fitwell profile\" and start talking.",
      ] },
      { t: "p", text: "The setup guide walks through each step and the fixes for the usual hiccups." },
      { t: "h2", text: "What you get" },
      { t: "ul", items: [
        "Food and macros from plain-language descriptions, with a real food database behind them.",
        "Workouts you start from the chat, with weights that follow your history.",
        "A calorie goal that can be measured from your own logs, meal plans with a shopping list, and a weekly review.",
        "Optional friends, streaks and coaching, where nothing is shared unless you say yes.",
      ] },
      { t: "h2", text: "Is it safe to open the doors?" },
      { t: "ul", items: [
        "An account is created only after you prove the email address is yours by typing the code, so nobody can sign up with someone else's address.",
        "A robot check and limits protect the sign-in form from spam.",
        "Your records are stored in the EU, never sold or shared, and you can export or delete everything by asking your assistant. Read where your data is stored.",
        "The code is public and open source, so you can check all of this yourself.",
      ] },
      { t: "h2", text: "Tell us what you think" },
      { t: "p", text: "Early access means rough edges. If something does not work or you want a feature, write to hello@fitwell.fyi. A real person reads it." },
    ],
    faq: [
      { q: "Do I need an invitation to use Fitwell?", a: "No. Sign-up has been open to everyone since 11 December 2026." },
      { q: "Is there a waiting list?", a: "No. Your account is created when you type the code emailed to you." },
    ],
  },
  {
    slug: "where-your-fitwell-data-is-stored",
    title: "Where your Fitwell data is stored, and who handles it",
    description:
      "Your food, workouts and weight are health data. Here is, in plain words, where Fitwell keeps them (in the EU, on Cloudflare), which other companies touch them, and how to take them back.",
    date: "2026-12-19",
    minutes: 5,
    answer:
      "Fitwell keeps your records in a database on Cloudflare that is restricted to the EU. They are never sold or shared, and not used for ads, analytics or AI training by Fitwell. The only other companies involved are the one that sends your sign-in emails (Resend), a robot check on the sign-in form (Cloudflare Turnstile) and the food lookup service Open Food Facts, which only receives search words or barcodes. You can export or delete everything by asking your assistant.",
    body: [
      { t: "p", text: "Food, weight, workouts, sleep and allergies are health data, so it is fair to ask exactly where they go. This page answers that without jargon. The official version is the privacy notice, linked at the bottom." },
      { t: "h2", text: "Who is responsible" },
      { t: "p", text: "Fitwell is run by one person, Andrii Balokha, as an individual developer. He decides how your data is used. There is no big company behind it, and no investors who want your data." },
      { t: "h2", text: "What is stored" },
      { t: "ul", items: [
        "Your email address.",
        "What you choose to tell your assistant to save: your profile (time zone, sex, birth year, height, weight, activity level, equipment, diet and allergies) and goals.",
        "The foods you log, your own foods, recipes, meal plans and shopping lists.",
        "Workouts, templates and notes, plus any injury you ask it to remember. Injuries are used only to flag exercises for you and are never shown to friends.",
        "Weigh-ins, measurements, sleep, steps, water and the written weekly or monthly reviews.",
      ] },
      { t: "h2", text: "Where it is stored" },
      { t: "p", text: "In a database run by Cloudflare, set up so that the data stays in the European Union. The saved conversation history of the optional chat coach is kept in the same EU region. Cloudflare also runs the Fitwell server and this website." },
      { t: "h2", text: "Who else is involved" },
      { t: "ul", items: [
        "Your assistant company. What you type in the chat is handled by Anthropic (Claude) or OpenAI (ChatGPT) under your own account with them. Fitwell stores its records separately.",
        "Resend sends the sign-in codes and the optional summary emails, so it sees the address and the message.",
        "Cloudflare Turnstile is a robot check on the sign-in form. It sees your browser and network address and sets no tracking cookies.",
        "Open Food Facts answers lookups for packaged foods. It receives only the search words or the barcode, never who asked.",
        "Sign-in sessions use Cloudflare's worldwide storage, which holds no health data.",
        "If you use the chat coach with your own Anthropic API key, that key is stored encrypted and your messages go to Anthropic under it.",
      ] },
      { t: "h2", text: "How long it is kept" },
      { t: "ul", items: [
        "Your records stay until you delete them: one item at a time, or everything with your account.",
        "Sign-in records are deleted after 30 days.",
        "Your sign-in stays valid while you use Fitwell and expires after 60 days without use.",
        "Recent food-lookup results are cached for up to 7 days, with no link to you.",
      ] },
      { t: "h2", text: "What Fitwell does not do" },
      { t: "p", text: "No ads. No analytics. No selling or sharing your data. No AI training by Fitwell." },
      { t: "h2", text: "Taking it back" },
      { t: "p", text: "Ask your assistant to export everything, or to delete your account. Deleting erases everything immediately and signs you out everywhere." },
      { t: "say", text: "Export all my Fitwell data." },
      { t: "p", text: "Friends and coaches only ever see what you explicitly share, one kind of data at a time, and it stops the moment you withdraw it. You can read the full privacy notice at mcp.fitwell.fyi/privacy, and because the code is public you can check how it works for yourself." },
    ],
    faq: [
      { q: "Where is my Fitwell data stored?", a: "In a Cloudflare database restricted to the European Union." },
      { q: "Does Fitwell sell my data?", a: "No. It is never sold or shared, and not used for ads, analytics or AI training by Fitwell." },
      { q: "Can I delete my data?", a: "Yes. Ask your assistant to delete your account and everything is erased immediately." },
    ],
  },
  {
    slug: "fitwell-is-open-source",
    title: "Fitwell is open source: read it, fork it, make it your own",
    description:
      "Fitwell's code is public on GitHub under the MIT license. Anyone can check how it works, run their own copy or build something different from it.",
    date: "2026-12-19",
    minutes: 3,
    answer:
      "Yes. Fitwell's code is public on GitHub at github.com/qndrey/fitwell under the MIT license, which means anyone can read it, copy it, change it, run their own version and even build a product on it, as long as they keep the copyright notice.",
    body: [
      { t: "p", text: "A health app asks for a lot of trust. Instead of asking you to take our word for it, the whole project is public: the server behind the connector, this website, and the food and exercise logic." },
      { t: "h2", text: "What that lets you do" },
      { t: "ul", items: [
        "Check the claims. Wondering how your calorie goal is worked out, what is shared with friends, or what gets deleted when you delete your account? It is all in the code, and anyone can read it.",
        "Fork it. A fork is your own copy. Want a version for a gym, a coaching business, a different language or different food data? Take it and change it.",
        "Run your own. You can host a private copy so your data lives wherever you choose. It needs some technical comfort and an account with Cloudflare, where Fitwell runs.",
        "Suggest improvements. Spotted a bug or want a feature? Open an issue or a pull request on GitHub.",
      ] },
      { t: "h2", text: "The license" },
      { t: "p", text: "Fitwell uses the MIT license, one of the simplest and most permissive. In short: do what you like with it, keep the copyright notice, and there is no warranty. The food and exercise datasets it uses keep their own licenses, which ask for credit: Frida (CC BY 4.0) and Open Food Facts (ODbL)." },
      { t: "h2", text: "Where to find it" },
      { t: "p", text: "github.com/qndrey/fitwell. The README explains what is where. If you just want to use Fitwell, you do not need any of this: add the connector and say hello." },
      { t: "note", text: "Fitwell is an independent project and is not affiliated with Anthropic or OpenAI." },
    ],
    faq: [
      { q: "Is Fitwell open source?", a: "Yes, under the MIT license." },
      { q: "Can I fork Fitwell and build my own app from it?", a: "Yes. The MIT license allows it, including commercial use, as long as you keep the copyright notice." },
      { q: "Where is the code?", a: "github.com/qndrey/fitwell" },
    ],
  },
  // ---- History and release notes, dated by the day each change went live. Kept short and in plain words. ----
  {
    slug: "fitwell-timeline-october-to-december-2026",
    tag: "Release notes",
    title: "Fitwell timeline: what we shipped from October to December 2026",
    description:
      "A dated timeline of what Fitwell added: ChatGPT, friends, the Today screen, coaching, open sign-up, a chat coach and a new workout player.",
    date: "2026-12-18",
    updated: "2026-12-28",
    minutes: 3,
    answer:
      "Between 27 October and 28 December 2026 Fitwell went from a first submission to ChatGPT to sign-up open for everyone, adding friends, a Today screen, shared meal plans, restaurant estimates, injury-aware workouts, coaching, a Telegram chat coach and a workout player that shows your results as you train.",
    body: [
      { t: "p", text: "Fitwell is a fitness and nutrition coach that lives inside your AI assistant. Here is what arrived, and when." },
      { t: "h2", text: "October 2026" },
      { t: "ul", items: [
        "16 October: the earlier local-only web app was retired and Fitwell became a connector for Claude and ChatGPT. Old backups can still be imported.",
        "27 October: Fitwell was submitted to ChatGPT.",
      ] },
      { t: "h2", text: "November 2026" },
      { t: "ul", items: [
        "3 November: friends, sending workouts and recipes to a friend, a feed of friends' workouts with kudos, optional email summaries, the Today screen, meals out logged as calorie ranges, injuries that steer your workouts, and shared meal plans for people who cook together.",
        "4 to 11 November: shared plans show each person's portion, and the 3D exercise figure was rebuilt to show muscles more clearly.",
        "23 November: a friend can coach a friend.",
      ] },
      { t: "h2", text: "December 2026" },
      { t: "ul", items: [
        "11 December: sign-up opened to everyone with no waiting list. Fitwell's ChatGPT listing went on the website. A first chat coach arrived, starting with Telegram.",
        "18 December: new Telegram commands, the option to use your own API key for the chat coach, and a fix to allergy warnings.",
        "27 and 28 December: live results in the workout player, sets and exercises you can add while you train, a week view, a barcode scanner and skills for your assistant.",
      ] },
      { t: "p", text: "Fitwell is also open source, so you can follow every change on GitHub." },
    ],
  },
  {
    slug: "fitwell-in-chatgpt-the-review-step-by-step",
    tag: "Release notes",
    title: "Fitwell is in ChatGPT: how we got listed",
    description:
      "Fitwell was submitted to ChatGPT on 27 October 2026 and listed by 11 December. What the review asked for along the way.",
    date: "2026-12-11",
    minutes: 2,
    answer:
      "Fitwell was submitted to ChatGPT on 27 October 2026 and went through a few review rounds before being listed. By 11 December the website linked to the ChatGPT listing, so you can add Fitwell from ChatGPT without pasting anything.",
    body: [
      { t: "p", text: "Getting listed meant a review by OpenAI, and the reviewers asked for a few things. That is the point of a review, and each one made Fitwell clearer." },
      { t: "ul", items: [
        "27 October: first submission, with terms, a support page and a demo video. The fitness category was refused, so Fitwell is listed under Productivity.",
        "10 November: reviewers asked that each action be labelled honestly as read-only or as something that changes or removes data, and that the labels match what Fitwell really does. We corrected several.",
        "23 November: the developer name had to match a verified person, so the listing and the website now name Andrii Balokha as the person who runs Fitwell.",
        "11 December: the website links to the ChatGPT listing.",
      ] },
      { t: "p", text: "Nothing about how your data is handled changed because of the review. Records stay in the EU and you can export or delete them any time." },
    ],
  },
  {
    slug: "release-notes-3-november-2026",
    tag: "Release notes",
    title: "What's new, 3 November 2026: friends, a Today screen, shared meal plans and more",
    description:
      "Friends who share only what you allow, a Today screen, shared meal plans, restaurant meals as calorie ranges, injuries that steer workouts and optional email summaries.",
    date: "2026-11-03",
    minutes: 3,
    answer:
      "On 3 November 2026 Fitwell added friends (nothing is shared unless you say yes, one kind of data at a time), a Today screen, shared meal plans, restaurant meals logged as calorie ranges, injuries that steer your workouts and optional email summaries.",
    body: [
      { t: "h2", text: "Friends, on your terms" },
      { t: "p", text: "Connecting with a friend shares nothing by itself. Workouts, consistency, templates and body data are each a separate yes, per friend. Friends find each other by nickname, so no one has to share an email address. You can send a friend a workout or a recipe, and see a feed of their finished workouts and streaks with a kudos button. It never shows weights, calories or body data." },
      { t: "h2", text: "Today" },
      { t: "p", text: "One screen for what is left today: calories and protein against your goals, planned meals you can tick off, foods you eat often to log again in one tap, water and steps, and a suggested workout." },
      { t: "h2", text: "Meals out" },
      { t: "p", text: "A restaurant meal is logged as a range, such as 600 to 900 calories, and marked as an estimate. Your weekly review says how much of your week was estimated." },
      { t: "h2", text: "Cooking together" },
      { t: "p", text: "Friends who cook together can share one meal plan and one shopping list, each with their own portion. Goals, allergies and food logs are never shared." },
      { t: "h2", text: "Injuries" },
      { t: "p", text: "Tell your assistant about an injury and exercises that load that area are flagged, with swaps offered. A flag never claims an exercise is safe or unsafe." },
      { t: "h2", text: "Email summaries, only if you want them" },
      { t: "p", text: "A Sunday summary of your week and one reminder after a few quiet days, both off until you turn them on, each with an unsubscribe link." },
    ],
  },
  {
    slug: "release-notes-4-to-11-november-2026",
    tag: "Release notes",
    title: "What's new, 4 to 11 November 2026: shared portions and a clearer 3D figure",
    description:
      "Shared meal plans show each person's portion, the Today screen starts the workout it suggests, and the 3D exercise figure was rebuilt.",
    date: "2026-11-11",
    minutes: 2,
    answer:
      "Between 4 and 11 November 2026 shared meal plans began showing each person's portion, the Today screen started starting exactly the workout it suggests, and the 3D exercise figure was rebuilt to show muscles and hand grips more clearly.",
    body: [
      { t: "ul", items: [
        "4 November: a shared week shows each member's portion and the calories at that portion, and nothing else about them.",
        "4 November: the suggested workout on Today names the workout, so the assistant starts exactly that one.",
        "11 November: the 3D figure in exercise guides was rebuilt. Hands now grip handles properly, main and helping muscles are clearly different, and elbows and knees bend the way real ones do.",
      ] },
    ],
  },
  {
    slug: "release-notes-23-november-2026-coaching",
    tag: "Release notes",
    title: "What's new, 23 November 2026: a friend can coach a friend",
    description:
      "Coaching between friends: assign workouts and programs, suggest food targets and meal plans, and see what was done. The person being coached stays in control.",
    date: "2026-11-23",
    minutes: 2,
    answer:
      "On 23 November 2026 Fitwell added coaching between friends: a coach can assign workouts and programs and suggest calorie targets and meal plans, and the person being coached decides what the coach sees.",
    body: [
      { t: "ul", items: [
        "A friend offers to coach; you accept once and choose whether they also see the details of your assigned workouts.",
        "Assigned workouts wait on your Today screen and use weights from your own history.",
        "Food is a separate yes. With it, a coach sees only daily calorie and macro totals, never what you ate.",
        "Suggested targets change nothing until you accept them.",
        "Either of you can end it at any time.",
      ] },
    ],
  },
  {
    slug: "release-notes-11-december-2026-open-sign-up-and-chat-coach",
    tag: "Release notes",
    title: "What's new, 11 December 2026: sign-up is open and a chat coach arrives",
    description:
      "No more waiting list: anyone can sign up with an emailed code. Also new, a first chat coach that starts with Telegram.",
    date: "2026-12-11",
    minutes: 2,
    answer:
      "On 11 December 2026 Fitwell opened sign-up to everyone and removed the waiting list. You sign in with a code sent to your email. A first version of a chat coach, starting with Telegram, also arrived.",
    body: [
      { t: "ul", items: [
        "Sign-up is open. Enter your email, type the code we send and your account is created. No waiting list, no password.",
        "A robot check and limits on the sign-in form keep spam out.",
        "A first chat coach, starting with Telegram, that can do what the connector does and asks before it changes or removes anything. It is switched on only where a chat app is set up.",
        "The website links to the ChatGPT listing.",
      ] },
    ],
  },
  {
    slug: "release-notes-18-december-2026",
    tag: "Release notes",
    title: "What's new, 18 December 2026: Telegram commands, your own API key and a safer allergy check",
    description:
      "Start a workout with /workout, see your week with /week, use your own API key for the chat coach, and a fix to allergy warnings.",
    date: "2026-12-18",
    minutes: 2,
    answer:
      "On 18 December 2026 Fitwell added /workout and /week to the Telegram coach, let people use their own Anthropic API key for the chat coach, and fixed allergy warnings so a plural allergy such as peanuts matches a single food name.",
    body: [
      { t: "ul", items: [
        "/workout opens your workout and /week shows your weekly review.",
        "You can add your own Anthropic API key for the chat coach. It is stored encrypted, only the last four characters are ever shown, and a key pasted into the chat is deleted.",
        "Allergy warnings are better: an allergy written in the plural now matches foods named in the singular.",
        "The coach now keeps your allergies and dislikes in mind on every message and always answers in words after it does something.",
      ] },
    ],
  },
  {
    slug: "release-notes-28-december-2026-workout-player",
    tag: "Release notes",
    title: "What's new, 28 December 2026: live results in the workout player, a week view and a barcode scanner",
    description:
      "See your results while you train, add sets and exercises as you go, open your whole week on one screen and scan a barcode with your camera.",
    date: "2026-12-28",
    minutes: 3,
    answer:
      "On 27 and 28 December 2026 Fitwell added live results and in-workout changes to the workout player, a week view with training, meals and shopping, a barcode scanner on the Today screen, and skills that teach your assistant how to use Fitwell.",
    body: [
      { t: "h2", text: "Your results while you train" },
      { t: "p", text: "The first card of the workout player now fills in as you go: a 3D body coloured by the sets you have done, every exercise with its sets, how it compares with last time, and new bests. When you are done, the same card is your report." },
      { t: "h2", text: "Change the workout as you go" },
      { t: "ul", items: [
        "Add a set or an exercise, change the order, or take out an exercise you have not started.",
        "In full screen the main button stays in one place, and Start opens full screen on a phone where the app allows it.",
        "If Fitwell does not know a weight yet, it asks instead of guessing.",
        "Finishing saves the workout. Sending the summary to your assistant is a separate button.",
      ] },
      { t: "h2", text: "Your week on one screen" },
      { t: "p", text: "Three tabs for one week: your workouts and what you trained, your meals with what to cook in one go, and the shopping list." },
      { t: "say", text: "Show me my week." },
      { t: "h2", text: "Scan a barcode" },
      { t: "p", text: "Open Today, point your camera at a package, set the grams and it is logged. The barcode is read on your device: no picture is kept or sent. The product is looked up in Open Food Facts." },
      { t: "h2", text: "Also new" },
      { t: "ul", items: [
        "The exercise figure shows the whole barbell from every side.",
        "Skills: Fitwell now gives assistants that support it short guides for logging food, training, planning a week, reviews, friends and coaching. There is nothing to set up.",
        "Sets you log on a bad connection are kept and saved when it comes back.",
      ] },
    ],
  },
  {
    slug: "fitwell-is-made-of-paper-now",
    tag: "News",
    title: "Fitwell is made of paper now",
    description:
      "The website has a new look: a paper gym, crooked headlines and a slightly clumsy paper person. Here is what moved, what got fixed and what stayed the same.",
    date: "2026-12-29",
    minutes: 2,
    answer:
      "On 29 December 2026 fitwell.fyi got a new look made of cut paper, a shorter home page, and new Help and Roadmap pages. The app inside ChatGPT and Claude, your account and your data did not change.",
    body: [
      { t: "p", text: "The old website was tidy, polite and looked like every other website. The new one has a paper gym, headlines that hang a little crooked, and me, in paper, carrying a cow. No real scissors were involved, and no real cow: the paper pictures are AI-generated." },
      { t: "h2", text: "Why paper" },
      { t: "p", text: "I am a single developer. There is no company behind Fitwell, no design team and no marketing department, and the website may as well look like it. The tape is visible, the strips are not quite straight and the paper person trips over a kettlebell. The numbers, the buttons and the privacy text are still perfectly straight." },
      { t: "p", text: "It is also why the pictures come from an AI image generator: one developer can build a workout player, but not a whole paper gym. The screens on the site are real screenshots of the app with made-up data, and the voice in the film is really mine." },
      { t: "h2", text: "What moved" },
      { t: "ul", items: [
        "Adding Fitwell is now the first thing on the home page. It used to be most of the way down.",
        "Questions and troubleshooting have their own Help page, and so does the roadmap. Old links still work.",
        "The walkthrough video and the small extras are on the Tools page.",
        "There is a 37-second film about one workout and two knees. It loads only if you press play, and you can read it instead.",
        "Switch to the dark theme and somebody turns off the lights in the gym.",
      ] },
      { t: "h2", text: "What got fixed on the way" },
      { t: "ul", items: [
        "The privacy text said that Anthropic handles what you say in the chat. That is only true if you use Claude. It now says that the company behind your assistant does, such as OpenAI or Anthropic.",
        "A wrong address used to show an empty page. Now it shows me falling over.",
        "In one draft I stood right in front of the calories. I have moved.",
      ] },
      { t: "h2", text: "What did not change" },
      { t: "p", text: "The app itself. Your workouts, your food log and your account are exactly where you left them, and there is nothing to update. The app will get some paper too, in small doses, because nobody needs a joke in the middle of a heavy set." },
      { t: "p", text: "If something on the new site looks more broken than intended, write to hello@fitwell.fyi. From here it can be hard to tell." },
    ],
  },
];

/** Newest first. */
export const POSTS: Post[] = [...ALL].sort((a, b) => b.date.localeCompare(a.date));

export const postBySlug = (slug: string) => POSTS.find((p) => p.slug === slug);

export const fmtDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
