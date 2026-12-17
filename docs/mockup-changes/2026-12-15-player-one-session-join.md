# Player app: a join is declined while another session holds the player

Status: IN MOCK APP — #1223
Date: 2026-12-15
App: player
Mockup: apps/mockup/player-app/rotra-player.html › `pubHeldBy`, `PUB_HELD`, `pubHeldNotice`, `joinCard`, `pubSendReq`, `openSessionPage`, `demoHeld`; `SESSION_DIR` (`s-thu-late`, `s-fri-late`, `s-sat-social`)
Route: /s/<slug>
Screen ID: Q-PUBLIC-JOIN
Artifact: none
Components: join-request-card, notice
Supersedes: none
Superseded by: none

## What changed
- **Request to join as NAME**, **Join as NAME** and their waitlist forms: when another unfinished session already holds the signed-in player at this time, the tap is declined. Nothing is saved and nobody is told.
- **Notice in the card:** the **Want to play?** card shows a warning notice above the button, with the reason and **Open that session**, which opens the other session's page. The button stays, so the player can try again after cancelling or leaving there.
- **Three messages**, by what holds the player: a pending request, a place, a waitlist place. With more than one, the earliest decides.
- Guests see no change. A session that only touches the other's start or end is not held.
- **Sample data:** three Talamban Racket Club sessions overlap sessions Migs is already in, waitlisted for or asked to join. **Prototype › One session at a time** opens each.

## Why
- #1223 and [D-2026-11-29-02](../mvp/decisions/2026-11-29.md#d-2026-11-29-02): a player is in one session at a time, and an overlapping request is declined when it is sent.

## Like for like
- Copy: “You already asked to join [club]'s session at this time. Cancel that request to join this one.”; “You're already in [club]'s session at this time. Leave that session to join this one.”; “You're on the waitlist for [club]'s session at this time. Leave that waitlist to join this one.”; **Open that session**
- Tokens: none
- Known differences: the mockup takes the first session it finds, because its sample requests carry no time; the app takes the earliest. The mockup has no member join and no Join a slot / Be waitlisted choice for a signed-in player; the app shows the same notice above the button there too. In the app a tap on the Participants tab's button also shows the message as a toast, because the card can be out of view.

## Reuse plan
- Reuses as is: notice, button
- Extends: join-request-card — `heldJoin`, the notice above the button
- New: none
- Shares work with: #1222 (the Queue Master's side) uses the same overlap rule

## Docs updated
- Business logic: queue/modules/players/README.md, sessions/README.md — the player's own join
- Database design: command-contracts.md, transactions.md, queue/modules/sessions-roster.md — the check, its error fields and the lock order
- Screen docs: queue/public-session.md — Q-PUBLIC-JOIN; state-matrix.md — the declined join; player-information/access-registration.md — the session invite's join

## Real app work
- The check inside the Player's join in both modes, the per-player lock in real mode, the notice on the join card, and sample sessions for each message.
