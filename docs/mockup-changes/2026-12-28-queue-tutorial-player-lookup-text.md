# Tutorials: Player lookup also finds players by name

Status: MOCKUP ONLY — the Queue app reads the same generated tutorial text, corrected in the same commit, and Player lookup already works this way in real mode
Date: 2026-12-28
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › Tutorials block (between `tutorials:begin` and `tutorials:end`), Q-TUTORIAL
Route: /queue/tutorials/add-saved-players
Screen ID: Q-TUTORIAL
Artifact: none
Components: tutorial-step
Supersedes: none
Superseded by: none

## What changed
- "Adding players to your club", step 3 (Find a ROTRA player by RTR ID or email), Happens: before, a registered player was never found by name. After, part of a name or nickname also finds players, except an Always private player (exact RTR ID or exact email only), and a player with Hide me from Player Information on is never found.
- Text only: no layout, style, script or control changed.

## Why
- Later owner decisions made the sentence untrue: [D-2026-12-09-01](../mvp/decisions/2026-12-09.md#d-2026-12-09-01) (search by name or nickname), [D-2026-12-26-02](../mvp/decisions/2026-12-26.md#d-2026-12-26-02) (Always private) and [D-2026-12-27-02](../mvp/decisions/2026-12-27.md#d-2026-12-27-02) (Hide me). Found by the docs pass of December 28, 2026.

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: default only.
- Copy: "ROTRA lists the one player with that RTR ID or email, with their name, RTR ID and rank. Part of a name or nickname also finds players, except an Always private player, who is found only by their exact RTR ID or exact email. A player with Hide me from Player Information on is never found."
- Tokens: none
- Known differences: mock mode's Player lookup still finds an Always private player by name (owner, December 26–27, 2026: "leave mock mode", [D-2026-12-26-02](../mvp/decisions/2026-12-26.md#d-2026-12-26-02)).

## Reuse plan
- Reuses as is: `tutorial-step`.
- Extends: none.
- New: none.
- Shares work with: [2026-12-28-queue-tutorial-win-chance-text.md](2026-12-28-queue-tutorial-win-chance-text.md) (the same tutorials block).

## Docs updated
- Tutorials: `docs/tutorials/queue/players/add-saved-players.md`, the source of the text.
- Business logic: `docs/business_logic/product/queue/modules/players/README.md` — the note on how real mode's lookup works no longer says exact RTR ID or email only.
- Database design: none needed.
- Screen docs: none needed.

## Real app work
- none
