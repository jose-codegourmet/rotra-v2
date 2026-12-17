# Queue Tutorials and FAQ, Phase 2: components, data, routes and states (epic #1220)

## Implemented

- [x] Mockup log `docs/mockup-changes/2026-12-03-queue-tutorials.md` set to `IN MOCK APP` for #1224–#1230 (in the #1229 commit).

- [x] #1227: Components (commit `feat(ui): tutorial group card, header, step with picture, FAQ item and next link`): six `@rotra/ui` components, `tutorial-group-card`, `tutorial-header`, `step-image-frame`, `tutorial-step`, `faq-item` and `next-tutorial-link`, each with a `.stories.tsx` and a `.meta.ts`, matching the Q-TUTORIALS, Q-TUTORIAL and Q-FAQ prototype screens.
- [x] #1228: Data (commit `feat(data): tutorial content generated from docs, hooks for both modes, picture check`): `packages/data/src/tutorial/` with types, the parser moved from `apps/e2e`, `generate.ts` that writes the checked-in `generated.ts` from `docs/tutorials`, query keys, fetchers with no data-mode branch, and the hooks `useTutorials`, `useTutorial` and `useFaq`. A `tutorials:check` step in `make check` fails on a stale generated module or a missing step picture. A vitest unit covers the content shape.
- [x] #1229: Routes and nav (commit `feat(queue): tutorials routes, pages and the Tutorials nav entry in mock and real mode`): routes `/tutorials`, `/tutorials/[slug]` and `/tutorials/faq` in `apps/queue`, containers in `tutorials/_components/`, a not-found page for an unknown slug, the Tutorials rail item last with the `nav-book` icon, and `/tutorials` among the license-gated prefixes. The content is the same in mock and real mode.
- [x] #1230: States (commit `feat(ui,queue): tutorial loading, failed picture, empty group, offline and motion states`): skeletons that match the layout, a failed-picture state with the alt text and "Picture not available", an empty group reading "No tutorials yet.", reduced-motion transitions, an accessibility check, and the Tutorials row in `docs/screens/product/state-matrix.md`.
- [x] Helper (commit `chore(skills): screenshot helper writes the app theme key so light shots are light`): `.claude/skills/rotra-ticket/screenshot.mjs` writes the app theme key so light-theme screenshots are light.

## Verification

- [x] `make check`: `check: OK` on 2026-12-03 on the last commit.
- [x] Playwright screenshots of the Queue app in mock mode on 2026-12-03 at 375 px and 1280 px, dark and light, of /tutorials, /tutorials/add-saved-players, /tutorials/bagging-mode and /tutorials/faq, compared with the prototype at the same widths.
- Not compared: real mode against a database (no local Supabase run; the fetchers have no mode branch), the Storybook stories visually, the failed-picture and empty-group states in the app (stories only), a cold reload with the network off (no service worker by design, architecture §9), and keyboard and screen-reader order by hand.

## Not done

- No service worker, so Tutorials read offline only through in-app navigation after an online visit.
- An unknown slug answers HTTP 200 with the not-found page (client-side `notFound()`), not a 404 status.
- The `Note:` lines from Phase 1 on app-versus-module gaps are unchanged (see `openspec/changes/Q32/tasks.md`).
