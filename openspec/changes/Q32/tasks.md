# Queue Tutorials and FAQ, Phase 1: mockup, content and pictures (epic #1220)

## Implemented

- [x] #1224: Mockup and docs (commit `docs(mockup): queue Tutorials section with a nav entry, index, tutorial page and FAQ`): Tutorials left-nav entry as the last item, the Q-TUTORIALS index with five groups and an FAQ card, the Q-TUTORIAL page with Tap / Happens / Check step cards and 3:4 / 16:10 picture frames, and the Q-FAQ page. Log `docs/mockup-changes/2026-12-03-queue-tutorials.md`, screen doc `docs/screens/product/modules/queue/tutorials.md`, `navigation.md` and `product-terms.md` updated. Owner decisions of December 3, 2026: left nav, Queue Master only, one FAQ page, stills only, English only.
- [x] #1225: Content (commit `docs(tutorials): queue tutorial and FAQ content traced to the business modules`): 20 tutorials, 111 steps and 7 FAQ entries under `docs/tutorials/queue/`, format in `docs/tutorials/README.md`. Every step has Screen, Route and Capture and a Sources line to the business modules; `Note:` lines mark where the app differs from the module text.
- [x] #1226: Captures, pictures and sync (commit `feat(e2e,mockup): tutorial step captures, Higgsfield pictures and synced content`): `apps/e2e/src/scripts/tutorials-capture.ts` (raw captures of the mock-mode Queue app at 375 and 1280, dark, highlight drawn by the script, into the gitignored `apps/e2e/.tutorials/raw/`), `tutorials-sync.ts` (regenerates the mockup's tutorials block from the Markdown), `tutorials-webp.ts`, and the shared parser in `apps/e2e/src/tutorials/`. 222 published WebPs in `apps/queue/public/tutorials/<slug>/<nn>-<width>.webp` (6.8 MB), generated with Higgsfield gpt_image_2_6 at 2 credits each (460 credits including samples and four regenerations). The mockup dev server and build read that folder. The recipe is in `docs/tutorials/README.md`.

## Verification

- [x] `make check`: `check: OK` on 2026-12-03 on the last commit (run twice that day).
- [x] Mockup screenshots on 2026-12-03 via Playwright at 375 px and 1280 px, dark and light, of /queue/tutorials, /queue/tutorials/add-saved-players, /queue/tutorials/bagging-mode and /queue/tutorials/faq, with the published pictures loading.
- [x] The Higgsfield pictures glanced one by one against their raw captures (four regenerated).
- Not compared: the real Queue app (no app code in this batch), Storybook (no components yet), the light theme of the pictures (dark only by decision), and the capture run on a machine other than the one of December 3.

## Not done

- Phase 2 tickets #1227 to #1230 (components, data, routes, states) are a second batch.
- The raw captures are not in the repo (regenerable with `tutorials-capture.ts`).
- Deviations from the ticket text: raw captures live in `apps/e2e/.tutorials/raw/`, not `apps/queue/public/tutorials/raw/`; published files are WebP, not PNG.
- The `Note:` lines in the tutorials list where the app differs from the business modules, for the owner to settle in the docs or the app: Player Information rows save on tap, the Requests card is always open, a free court reads "Free · Tap to fill", Match done asks for the result and the next match, a handicap clears on a second tap, there is no Archive for saved players (Delete player instead), scoring mode in real mode reads 16/31, and the inventory screen-doc footer is stale against D-2026-11-26-01.
- One 375 px capture (match-requests step 1) shows the app's own clipped chip.
- No Player-facing tutorial set (out of scope by decision).
