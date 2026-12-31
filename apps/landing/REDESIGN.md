# fitwell.fyi in the paper style: plan

Mockups: `home-desktop.png` and `home-phone.png` in `brand-assets/landing-mock/`, dark versions `home-desktop-dark.png` and `home-phone-dark.png`.

## Goal

Someone who taps the link in the Instagram bio should recognise the character at once, understand Fitwell in five seconds, and be able to add it without scrolling.

## What is wrong today

| Problem | Evidence |
|---|---|
| Joining is hidden | "How to join" is the ninth block, about 75% down the page |
| Too much to read | 16 feature slides, 19 questions, about 12,600 px on a phone |
| No personality | None of the paper gym, the character or the humour from Instagram |
| A wrong sentence | Privacy says the chat is handled by Anthropic, also for people who use ChatGPT |

## New home page

| # | Block | Replaces |
|---|---|---|
| 1 | Hero: "You don't need another gym app", buttons for ChatGPT and Claude | Hero and rotating screenshots |
| 2 | Three steps, no waiting list | "How to join" |
| 3 | Train: "It remembers your last squat" | Slides Workouts, Swaps, 3D guides, Muscles |
| 4 | Eat: "You say lunch. It does the math." | Slides Food, Today, Meal plan, Meals |
| 5 | Progress: "How am I doing? Just ask." | Slides Burn, Progress, Strength, Review, Streaks |
| 6 | Removed on 2026-12-29 (was the Reel, on request, with sound); a wide video comes later, see below | "See it work" walkthrough |
| 7 | "What it won't do", with the character carrying a cow ("Lift it for you") | New |
| 8 | Friends, coach, household | Slides Friends, Coaching, Household |
| 9 | Built by one person, open source, privacy; then "Paper is cheap. Servers aren't." with the support links (a block of its own again since 2026-12-29) | Privacy and Support blocks |
| 10 | Six questions, link to Help | 12 questions and 7 troubleshooting items |
| 11 | "One text. That's the gym app." | New |

Moved, not deleted: all questions and troubleshooting go to a new **/help** page, the roadmap to **/roadmap**, the walkthrough video and the small extras to **/tools**.

## Brand direction: clumsy, funny, not professional

Decided by Andrey on 2026-12-28 for the whole project, not only this page. Fitwell should feel made by one slightly clumsy person with scissors and tape, not by a company.

- **Looks:** crooked strips, visible tape, a sticker that does not quite fit, a character who trips, drops things and carries on.
- **Sounds:** short, dry, laughs at itself. No "empower", "seamless", "journey" or "unlock". The joke is on the character or the app, never on the reader, their body or their food.
- **Clumsy on purpose, never broken:** cut-outs have clean edges, buttons are straight and easy to hit, numbers are right.
- **No jokes** in allergies, injuries, privacy, deleting data or the steps to join.

## Style rules

