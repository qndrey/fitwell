# The app views in the clumsy paper style: plan

Mockups: `brand-assets/app-mock/` (`chat-light.png`, `chat-dark.png`, `compare.png`; trial styles in `source/`). They are the real views with sample data and a trial stylesheet on top, not drawings. Brand direction: [apps/landing/REDESIGN.md](../landing/REDESIGN.md).

## Goal

A person who came from a Reel should recognise Fitwell inside the chat. Logging a set must stay exactly as quick and calm as it is today.

## Two versions, two places

| | A: paper accents | B: full paper |
|---|---|---|
| Where | The 13 views inside Claude and ChatGPT | What Fitwell owns: website, share card, sign-in pages, emails, Telegram Mini App |
| Background, text, font | The chat's own | Paper wall, ink, Figtree. Dark: wall `#2c2620`, sheet `#3b342b`, text `#f7f0e3`, accent `#ec9a76` with ink `#241f19`, second series `#b3bd8e` |
| Accent, tape, crooked title, character | Yes | Yes |

**Why not B everywhere:** OpenAI's UI guidelines ask for the system font and system text colours, and allow brand colour on accents and the main button. Anthropic's MCP Apps guidelines ask for the host's palette in the core interface. Both read as guidance, but OpenAI's submission rules say plugins should follow it, and the listing is in review. (Read 2026-12-29: developers.openai.com/apps-sdk/concepts/ui-guidelines, developers.openai.com/apps-sdk/app-submission-guidelines, claude.com/docs/connectors/building/mcp-apps/design-guidelines.) The crooked title is a coloured badge, the closest call of the set: if a reviewer objects, it becomes plain text with a coloured underline.

## Rules

- **Colours (light / dark):** accent `#b9532f` / `#ec9a76`, main button and title `#b04f2f` with white / `#ec9a76` with ink, second series `#76865c` / `#a9ba8a`, third `#8f7236` / `#dcc07e`. Text at least 4.5:1, bars and lines at least 3:1; add this as a test.
- **Crooked:** the title badge (about 1.4 degrees), tape on the first card and every third one, the "Logged" stamp. **Never crooked:** buttons, numbers, tables, charts, inputs.
- **The character appears only when nothing is waiting for a tap:** finished, milestone, empty, loading, could not open. Never on the set, rest or swap screens.
- **Jokes** follow the same rule. None near allergies, injuries, weight, calories, deleting or sharing. An error first says what happened and what to do.
- **Nothing moves** that did not move before: Log set stays where it is, targets stay 44 px, no layout shift when a picture loads (fixed size).
- **Pictures** are decoration (empty alt text), built into the view, 11 to 41 KB each. Only the views that use one carry it.

## Texts

| Moment | Picture | Text |
|---|---|---|
| Workout finished, no new best | On the floor, water spilled | Done. You may lie on the floor now. |
| Very first workout | Gold star on the chest | Day one. Nothing broke. |
| First workout after two weeks or more without one, no new best | Peeking around a door | Look who's back. The bench saved your spot. |
| Weekly or monthly review, period over | Trophy with a broken handle | Silly award (rules in `src/analytics/awards.ts`) |
| No workout plan for the week | Asleep on the bench | I kept the bench warm. |
| No meal plan for the week | Chef hat, empty pot | Nothing in the pot. |
| Nobody to coach yet | Blowing a whistle | All whistle, no team. |
| Shopping list done | Too many bags | You got everything. (Mind the carrot.) |
| Milestone | Tape on the forehead | Held together by tape. Still counts. |
| No friends yet | The missed high five | Nobody to miss a high five with. |
| Loading (after 1 second only) | Tangled in the rope | The plain loading line, such as "Loading your week…" |
| Could not open | Tripping over the kettlebell | (What happened and what to do.) I tripped over something. |
| No plan, no list, no milestone yet | Phone upside down | Nothing here yet. I checked twice. |
| New best | A board overhead with the thing on it | That's about one panda. |

## Ideas that fit the concept

Nothing here needs an AI on the server: the words are picked by fixed rules from numbers the app already has.

### First: "What did I just lift?"

On the finish card a new best is shown as a real thing: the character holds a plank overhead with the object on it. "105 kg. That's about one panda." That is the **only** picture of the finish card (decided by Andrey on 2026-12-29: one punchline, not three). Without a new best the character sits on the floor; after the very first workout there is a gold star. What everything weighs together is on the dashboard's Training card, for the chosen period: "137,865 kg. About 34 elephants."

