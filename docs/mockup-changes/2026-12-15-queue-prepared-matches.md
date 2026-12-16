# Queue app: prepare matches into the Main Queue before Start session

Status: IN MOCK APP — #1218
Date: 2026-12-15
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › Preparation, **Main Queue** tab (`prepQueue`, `queuePane`, `autoPane`, `SHEETS.editor`, `SHEETS.suggest`, `SHEETS.bagging`, `SHEETS.start`); demo matches `seedPrepared`; action `prepGen`
Route: /queue/sessions/s-tonight/preparation?tab=queue
Screen ID: Q-PREPARE, Q-QUEUE
Artifact: none
Components: queue-grid, match-card, match-lineup-form, player-picker-sheet, swap-picker-sheet, replace-player-sheet, bagging-pair-sheet, auto-queue-workspace, start-session-sheet
Supersedes: none
Superseded by: none

## What changed
- **Preparation** → a **Main Queue** tab with the number of prepared matches, after Payments and before Settings. Before Start only; during play its link falls back to Overview.
- **The tab** is the live Main Queue: Add match, Suggest, Generate Queue, Clear queue, search, slide and grid, reorder, edit, switch sides, remove. One line replaces the mode line: “These matches wait in the Main Queue when you start the session.”
- **No courts before Start:** no Put on court, no status line on a healthy card, and the help leaves out “Any card marked ready can go on court now, whatever its place.”
- **Who can play:** every confirmed player can be picked, present or not. Pickers show the level instead of the rest time and have no Show filter. Generate Queue and Suggest leave out players already in a prepared match and players with no level. By hand a player can be in several prepared matches.
- **Generate Queue** opens inside the tab with a **Main Queue** back button; Add to Main Queue returns to the queue. Plan Ahead is not offered, because it needs courts.
- **Start session?** lists **Main Queue · N prepared matches** when there are any. Starting keeps them, in order.
- **Sample data:** two prepared matches in tonight's session. Use Reset to see them over an older saved state.

## Why
- #1218, owner: line up the first games before the night starts.
- [D-2026-12-15-04](../mvp/decisions/2026-12-15.md#d-2026-12-15-04), December 15, 2026: confirmed roster only, private until Start, a broken match joins as Needs attention.

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: prepared matches; none (the live empty text “No waiting matches…” with the live actions); someone left the roster (Needs attention); nobody left to generate from; generator with no drafts and with drafts; Start sheet with and without prepared matches.
- Copy: “These matches wait in the Main Queue when you start the session.”; “Matches from the confirmed roster, present or not.”; “Not enough free players.”; “Confirmed players”; “Main Queue”, “N prepared matches”; D-CLEAR-QUEUE keeps only “You can add or generate matches again afterwards.”
- Tokens: none
- Known differences: none

## Reuse plan
- Reuses as is: tabs, tab menu, swap handling, player-games dialog, profile sheet
- Extends: queue-grid, match-lineup-form, player-picker-sheet, bagging-pair-sheet, auto-queue-workspace — `beforeStart`; match-card — no status line for an empty reason; swap-picker-sheet, replace-player-sheet — `statusText`; start-session-sheet — `preparedMatchCount`
- New: none in `@rotra/ui`
- Shares work with: none

## Docs updated
- Business logic: queueing/README.md — Prepared matches; sessions/README.md and flow/session-lifecycle.md — Start, Cancel; players/README.md — stepping down before Start
- Database design: queue/modules/matches-queue.md, sessions-roster.md, command-contracts.md, transactions.md, services.md — which commands run in a prepared session, what Start does, who can read the rows; no migration
- Screen docs: queue/session-setup.md — Q-PREPARE, Q-START; queue/match-queue.md — before Start; dialogs.md — D-START-SESSION, D-CLEAR-QUEUE; state-matrix.md; product-terms.md — Prepared match

## Real app work
- The same in the mock app and real mode: the queue commands open for a prepared session, the generators' player pool, public reads hide waiting matches before Start, Cancel session drops them, the Preparation tab.
