# Tutorials

**Single source for the Queue Tutorials section.** The mockup's Tutorials block, and later the Queue app, read the Markdown in this folder; nothing about a tutorial is written anywhere else. Audience: the Queue Master. English only. Still images only.

A tutorial that contradicts a business module is a bug in the tutorial. The business modules under `docs/business_logic/product/queue/modules/` are the only source of rules; the screen docs and the app's own copy give the exact control names. Every **Tap**, **Happens** and **Check** sentence traces to a line in a module or to a control that exists in the app. Where a module and the app disagree, the tutorial follows the module and carries a `Note:` line under the step saying what differs.

## Folders

```text
docs/tutorials/
  README.md                 this file
  queue/
    faq.md                  one FAQ page, grouped by the five groups, each entry linking to its tutorial
    players/<slug>.md
    sessions/<slug>.md
    queues/<slug>.md
    skill/<slug>.md
    money/<slug>.md
```

## Groups and index order

The index order is the reading order; each tutorial's `Next:` is the slug that follows it here. The last tutorial of one group points to the first of the next.

| Group | Title | Description | Slugs, in order |
|---|---|---|---|
| players | Players and your club | Saved players, guests, unclaimed and registered players, profiles. | add-saved-players · player-kinds · set-player-unclaimed · invite-to-claim · edit-player-profile · manage-players |
| sessions | Sessions | Setting up, filling and running a session. | set-up-session · manage-roster · reserve-slots · run-session |
| queues | Queues and matches | Main Queue, Generate matches, Bagging, exclusions and match requests. | manage-queues · main-queue-vs-generate · bagging-mode · exclude-and-free-player · match-requests |
| skill | Skill, balance and standings | Skill levels, handicaps, balance and leaderboards. | skill-levels · set-handicaps · leaderboards |
| money | Money and inventory | Payments and the club's inventory. | financials · inventory |

The FAQ groups are the five titles, in this order. The sync script (`node apps/e2e/src/scripts/tutorials-sync.ts`) reads this table for the mockup's group cards and the index order.

## Tutorial file format

A script parses these files, so keep this shape exactly.

```
# <Title>

Group: players
Slug: add-saved-players
Audience: Queue Master
Summary: <one sentence, what the reader can do after this>
Next: <next slug in index order>
Status: published
Before: <slug>[#<step>]   (optional; see below)
Sources: docs/business_logic/product/queue/modules/players/README.md#<anchor>, <more paths#anchors>

<Optional one or two sentences of context, product words.>

## 1. <Step title: the action, imperative, ≤ 60 chars>

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`<playwright selector>`; setup=`fill:<selector>=<text>`; highlight=`<playwright selector>`

- **Tap:** <one sentence: what to tap, naming the control exactly as the app labels it>
- **Happens:** <one sentence: what the app does>
- **Check:** <one sentence: what the reader should see to know it worked>

## 2. ...
```

Field rules:

- `Screen` is a `Q-…` id from `docs/screens/product/modules/queue/` (the surface inventory in `docs/screens/product/navigation.md`).
- `Route` is the real Queue app route (`apps/queue/src/app/(operator)/…`). Session routes use the mock fixture session ids from `packages/data/src/fixtures` (`s-tonight`, `s-next-partial`, `s-next-reserved`); pick the one whose state fits the step and name it in the tutorial's context line, for example `/sessions/s-next-reserved/preparation?tab=roster`.
- `Capture` tells the capture script how to reach the state of the picture. `setup=` actions run in order from the previous step's end state: a bare selector means click, `fill:<selector>=<text>` types (the text follows the last `=`), `wait:<selector>` waits, `sleep:<ms>` pauses (for a toast to clear). `highlight=` is the control the **Tap** line tells the reader to tap; the picture is taken **before** that tap, and the next step's first setup action is normally that tap. A part qualified with a width (`setup@375=…`, `highlight@375=…`, `setup@1280=…`) applies at that width only; a qualified highlight replaces the plain one at its width (phones reach the console and preparation tabs through the `Console view: …` / `Preparation section: …` menu button, and the left nav through **Menu**). `nav=after` runs the setup actions before the Route is checked, for a step the app itself moves to (confirming **Start session** opens the console). Selectors are Playwright selectors written from the real copy (`role=button[name="Add player"]`, `role=tab[name=/Main Queue/]`, `label=Email (optional)`); the capture script fixed them against the app, so a changed control name means a changed selector here.
- `Route` changes between steps are client-side navigations (the mock store keeps what earlier steps did); the first step of a tutorial loads fresh. Mock sign-in is the club cookie from `packages/data/src/auth/cookie.ts`.
- `Before: <slug>[#<step>]` (optional) runs that tutorial's setup actions first, through that step when given, without capturing, so a tutorial that assumes a live session starts from a clean store. The queues, skill and money tutorials use `Before: run-session#4` (session started, no match queued yet).
- A `Note:` line under a step's fields records what the app does differently from the Tap / Happens / Check text; the capture script skips it.
- Three to eight steps per tutorial. Steps are numbered from 1 without gaps.
- `Status` is `published`; a tutorial not ready to show is not in this folder.
- Words from `docs/product-terms.md` only: Queue (never "Que"), Queue Session, Queue Master, Main Queue, Generate matches, unclaimed, invalid (never "void"), ROTRA in caps, Match done ≠ Session done. Short sentences, second person ("Tap Add player.").
- Nothing that is not v1: no MMR, EXP, peer reviews, Umpire, tournaments or Facebook login.