- **Where:** a short line in the place already kept free for "New best" while training (no picture, nothing moves). The full scene is on the finish card.
- **Objects and weights in kg:** cat 5, watermelon 9, sack of potatoes 25, standard poodle 28, toilet 40, fridge 65, washing machine 75, panda 100, motorbike 190, piano 240, small old car 500, cow 700, hippo 1,500, elephant 4,000. The burger (0.2) is not used. Checked on 2026-12-29:
  - panda: median of adults at the Chengdu base, females 103, males 115 ([Animals 2024](https://mdpi.com/2076-2615/14/24/3694)); females 70 to 100, males 85 to 125 ([San Diego Zoo](https://ielc.libguides.com/sdzg/factsheets/giantpanda/characteristics));
  - cow: a mature Holstein about 700 ([Wikipedia](https://en.wikipedia.org/wiki/Dairy_cow)). Study figures between 636 and 738 came up in a search, but those pages could not be opened to check;
  - watermelon: "medium" is 8.2 to 10.9 ([NC State](https://cucurbitbreeding.wordpress.ncsu.edu/watermelon-breeding/giant-watermelon-fruit)); shop melons are often smaller, the one in the picture is a big one;
  - motorbike: a Honda CB400 Four weighs 179 dry ([Motorcycle Classics](https://www.motorcycleclassics.com/classic-japanese-motorcycles/honda-cb400-four)), so about 190 with fuel;
  - cat: usually 3.6 to 5.4 ([PetMD](https://www.petmd.com/cat/general-health/average-weight-cats)), so 5 is at the upper end and the text says "a well-fed cat". With 4.5, common weights such as 15 and 20 kg would have no comparison;
  - truck, 7,000: tractor units weigh 6,835 to 7,225 empty ([Volvo](https://stpi.it.volvo.com/STPIFiles/Volvo/ModelRange/fh42t3a_gbr_eng.pdf)); plane, 41,000: an empty Boeing 737-800, 41,140 ([data file](https://booksite.elsevier.com/9780340741528/appendices/data%2Da/table-2/table.htm)); rocket, 550,000: a Falcon 9 with fuel, 549,054 ([NASA](https://blogs.nasa.gov/commercialcrew/2020/05/30/the-spacex-falcon-9-rocket/)); planet: the Earth, 5.97 × 10²⁴ ([NASA](https://nssdc.gsfc.nasa.gov/planetary/factsheet/earthfact.html?level=1)). These four are used for a total or a whole workout, never for one set;
  - looked up earlier the same day: car (Fiat 500 of 1957: 499), piano (about 240), hippo, elephant, washing machine (61 to 92);
  - standard poodle, 28: males 27 to 32, females 18 to 23 ([Rover](https://www.rover.com/blog/breeds/poodle/), [Orvis](https://www.orvis.com/poodle)). With 28 the fewest gym weights stay without a comparison;
  - toilet, 40: complete two-piece ones, a Mansfield 40.4 ([Ferguson](https://www.fergusonhome.com/mansfield-380ctk/s1371952)), a Kohler Cimarron 40.9 without its seat ([Lowe's](https://www.lowes.com/pd/KOHLER-2-piece-elongated-toilet-1-6-gpf/7270848)); others up to about 50;
  - fridge, 65: a tall Bosch fridge-freezer, 64.7 ([Bosch](https://www.bosch-home.ie/en/mkt-product/fridges-and-freezers/fridge-freezers/freestanding-fridge-freezers-with-freezer-at-bottom/KGN362LDFG)); similar ones 62 to 71.
- **Rule for a match:** one object within 10%; else 2 to 12 of the same object within 5%; else one object within 15%; else no comparison at all. Tested from 5 to 300 kg in steps of 2.5: after a set, half of something within 10% when nothing whole fits ("14 kg. That's about half a standard poodle."); then only 7.5 kg stays without one. For the total of a period only the big things count (car, cow, hippo, elephant), and from twelve elephants on it is simply as many elephants as it takes.
- **Same workout, same object:** picked from the workout's id, so it does not change on reopening. A new best gets an object the person has not had yet, when one fits.
- **Never:** compared with calories ("you earned a burger"), with the person's own weight, or used for bodyweight exercises, where the number would be their body weight.

### Then

| Idea | What the person sees | Data |
|---|---|---|
| Record share card | The scene as a picture for Stories: character, object, exercise, weight. The weight can be switched off | Extends today's milestone card |
| Sticker album | Two shelves, "in one set" and "in one workout". An object is there once a set or a workout reached its weight; the next one is a named outline, later ones a "?" | Finished workouts |
| Kudos stickers | Friends pick one of six stickers in place of one Kudos button | New field on kudos |
| Silly awards in the weekly review | One a week: "Most loyal food: skyr, 6 times", "Bravest hour: Tuesday, 06:10" | Food log, workouts |
| Small moments | First workout, back after two weeks, shopping list done | Already known |

### Left out on purpose

- Pictures while a set is being logged, sounds and confetti: they get in the way on the third day.
- Jokes about a missed day, a broken streak, eating over the goal or weight.
- The object in the friends feed: it would give away a weight that friends are not shown today.

## Steps, one PR each

Steps 1 to 3 are built together (branch `claude/app-paper-accents`), except the record share card.

1. **Accents:** `ui/shared/paper.css`, title badge, cards, tape, stamp, main button, chart colours, food colours. All views change together because they share the styles. Contrast test; update the tests that check colours.
2. **Moments:** pictures and texts from the table, one shared `moment()` helper.
3. **"What did I just lift?"**. The new best as a picture for Stories ("Share it" on the finish card) came after it, on its own.
4. **Full paper where Fitwell owns the page:** done: share card, sign-in and code pages, emails (colours only, email apps drop the rest), the page around the views in the Telegram Mini App. Since 2026-12-31 (decided by Andrey) the character stands beside the title of the sign-in, import and unsubscribed pages, never near what people type or agree to; privacy, terms, support and the API key page stay without.
5. **New screenshots** for the website and the directory images: done.

6. **Silly awards and "you're back"**: done.
7. **Sticker album:** done, as the last card of the dashboard (`ui/dashboard/album.ts`, data in `src/analytics/album.ts`). Shelves: in one set, in one workout, all together, milestones and firsts. The planet is never collected. At half the weight a sticker is coloured halfway up ("Half a panda"), so the album is not only for strong people; for the same reason the motorbike and the piano are on the shelf for a whole workout.
8. **Later:** kudos stickers.

## Order with the website

The website goes first (decided 2026-12-29), then these steps. The website shows today's screens until step 5 here takes new ones. A resubmission for OpenAI is not started until the current review has answered.

## Pictures

All five sheets arrived on 2026-12-29 and are used: objects, big objects, lifting poses, small moments, kudos stickers. Originals in `brand-assets/toolkit/site-pictures/`, cut-outs in `toolkit/objects/`, finished scenes in `app-mock/scenes/`. Mockups: `app-mock/records.png`, `album-kudos.png`, `moments.png`, `story-day.png`, `stories/`.

**Contact scenes (2026-12-29).** The scenes put together from two pictures ("pushing") are dropped: the hands did not touch anything. Hippo, elephant, car and cow are now each one picture in which the character really touches the object: `toolkit/scenes/` (large, for share pictures) and `app-mock/scenes/with-*.webp` (for the app). They are only for **one** of the object, in a workout total. Several of the same ("seven pianos") use the small object picture. The panda and the other lighter objects stay on the plank.

`brand-assets/` is a local folder in the main checkout, left out of git through `.git/info/exclude`. The pictures the app really ships are copied into `apps/mcp` when they are built in.

Size: all 14 lifting scenes together 229 KB, four contact scenes 159 KB, the 14 small objects 105 KB, six stickers 31 KB. The workout view is 1.8 MB today, so it can carry them; the server should still send only the scene that is needed if that turns out simple.

## Found on the way

- Share pictures use `toolkit/gym.jpg` by day and `toolkit/gym-night.jpg` by night. The four contact scenes are 1,350 to 1,760 px wide, so they stay sharp at Story size (1080 x 1920).
- In Today and Shopping the text at the right of the title touches the edge of the view, today as well. Cause: `header:has(> button)` in `ui/shared/panel.css` also matches the hidden full-screen button and pulls the header 8 px outward. Use `:has(> button:not([hidden]))` in step 1.
- **The body is flat paper too** (decided 2026-12-29): no light or shade, no floor, one kraft colour with a thin pale edge around the body, the worked muscles as plain terracotta pieces with no outline. The workout card shows it from the front and the back beside each other, still. The exercise guides and the muscle map keep one body that moves and turns.
- A normal `@font-face` is blocked under a strict sandbox without `font-src`, but a font added by script loads. Only relevant if B is ever used in a view.

## Not checked

The mockups ran in the local preview, with colours set by hand to look like ChatGPT. Step 1 has to be looked at in the real Claude and ChatGPT apps, on a phone and a computer, before it is merged.
