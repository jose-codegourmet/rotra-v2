# Public session page: an Always private player's level is hidden from everyone but them

Status: NEW
Date: 2026-12-29
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › Public session page (join card, Players, Waitlist, Courts now, Queue, How the night went) and the finished session's public page preview; apps/mockup/player-app/rotra-player.html › the same session page
Route: /queue/s/s-tonight · /player/s/s-tonight
Screen ID: Q-PUBLIC-DETAILS, Q-PUBLIC-PARTICIPANTS, Q-PUBLIC-JOIN
Artifact: none
Components: public-participant-tile, public-hosts, match-court, public-session-queue, skill-distribution-bar
Supersedes: none
Superseded by: none

## What changed
- Players and Waitlist: before, an Always private player's masked name kept the ring color of their level and the level in the hover text. After, the ring is the No level ring and there is no hover text.
- Courts now, Queue and How the night went: before, their face had the ring of their level. After, the No level ring.
- Skill mix: before, they counted under Beginner, Intermediate or Advanced. After, they count under No level, for every viewer. Otherwise the counts minus the levels shown would give their level away.
- The player still sees their own level when signed in. Public and Private players, guests and unclaimed players are unchanged.

## Why
- An Always private player's details are for them and the Queue Master only. Their profile card already said so ("their name, level and games stay between them and the Queue Master"), while the page around it still showed the level. Skill mix follows the reasoning of [D-2026-12-27-01](../mvp/decisions/2026-12-27.md#d-2026-12-27-01) (a number that gives the hidden level away is hidden too); the owner still has to confirm the count change.

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: visitor; signed in as another player; signed in as the Always private player; the player on the roster, on the waitlist, on a court and in the queue.
- Copy: none new. Skill mix's existing "No level" and "N with no level" now include Always private players.
- Tokens: none
- Known differences: none

## Reuse plan
- Reuses as is: `public-participant-tile`, `public-hosts`, `match-court`, `public-session-queue`, `skill-distribution-bar`. Each already draws a person with no level.
- Extends: none.
- New: none.
- Shares work with: [2026-12-27-player-win-chance-hidden-percentage.md](2026-12-27-player-win-chance-hidden-percentage.md) (the same privacy rule on Win chance).

## Docs updated
- Business logic: none in this change. `docs/business_logic/product/queue/modules/players/README.md` (level rings, Public skill mix) still has to say it.
- Database design: none needed.
- Screen docs: none in this change. `docs/screens/product/modules/queue/public-session.md` still has to say it.

## Real app work
- The public session read and the signed-in access and match-history reads send no level for an Always private player, in real mode (built in the same change). My Night and Request a match still show it. The mock data does not hide it.