## Images

One image per step is implied, at two widths: `tutorials/<slug>/<nn>-375.webp` and `tutorials/<slug>/<nn>-1280.webp`, where `<nn>` is the two-digit step number (`01`, `02`, …). The capture script takes them from the `Route` and `Capture` fields; a step with no picture yet still has its fields. The published WebP files live in `apps/queue/public/tutorials/<slug>/` (one copy, shipped with the Queue app; the mockup dev server and build read the same folder), cropped to the region around the tapped control (stage 4): desktop 1120×700 (16:10), phone 720×540 (4:3). Next to them, `apps/queue/public/tutorials/focus.json` holds the tapped control's box in each published picture (`{ "<slug>/<nn>": { "375": [x, y, w, h] | null, "1280": [x, y, w, h] | null } }`, fractions of the picture); only the crop script reads it, as the fallback for a picture whose outline it cannot detect, so a box can be set there by hand. Raw captures land in `apps/e2e/.tutorials/raw/` and are not committed.

## FAQ format

```
# FAQ

## Players and your club
### <Question?>
<Answer: 2–5 sentences, traced to a module, product words.>
See: [<Tutorial title>](players/<slug>.md)
```

Every entry links to one tutorial. A group with no entries yet keeps its heading.

## Recapture and Higgsfield pass

Done once by #1226 (December 3, 2026); repeat it whenever a screen in a picture changes. Three stages, each a command.

### 1. Raw captures (free, local)

```bash
# Queue app in mock mode, one terminal
nvm use && pnpm --filter @rotra/queue exec next dev --port 9100
# every tutorial, both widths (about 10 minutes); or one with --only <slug>
nvm use && pnpm --filter @rotra/e2e tutorials:capture            # node apps/e2e/src/scripts/tutorials-capture.ts
```

