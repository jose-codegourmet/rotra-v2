# The Queue Master changes a player's level during play from Edit player

Status: IN MOCK APP — PR #1245
Date: 2026-12-14
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › sheet `editLive` (live Edit player, Tonight › Level); `saveEditLive`; level copy across Start session?, Roster and levels, Add player, tutorials
Route: /queue/sessions/s-tonight/console?view=players (pencil on a player card)
Screen ID: D-EDIT-LIVE-PLAYER; Q-POOL; Q-ROSTER; D-START
Artifact: none
Components: edit-live-player-sheet, roster-row, roster-panel, start-session-sheet, add-player-sheet
Supersedes: none (replaces the “levels lock at start” copy from 2026-11-06-queue-roster-views.md and 2026-11-13-queue-level-select-menu.md)
Superseded by: none

## What changed
- Live **Edit player** gets a **Level** line as the first line of **Tonight**, in the same row pattern as Games played: label
  “Level”, muted sub-line “Now LEVEL” plus “ · will be NEW” when the select differs, and a level select with the nine levels in
  three groups (the same options as Add player). Hint under it: “Matches on court or in the queue keep their teams. Make match
  and Generate use the new level from now on.” The preparing variant of Edit player has no level field (Roster and levels keeps
  its row select).
- **Save changes** with a new level sets the roster level. Toast “NAME: LEVEL” when only the level changed (same as the Roster
  and levels toast), “Changes saved · FULL NAME: LEVEL” with other changes in the same save.
- **Outside the session's levels:** when the session has a level restriction and the new level is outside it, a warning
  notice shows the same text as Add player (“This session is for beginners only.”, “This session is for beginners to
  intermediate only.”, “All N BAND slots are taken.”, “This session has no BAND slots.”) followed by “You can still give NAME
  this level.”. The first Save keeps the sheet open, the notice ends “Press Change anyway to give NAME LEVEL.” and the primary
  button reads **Change anyway**; pressing it saves. The player's own place is left out of the band counts.
- “Locked” wording removed from levels everywhere (Formats, Mode, Scoring, Record games and the minimum stay “Fixed after
  start”):
  - Toast “Session started · levels locked” → “Session started”.
  - Start session? notice “Every player's level locks now. Players you add later get a level when you add them, and it locks
    too.” → “Every player has a level now. You can still change a player's level during play from Edit player.”
  - Roster and levels header, live: “Fixed after start: playing levels. Manage presence in the live Players view.” →
    “Playing levels. Change a level or presence in the live Players view.”; preparation: “… Levels lock when the session
    starts.” → “… You can still change a level during play.”
  - Live roster row level: “LEVEL · Fixed after start” → “LEVEL · Change it in Edit player”.
  - Start bar summary: “… Starting locks levels; no match starts by itself.” → “… No match starts by itself.”
  - Live read-only preparation notice: “Mode, formats, minimum and playing levels are fixed after start.” → “Mode, formats and
    the minimum are fixed after start; change a player's level from Edit player in the live Players view.”
  - Add player, live: label “Level for this club (locks immediately)” → “Level for this club”; notice “Late players get a
    level now, and it locks for the rest of the session.” → “Late players get a level now. You can change it later from Edit
    player.”
  - Toasts “NAME added · LEVEL · level locked” and “NAME got a slot · level locked” lose the “· level locked” suffix.
  - Back to preparation? bullet “Every player's level unlocks.” → “Levels are set again in Roster and levels.”; toast “Back to
    preparation · levels unlocked · N matches removed” → “Back to preparation · N matches removed”.
  - Tutorials: Skill levels step 5 “Know when levels lock” → “Change a level during play”; Run a session (Start session?
    dialog text, Confirm the start toast); Roster and levels checks; Setting handicaps step 2 lists “Tonight (Level, Games
    played, Availability)”.

## Why
- Owner decision, December 14, 2026 ([D-2026-12-14-01](../mvp/decisions/2026-12-14.md#d-2026-12-14-01)): the Queue Master can
  change a roster player's skill level during a live Queue Session. Matches already on court or queued keep their teams; the
  level at Session done is the night's level for results and the rank seed.

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: level unchanged (sub-line “Now LEVEL”); changed (“Now LEVEL · will be NEW”); changed outside the session's levels
  (warning notice, Save changes); after the first Save (notice ends “Press Change anyway…”, button Change anyway); preparing
  variant (no Level line).
- Copy: as above.
- Tokens: none
- Known differences: none

## Reuse plan
- Reuses as is: the level select used by Add player — Edit player's Level line; notice (warn) — restriction warning
- Extends: edit-live-player-sheet — a Level line in Tonight, a warning and the Change anyway label; roster-row, roster-panel,
  start-session-sheet, add-player-sheet — copy only
- Shares work with: none

## Docs updated
- Business logic: queue/modules/players (README, flow/add-player), queue/modules/sessions (README, flow/session-lifecycle),
  business open-decisions, player-information/modules/ranking (README, flow/update-rank)
- Database design: physical-schema (level-lock trigger), command-contracts (`setRosterLevel` on active entries,
  `allowOutsideLevels`), callable-catalog, queue/modules/sessions-roster, README, implementation-plan, transactions,
  player-information/modules/ranking, verification
- Screen docs: dialogs (Start session?, Back to preparation?, Edit player), queue/session-console, queue/session-setup,
  queue/players-roster, coverage, state-matrix; product-terms (Session playing level); docs/tutorials/queue

## Real app work
- Same change (another worker): the Edit player sheet's Level line and warning in `@rotra/ui`, `setRosterLevel` on active
  entries in mock and real mode, copy in the Queue app.
