# Share podium: share 1st, 2nd or 3rd place of a session's published leaderboard

Status: IN MOCK APP — #1219
Date: 2026-12-15
App: player
Mockup: apps/mockup/player-app/rotra-player.html › Session page › Leaderboard tab › Top three (pubPodium, podShareModel, podSharePick, SHEETS.share)
Route: /player/s/m2 (a finished session whose results are shared; signed in or signed out)
Screen ID: Q-PUBLIC-RESULTS
Artifact: none
Components: podium-share-card, top-three-podium, share-image-picker
Supersedes: none
Superseded by: none

## What changed
- The podium on a finished session's Leaderboard tab had no share action → **Share podium** (share icon, small) on the right of its head. The muted line “This session · N players” moves next to **Top three**, and under it on a phone.
- It opens the standard share dialog, titled **Share podium**: **1st place / 2nd place / 3rd place** (the first place somebody holds is selected; a place nobody holds is disabled), then, when players share the place, one chip per player with the first picked.
- Below that, the same image picker as every share dialog: Story, Facebook post and Square, Download, Share, OR and the **Link**. The link is the session link with `?tab=leaderboard`.
- Image: picture (initials without one) and full name; session title; date · club; the place big in gold, silver or bronze, with “shared 1st” beside it when tied; “6 games · 5–1”. No QR.
- Every player in places 1 to 3 can be shared by anyone, with the full name and picture, Private and Always private players too.
- Not changed: the podium's steps still open the profile or the Podium place dialog; **Share leaderboard** stays a prototype toast in this file; the Queue console's and the session record's podiums have no Share podium; the ROTRA and club leaderboards have none either.

## Why
- #1219, owner, December 1, 2026: share any podium place, not only your own, as an image and a link.
- [D-2026-12-15-02](../mvp/decisions/2026-12-15.md#d-2026-12-15-02), December 15, 2026: “Full name and photo” for Private and Always private players.

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: one player in each place; a shared place (player chips); a place nobody holds (disabled); no picture (initials); a long name and a long session title; signed in and signed out; results not shared (no tab, so no button).
- Copy: “Share podium”, “1st place”, “2nd place”, “3rd place”, “shared 1st” (“shared 2nd”, “shared 3rd”), “N games · W–L”, “Link”. The message sent with the images: “NAME finished 1st at SESSION · CLUB. Played on ROTRA.” and the link.
- Tokens: `--share-gold` #f2c14e, `--share-silver` #c3c8d0, `--share-bronze` #d38b52, the same in both themes because the share image is always dark (the dark theme's medal colours).
- Known differences: the mockup's **Share** shows a toast instead of the system share sheet, as in its other share dialogs.

## Reuse plan
- Reuses as is: share-dialog, share-image, segmented-control, pick-chip (its single-pick class)
- Extends: top-three-podium — optional `onShare`; share-image-picker — optional `shareText`, the message sent with the images
- New: podium-share-card — it picks a place and a player and has its own hero, tie line, message and link; as modes of session-result-share-card these would touch almost every line of it
- Shares work with: 2026-11-13-share-dialog-big, 2026-11-25-queue-leaderboard-podium

## Docs updated
- Business logic: queue/modules/results/README.md — sharing a podium place; player-information/modules/ranking/README.md — the exception to own results only and to masked names on images
- Database design: none needed (no new data in any read)
- Screen docs: queue/public-session.md, queue/leaderboards.md, player-information/ranking-history.md

## Real app work
- `PodiumShareCard` in `@rotra/ui`; `TopThreePodium` and `SessionPodium` `onShare`; `SessionLeaderboard` wires them from the published standings it already has.