Writes `apps/e2e/.tutorials/raw/<slug>/<nn>-<width>.png` (375 px at 2× = 750×1624, 1280 px at 1× = 1280×800), dark theme, mock sign-in cookie, the highlighted control drawn by the script (2 px `#00FF88` rounded outline with a glow, the control scrolled to the centre). The run is deterministic on the seeded mock data (`Math.random` is seeded in the page) and ends with the list of steps whose selector failed; fix the `Capture:` line until it ends with "All steps captured with their highlight." Dev-only chrome (Next's badge, the TanStack devtools button) is hidden. The folder is git-ignored.

### 2. Higgsfield pass (credits)

One generation per raw capture through the Higgsfield MCP tools: `media_upload` (20 files a call) → `curl -X PUT` each file → `media_confirm` → `generate_image_batch` (12 a call; the prompt and the requests can sit in the Higgsfield sandbox and be passed as `sandbox:` refs) → `jobs_wait` → download the `result_url` PNGs to `apps/e2e/.tutorials/gen/<slug>/<nn>-<width>.png`.

- Model: `gpt_image_2_6`. Parameters: `quality: high`, `resolution: 2k`, `output_format: png`, `background: opaque`, one `image_references` media (that step's raw capture), credits (no `use_unlim`, no project or folder).
- Desktop: `aspect_ratio: auto`, `size: 2048x1280` (16:10). Phone: `aspect_ratio: 3:4`, `size: 1536x2048`.
- Prompt, desktop (phone swaps the bracketed words):

  > Use the reference image exactly as it is: it is a [screenshot | phone screenshot] of a dark web app and must be reproduced pixel-faithfully, every word of its text sharp and legible, nothing in the UI redrawn, moved, recolored or invented. Place the entire screenshot, unchanged, inside [a thin minimal laptop/browser-window frame seen straight on (thin charcoal #1A1C1E bezel, slim top bar with three tiny dots), centered, filling about 72% of the image width | a thin minimal modern smartphone frame seen straight on (thin charcoal #1A1C1E body, rounded corners, no notch drawn over the content), centered, the phone about 62% of the image width]. Around the frame, a flat vector poster background with no outlines and no gradients: near-black #0B0B0C with a few large overlapping dark-green geometric shapes (deep forest greens such as #0F2A1E, #14402C, #0B1F17): angled slabs, a circle segment, a diagonal band, minimalist Samurai Jack flat style. Add exactly one bright mint (#00FF88) callout: a short slightly curved arrow with a small open arrowhead, drawn outside the frame, pointing at the control that already has a mint glowing outline in the screenshot. No other decoration, no extra text, no captions, no logos. Crisp, matte, poster-like.

- Cost: **2 credits per image** at these settings (`estimate_image_cost` quotes it). The December 3 pass: 222 images (111 steps × 2 widths) = 444 credits, plus 4 regenerated after the glance (financials 04 and 06, run-session 05, main-queue-vs-generate 04, all at 1280) = 452 credits in all; the phase-1 samples (two enhanced pictures, one redo, one unused plate) cost 8 more.
- Glance at every result against its raw capture (a contact sheet of 4–6 per page is enough): the model keeps the UI pixel-faithful in almost every case, but a label covered by a toast in the raw comes out blank, and a control cut by the sticky footer gets a stray highlight. Fix the raw (a `sleep:` before the step, the centred scroll) and regenerate that one image; at most twice.

### 3. Published WebP files

```bash
nvm use && pnpm --filter @rotra/e2e tutorials:webp [--only <slug>]   # node apps/e2e/src/scripts/tutorials-webp.ts
```

Reads `apps/e2e/.tutorials/gen/<slug>/<nn>-<width>.png` and writes `apps/queue/public/tutorials/<slug>/<nn>-<width>.webp`: desktop 1280×800, phone 750×1000, WebP quality 82 stepping down by 8 until the file is under 200 KB (a Playwright screenshot of the PNG laid out at the target size; no new dependency). The December 3 files are 14–45 KB each, 6.8 MB in all.

### 4. Crop to the control (free, local)

```bash
nvm use && pnpm --filter @rotra/e2e tutorials:focus [--only <slug>] [--sheet <dir>] [--check] [--force]   # node apps/e2e/src/scripts/tutorials-focus.ts
```

Owner, December 9, 2026: a step picture is the part of the screen around the tapped control, not the whole page with a magnified inset. The script reads the published WebP files, finds the device frame (every pixel that is not the poster's near-black or green) and the mint highlight around the tapped control (the mint connected component inside the frame with the strongest glow, else a clean hollow rectangle; else the box already in `focus.json`), and crops each picture inside the frame so the control takes about a fifth of the crop width on desktop and most of it on phones, never narrower than 36% (desktop) or 72% (phone) of the frame width, at 1120×700 (16:10) and 720×540 (4:3). It rewrites the WebP (quality 86, stepping down until under 200 KB) and writes the control's box, in the cropped picture, to `focus.json`. A picture that is already exactly the output size is finished and left alone (a fresh capture never is), so the script is safe to rerun after a partial regeneration; `--force` crops finished pictures again from their current pixels (a one-way loss of detail, used once on December 9). `--sheet <dir>` writes contact sheets with the detected boxes drawn (blue frame, magenta highlight) to glance at; `--check` only lists pictures that still need the crop. The run ends with the pictures where no highlight was detected: with a box in `focus.json` they were cropped around it (December 9, 2026: 19 of 222, set by hand off a gridded contact sheet of the originals); without one they get the top of the frame, so add the box in `focus.json` (fractions of the picture as it is on disk) and rerun.

Then `nvm use && pnpm --filter @rotra/e2e tutorials:sync` and `pnpm --filter @rotra/data tutorials:generate` so the mockup block and the generated content match the Markdown, and check one file through the mockup dev server: `node apps/mockup/dev-server.mjs` → `http://127.0.0.1:9003/queue-app/art/tutorials/add-saved-players/02-1280.webp` answers `200 image/webp`.

### When a screen changes

1. Fix the `Capture:` lines of the steps that show it (new control names, routes or fixture ids) and recapture with `--only <slug>` until no step fails.
2. Regenerate only those steps' images (2 credits each), glance, convert to WebP, replace the files in `apps/queue/public/tutorials/<slug>/` (their fresh size marks them as not cropped yet), then run the crop pass with `--only <slug>`; if a step's outline is not detected, set its box in `focus.json` and rerun.
3. If a Tap / Happens / Check sentence became untrue, change it and run the sync script; the mockup log for the change lists the pictures replaced.
