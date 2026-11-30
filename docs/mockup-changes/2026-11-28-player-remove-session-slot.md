# Player navigation: the Play / Next up session slot is removed

Status: NEW
Date: 2026-11-28
App: player
Mockup: apps/mockup/player-app/rotra-player.html › `navItems`, desktop top bar and phone dock
Route: every Player page while signed in
Screen ID: all P- screens with navigation
Artifact: https://claude.ai/artifact/NYyDBY1G2Y8A4ozwGgP98z
Components: player-nav
Supersedes: 2026-11-26-player-dock-settings-session.md, 2026-11-26-player-session-button-options.md, 2026-11-27-player-desktop-session-pill.md (the session slot only)
Superseded by: none

## What changed
- The session slot (**Play** while a session is live, **Ready** when the next one is today, **Next up** for a later day) is gone from the desktop top bar (the green pill) and the phone dock (the pixel button).
- Signed in, the nav is now **Leaderboard · My profile · Settings**. Settings always shows; before, it left the nav while the slot read Play or Ready.
- Visitors are unchanged: **Leaderboard · Sign in**.

## Why
- Owner artifact comment, November 28, 2026, on the Players artifact signed in as Migs: "please remove the Play and Next buttons here". Confirmed in chat the same day: remove it from both the top bar and the dock.

## Like for like
- Compare at: 375 px and 1280 px, dark and light, signed in as a player with a live session, one today, one later, and none.
- States: the nav is the same in all four cases.
- Copy: no new strings; "Play", "Ready", "Next up" leave the nav.
- Tokens: none
- Known differences: the mockup keeps the now-unused `.nav-ses` / pixel-button CSS; it draws nothing.

## Reuse plan
- Removes: the session slot from the Player nav (`navItems` and its session lookup). New: none.

## Docs updated
- Screen: `docs/screens/product/modules/player-information/README.md` (Navigation row). Business logic and database: none (navigation only).

## Real app work
- Remove the session slot (desktop pill and dock pixel button, from #1149 and #1156) and show Settings in the nav at all times.
