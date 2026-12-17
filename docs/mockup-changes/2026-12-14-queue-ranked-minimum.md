# Queue app: a ranked session needs 2 courts and 16 players present at Finish, or it finishes not ranked

Status: NEW
Date: 2026-12-14
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › session setup (Formats and mode › Record games, the review), the live console header (`viewConsole`), action `confirmDone`, action `saveSetup`; helpers `RANKED_MIN_PLAYERS`, `RANKED_MIN_COURTS`, `rankedCount()`, `rankedAtFinish()`
Route: /queue/sessions/new (Formats and mode, Record games); /queue/sessions/s-tonight (live console, Session done)
Screen ID: Q-SETUP, Q-CONSOLE, Q-FINALIZE-PROGRESS
Artifact: none
Components: session-setup-form, the live console header, the finalizing flow (finish toast)
Supersedes: none
Superseded by: none

## What changed
- **The rule.** At **Finish** (when the Queue Master confirms Session done, before Updating player records), a
  Record games session stays ranked only if it has **at least 2 courts** and **at least 16 players who were
  present**. A roster entry counts if it is **marked present at Finish** or it **played in any match of this
  session** (a player who played and then left still counts). Otherwise the session finishes **not ranked** (Record
  games off) automatically, and everything that follows from Record games off applies (the Not ranked chip, notices
  and tiles). Nothing is checked at Start.
- **First version replaced the same day.** The earlier version of this log counted the roster at Start and showed a
  "Needs 16 players and 2 courts" line on the Start session sheet. Both are gone: the Start session sheet's Record
  games row is back to "On" / "Off · not ranked", and Start no longer changes Record games or adds a toast part.
- **Session form, Formats and mode › Record games:**
  - Fewer than 2 courts → the switch shows Off and is disabled; the hint reads "Ranked sessions need at least 2
    courts and 16 players present."
  - 2 or more courts → the switch works as before; the On hint adds " Needs 16 players marked present by Finish, or
    the session finishes not ranked."
  - Saving with fewer than 2 courts saves Record games off; the review's Record games row reads "Off · not ranked".
  - After Start (read-only chip) nothing changes.
- **Live console header (Q-CONSOLE):** with Record games on and 2+ courts, while fewer than 16 players count right
  now, a small muted line under the venue line: "16 players present needed to rank · N now".
- **Finishing (Q-FINALIZE-PROGRESS):** when the session was downgraded, the finish toast is the existing Not ranked toast
  with a reason: "Session finished · player records updated, not ranked (fewer than 16 players present)".

## Why
- Owner, December 14, 2026 (replacing the first version the same day): "when a session has started and is short on
  players it will not be recorded. lets say preparation is 16/16 but the confirmed players or players that have
  played only is 10, it will automatically not be recorded". Answers: the count is players marked present (plus
  anyone who played); it is checked only at Finish.
- Decision: [D-2026-12-14-02](../mvp/decisions/2026-12-14.md#d-2026-12-14-02).

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: the form with 1 court (switch Off and disabled), with 2+ courts and the switch on, with it off; the review
  row with 1 court; the live console with Record games on, 2 courts and fewer than 16 counted players (hint shown)
  and with 16+ (no hint); Session done on a short session (Not ranked toast with the reason) and on a full one.
- Copy: "Ranked sessions need at least 2 courts and 16 players present."; "Results, standings, result slides and
  awards are kept, and wins count toward the ROTRA leaderboards and win rate. Needs 16 players marked present by
  Finish, or the session finishes not ranked."; "Off · not ranked"; "16 players present needed to rank · N now";
  "Session finished · player records updated, not ranked (fewer than 16 players present)".
- Tokens: none
- Known differences: none

## Reuse plan
- Extends: session-setup-form — Record games switch disabled (Off) with its own hint when there are fewer than 2
  courts; the On hint gains the Finish sentence; the review row follows the saved value.
- Extends: the live console header — one small muted line (same style as the venue line), no new component.
- Extends: the Session done mutation — the Finish check and the toast reason.
- Reuses as is: chip (Not ranked), notice (`NOT_RANKED`), the Rankings tile, the start-session-sheet (unchanged)
- Shares work with: 2026-11-20-queue-record-games-not-ranked.md (same switch and Not ranked display)

## Docs updated
- Business logic: queue/modules/sessions/README.md › Record games — the Ranked minimum paragraph;
  queue/modules/results/README.md — one line on the Finish downgrade
- Database design: queue/modules/sessions-roster.md — `record_games` may change true → false at Finish (proposed)
- Screen docs: session-setup.md (Record games), session-finalization.md (the finish toast); dialogs.md
  (D-START-SESSION) back to its earlier text
- Decision: D-2026-12-14-02 (docs/mvp/decisions/2026-12-14.md)

## Real app work
- Mock app: the session form's Record games switch and hint, the save rule, the review row, the console hint, and
  the Session done mutation (count present-or-played roster entries, force Record games off when short, add the
  toast reason) in the mock store.
- Real mode (`packages/db`): the finish service applies the same check before updating player records and stores
  `record_games = false` when it fails; saving a session with fewer than 2 courts stores Record games off. The
  record-games lock trigger needs a migration to allow true → false at Finish (check it on a local database only).
  Consider the shared queue rules (Go) for the check, per AGENTS.md rule 16.
