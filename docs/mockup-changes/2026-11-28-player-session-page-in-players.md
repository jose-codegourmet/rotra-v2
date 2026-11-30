# The public session page opens inside the Players mockup

Status: MOCKUP ONLY — the real Player app already serves the page at `/s/[slug]` (D-2026-11-28-01, PR #1204); this brings the Players mockup up to it
Date: 2026-11-28
App: player
Mockup: apps/mockup/player-app/rotra-player.html › `viewSessionPage` (new screen `session`), `pubTopBar`, the `sessionPage` action
Route: /player/s/<slug> (finished sessions use their history id, e.g. `m1`; upcoming and live use `s-tonight`, `s-thu-open`, `s-fri-smash`, `s-sat-doubles`)
Screen ID: Q-PUBLIC-* (the page stays part of the Queue product)
Artifact: https://claude.ai/artifact/NYyDBY1G2Y8A4ozwGgP98z
Components: session-page (`@rotra/session-page`)
Supersedes: none
Superseded by: none

## What changed
- Every **Session page** button in the Players mockup (Game page, the session matches dialog, Sessions, the calendar) and every session link (Home's current and upcoming sessions, the club page) opens the public session page in the same tab, instead of a toast pointing at the Queue prototype.
- The page is ported from the Queue mockup's Q-PUBLIC page and looks the same: its own account bar (no Players top bar, nav, dock or bands), hero, join card, My night, Details / Participants / Leaderboard tabs, name masking for visitors, match history and awards for finished sessions, Courts now and the read-only queue for live ones. A back control returns to where it was opened.
- The **Session page** buttons drop the external-link icon, since they no longer open a new tab.
- Left out of the port: the Queue-only preview bar and View as select, the night replay timeline, transfer-link cards, the guest request form, payment status sharing and Off Day awards. Bigger actions (Request a match, I'm leaving, Transfer, Invite, waitlist moves, sharing the leaderboard) show a toast saying they work as on the Queue page.

## Why
- Owner, November 28, 2026: "I recently moved the queue session page to player app so it should be accessible here", then on the session matches dialog's Session page button: "here it should open here".

## Like for like
- Compare with the Queue mockup's public page at 375 px and 1280 px, dark and light: finished with results shared (`m2`), finished not shared (`m1`), live (`s-tonight`), upcoming not joined (`s-sat-doubles`), confirmed (`s-thu-open`), waitlisted (`s-fri-smash`), signed out (masked names), a gone page and an unknown slug.
- Known differences: the items left out above; on a finished session the All match history lists only the opening player's games (the Players sample data has no others).

## Reuse plan
- The real app already shares `@rotra/session-page` between Queue and Player; nothing new to build.

## Docs updated
- Decision: `docs/mvp/decisions/2026-11-28.md` (D-2026-11-28-01, Look). Screens, business logic and database: none.

## Real app work
- None.
