# Admin merges guests and unclaimed players into a registered player

Status: NEW
Date: 2026-11-30
App: admin
Mockup: apps/mockup/admin-app/rotra-admin.html › Players › registered player › Merge records…
Route: /admin/players/p1 (row menu on /admin/players)
Screen ID: A-PLAYER-MERGE (new), A-PLAYERS, A-PLAYER-DETAIL
Artifact: none
Components: admin-player-actions, admin-player-identity-card, confirm-sheet
Supersedes: none
Superseded by: none

## What changed
- **Merge records…** added for registered players: in the Players row menu and the Actions sheet (after Edit profile), and as a small button under the name and chips on the full profile. Not shown for unclaimed players.
- New two-step flow (A-PLAYER-MERGE): step 1 searches guests and unclaimed players across clubs by name, exact RTR ID or exact email, picks up to two; step 2 reviews what moves, takes a reason and the target's RTR ID typed to confirm, then merges.
- The same-name notice on the profile no longer says "Admin doesn't merge players."; the Duplicates only hint no longer says "Flag only; never merge."
- Demo data: sample club guests (`S.guests`) and an unclaimed duplicate of Miguel Santos (`p1u`), so `/admin/players/p1` shows a guest to merge, a guest that can't be merged (same session) and an unclaimed record.

## Why
- Owner, November 30, 2026: "in the admin I want the feature to merge two or 3 players to one … john bro guest -> john bro registered, john bro unclaimed -> john bro registered", and "this has been happening a lot lately" (after the one-off fix D-2026-11-29-01).
- Owner answers the same day: start from the registered player; the target is registered only; a record in a club where the registered player has none becomes theirs; no undo, firm confirm. Same-session clash: "never gonna happen" (kept as a refusal anyway, because one person can hold one slot per session).

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: entry hidden for unclaimed players; search empty ("Type a name, an RTR ID or an email."); no matches ("No guest or unclaimed player matches. Search by name, exact RTR ID or exact email."); results with a disabled same-session row; two picked (other rows disabled); Review merge disabled with none picked; confirm with Merge disabled until reason + RTR ID; offline toast; done toast and Record of actions line.
- Copy: "Merge records…"; "Merge records into NAME"; "Records you pick" / "Guests and unclaimed players" / "Into"; "Find records"; placeholder "Name, RTR ID or email"; "N games in N sessions"; "Played in the same session as NAME (Club · date). Can't be merged."; "N of 2 selected. Merge up to 2 records at a time."; "Review merge"; "Merge N records?"; "All N games in N sessions, with their payments, assessments and finished results, move to NAME, finished sessions included. Dates, scores and winners don't change."; "Each club keeps its own saved name for them. In a club where NAME has no saved record yet, that club's record becomes theirs."; "The RTR ID … is retired and never given to anyone else. Links and QR codes with it stop finding the player."; "The merged records leave Players and each club's Saved players."; "This can't be undone."; "Reason"; placeholder "Why these records are the same person"; "Type NAME's RTR ID to confirm"; "Back"; "Merge N records"; toast "N records merged into NAME."; log "Merged NAME (guest, Club, N games) and NAME (unclaimed, RTR ID, N games) into this player. Reason: …"; profile notice endings "If it is the same person, use Merge records…." / "Admin merges records only into a registered player."; Duplicates hint "Duplicate matches share a normalized name, phone or email. To combine them, open the registered player and choose Merge records…".
- Tokens: none (existing `--error`, `--border`, `.change`, `.notice.bad`).
- Known differences: none.

## Reuse plan
- Reuses as is: confirm-sheet — step 2 frame (stacked like Change RTR ID?).
- Extends: admin-player-actions — a **Merge records…** item for registered players; admin-player-identity-card (or the profile hero) — the **Merge records…** button and the new notice endings.
- New: admin-merge-records-sheet — step 1 search and pick list and step 2 review body; nothing existing lists guests and unclaimed players across clubs with pick limits.
- Shares work with: none

## Docs updated
- Business logic: docs/business_logic/product/admin/modules/player-management/README.md — new **Merge records** section; "never merge identities" replaced.
- Database design: docs/database_design/product/admin/modules/player-merge.md (new, proposed) and its row in the admin README — the transaction, refusals and the append-only exception still to confirm.
- Screen docs: docs/screens/product/modules/admin/players-requests.md — new A-PLAYER-MERGE section, Duplicates hint copy, guests note.

## Real app work
- `apps/admin`: the entry points, the two sheets and their hooks (mock store first: guests across clubs, merge in the mock store).
- `packages/db` + a migration (real mode, separate ticket, owner to confirm the append-only exception first): the Admin merge service and Route Handler per the database design.

## Follow-up, same day: unclaimed target
- Owner: "can we make it unclaimed to unclaimed too? and guest to unclaimed?"; for the email: "Admin picks one".
- **Merge records…** now shows for unclaimed players too (row menu, Actions sheet, profile button). Their search lists guests and other unclaimed players.
- Review step for an unclaimed target adds "NAME stays unclaimed with the RTR ID …. Saved by more than one club, they aren't on the leaderboard until they register." and, when an unclaimed record merges in, the **Email to keep** radio group ("NAME (kept record)" selected by default, "NAME (RTR ID)") with "The other email is cleared. Registering with it later won't bring these games along."
- Copy changed: profile twin notice now ends "If it is the same person, use Merge records… on the record to keep (a registered player, or else the unclaimed one)."; Duplicates hint "To combine them, open the record to keep and choose Merge records…".
- Demo data: Gab Torres saved twice (`p17`, `p17b`, two emails) and a Gab Torres guest (`g6`); route `/admin/players/p17`. The same-session guest now clashes only with Miguel Santos (`clashWith`).
- Docs updated: the same three docs, for the unclaimed target, the email choice and the leaderboard note.
