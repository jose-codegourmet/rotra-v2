# Player app: an Always private player reads "Hidden" in the Win chance dialog

Status: NEW
Date: 2026-12-26
App: player
Mockup: apps/mockup/player-app/rotra-player.html › `SHEETS_WINCHANCE`
Route: /player/matches/<matchId> › Win chance pill or a team's percent chip
Screen ID: P-WIN-CHANCE, on P-MATCH-PAGE
Artifact: none
Components: win-chance-dialog
Decision: [D-2026-12-26-01](../mvp/decisions/2026-12-26.md#d-2026-12-26-01)
Supersedes: none
Superseded by: 2026-12-26-player-win-chance-percentage-only.md

## What changed
- For a player whose profile is **Always private**, anyone but the player, signed in or not: before, the dialog showed their form rating and every row, level included. Now their masked name and picture stay as they were, "Hidden" stands on the line where "Form rating 4.5" was, and there are no rows under it.
- That team's average reads "Hidden" in place of the number, whichever of its players is Always private.
- Unchanged: the percentages, the Favored and Upset chips, the partner's rows and form rating, the other team and its average, and the footer text. The player themself still sees everything. Guests, and Private players seen by a visitor, keep their rows.

## Why
- Owner, December 26, 2026: "ok go ahead", accepting the suggestion recorded in D-2026-12-26-01: the level row shows the level directly, and with two players on a team the average plus the partner's level gives it away.
- The decision left open what stands in place of the hidden parts. The owner chose the word Hidden in both places, with no other copy.

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: an Always private player seen by a visitor and by another signed-in player ("Hidden" twice on that team); the same game opened by the player (everything shown); a guest, and a Private player seen by a visitor (rows shown, as before).
- Copy: "Hidden" (new, on the form rating's line and as the Team average value). Nothing else is new: no explanation, icon or tooltip.
- Tokens: none.
- Known differences: none.

## Reuse plan
- Reuses as is: the dialog (sheet) shell, `avatar`, `chip`.
- Extends: `win-chance-dialog` — a player with no rows and no form rating, and a team with no average.
- New: none.
- Shares work with: [2026-11-27-player-win-chance.md](2026-11-27-player-win-chance.md) (the dialog itself).

## Docs updated
- Business logic: `docs/business_logic/product/player-information/README.md` — follows in a separate change.
- Database design: none needed (nothing stored).
- Screen docs: `docs/screens/product/modules/player-information/match-page.md` — the hidden state.

## Real app work
- Built on this branch: `WinChanceDialog` in `@rotra/ui` renders the hidden state, with dark and light stories; the game page read leaves the rows, form rating and team average out for everyone but the player, in mock mode (`@rotra/data`) and in real mode (the Go API and the `@rotra/db` service).
- Compared: the mockup's dialog and the `HiddenPlayer` stories were each opened at 375 px and 1280 px, dark and light; both read "Hidden" in the same two places. The real Player app's page was not opened in a browser beside the mockup on the same data. The regression suite (REG-141b, REG-141c) checks what the server sends, not how it looks.
