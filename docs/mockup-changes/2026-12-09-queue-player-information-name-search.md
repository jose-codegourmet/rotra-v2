# Player Information search finds registered and unclaimed players by name or nickname as you type

Status: IN MOCK APP — (this PR)
Date: 2026-12-09
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › sheet `add` (Player Information tab); `DIRECTORY`
Route: /queue/players (Saved players › Add player); /queue/sessions/s-tonight/preparation?tab=roster (Add player)
Screen ID: Q-ADD-PLAYER
Artifact: none
Components: add-player-sheet
Supersedes: 2026-11-23-queue-unclaimed-name-search.md (in part: unclaimed-only name search, two letters or more)
Superseded by: none

## What changed
- Typing in **Search Player Information** lists registered and unclaimed players whose name or nickname matches any part of the
  text, from the first letter, best match first (exact name or nickname, then a word start, then anywhere, then the RTR ID);
  every typed word must match; accents and case are ignored. Before: registered players only by exact RTR ID or email,
  unclaimed players by two letters or more of their name.
- Placeholder “Name, nickname, RTR ID, email or social link”; hint “Type any part of a name or nickname; matches show as you
  type. A full RTR ID, email or social link finds that one player.”; empty “Type a name, nickname, RTR ID, email or social
  link to find a ROTRA player.” Prototype line: try “pao”, “trish”, “jun”, the RTR ID, the email or the Facebook link.
- Prototype directory: Paolo Reyes has the nickname “Pao”, so “pao” finds him.

## Why
- Owner, December 9, 2026 (screenshot of “a” → “No ROTRA player matches.”): “this has not been working … you should be able
  to search for players — Nickname, Name — should behave like an elastic search”. Decision
  [D-2026-12-09-01](../mvp/decisions/2026-12-09.md#d-2026-12-09-01).

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: default (empty hint), results, no match, already saved, loading (skeleton rows while the lookup runs), offline notice.
- Copy: as above.
- Tokens: none
- Known differences: none

## Reuse plan
- Reuses as is: add-player-sheet — copy only
- Shares work with: none

## Docs updated
- Business logic: queue/modules/players/README.md (Player Information row and lookup rule); player-information identity README
- Database design: none needed
- Screen docs: queue/players-roster.md (Player Information tab); product-terms.md (Player lookup)

## Real app work
- Same PR: `@rotra/data` `session-roster/playerSearch.rules` (shared ranking), mock store `playersByName`, real service
  `searchPlayersByName` in `@rotra/db` (`GET /api/players?q=`), a 300 ms debounce in the Queue container, sheet copy.
