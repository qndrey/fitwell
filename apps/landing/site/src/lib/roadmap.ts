// The public roadmap, in plain words. The detailed plan lives in apps/mcp/ROADMAP.md; keep this in step with it.
// No dates on purpose: the order is the plan, the timing is not a promise.

export type ThemeId = "coaching" | "logging" | "streaks" | "friends" | "devices" | "hosts" | "start";
export type StageId = "shipped" | "next" | "then" | "after" | "later";
export type Status = "shipped" | "next" | "planned" | "exploring";

export const THEMES: { id: ThemeId; label: string }[] = [
  { id: "coaching", label: "Coaching" },
  { id: "logging", label: "Logging" },
  { id: "streaks", label: "Streaks" },
  { id: "friends", label: "Friends" },
  { id: "devices", label: "Your data" },
  { id: "hosts", label: "More chats" },
  { id: "start", label: "Getting started" },
];

export const STAGES: { id: StageId; label: string; sub: string; blurb: string }[] = [
  { id: "shipped", label: "Shipped", sub: "Live today", blurb: "Already in Fitwell. Ask your assistant to try any of it." },
  {
    id: "next",
    label: "Next",
    sub: "Finding Fitwell",
    blurb: "What is being built now: finding Fitwell in Claude.",
  },
  {
    id: "then",
    label: "Then",
    sub: "Your data",
    blurb: "Less typing: bring in steps, sleep, runs and your history from other apps.",
  },
  {
    id: "after",
    label: "After",
    sub: "Smarter coaching",
    blurb: "Vitamins and minerals, and coaching that notices how ready you are.",
  },
  { id: "later", label: "Later", sub: "Ideas we are exploring", blurb: "Good ideas that are not scheduled yet. They may change or never happen." },
];

export type RoadmapItem = {
  id: string;
  stage: StageId;
  theme: ThemeId;
  status: Status;
  title: string;
  summary: string;
  detail: string;
};

