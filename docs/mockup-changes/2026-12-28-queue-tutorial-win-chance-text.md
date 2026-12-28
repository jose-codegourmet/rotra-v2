# Tutorials and FAQ: who sees Win chance, and what a club sees of another club's unclaimed player

Status: MOCKUP ONLY — the Queue app reads the same generated tutorial text, corrected in the same commit
Date: 2026-12-28
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › Tutorials block (between `tutorials:begin` and `tutorials:end`), Q-FAQ and Q-TUTORIAL
Route: /queue/tutorials/faq · /queue/tutorials/player-kinds
Screen ID: Q-FAQ, Q-TUTORIAL
Artifact: none
Components: faq-item, tutorial-step
Supersedes: none
Superseded by: none

## What changed
- FAQ, "What is a win rate, and what does the match win chance mean?": before, only the Queue Master saw win chance and it was never in the Player app. After, the match cards stay Queue Master only, and players see a win chance on finished games in ROTRA Player, or **Hidden** when another player in the game is Always private.
- "Guest, unclaimed and registered: the difference", step 3 (Pick Unclaimed), Check: before, a club never saw another club's details. After, it sees the name and picture of the club that saved the player first, never a level, and enters its own name.
- Text only: no layout, style, script or control changed.

## Why
- Later owner decisions made the two sentences untrue: [D-2026-11-27-03](../mvp/decisions/2026-11-27.md#d-2026-11-27-03) and [D-2026-12-27-01](../mvp/decisions/2026-12-27.md#d-2026-12-27-01) (Win chance), [D-2026-11-23-01](../mvp/decisions/2026-11-23.md#d-2026-11-23-01) and [D-2026-12-09-01](../mvp/decisions/2026-12-09.md#d-2026-12-09-01) (Player lookup). Found by the docs pass of December 27, 2026.

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: default only.
- Copy:
  - FAQ: "The win chance on your match cards is for the Queue Master only; players see one on finished games in ROTRA Player, worked out without tonight's results, games in a row or handicap, and it reads Hidden, with no Upset mark, when another player in the game is Always private. It is never on the public page, in results or in exports."
  - Check: "Each club keeps its own details for an unclaimed player; for another club's unclaimed player, Player Information shows you the name and picture of the club that saved them first, never a level, and you still enter your own name for them."
- Tokens: none
- Known differences: none

## Reuse plan
- Reuses as is: `faq-item`, `tutorial-step`.
- Extends: none.
- New: none.
- Shares work with: [2026-12-03-queue-tutorials.md](2026-12-03-queue-tutorials.md) (the section itself).

## Docs updated
- Tutorials: `docs/tutorials/queue/faq.md` and `docs/tutorials/queue/players/player-kinds.md`, the source of both texts.
- Business logic: `docs/business_logic/product/queue/modules/players/README.md` — the Saved players row no longer says it is the only place names are searched.
- Database design: none needed.
- Screen docs: none needed.

## Real app work
- none
