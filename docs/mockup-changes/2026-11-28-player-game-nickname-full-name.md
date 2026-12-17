# Player Game page: nickname first, full name under it

Status: NEW
Date: 2026-11-28
App: player
Mockup: apps/mockup/player-app/rotra-player.html › `viewMatch` (VS card and Player stats card)
Route: /matches/<matchId>
Screen ID: P-MATCH
Artifact: https://claude.ai/artifact/NYyDBY1G2Y8A4ozwGgP98z
Components: match-vs-card, match-player-stats
Supersedes: none
Superseded by: none

## What changed
- VS card and Player stats card: a registered, visible player shows the nickname in bold with the full name under it, muted (before: the full name only).
- No nickname, a guest, or a masked player: one name, as before. **You** shows "nickname · full name" under it.

## Why
- Owner artifact comment, November 28, 2026, on the Game page: "can you change the layout so it looks appealing for the player information and remember Nickname, full name". This log covers the name order; a wider layout change was not specified.

## Like for like
- Compare at: 375 px and 1280 px, dark and light, signed in as Migs (You, Jom, Nins) and signed out (masked names).
- States: player with and without a nickname, guest, masked, You; the stats card after tapping a player.
- Copy: no new strings.
- Tokens: none
- Known differences: the court's face labels keep first names.

## Reuse plan
- Extends: the VS card player button and the stats card head. New: none.

## Docs updated
- Screen: `docs/screens/product/modules/player-information/match-page.md` (VS card names). Business logic and database: none.

## Real app work
- Name stack on the Game page's VS card and stats card.
