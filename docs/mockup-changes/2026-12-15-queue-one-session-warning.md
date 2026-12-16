# Queue app: warn when a player is already in another club's session

Status: IN MOCK APP — #1222
Date: 2026-12-15
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › `SHEETS.overfill`, `needsElsewhere`, `heldElsewhere`, `playingElsewhere`; actions `confirmAdd`, `confirmNew`, `confirmReq`, `confirmDispatch`, `placeOnCourt`, `pickNextMatch`, `confirmSwap`, `confirmReplace`, `confirmSub`; `autoFill`
Route: /queue/sessions/s-tonight/preparation
Screen ID: Q-ADD-PLAYER, D-OVERFILL, Q-REQUESTS, Q-LIVE
Artifact: none
Components: overfill-confirm, add-player-sheet, join-requests-panel, confirm-sheet
Supersedes: none
Superseded by: none

## What changed
- **Add player** and **Confirm** on a join request: when the player is already in another club's session at this time, the D-OVERFILL dialog “Add [Player] anyway?” asks once, with Cancel and **Add anyway**.
- **One dialog for everything:** when the roster is also full, or the level is outside the session's levels, the same dialog shows those lines too. **Add to waitlist** shows only when the roster is full.
- **A join request** warns only when the player asked another club first. The level warning on a request stays inline.
- **Match step:** putting a match on court, swapping it on, or bringing in a player who is on court at another club is refused with their name. **Auto Queue** skips that match and takes the next ready one.
- The warning never says which club, which session, or whether the player is confirmed, waitlisted or only asked.
- **Sample data:** Jun Alcantara (saved), Trish Mendoza (Player Information) and Paolo Reyes' join request are held elsewhere. **Prototype controls › Player playing at another club** shows the match message in a live example.

## Why
- #1222 and [D-2026-11-29-02](../mvp/decisions/2026-11-29.md#d-2026-11-29-02): a player is in one session at a time, the earliest request holds them, and the Queue Master can still add them.

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: the warning alone; with a full roster; with a level outside the range; with both; a join request; the match message; Auto Queue skipping a match.
- Copy: “[Player] is already in another club's session at this time.”; “[Player] is already in another of your sessions at this time.”; “You can still add them. They can play at only one club at a time.”; “[Player] is playing at another club right now.”
- Tokens: none
- Known differences: the mockup has no second session of the same club at the same time, so “another of your sessions” is not reachable. The mock app has only one club's courts, so the match message and the Auto Queue skip show in the mockup and in real mode, not in mock mode; its sample player is Nina Ocampo.

## Reuse plan
- Reuses as is: confirm-sheet, add-player-sheet, join-requests-panel
- Extends: overfill-confirm — the other-session and level lines
- New: none
- Shares work with: #1223 (the player's side) uses the same overlap rule

## Docs updated
- Business logic: queue/modules/players/README.md, sessions/README.md, matches/README.md, queueing/README.md — one session at a time, Auto Queue skip
- Database design: command-contracts.md, transactions.md, services.md, queue/modules/matches-queue.md — `allowOtherSession`, the holds lookup, the match refusal
- Screen docs: dialogs.md — D-OVERFILL; queue/players-roster.md — Add player; queue/session-setup.md — join requests; queue/match-control.md, state-matrix.md — the match message

## Real app work
- The overlap rule and its lookup in both modes, the `allowOtherSession` flag on every Queue Master add, the check before the dialog, and the match-step message with the Auto Queue skip.
