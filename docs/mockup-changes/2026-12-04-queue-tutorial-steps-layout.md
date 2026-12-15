# Queue Tutorials: steps as a numbered guide, pictures cropped to the tapped control, lazy loading, skeletons and a picture viewer

Status: IN MOCK APP — PR #1240
Date: 2026-12-04 (revised 2026-12-09: the zoom inset is gone; the picture itself is the part of the screen around the control. Revised 2026-12-10: plain Playwright captures at 3×, no Higgsfield art)
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › Q-TUTORIAL step list (`tutorialStep`, `setupTutorialArt`, `SHEETS.tutorialPic`)
Route: /queue/tutorials/add-saved-players (every tutorial)
Screen ID: Q-TUTORIAL
Artifact: none
Components: tutorial-step (changed), step-image-frame (changed), photo-viewer (extended), icon (expand), skeleton (reused)
Supersedes: none
Superseded by: none

## What changed
- **Step layout:** before, each step was a bordered card with a solid accent number badge, three uppercase **TAP / HAPPENS / CHECK** label columns, the picture and a caption repeating the title; the cards read like tappable items. Now the steps are one continuous guide: an **outlined accent number** on a rail (a 2 px `--border` line runs from each number to the next; none after the last step), the step title, the **Tap** sentence as the lead line in body text, then **Happens** and **Check** as quiet notes in muted text behind a chevron and a check mark in accent (the words "Happens" and "Check" stay for screen readers only), then the picture. No card, no caption, no gap between steps other than the rail (28 px).
- **Pictures cropped to the tapped control (revised December 9 and 10):** the 222 published WebP files are the part of the screen around the control, not the whole page, and since December 10 they are plain Playwright captures of the mock-mode app at 3× device pixels, no art pass. `apps/e2e/src/scripts/tutorials-capture.ts` draws the mint outline on the control (it knows the control's box) and crops the viewport around it so the control takes about a fifth of the crop width on desktop and most of it on phones, never narrower than 36% / 72% of the viewport, at 16:10 (published 1120×700) and 4:3 (published 720×540; the phone frame was 3:4, then 9:16 on December 4, now 4:3). The capture's mint outline is the only pointer. On December 4 the pictures were the December 3 Higgsfield posters cropped to the whole device with a **zoom inset** (a mint-ringed circle magnifying the control, with a lead line) drawn over them; the owner found that too much, and then found the December 9 crops of those posters too soft. Both are gone: no inset, no lead line, no `focus` on the steps, no detection script.
- **Lazy loading and skeletons:** a step's picture is requested only once the frame comes within 300 px of the viewport (an IntersectionObserver swaps in the phone or desktop file by width); until the picture arrives the frame pulses as a skeleton (the `.skel` animation on `--border`), no file name. A picture that fails keeps the box and reads the step title with "Picture not available" (unchanged). The frame's border is now 1 px `--border` from the start.
- **Tap to see it large:** the picture is a button ("TITLE. Open the picture larger", cursor zoom-in, an expand corner at the bottom right on hover, focus or touch) that opens the full-photo viewer with the picture at the frame's aspect (16:10 up to 1400 px, 4:3 up to 1200 px on phones), as large as the screen allows, and "N. TITLE" under it; tap outside, × or Esc closes it.

## Why
- Owner, December 4, 2026, on the tutorial page: the pictures were not visibly lazy loaded and had no skeletons; the step cards "don't look easy on the eyes, they look like actionable items"; the pictures should open on tap; there was "too much background space" around the device in every picture; and the tapped control should be zoomed rather than only pointed at with an arrow.
- Owner, December 9, 2026, on the December 4 result (whole page plus a magnifying circle): "this is too much; just a zoomed-out version of the whole box; it doesn't always have to be a screenshot of the whole page". One example (Add saved players steps 1 and 2, the picture cropped to the region around the control) was shown first and confirmed ("MUCH BETTER").
- Owner, December 10, 2026, on the December 9 crops: "the pictures aren't high quality; please use Playwright to generate screenshots in high quality". The crops were made from the Higgsfield posters, which are soft by nature; the pictures are now captured straight from the app at 3×.
- Left open: none.

## Like for like
- Compare at: 375 px and 1280 px, dark and light, `/queue/tutorials/add-saved-players`.
- States: skeleton (scroll fast, or throttle the network); loaded (step 1: the nav column around Saved players; step 2: the page header around Add player); failed (an unknown slug's step); the viewer open on desktop and on a phone; the last step has no rail line.
- Copy: "Happens" and "Check" (screen readers only); "Picture not available"; "TITLE. Open the picture larger"; viewer close "Close"; viewer caption "N. TITLE".
- Tokens: none new (`--accent` number ring and note icons, `--border` rail, skeleton and frame border, `--surface` under the number, `--photo-scrim` behind the viewer).
- Known differences: the mockup's viewer reuses `.photo-view`; the real app's PhotoViewer gained `frame="wide" | "classic"` and `caption` for it.

## Reuse plan
- Reuses as is: the page heading, crumb, Next tutorial card and ghost button; Skeleton's pulse; Icon (`forward`, `check`).
- Extends: `PhotoViewer` (frame and caption); `Icon` (`expand`).
- Changed: `TutorialStep` (rail layout, viewer), `StepImageFrame` (skeleton, lazy, inset, button).
- Shares work with: none

## Docs updated
- Business logic: none needed (static content; no rule changed)
- Database design: none needed
- Screen docs: `docs/screens/product/modules/queue/tutorials.md` (Q-TUTORIAL steps, picture frame, placeholder, viewer, copy), `docs/screens/product/dialogs.md` (D-PHOTO-VIEWER wide and tall frames)
- Tutorials recipe: `docs/tutorials/README.md` › Images and stage 4 (crop to the control)

## Real app work
- Done in the same change (owner request, December 4 and 9, 2026): `@rotra/ui` TutorialStep, StepImageFrame, PhotoViewer, Icon; `@rotra/data` generator and generated content; `apps/queue` TutorialPage and the 222 pictures; `apps/e2e` the capture, WebP and sync scripts.
