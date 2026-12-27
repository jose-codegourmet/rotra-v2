# Share leaderboard: unclaimed players show in full

Status: MOCKUP ONLY — the real app already behaves this way in real mode
Date: 2026-12-27
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › SHEETS.shareBoard
Route: /queue/sessions/<id> (Results tab) and /queue/s/<session> (Leaderboard tab) › Share leaderboard
Screen ID: Q-RESULTS, Q-PUBLIC-RESULTS
Artifact: none
Components: leaderboard-share-card
Supersedes: none
Superseded by: none

## What changed
- Before: the images in **Share leaderboard** masked everyone who is not registered, so unclaimed players read "J*** d*** C***".
- After: an unclaimed player shows their full name, and initials from it when they have no picture. That includes older unclaimed records with a phone and no email (Details required).
- Unchanged: private players and guests stay masked. The prototype's private players are its two Always private ones (Carlo Medina and Theo Ramos). Its sample data already has unclaimed players and guests, so it did not change. The Standings, the podium and every other dialog are as they were.

## Why
- Owner, December 27, 2026: the Queue prototype follows the business docs, where an unclaimed player is Public until they register ([identity module](../business_logic/product/player-information/modules/identity/README.md)). It was left open in [D-2026-12-26-03](../mvp/decisions/2026-12-26.md#d-2026-12-26-03).

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: an unclaimed player with a picture and one with initials (full name); a registered player (full name); an Always private player and a guest (masked name).
- Copy: no new or changed strings.
- Tokens: none.
- Known differences: mock mode shows every name in full on this image; the owner left it so (December 26–27, 2026).

## Reuse plan
- Reuses as is: `leaderboard-share-card`, `avatar`.
- Extends: none.
- New: none.
- Shares work with: [2026-11-13-share-leaderboard.md](2026-11-13-share-leaderboard.md) (the dialog itself).

## Docs updated
- Business logic: none needed (the ranking and identity modules already say this).
- Database design: none needed.
- Screen docs: none needed. The decision record is updated in a separate change.

## Real app work
- none