export const ITEMS: RoadmapItem[] = [
  // Shipped
  {
    id: "burn",
    stage: "shipped",
    theme: "coaching",
    status: "shipped",
    title: "Your real calorie burn",
    summary: "A goal based on what you actually burn, not a formula.",
    detail:
      "After a few weeks of logging and weigh-ins, Fitwell works out how much you burn, suggests a calorie goal for the pace you want and projects when you reach your goal weight. The assistant asks before changing anything.",
  },
  {
    id: "repeat",
    stage: "shipped",
    theme: "logging",
    status: "shipped",
    title: "Same breakfast as yesterday",
    summary: "Log a repeat meal, or a saved recipe, in one message.",
    detail: "Copy a whole day or one meal, or log a recipe by name. Allergy checks still run on copies.",
  },
  {
    id: "labels",
    stage: "shipped",
    theme: "logging",
    status: "shipped",
    title: "Label checks",
    summary: "Photographed nutrition labels get sanity-checked.",
    detail:
      "Impossible values are refused and a calories-versus-macros mismatch is flagged before the food is saved, so a misread label does not quietly skew your day.",
  },
  {
    id: "sets",
    stage: "shipped",
    theme: "coaching",
    status: "shipped",
    title: "Supersets, timed sets, warm-ups",
    summary: "The workout player grew up.",
    detail:
      "Supersets go round by round, timed sets count down, heavy lifts get a warm-up ramp and the plate calculator shows what to load on each side of your bar.",
  },
  {
    id: "swap",
    stage: "shipped",
    theme: "coaching",
    status: "shipped",
    title: "Swap an exercise",
    summary: "Machine busy? Get similar exercises for the same muscles.",
    detail: "Ranked by muscle and movement, within the equipment you have. Sets, reps and rest carry over.",
  },
  {
    id: "heatmap",
    stage: "shipped",
    theme: "coaching",
    status: "shipped",
    title: "Muscle map",
    summary: "A body coloured by how much each muscle is trained.",
    detail:
      "Hard sets per week against the usual 10 to 20, over 1, 4 or 12 weeks, with the numbers listed beside the colours, the change since the period before, and how many days since each muscle was last trained.",
  },
  {
    id: "sessions",
    stage: "shipped",
    theme: "logging",
    status: "shipped",
    title: "Whole-body sessions",
    summary: "Pilates, yoga, HIIT, CrossFit, Hyrox and functional training.",
    detail: "Log sessions that are not sets and reps, so they count in your week and your review.",
  },
  {
    id: "morning",
    stage: "shipped",
    theme: "logging",
    status: "shipped",
    title: "Morning brief",
    summary: "A daily summary from a scheduled assistant task.",
    detail: "Set it up once in your assistant and your day starts with what is left to eat and what is planned.",
  },
  {
    id: "player",
    stage: "shipped",
    theme: "coaching",
    status: "shipped",
    title: "A calmer workout player",
    summary: "One exercise per card, with the buttons where your thumb is.",
    detail:
      "The first card shows your results while you train, with the muscles worked on top. Swipe through each exercise, add sets or exercises and change the order as you go. The rest timer keeps running if the chat reloads, and a set that beats your best is called out as you log it.",
  },
  {
    id: "week-view",
    stage: "shipped",
    theme: "coaching",
    status: "shipped",
    title: "Your week on one screen",
    summary: "Workouts, meals and the shopping list on three tabs.",
    detail: "See what you planned and what you trained, what to cook in one go and what is left to buy, for this week and the next.",
  },
  {
    id: "barcode",
    stage: "shipped",
    theme: "logging",
    status: "shipped",
    title: "Scan a barcode",
    summary: "Point your camera at a package from the Today screen.",
    detail: "The barcode is read on your device and looked up in Open Food Facts. Set the grams and it is logged. No picture is kept or sent.",
  },
  {
    id: "effort",
    stage: "shipped",
    theme: "coaching",
    status: "shipped",
    title: "How hard it felt",
    summary: "Tap Easy, Solid, Hard or Max after a set, or ignore it.",
    detail: "Saved with the set and shown in your history and summary, so your assistant can see how close to the limit you trained.",
  },
  {
    id: "rpe",
    stage: "shipped",
    theme: "coaching",
    status: "shipped",
    title: "Loads that follow your effort",
    summary: "The effort you tap decides next time's weight.",
    detail:
      "When every set reaches its reps: all Easy adds two steps, Solid or Hard adds one, and a Max set keeps the weight. The reason comes with the suggestion, and skipping the taps keeps the usual rule.",
  },
  {
    id: "lift",
    stage: "shipped",
    theme: "coaching",
    status: "shipped",
    title: "Lift progress",
    summary: "One lift over time: estimated max, rep records and recent sessions.",
    detail: "Ask how your squat or bench is going and see the line, your best at 1, 3, 5 and 8 reps, and the last sessions.",
  },
  {
    id: "month",
    stage: "shipped",
    theme: "coaching",
    status: "shipped",
    title: "Week and month reviews",
    summary: "Your week or month against the one before, with notes from your assistant.",
    detail:
      "Calories eaten against burned, a day-by-day strip, training volume and a calendar of trained days. Your assistant writes a short training and nutrition note that stays with that review.",
  },
  {
    id: "extras",
    stage: "shipped",
    theme: "logging",
    status: "shipped",
    title: "Fibre, sugar and salt",
    summary: "More than calories and macros, where the food data has it.",
    detail:
      "Fibre, sugars, added sugar, saturated fat and salt are kept with each meal, with optional goals for fibre, saturated fat and added sugar. A total is shown as a minimum when some foods have no data.",
  },
  {
    id: "firstday",
    stage: "shipped",
    theme: "start",
    status: "shipped",
    title: "A guided first day",
    summary: "From signing in to goals, a first workout and a first meal, in one chat.",
    detail:
      "The first time you talk to Fitwell, your assistant does what you asked and then offers to set up your profile, suggested targets and a starting template. Skip any step, and it is never offered twice.",
  },
  {
    id: "request",
    stage: "shipped",
    theme: "start",
    status: "shipped",
    title: "Open sign-up",
    summary: "No waiting list: add the connector and sign in, and your account is made.",
    detail: "You prove the email address is yours with a code we send, and only then is an account created.",
  },

  // Next
  {
    id: "directory",
    stage: "next",
    theme: "start",
    status: "next",
    title: "Find Fitwell in Claude",
    summary: "A listing in Claude's connector directory, submitted and waiting for review.",
    detail: "So adding Fitwell is a click instead of a pasted address.",
  },
  {
    id: "friends",
    stage: "shipped",
    theme: "friends",
    status: "shipped",
    title: "Friends and nicknames",
    summary: "Connect by nickname, and choose what each friend can see.",
    detail:
      "Pick a nickname and share it instead of your email. Connecting shares nothing: for each friend you choose, one kind at a time, whether they see your workouts, your consistency, your templates or your body data, and you can take any of it back.",
  },
  {
    id: "streaks",
    stage: "shipped",
    theme: "streaks",
    status: "shipped",
    title: "Streaks that forgive",
    summary: "Weeks of training and days of logging, without punishing a rest week.",
    detail:
      "A training week counts when you hit your workout target. One rest or sick week in twelve, or a freeze you set for a holiday or an illness, keeps the streak. Logging counts any day with at least one meal, so partial days do not hurt. Ask for your streaks any time, with the next milestone and how far away it is.",
  },
  {
    id: "celebrate",
    stage: "shipped",
    theme: "streaks",
    status: "shipped",
    title: "Celebrations",
    summary: "A calm moment when you hit a milestone, once.",
    detail:
      "Seven weeks of training, thirty days of logging, goal weight reached. A quiet animation (still when you prefer reduced motion), what it took and what is next. No confetti, and never repeated.",
  },
  {
    id: "cards",
    stage: "shipped",
    theme: "streaks",
    status: "shipped",
    title: "Share cards",
    summary: "A picture of your milestone, if you want to post it.",
    detail:
      "Drawn on your own screen in feed, story or square sizes, light or dark. You choose the name and numbers. Weight is off unless you turn it on for that card, and nothing is posted for you.",
  },
  {
    id: "send",
    stage: "shipped",
    theme: "friends",
    status: "shipped",
    title: "Send a workout or recipe",
    summary: "Give a friend a copy of what works for you.",
    detail:
      "They get their own copy only when they accept, and it never replaces anything of theirs. Nothing else about you becomes visible. Sending a whole week's meal plan comes later.",
  },
  {
    id: "household",
    stage: "shipped",
    theme: "friends",
    status: "shipped",
    title: "Household meal plan",
    summary: "One plan and one shopping list for people who cook together.",
    detail: "Invite friends to a household of up to six. The plan and the shopping list are shared, and each person has their own portion. Goals, allergies and what you eat stay yours: you are warned about your own allergies only, and nobody can read anyone else's.",
  },
  {
    id: "digests",
    stage: "shipped",
    theme: "logging",
    status: "shipped",
    title: "Email digests",
    summary: "A Sunday summary, a nudge when you go quiet, and coaching reminders. Opt-in.",
    detail:
      "Each digest is a separate switch, off until you ask your assistant for it, with an unsubscribe link in every email. They say plainly what happened, never what you should have done. A morning reminder when a workout your coach assigned is due, and a Monday summary of their trainees for a coach, are two more switches.",
  },

  // Then
  {
    id: "health",
    stage: "then",
    theme: "devices",
    status: "planned",
    title: "Apple Health, without an app",
    summary: "Steps, sleep, heart rate and weight arrive on their own.",
    detail:
      "A private link only you hold, fed by the Health Auto Export app or an iOS Shortcut. It also carries Garmin, Oura and Whoop data that already syncs into Apple Health. Values you type always win over imported ones.",
  },
  {
    id: "strava",
    stage: "then",
    theme: "devices",
    status: "planned",
    title: "Strava",
    summary: "Runs and rides show up as cardio.",
    detail: "Connect once and your activities appear, with device calories when your watch recorded them.",
  },
  {
    id: "today",
    stage: "shipped",
    theme: "logging",
    status: "shipped",
    title: "Today view",
    summary: "What is left, what is planned and one-tap logging, on one screen.",
    detail:
      "Calories and protein left, today's planned meals with a one-tap eaten, the foods you eat often to log again, water and steps, and what you trained. Ask what is left today and it opens.",
  },
  {
    id: "creatine",
    stage: "shipped",
    theme: "logging",
    status: "shipped",
    title: "Creatine tracking",
    summary: "Log it in one tap, with a reminder on every food log until you do.",
    detail:
      "Say \"track my creatine, 5 g a day\" and each food log shows a short reminder until it is logged that day. Tap what you took, all at once or in several doses. The weekly review counts the days, and says when a small rise on the scale may be water. Off unless you ask, and Fitwell never tells you to take it or how much.",
  },
  {
    id: "restaurant",
    stage: "shipped",
    theme: "logging",
    status: "shipped",
    title: "Restaurant estimates",
    summary: "Eating out, with an honest range.",
    detail:
      "A meal out is logged as a range of calories, such as 600 to 900, and shown that way: the middle counts toward your day and it is marked as an estimate. The weekly review says how much of your calories were estimates.",
  },
  {
    id: "injuries",
    stage: "shipped",
    theme: "coaching",
    status: "shipped",
    title: "Injuries remembered",
    summary: "Tell your assistant once about a sore knee, not in every chat.",
    detail:
      "Saved only when you agree. Exercises that load that area are flagged in searches, workouts and templates, and swaps rank the others first. Fitwell does not diagnose, and this stays private like the rest of your health data: never shared with friends.",
  },
  {
    id: "mealplan",
    stage: "shipped",
    theme: "logging",
    status: "shipped",
    title: "Meal plan view",
    summary: "Your week of meals on one screen, to swap and repeat.",
    detail: "Swap a meal for a saved recipe, repeat a day and tick off what you ate, with the same goal and allergy checks as a plan made in chat. Ask to see your meal plan and it opens.",
  },
  {
    id: "import",
    stage: "then",
    theme: "devices",
    status: "planned",
    title: "Bring your history",
    summary: "Import from Hevy, Strong, MyFitnessPal and MacroFactor.",
    detail:
      "Upload the export file those apps give you. It is read in your browser, never pasted into the chat, and nothing already in Fitwell is overwritten. Exercises that do not match are listed for you to check.",
  },
  {
    id: "chatgpt",
    stage: "shipped",
    theme: "hosts",
    status: "shipped",
    title: "Works in ChatGPT",
    summary: "Fitwell is listed in ChatGPT and tested there.",
    detail: "Add it from ChatGPT's directory instead of pasting the connector address. Anyone can sign up.",
  },

  // After
  {
    id: "programs",
    stage: "shipped",
    theme: "coaching",
    status: "shipped",
    title: "Programs with deloads",
    summary: "Multi-week blocks that plan their own easy week.",
    detail: 'Make a block of weeks out of your saved workouts, with a deload every few weeks planned lighter. Starting a workout from the program says "Week 3, Day B". Percentage waves are not in yet.',
  },
  {
    id: "volume",
    stage: "shipped",
    theme: "coaching",
    status: "shipped",
    title: "Weekly volume ranges",
    summary: "A plain verdict for each muscle group.",
    detail: "The weekly review says where each muscle group is against the usual 10 to 20 sets a week and what changed. The muscle map also has a strength mode: did the lifts behind each muscle get stronger?",
  },
  {
    id: "micros",
    stage: "after",
    theme: "logging",
    status: "planned",
    title: "Micronutrients",
    summary: "Iron, B12, calcium and more. Protein by meal is in.",
    detail: "Fibre, sugar and salt are already tracked, and each day shows how your protein is spread over the meals. The food database has the vitamins and minerals too; they need to be added without making Fitwell slower.",
  },
  {
    id: "feed",
    stage: "shipped",
    theme: "friends",
    status: "shipped",
    title: "Crew feed",
    summary: "See friends' recent workouts and send kudos.",
    detail:
      "Only what each friend chose to share, as counts and names: no weights, no notes, and body weight is never in it. A workout where a friend beat their own best is marked by exercise name, never with numbers.",
  },
  {
    id: "challenges",
    stage: "shipped",
    theme: "friends",
    status: "shipped",
    title: "Challenges",
    summary: "Friendly, time-boxed and about consistency.",
    detail: "Count training days, protein days or steps days with friends, with only a few days a week counting so a rest day is free. Everyone sees one number per person, never weight, and each person gets one results email when it closes.",
  },

  {
    id: "coach",
    stage: "shipped",
    theme: "friends",
    status: "shipped",
    title: "Coach and trainee",
    summary: "A friend sends you workouts, programs, meal plans and targets, and sees how it went.",
    detail:
      "A friend offers to coach you; you accept and choose what they see. They assign a saved workout or a whole program, it shows on your Today (with their note in the player), and you run it with weights from your own history. If you ask for it, one morning email tells you when an assigned workout is due. They can also propose calorie and macro targets (nothing changes unless you accept) and send a week of meals, which is checked against your allergies. They always see whether a workout was done or skipped, and one roster shows a coach every trainee; the sets, effort and notes only if you said yes, and your daily calorie and macro totals only if you said yes separately (never what you ate). They never see your weight or other workouts. Either of you can end it at any time.",
  },

  // Later
  {
    id: "readiness",
    stage: "later",
    theme: "coaching",
    status: "exploring",
    title: "Readiness",
    summary: "Sleep, heart rate and a quick check-in suggest a lighter day.",
    detail: "Needs device data first.",
  },
  {
    id: "breaks",
    stage: "later",
    theme: "coaching",
    status: "exploring",
    title: "Diet breaks and refeeds",
    summary: "Planned pauses in long cuts.",
    detail: "Plus more 3D movements and a second body figure.",
  },
  {
    id: "devices",
    stage: "later",
    theme: "devices",
    status: "exploring",
    title: "Oura, Whoop, Withings, Polar",
    summary: "Connect directly instead of through Apple Health.",
    detail: "Garmin's official access needs business approval, so Garmin goes through Apple Health or Strava.",
  },
  {
    id: "buddy",
    stage: "later",
    theme: "friends",
    status: "exploring",
    title: "Buddy and train together",
    summary: "A weekly note to someone you chose, and side-by-side sessions.",
    detail: "Opt-in on both sides, and nothing is shared unless you picked it.",
  },
  {
    id: "photos",
    stage: "later",
    theme: "logging",
    status: "exploring",
    title: "Progress photos",
    summary: "Needs its own storage and its own privacy decision.",
    detail: "Not started. It will only happen if it can be done as carefully as the rest of your data.",
  },
  {
    id: "listing",
    stage: "later",
    theme: "hosts",
    status: "exploring",
    title: "Gemini",
    summary: "Waiting until Gemini supports these views.",
    detail: "Gemini does not support these interactive views yet, so only text answers would work there.",
  },
];

export const STATUS_LABEL: Record<Status, string> = {
  shipped: "Shipped",
  next: "Building",
  planned: "Planned",
  exploring: "Exploring",
};
