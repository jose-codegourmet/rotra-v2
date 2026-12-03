# Queue Tutorials section: a Tutorials nav entry, an index of five groups, one tutorial page with steps and pictures, and an FAQ

Status: IN MOCK APP — #1224, #1225, #1226, #1227, #1228, #1229, #1230
Date: 2026-12-03
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › left nav and phone Menu drawer (Tutorials), Q-TUTORIALS index, Q-TUTORIAL page, Q-FAQ page
Route: /queue/tutorials · /queue/tutorials/add-saved-players · /queue/tutorials/faq
Screen ID: Q-TUTORIALS, Q-TUTORIAL, Q-FAQ
Artifact: none
Components: tutorial-group-card, tutorial-header, tutorial-step, step-image-frame, faq-item, next-tutorial-link (proposed for #1227)
Supersedes: none
Superseded by: none

## What changed
- **Left nav and phone Menu drawer:** before, the list ended with This device. Now a last item **Tutorials** (book icon), highlighted on the index, on a tutorial and on the FAQ. Routes under the Queue prefix: `/tutorials`, `/tutorials/<slug>`, `/tutorials/faq`; direct entry and Back work; an unknown slug shows the prototype's not-found state.
- **Q-TUTORIALS (index):** heading "Tutorials", intro "Step-by-step guides for the Queue Master. They stay readable offline.", an FAQ card ("FAQ", "7 questions", chevron), then five group cards (Players and your club; Sessions; Queues and matches; Skill, balance and standings; Money and inventory), each with its one-line description and one row per tutorial: title, an **FAQ** chip when the topic has an FAQ entry, and "N steps" on the right. A tutorial without steps yet reads "Steps coming"; a `stub` tutorial reads "Coming soon" and is disabled. Two columns at 1280 px, stacked at 375 px.
- **Q-TUTORIAL (one tutorial):** back link "Tutorials", the title, "For the Queue Master · N steps · GROUP", the summary, then step cards: a round number badge, the step title, **Tap** / **Happens** / **Check** lines, and a picture frame with the step title as caption. The frame is 3:4 under 900 px (`art/tutorials/<slug>/<nn>-375.webp`) and 16:10 from 900 px (`…/<nn>-1280.webp`), reserved with `aspect-ratio` so a picture that arrives later never moves the page; until the pictures exist (#1226) it is a dashed placeholder naming the file. Bottom: a **Next tutorial** card and **Back to Tutorials**; the last tutorial has only the button.
- **Q-FAQ:** back link "Tutorials", heading "FAQ", intro "Short answers. Each one links to the tutorial that shows it.", one section per group that has an entry (four today: Money and inventory has none and is not shown) with question, answer and a "See: TUTORIAL" link.
- **Content in this ticket:** the twenty tutorials and seven FAQ entries exist with their titles and groups; only **Adding players to your club** has its five steps (traced to the players module: Saved players › Add player, Player Information lookup by exact RTR ID or email, New player as a guest or an unclaimed player, Level for this club (optional), Save player) and only the two Players and your club FAQ entries have answers. Every other tutorial has no steps yet and every other answer reads "Answer coming." until #1225 writes the text and #1226 syncs it into the prototype's `/* tutorials:begin */ … /* tutorials:end */` block and adds the pictures.
- **Prototype tooling:** the mockup dev server serves `/queue-app/art/tutorials/<slug>/<file>.webp` (image/webp) and the build copies it next to the routes; since #1226 both read the one copy that ships with the Queue app, `apps/queue/public/tutorials/<slug>/<nn>-<width>.webp` (the `art/tutorials/.gitkeep` placeholder is gone); the page builds the picture URLs with the same `/queue-app/` prefix rule as the handicap figure, so the standalone HTML file shows the dashed placeholders.
- **Content and pictures (#1225, #1226):** all twenty tutorials have their steps (111 in all) and the seven FAQ entries their answers, written in `docs/tutorials/queue/` and synced into the `/* tutorials:begin */ … /* tutorials:end */` block by `node apps/e2e/src/scripts/tutorials-sync.ts` (groups from the README table, `faq: true` where faq.md links the slug). Every step has its two pictures: a Playwright capture of the mock-mode Queue app at 375 px and 1280 px with the tapped control outlined in mint, passed through Higgsfield (`gpt_image_2_6`, 2k, the capture as the one reference) for the device frame, the landing-page flat-vector background and one mint arrow, then saved as WebP (1280×800 and 750×1000, under 200 KB). Recipe, prompt and cost: `docs/tutorials/README.md` › Recapture and Higgsfield pass.

## Why
- Owner request, December 3, 2026 (#1220): "Give the Queue app a Tutorials section: step-by-step, visual guides for the Queue Master, plus an FAQ".
- Decisions settled on December 3, 2026: the section lives in the operator **left nav** (and the phone Menu drawer) as the last item after This device; the audience is the **Queue Master only**; **one FAQ page** grouped by the five topic groups, each entry linking to the tutorial that shows it; **still images only**; **English only**. The section is static content and stays readable offline.
- Left open from #1220: none. A Player-facing tutorial set is explicitly out of scope.

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: index (two columns at 1280 px, stacked at 375 px; a row with the FAQ chip; "N steps"; "Steps coming"; a disabled "Coming soon" row for a `stub`); tutorial with steps (placeholder frame, 3:4 on phones and 16:10 on desktop; a loaded picture fills the frame and the border turns solid); tutorial without steps ("Steps coming."); last tutorial (Back to Tutorials only); FAQ with a real answer, a placeholder answer and an empty group; unknown slug (not found); offline (unchanged, everything is static); license expired (global gate).
- Copy: "Tutorials"; "Step-by-step guides for the Queue Master. They stay readable offline."; "FAQ"; "N questions"; "N steps" / "1 step"; "Steps coming"; "Coming soon"; "For the Queue Master · N steps · GROUP"; "Tap"; "Happens"; "Check"; "Steps coming."; "Next tutorial"; "Back to Tutorials"; "Short answers. Each one links to the tutorial that shows it."; "See: TITLE"; "Answer coming."; the five group titles and descriptions, the twenty tutorial titles and the seven questions as in [tutorials.md](../screens/product/modules/queue/tutorials.md); the five steps of Adding players to your club and the two answers as in the mockup.
- Tokens: none (the number badge uses `--accent` / `--on-accent`; the placeholder frame `--border-strong` dashed on `--bg`, solid `--border` once loaded).
- Known differences: the pictures show the mock app, so a few steps carry a `Note:` in their tutorial where the app's control differs from the module text (Player Information rows save on tap; the Requests card is always open; a free court reads "Free · Tap to fill"; Match done asks for the result and the next match; a handicap clears on a second tap). The pictures are generated art around a real capture: the UI inside the frame is pixel-faithful, the frame, background and arrow are drawn by the model.

## Reuse plan
- Reuses as is: the app shell's nav rail item and phone drawer entry; the page heading, crumb back button, card, chip and ghost button styles.
- Extends: none.
- New: tutorial-group-card (group title, description, tutorial rows), tutorial-header (back link, title, meta line, summary), tutorial-step (badge, title, Tap / Happens / Check), step-image-frame (3:4 / 16:10 reserved frame with placeholder and lazy picture), faq-item (question, answer, See link), next-tutorial-link (Next tutorial card). Nothing in `@rotra/ui` shows static step-by-step content today.
- Shares work with: none

## Docs updated
- Business logic: none needed (static content; no rule changed)
- Database design: none needed (no table; the content ships with the app)
- Screen docs: `docs/screens/product/modules/queue/tutorials.md` (new: Q-TUTORIALS, Q-TUTORIAL, Q-FAQ), `docs/screens/product/modules/queue/README.md` (row), `docs/screens/product/navigation.md` (Queue nav sentence, surface inventory, total); `docs/product-terms.md` (Tutorial, Tutorials, FAQ)

## Real app work
- #1227: the six components above in `@rotra/ui` with stories and `.meta.ts`, the Tutorials nav entry in `apps/queue`, the three routes over the static content from `docs/tutorials/queue/*.md` (#1225) and the pictures from #1226.
