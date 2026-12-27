# Player app: Win chance reads "Hidden" in a game with an Always private player

Status: NEW
Date: 2026-12-27
App: player
Mockup: apps/mockup/player-app/rotra-player.html › `wcGame`, `gameRow`, the VS card (`viewMatch`), `SHEETS_WINCHANCE`
Route: /player/matches/b43-s5-2 (Game page and dialog) · /player/players/b73/games (one hidden game in the list)
Screen ID: P-MATCH-PAGE, P-WIN-CHANCE on it, and P-MATCH-HISTORY
Artifact: none
Components: win-chance-dialog, game-row, match-page, vs-card
Supersedes: 2026-12-26-player-win-chance-percentage-only.md
Superseded by: none

## What changed
In a finished game with an **Always private** player other than the viewer (a signed-out viewer is treated like any other viewer):
- **Court pill**, in every game list and on the Game page: "41% · 59%" → one "Hidden". The **Upset** pill is not shown.
- **Team chips on the VS card:** each team's percent → "Hidden", always in the neutral tone.
- **Win chance dialog:** each team's percent → "Hidden", with no **Favored** chip or accent border, and no **Upset** chip in the title. The pill and the chips still open it.
- Unchanged: "Hidden" on every player's card and both team averages, the names, masking and pictures, and the footer text with its finished match sentence. A game with no Always private player other than the viewer shows everything. Guests and Private players do not count.
- An Always private player sees everything in their own game, unless another Always private player is in it.

## Why
- Owner's decision, December 27, 2026 (a summary, not the owner's words): in such a game the percentage reads "Hidden" and the Upset mark is not shown; the finished mark stays.
- Form ratings are the same in every game of a session, so the hidden level could still be worked out from the percentage and the other players' ratings in their other games: the known gap of [D-2026-12-26-01](../mvp/decisions/2026-12-26.md#d-2026-12-26-01).

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: hidden for a visitor and for another signed-in player; the Always private player's own game (everything shown); a game with two Always private players, seen by one of them (hidden); a game without one (unchanged); a partial game (no pill, unchanged); an Upset game that is hidden (no Upset anywhere).
- Copy: "Hidden". Tooltip of the pill in lists: "Win chance · Hidden". Accessible name of the pill and chips that open the dialog: "Win chance Hidden. Explain". No percentage, "favored" or "Upset" is left in a label or tooltip.
- Tokens: none. The pill's "Hidden" is not in capitals, unlike the format pill beside it.
- Known differences: none.

## Reuse plan
- Reuses as is: `match-court` — its Win chance pill takes any text and has the Upset pill off.
- Extends: `game-row`, `match-page`, `win-chance-dialog`, `vs-card` — a null chance reads "Hidden".
- New: none.
- Shares work with: [2026-11-27-player-win-chance.md](2026-11-27-player-win-chance.md) (the pills, chips and dialog).

## Docs updated
- Business logic: `docs/business_logic/product/player-information/README.md` — follows in a separate change, with the decision entry.
- Database design: none needed (nothing stored).
- Screen docs: `docs/screens/product/modules/player-information/match-page.md` — the Win chance sentences.

## Real app work
- The game page read (its earlier games included) and the player's list of games send null for the percentage and the Upset: the Go API, the `@rotra/db` service and the mock reads in `@rotra/data`. Built on this same branch.
- `@rotra/ui`: a null chance reads "Hidden" in `game-row`, `match-page`, `vs-card` and `win-chance-dialog`, with dark and light stories. Built on this same branch.
- Checked: the mockup's Game page and dialog in a headless browser at 375 px and 1280 px, dark and light, signed out and signed in; its list pill in the default theme only; the hidden stories at both widths in both themes. Not compared yet: the real Player app beside the mockup.
