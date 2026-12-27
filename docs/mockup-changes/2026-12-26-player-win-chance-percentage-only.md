# Player app: a game with an Always private player shows the Win chance percentage only

Status: NEW
Date: 2026-12-26
App: player
Mockup: apps/mockup/player-app/rotra-player.html › `SHEETS_WINCHANCE`
Route: /player/matches/<matchId> › Win chance pill or a team's percent chip (sample game: /player/matches/b11-s0-1)
Screen ID: P-WIN-CHANCE, on P-MATCH-PAGE
Artifact: none
Components: win-chance-dialog
Supersedes: 2026-12-26-player-win-chance-hidden.md
Superseded by: 2026-12-27-player-win-chance-hidden-percentage.md

## What changed
- In a finished game with an **Always private** player other than the viewer: before, only that player's card and their team's average read "Hidden". Now every player's card reads "Hidden" on the line where "Form rating 4.5" was, with no rows under it, and both team averages read "Hidden". The viewer gets the percentage only.
- With two Always private players in the game, each of them gets the percentage only too, because the other one is in it.
- Unchanged: the percentages, the Favored and Upset chips, the names, masking and pictures on the cards, and the footer text. A game with no Always private player other than the viewer shows everything, as before. Guests and Private players do not count.

## Why
- Owner, December 26, 2026, by accepting an option (a summary, not the owner's words): in a game with an Always private player, everyone except that player sees the percentage only.
- The Always private player's level could still be worked back from the percentage, the other team's average and the partner's form rating. [D-2026-12-26-01](../mvp/decisions/2026-12-26.md#d-2026-12-26-01) recorded this as an open point.

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: a game with an Always private player, seen by a visitor and by another signed-in player ("Hidden" six times: four cards and two averages in doubles); a game whose only Always private player is the viewer (everything shown); a game with two, seen by one of them ("Hidden" six times); a game with a guest or a Private player and no Always private player (everything shown).
- Copy: "Hidden", as before, now on every card and both averages. No other copy, icon or tooltip.
- Tokens: none.
- Known differences: none.

## Reuse plan
- Reuses as is: `win-chance-dialog` — it already draws a player with no rows and no form rating, and a team with no average, as "Hidden". Only its comments, `.meta.ts` and the `HiddenPlayer` stories change.
- Extends: none.
- New: none.
- Shares work with: [2026-11-27-player-win-chance.md](2026-11-27-player-win-chance.md) (the dialog itself).

## Docs updated
- Business logic: `docs/business_logic/product/player-information/README.md` — follows in a separate change, with the decision entry.
- Database design: none needed (nothing stored).
- Screen docs: `docs/screens/product/modules/player-information/match-page.md` — the Win chance sentences.

## Real app work
- The game page read leaves out every player's rows and form rating, and both team averages, when the game has an Always private player other than the viewer: the Go API, the `@rotra/db` service and the mock read in `@rotra/data`. Built on this same branch.
- `WinChanceDialog` in `@rotra/ui`: the dark and light `HiddenPlayer` stories show the new state.
- Checked: the mockup's dialog alone, in a headless browser at 375 px and 1280 px, dark and light, in each state above, the last one with a Private player and no guest. The state with two Always private players needed changed sample data for the check; the sample data has only one such player. Not compared yet: the stories and the real Player app beside the mockup.
