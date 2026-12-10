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

One image per step is implied, at two widths: `tutorials/<slug>/<nn>-375.webp` and `tutorials/<slug>/<nn>-1280.webp`, where `<nn>` is the two-digit step number (`01`, `02`, …). The capture script takes them from the `Route` and `Capture` fields; a step with no picture yet still has its fields. The published WebP files live in `apps/queue/public/tutorials/<slug>/` (one copy, shipped with the Queue app; the mockup dev server and build read the same folder). Each is a plain Playwright capture of the mock-mode app, cropped to the region around the tapped control (owner, December 9 and 10, 2026: not the whole page, and no art pass): desktop 1120×700 (16:10), phone 720×540 (4:3), scaled down from a 3× capture so the text stays sharp. Raw captures land in `apps/e2e/.tutorials/raw/` and are not committed.

## FAQ format

```
# FAQ

## Players and your club
### <Question?>
<Answer: 2–5 sentences, traced to a module, product words.>
See: [<Tutorial title>](players/<slug>.md)
```

Every entry links to one tutorial. A group with no entries yet keeps its heading.

## Recapture

Done by #1226 (December 3, 2026) and redone on December 10, 2026 as plain captures; repeat it whenever a screen in a picture changes. Two stages, each a command.

### 1. Captures, cropped to the control (free, local)

```bash
# Queue app in mock mode, one terminal
nvm use && pnpm --filter @rotra/queue exec next dev --port 9100
# every tutorial, both widths (about 15 minutes); or one with --only <slug>
nvm use && pnpm --filter @rotra/e2e tutorials:capture            # node apps/e2e/src/scripts/tutorials-capture.ts
```

Writes `apps/e2e/.tutorials/raw/<slug>/<nn>-<width>.png`: dark theme, mock sign-in cookie, the highlighted control drawn by the script (2 px `#00FF88` rounded outline with a glow, the control scrolled to the centre), then the viewport cropped around that control at 3× device pixels: 16:10 at 1280 px (the control about a fifth of the crop width, the crop never narrower than 36% of the viewport) and 4:3 at 375 px (the control most of the width, never narrower than 72%), centred on the control and kept inside the viewport. A step without a highlight gets the top of the viewport at that aspect. The run is deterministic on the seeded mock data (`Math.random` is seeded in the page) and ends with the list of steps whose selector failed; fix the `Capture:` line until it ends with "All steps captured with their highlight." Dev-only chrome (Next's badge, the TanStack devtools button) is hidden. The folder is git-ignored.

History: the December 3 pictures went through a Higgsfield pass (the capture inside a drawn device frame on a flat poster, an arrow at the control; `gpt_image_2_6`, 2 credits each, 452 credits in all). The owner found them too soft and, on December 10, replaced them with these plain captures; the art pass is gone from the recipe.

### 2. Published WebP files

```bash
nvm use && pnpm --filter @rotra/e2e tutorials:webp [--only <slug>]   # node apps/e2e/src/scripts/tutorials-webp.ts
```

Reads `apps/e2e/.tutorials/raw/<slug>/<nn>-<width>.png` and writes `apps/queue/public/tutorials/<slug>/<nn>-<width>.webp`: desktop 1120×700, phone 720×540, WebP quality 86 stepping down by 8 until the file is under 200 KB (a Playwright screenshot of the PNG laid out at the target size; no new dependency).

Then `nvm use && pnpm --filter @rotra/e2e tutorials:sync` and `pnpm --filter @rotra/data tutorials:generate` so the mockup block and the generated content match the Markdown, and check one file through the mockup dev server: `node apps/mockup/dev-server.mjs` → `http://127.0.0.1:9003/queue-app/art/tutorials/add-saved-players/02-1280.webp` answers `200 image/webp`.

### When a screen changes

1. Fix the `Capture:` lines of the steps that show it (new control names, routes or fixture ids) and recapture with `--only <slug>` until no step fails.
2. Run the WebP stage with `--only <slug>` and glance at the new pictures.
3. If a Tap / Happens / Check sentence became untrue, change it and run the sync script; the mockup log for the change lists the pictures replaced.
