# Queue app: the six Saved players statistics cards are buttons that filter the list

Status: IN MOCK APP — #1221
Date: 2026-12-15
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › Saved players (`viewPlayers`, `savedPlayerStats`), actions `spCard`, `spSet`, `spClear`; Added options in `SP_FILTERS`
Route: /queue/saved-players
Screen ID: Q-SAVED-PLAYERS
Artifact: none
Components: saved-player-stats-carousel, saved-players-filter-bar
Supersedes: none
Superseded by: none

## What changed
- Each of the six cards is a button. Clicking it clears the search and every filter, then applies one: Total players
  none; Total registered Account = Registered; Total beginners / intermediates / advanced Skill level = that band;
  New players this week Added = **This week**.
- The selected card is derived from the controls (exactly that one filter set, no search; Total players when nothing
  is set) and shows `aria-pressed` with an accent border and subtle accent fill. Clicking the selected card again
  returns to the defaults.
- The Added control gains **This week** (after Any time): Monday 00:00 Asia/Manila through now, the same boundary as
  the New players this week count (not Last 7 days).

## Why
- Owner, December 3, 2026: "I want this to be clickable and filter the players" (#1221).

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: no card selected (controls match none), Total players selected (defaults), each other card selected, focus
  ring on a card, Added = This week from the control selects New players this week.
- Copy: "This week" (Added option). Card labels unchanged.
- Tokens: none (existing `--accent`, `--accent-subtle`, `--border-strong`, `--surface`)
- Known differences: none

## Reuse plan
- Extends: saved-player-stats-carousel (activeKey + onSelectCard; the `cards` prop already had onSelect/active).
- Extends: saved-players-filter-bar (one Added option).
- Docs updated: docs/screens/product/modules/queue/players-roster.md, docs/business_logic/product/queue/modules/players/README.md. Database design: nothing untrue.