- **Colours:** wall `#ebe5d8`, floor `#d9cdb6`, sheet `#fffdf8`, ink `#1f1d1a`, terracotta `#b9532f` (darker than the Reels' `#c2603f`, so white text on it is readable, and the same as the app plan), sage `#8a9a72`. Dark theme, matched to the night gym picture of 2026-12-29: wall `#2c2620`, floor `#372f26`, sheet `#3b342b`, text `#f7f0e3`, soft text `#cdc4b4`, accent `#ec9a76` with ink `#241f19`, coloured sections `#9a4527` and `#59633f`. The gym picture gets a 36% dark layer wherever text stands directly on it (without it the contrast is 4.1).
- **Headlines:** Figtree 850 on tilted paper strips (about 1 degree), two strips at most, one coloured.
- **Logo** (decided by Andrey on 2026-12-31): an F cut out with scissors, with a white sticker edge, a little crooked. In the name it is the F, and "itwell" is plain Figtree 800, straight. App icons show the sticker on the wall colour `#d9cdb6`. Drawn by `apps/mcp/directory/icon.mjs`, which writes every file it is in.
- **Body text and buttons are never tilted.** Buttons are ink or white.
- **Character:** white cut-out edge, soft shadow, always standing on a floor or a section edge. One per block at most.
- **App screens:** real screenshots with demo data, on a white paper sheet.
- **Motion:** stop-motion steps, not smooth: strips drop in, the character blinks and waves in the hero, one squat when the training block appears. Nothing moves with reduced motion switched on.
- **Humour:** headlines, captions, buttons after the main ones, the 404 page and empty spots. Where it stops is listed under the brand direction.
- **Dark theme:** the same page in an evening gym.

## Technical limits

- The page allows no inline styles or scripts (CSP), so tilts and positions are CSS classes and the outline is baked into the pictures.
- Pictures become WebP in two sizes. Budget: first screen under 400 KB of pictures, everything else loads when scrolled to. The raw cut-outs are up to 2.7 MB each, so they cannot be used as they are.
- Keep `#join`, `#connect` and `#features` working; send `/#roadmap` and `/#troubleshooting` to the new pages.
- New pages must be added to the prerender list and the sitemap. Keep the structured data for the app and the questions.
- `landing-tools.test.ts` and `wording.test.ts` must stay green.

## Steps

Built on 2026-12-29 on the branch `claude/landing-paper-redesign`, to go live together:

1. **Foundation:** colours, strips, sheets, tape, torn edges, buttons, header, footer, small WebP pictures, day and night gym.
2. **Home page:** the eleven blocks above.
3. **Help and Roadmap pages**, old links sent on, sitemap; a real page for wrong addresses (it was empty).
4. **Tools and Blog** in the same style. The walkthrough video and the small extras moved to Tools.
5. **Sharing picture** of the home page, things drop in like stop motion, three squats when the training block appears.

6. **A blog post about it** ("Fitwell is made of paper now") with a picture in the paper style. The older posts keep their pictures (decided by Andrey on 2026-12-29).

Still open: the character blinking and waving in the first screen, new app screens after the app views change, the new Help picture.

**The site goes first** (decided by Andrey on 2026-12-29), before the app views in [apps/mcp/UI-REDESIGN.md](../mcp/UI-REDESIGN.md). The site shows the app as it is today; its screens are taken again once the app views have their new look. "What did I just lift?" (panda, hippo) is not in the app yet, so the site must not promise it: the pictures may be used as jokes only.

## Later: a wide video

Decided by Andrey on 2026-12-29: the upright Reel left the home page, and a wide (16:9) version of one of our videos takes its place later. Not started.

- **Which video:** "It's a chat" (Reel 12, about 32 seconds), decided by Andrey on 2026-12-29, because it explains what Fitwell is. Same words and the same voice recording as the upright one, so his voice comes first.
- **Rooms:** the wide paper gym and the kitchen exist (`brand-assets/toolkit/gym-club.jpg`, `kitchen.jpg`), so no new room is needed. The gym gets more things to find: a leaning plant, a crooked poster, a clock, a gym bag, a tipped-over bottle, a towel, a lonely sneaker, a wet floor sign.
- **Two poodles** have their own small story in the background. The black one is hungry: bored by the treadmills, confused when nobody gets the idea, begging in the kitchen, and at the end it sits there with an empty bowl. The beige one is trouble: it steals a sock from the gym bag, sleeps on its back during the squats and looks innocent at the end. They never cover the app screen, the headline or his face.
- **Pictures to make:** 6 poses and 4 steps of each poodle, both pulling on a towel, and 8 gym things. Prompts in `brand-assets/PROMPTS-WIDE-VIDEO.md` (local, not in git).
- **Film rig:** `toolkit/studio` films 1080x1920 only. It needs a 1920x1080 frame, and every scene needs its positions set again; cropping the upright film would cut off heads and screens.
- **On the page:** the same rules as before: a picture until someone presses play, about 4 MB, and the spoken text to read instead.

## How we know it worked

Before and after, on a phone: time to the first "Add" button (now a scroll, then zero), page height, picture weight, and how many people who open the page create an account. The site has no analytics on purpose, so the last one is compared through the number of new accounts per week.

## Pictures

Received 2026-12-29, saved in `brand-assets/toolkit/site-pictures/`: the night gym (`gym-night.webp`, the second version: same room as the day gym, so a theme change only turns the light off), 2 clumsy poses, 4 together are used as they are (cut-outs in `toolkit/poses/`). 3 help came out in another style (glowing cables, a shiny robot, "MCP" labels) and is better made again with the prompt below.


**Contact scenes** (hippo, elephant, car, cow), received the same day: one picture each, in which the character really touches the object. Cut-outs in `toolkit/scenes/`.

**Still worth making again: Help.** Upload the full-body character: "The same paper cutout character, same face, hair and clothes, full body, holding a paper wrench that is far too big, a roll of tape stuck to one elbow, one leftover screw in the open hand, looking at it with worry. No table, no computer, no robot, no cables. Layered cut paper, clean edges, correct hands with five fingers. Plain bright green background, no shadow, no text. Vertical, highest resolution." Until then the Help page uses the character squinting at an upside-down phone.

`brand-assets/` is a local folder in the main checkout and is never committed. `site/scripts/make-paper-images.mjs` reads it and writes the small WebP files the site ships, which are committed.

## To confirm with Andrey

- The answers to "Is it free?" and "Do I need a paid ChatGPT or Claude plan?". The site does not say today, and neither question is on the new page until this is answered.
- ChatGPT first, Claude second in the hero (ChatGPT has a listing; Claude still needs the address pasted).
