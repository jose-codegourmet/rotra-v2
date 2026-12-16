# Tutorials and FAQ

**Last verified:** 2026-12-03 against the mockup (#1220, #1224; [log](../../../../mockup-changes/2026-12-03-queue-tutorials.md); in the Queue app, mock and real mode, since #1229).

**Surfaces:** `Q-TUTORIALS` (index), `Q-TUTORIAL` (one tutorial), `Q-FAQ`.

**Sources:** owner request, December 3, 2026 (#1220): "Give the Queue app a Tutorials section: step-by-step, visual guides for the Queue Master, plus an FAQ". Owner decisions the same day: the section lives in the operator left nav (and the phone Menu drawer) as the last item after This device; the audience is the Queue Master only; one FAQ page grouped by the five topic groups, each entry linking to the tutorial that shows it; still images only; English only. The content is static and stays readable offline. **Reference:** [ROTRA Queue prototype](../../../../../apps/mockup/queue-app/rotra-queue.html) (`TUTORIAL_GROUPS`, `TUTORIALS`, `FAQ`, `viewTutorials`, `viewTutorial`, `viewFaq`). The text of every tutorial and FAQ answer is written in #1225 and synced into the prototype's data block in #1226; the step pictures arrive with #1226.

Routes: `/tutorials` (index), `/tutorials/[slug]` (one tutorial), `/tutorials/faq` (FAQ). Direct entry and browser Back work like any other operator route. The license gate applies, as on Leaderboards and Venues.

## Content model

- **Five groups**, in this order, each with a title and a one-line description: **Players and your club** ("Saved players, guests, unclaimed and registered players, profiles."), **Sessions** ("Setting up, filling and running a session."), **Queues and matches** ("Main Queue, Generate matches, Bagging, exclusions and match requests."), **Skill, balance and standings** ("Skill levels, handicaps, balance and leaderboards."), **Money and inventory** ("Payments and the club's inventory.").
- **Twenty tutorials**, each with a slug, a group, a title, a one-sentence summary, a status (`published` or `stub`), the next tutorial in index order, whether it has an FAQ entry, and its steps. Index order: Players and your club › Adding players to your club (`add-saved-players`), Guest, unclaimed and registered: the difference (`player-kinds`, FAQ), Setting a player as unclaimed (`set-player-unclaimed`), Inviting players to claim their ROTRA profile (`invite-to-claim`), Editing player profiles (`edit-player-profile`), Managing players: status, merge, archive, gender (`manage-players`); Sessions › Setting up a session (`set-up-session`), Managing the roster (`manage-roster`), Reserving slots (`reserve-slots`), Running a session (`run-session`); Queues and matches › Managing queues (`manage-queues`), Main Queue vs Generate matches (`main-queue-vs-generate`, FAQ), Using Bagging mode (`bagging-mode`), Excluding a player from dispatch and setting them free (`exclude-and-free-player`), Managing player-requested matches (`match-requests`); Skill, balance and standings › Skill levels: what they are and how to set them (`skill-levels`), Setting handicaps (`set-handicaps`), Generating leaderboards (`leaderboards`); Money and inventory › Managing financials (`financials`), Managing inventory (`inventory`).
- **A step** has a title and three lines: **Tap** (what to tap), **Happens** (what happens), **Check** (what to check), plus one still picture: `art/tutorials/<slug>/<nn>-375.webp` for phones and `art/tutorials/<slug>/<nn>-1280.webp` for desktop (`nn` = the two-digit step number, from 01).
- **Seven FAQ entries**, each with a group, a question, an answer and the tutorial it links to: Players and your club › "Guest, unclaimed and registered: what is the difference?" → `player-kinds`; "Why does ROTRA keep unclaimed players and set up accounts for them?" → `invite-to-claim`. Sessions › "Offline mode is beta: what should I expect?" → `run-session`. Queues and matches › "Main Queue or Generate matches: which one do I use?" → `main-queue-vs-generate`. Skill, balance and standings › "What is a win rate, and what does the match win chance mean?" → `skill-levels`; "How are matches balanced?" → `set-handicaps`; "What is the skill border, and the number in it?" → `skill-levels`.
- In #1224 only `add-saved-players` has its steps (five, traced to the [players module](../../../../business_logic/product/queue/modules/players/README.md#entry-and-identity)) and only the two Players and your club FAQ entries have real answers; every other tutorial has no steps yet and every other FAQ answer reads "Answer coming." until #1225 and #1226.

## Q-TUTORIALS — Tutorials index

Left nav item **Tutorials** (book icon), last, after This device; on phones the same entry in the Menu drawer. The nav item is highlighted on the index, on a tutorial and on the FAQ.

- **Heading** "Tutorials". Intro "Step-by-step guides for the Queue Master. They stay readable offline."
- **FAQ card** at the top, a button: "FAQ", "7 questions" (the count follows the entries) and a chevron. Opens `Q-FAQ`.
- **Five group cards**, one per group in content order: the group title (h2), its description (muted), then one row per tutorial. Each row is a button that opens that tutorial: the title on the left; a small **FAQ** chip when the topic has an FAQ entry; on the right, muted, the step count "N steps" ("1 step"). A tutorial with no steps yet reads **Steps coming**; a `stub` tutorial reads **Coming soon** and the row is disabled.
- **Layout:** at 1280 px the group cards sit in a two-column grid (the page is at most about 1100 px wide); at 375 px they stack. Rows are at least 48 px tall.
- **Offline:** everything here is static content in the app, so the index, every tutorial and the FAQ read the same offline. The step pictures ship with the app; nothing is fetched. Navigating between the index, a tutorial and the FAQ works offline after one online visit (no network needed for the content); a step picture that is not in the browser cache shows its text fallback (the step title and "Picture not available"). There is no service worker ([architecture §9](../../../../architecture.md)), so a full page reload offline is not possible: the page shell itself still needs the network to load.
- **License expired:** the global gate (`Q-ACCESS`), as on every operator screen.

## Q-TUTORIAL — One tutorial

Route `/tutorials/[slug]`. Opened from an index row, from a **Next tutorial** card, or from a **See:** link on the FAQ.

- **Back link** "Tutorials" (chevron, ghost button) to the index.
- **Heading** = the tutorial title. Meta line, muted: "For the Queue Master · N steps · GROUP TITLE" (for example "For the Queue Master · 5 steps · Players and your club"). Then the summary sentence.
- **Steps** (changed December 4 and 9, 2026, [log](../../../../mockup-changes/2026-12-04-queue-tutorial-steps-layout.md)): an ordered list that reads as one guide, not cards. Each step: an outlined accent number (32 px circle) on a rail (a 2 px `--border` line runs down to the next step; none after the last), the step title (h2), the **Tap** sentence as the lead line in body text, then **Happens** and **Check** as quiet notes in muted text behind an accent chevron and check mark (the words stay for screen readers only), then the picture. No caption; 28 px between steps.
- **Picture frame:** on viewports under 900 px the frame is 4:3 and shows the `-375.webp` picture; from 900 px it is 16:10 and shows the `-1280.webp` picture (a `<picture>` with a media query). Each picture is the **part of the screen around the tapped control**, not the whole page: a plain Playwright capture of the mock-mode app (`apps/e2e/src/scripts/tutorials-capture.ts`, 3× device pixels, no art pass since December 10, 2026) cropped so the control takes about a fifth of the width on desktop and most of it on phones (never narrower than 36% / 72% of the viewport, so a small control keeps its surroundings), published at 1120×700 (desktop) and 720×540 (phone). The capture's mint outline on the control is the only pointer; the page draws nothing over the picture. The frame always reserves its box with the aspect ratio, so a picture that loads later never moves the page. Pictures are requested only once the frame comes within 300 px of the viewport; alt text = the step title.
- **Skeleton (picture loading):** until the picture arrives the frame pulses as a skeleton (the shared Skeleton animation on `--border`) inside its 1 px `--border` box; the picture then fades in. **Failed (missing, or not cached offline):** the same box with the step title in muted text and "Picture not available" under it; not tappable.
- **Tap to see it large:** the loaded picture is a button ("TITLE. Open the picture larger", cursor zoom-in; an expand icon in the bottom-right corner on hover, keyboard focus or touch). It opens the full-photo viewer ([D-PHOTO-VIEWER](../../dialogs.md#d-photo-viewer--full-photo)) with the picture at the frame's aspect, 16:10 up to 1400 px from 900 px and 4:3 up to 1200 px under it, as large as the screen allows, and "N. TITLE" under it; a tap outside the picture, the × or Esc closes it and focus returns to the picture.
- **No steps yet** (a tutorial whose text has not been synced): one card reading "Steps coming."
- **Bottom:** a **Next tutorial** card (label "Next tutorial", the next tutorial's title in index order, a chevron) that opens it, and a **Back to Tutorials** ghost button. The last tutorial (Managing inventory) shows **Back to Tutorials** only.
- **Unknown slug:** the prototype's existing not-found state ("Page not found", "Back to app").
- **Layout:** the narrow page width (about 760 px) at 1280 px; full width at 375 px.

## Q-FAQ — FAQ

Route `/tutorials/faq`.

- **Back link** "Tutorials". **Heading** "FAQ". Intro "Short answers. Each one links to the tutorial that shows it."
- **One section per group that has an entry** (four today; Money and inventory has none and is not shown), one card per group in content order, titled with the group title. Each entry: the question (bold, h3), the answer paragraph, then a link button "See: TUTORIAL TITLE" with a chevron that opens that tutorial.
- **Layout:** the narrow page width at 1280 px; full width at 375 px.

## Copy

"Tutorials"; "Step-by-step guides for the Queue Master. They stay readable offline."; "FAQ"; "N questions"; "N steps" / "1 step"; "Steps coming"; "Coming soon"; "For the Queue Master · N steps · GROUP"; "Happens" and "Check" (screen readers only); "Picture not available"; "TITLE. Open the picture larger"; "N. TITLE" (viewer caption); "Steps coming."; "Next tutorial"; "Back to Tutorials"; "Short answers. Each one links to the tutorial that shows it."; "See: TITLE"; "Answer coming." (placeholder until #1226).

**Prototype only:** the data block between `/* tutorials:begin */` and `/* tutorials:end */` in the inline script is a plain literal that #1226 regenerates from `docs/tutorials/queue/*.md`; the placeholders above are what it shows before that sync.
