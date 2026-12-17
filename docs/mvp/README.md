# ROTRA MVP

**Last verified:** 2026-11-20 (P12.7 status line); 2026-11-18 (P15.8 status line); 2026-11-12 (round-2 status lines; code trace of `main` @ `aca899f2` for the rest) · **Audience:** contributors and AI agents.

**Purpose:** quick orientation on MVP scope, status and decisions. GitHub issues are the implementation
tracker; this folder summarizes scope and status, it does not replace tickets. Product rules stay in
[business logic](../business_logic/product/README.md) and the `open-decisions.md` files remain
authoritative for their domains. Check `main` and linked issues before assuming a feature is missing.

`#n` means issue or PR `n` in [jose-codegourmet/rotra-v2](https://github.com/jose-codegourmet/rotra-v2/issues).

| Page | What it holds |
|---|---|
| [decisions/](decisions/README.md) | MVP decision register (D-ids): README holds the index, status conventions and entry template; one `YYYY-MM-DD.md` file per day |
| [workstreams/queue.md](workstreams/queue.md) | Queue core, incl. the November 6 changes (#408) |
| [workstreams/queue-offline.md](workstreams/queue-offline.md) | Queue offline operation and guest reconciliation |
| [workstreams/player.md](workstreams/player.md) | Player access and Player Information |
| [workstreams/admin.md](workstreams/admin.md) | Admin, incl. the Admin implementation gap index |
| [workstreams/ranking.md](workstreams/ranking.md) | Ranking, awards, fairness math |
| [workstreams/backend.md](workstreams/backend.md) | Backend decisions and infrastructure |

---

## 1. MVP goal

A club operator can sign in, prepare a badminton session, manage players and courts, queue and score
matches, finish the session, and retain results. Player Information exposes identities/history; Admin
manages clubs and access.

**Scope freeze ([D-2026-11-07-04](decisions/2026-11-07.md#d-2026-11-07-04)):** the agreed Queue, Player, Admin,
offline operation, guest reconciliation and ranking work is sufficient MVP scope for now. Complete and
link existing tickets; don't add unrelated features. **Offline is mandatory for MVP; an online-only
public launch is not approved.**

---

## 2. Status vocabulary

| Status | Meaning |
|---|---|
| **implemented** | The code path is located end to end on `main` (UI → `packages/data` fetcher → Route Handler → `packages/db` service) |
| **partially connected** | Some of the path exists (e.g. reads but not writes, a service with no route, UI on mock only) |
| **not implemented** | No real-mode path; the fetcher falls to the mock, which throws `NotConnectedError` in real mode |
| **deferred** | Owner or an open decision holds it back on purpose |
| **unknown** | Not traced, or depends on something outside the repo |

Real mode is **opt-in**: `NEXT_PUBLIC_ROTRA_DATA_MODE=real` (client) plus `ROTRA_DATA_MODE=real`
(server); the default is `mock`. Statuses here come from **code tracing, not running**: nothing was
built, run or exercised against a database. Whether production sets real mode is unknown.

---

## 3. Status board

| Workstream | Overall status | Biggest gap | Tickets | Blocking decisions | Page |
|---|---|---|---|---|---|
| Queue core | partially connected (almost all implemented) | Club password change is mock-only in real mode (club name change and session defaults are real, not yet run against a database); Downloads page #477 blocked on #246 | #408, #466, #477, #10, #12, #247 | #247, #381 | [queue.md](workstreams/queue.md) |
| Queue, November 9–10 | Q18 (Requests, self check-in mark, request formats) and Q19 (club invite link, previous logo, self check-in switch, Joined via, guest linking, club-set pictures) done in the mock app; real mode not connected, except self check-in (I'm here, I'm leaving, the roster marks and the club switch: written November 18, 2026, migration `20261118000600_self_check_in` not applied to the shared database), I can't make it with the Queue Master's Keep and Remove from roster, the Session invite code (written November 19, 2026, migration `20261118000700_drop_out_notices_session_invites` not applied to the shared database) and Courts now on the session page | No server paths or `requestFormats` column; no Prisma columns, server paths or storage/cleanup for the rest of Q19; “Invited by NAME” on the join request (`?invite=` into `invite_code_id`) is not in real mode; the Player invite card names the inviter in real mode since November 20, 2026 ([D-2026-11-20-01](decisions/2026-11-20.md#d-2026-11-20-01)) | #586, #616–#618, #587, #619–#629 | [D-11](decisions/2026-11-09.md#d-2026-11-09-11), [D-12](decisions/2026-11-09.md#d-2026-11-09-12) | [queue.md](workstreams/queue.md) |
| Queue, November 27 (D-2026-11-27-01) | Plays free on Payments in the mock app and real mode: free players owe nothing, leave the break-even head count and the totals; setting a paid player free clears the amount received | Migration `20261127000100_session_player_free` (`session_players.is_free`, default false) applied to the shared database 2026-11-27 with `prisma migrate deploy`. Not browser-checked in real mode; offline, the amount due waits for the next sync | none | [D-2026-11-27-01](decisions/2026-11-27.md#d-2026-11-27-01) | [queue.md](workstreams/queue.md) |
| Queue, December 3 (D-2026-12-03-01) | Reserved session slots (#1216) in the mock app and real-mode services: `queue_sessions.reserved_slots`, Setup and Edit preparation clamp, Use a reserved slot / Give a reserved slot, `POST /api/sessions/{id}/reserved-slots/release`, release at Start, ordinary open slots on the public page, joins, Fill open slots, hosts and transfers | Migration `20261203000100_session_reserved_slots` applied to the shared database 2026-12-03 and deployed to production with #1234; real mode not run against a database or browser-checked | #1216 | [D-2026-12-03-01](decisions/2026-12-03.md#d-2026-12-03-01) | [queue.md](workstreams/queue.md) |
| Queue, November 11 | Games played override (#717) in the mock app and real-mode services | Migration `20261111000300_roster_games_adjustment` (`session_players.games_adjustment`) applied 2026-11-11 with `prisma migrate deploy` | #717 | none | [queue.md](workstreams/queue.md) |
| Player, Admin and Queue, November 12 (P08.1) | Schema for the round-2 design: `players.profile_visibility` (enum, default `private`), `players.hidden_from_directory`, `players.banner_id` → new `profile_banners` (six seeded keys), `clubs.invite_code` (unique, backfilled), and club-only unclaimed profiles (unclaimed `players` rows and their RTR IDs moved onto `club_players`) | Migration `20261112000100_round2_profiles_banners_invites` applied to the shared database 2026-11-12 with `prisma migrate deploy` (DIRECT_URL) after owner sign-off: 43 unclaimed `players` rows moved onto 45 club records, 5 invite links removed, no game references touched; services that read or write these columns are the P08.x follow-ups | P08.1 | none | [player.md](workstreams/player.md), [admin.md](workstreams/admin.md), [queue.md](workstreams/queue.md) |
| Player and Admin, November 12 (P08.6) | Profile banners (Admin › Settings › Profile banners, Edit profile › Banner, the profile card) in the mock app and real-mode services | The public Storage bucket `profile-banners` was created on 2026-11-12 with the same settings as `profile-characters`; not run against a database. The Edit profile swatches cannot show a banner Admin later hid ([D-2026-11-12-01](decisions/2026-11-12.md#d-2026-11-12-01)) | #754 | none | [admin.md](workstreams/admin.md) |
| Queue, November 12 (match requests) | Match requests (D-2026-11-09-05) and **Players can request** in real mode: send, cancel and own-request read on the Player app (`/api/public-sessions/[slug]/match-request`, `…/cancel`, `…/options`), the QM's Requests read (`GET /api/sessions/[id]/requests`) and `requestCount` on the live session read, Add to queue (protected waiting match at the end of the Main Queue, then Auto Queue) and Decline; auto-close on presence and roster changes and at finish, invalid and cancel | Migration `20261112000400_session_match_requests` (`queue_sessions.request_formats`, `session_match_requests`, `session_match_request_spots`) applied to the shared database 2026-11-12 10:56 UTC through the Supabase connector, with its `_prisma_migrations` row (it had shipped in deploy 55 unapplied, so every `queue_sessions` read in production failed until then). My night is still mock-only in real mode, so the session page shows no Request a match entry there yet; QM decisions are online commands, not offline sync operations. Not browser-checked | none | [D-2026-11-09-05](decisions/2026-11-09.md#d-2026-11-09-05) | [queue.md](workstreams/queue.md) |
| Queue, November 12 (#764) | Club members join upcoming sessions right away; Always require a request, in the mock app and real mode | Migration `20261112000300_session_always_require_request` (`queue_sessions.always_require_request`, default false) applied to the shared database 2026-11-12 with `prisma migrate deploy` (DIRECT_URL); the Player app's `POST …/join` places a member through the confirm path's placement, `GET …/access` returns `isClubMember`. Not browser-checked in real mode. Still open: [D-2026-11-12-02](decisions/2026-11-12.md#d-2026-11-12-02) | #764 | none | [queue.md](workstreams/queue.md) |
| Queue, Player and Admin, November 11 design round | built on Epic P08 (#748), November 12 | The nineteen approved mockup changes of [D-2026-11-11-11](decisions/2026-11-11.md#d-2026-11-11-11) are built in the mock app and real mode on branch tickets #749–#759: `--photo-scrim` / `--photo-fg` tokens and the photo viewer (#716, #750, #758), three-level profile visibility and Hide me from Player Information (#715, #753), profile banners (#754), club invite code checked on the server (#712, #755), live console, Courts and time and Admin license period (#756), club-only unclaimed profiles with “Not registered yet” in Admin (D-2026-11-11-03, #757). Their mockup logs are IN MOCK APP. Answers: [D-2026-11-12-01](decisions/2026-11-12.md#d-2026-11-12-01). Not run against a production database. Still open: real-mode marker for Lookup pending versus Unclaimed; Admin › Add player still creates an unclaimed `players` row with an RTR ID; the public club page's Join button sends the current invite code to anyone who opens the page; drop-out notices are not closed at Start | #748, #749–#759 | [D-2026-11-12-01](decisions/2026-11-12.md#d-2026-11-12-01) | [queue.md](workstreams/queue.md), [player.md](workstreams/player.md), [admin.md](workstreams/admin.md) |
| Queue, Player and Admin, November 18 (P15.8, #927) | Real mode for [D-2026-11-16-04](decisions/2026-11-16.md#d-2026-11-16-04) and the club nickname ([D-2026-11-18-03](decisions/2026-11-18.md#d-2026-11-18-03)): shared entry per unclaimed email with its RTR ID (`shared_player_entries`), lookup by exact RTR ID or email, the Same person move (`club_players.linked_to_club_player_id`), Details required, registration keeping the RTR ID and joining every club record by the ROTRA or Google email (phone linking stays), Admin's email edit and RTR ID change with no alias, club nickname stored and returned to Queue Master reads only, no phone on join requests | Migration `20261118000500_shared_player_entries` written and applied to a local disposable database only (no drift, seed and checks pass); applied to the shared database on November 18, 2026 (38 copied nicknames cleared). Not run against Supabase Auth or in a browser. Not built: the leaderboard rule for unclaimed people (rank calculation), club-set pictures for unclaimed records, durable offline Lookup pending | #927 | [D-2026-11-16-04](decisions/2026-11-16.md#d-2026-11-16-04) | [queue.md](workstreams/queue.md), [player.md](workstreams/player.md), [admin.md](workstreams/admin.md) |
| Player, November 18–20 (P12.7, #922) | Google sign-in in real mode behind the flag `player_google_sign_in` (off): OAuth start and callback, the linking rules, Google registration from club and session invites and the Admin link (picked city for the RTR ID, no club joined), claim with Google, connect and change, the deadline gate, and the inviting player named on a session invite from its Session invite code ([D-2026-11-16-01](decisions/2026-11-16.md#d-2026-11-16-01), [D-2026-11-20-01](decisions/2026-11-20.md#d-2026-11-20-01)) | Migration `20261118000200_player_google_sign_in` applied to the shared database (owner, November 20, 2026); `20261120000100_admin_link_registration` written, not applied (apply before deploying and before the flag goes on). Not run against Google: the OAuth client and Supabase provider (#896) are not set up. Not built: "Invited by NAME" on the Queue Master's join request | #922, #896 | [D-2026-11-16-01](decisions/2026-11-16.md#d-2026-11-16-01), [D-2026-11-20-01](decisions/2026-11-20.md#d-2026-11-20-01) | [player.md](workstreams/player.md) |
| Queue, November 19 (Q23.8, #976) | Record games in real mode ([D-2026-11-18-06](decisions/2026-11-18.md#d-2026-11-18-06)): create, edit and every session read carry `recordGames`; Match done on an unrecorded session stores no winner or score; Session done writes one finalization row and no facts, summaries, result snapshot, publication or projection jobs; the public page and the Player's match history say not recorded | Migration `20261119000100_session_record_games` (`queue_sessions.record_games`, default true, fixed after Start; `match_decisions` winner CHECK widened for the no-result decision): applied to a local disposable database 2026-11-19; **applied to the shared database 2026-11-19** (`prisma db execute` + `migrate resolve`; `20261114000400_sign_in_tables` held then, applied to the shared database 2026-11-23). Checked on a disposable local database (rebuild, no drift, 80/80 checks); the services and routes were not run against a database. The Go public session read carries `recordGames`; its golden file was edited by hand, not recaptured |
| Queue, November 24 (Q28.9, #1080) | Record games off in real mode ([D-2026-11-20-02](decisions/2026-11-20.md#d-2026-11-20-02), replacing the row above): Session done writes facts, summaries, the result snapshot and the history job as for any session (no rank job), and results, Publish results, the public page and match history work as usual. The Top annual / monthly / weekly leaderboards, the rank evidence counts, win rates and Compare skip the session; a player's match history marks its games `not_ranked`. Checked on a local disposable database at the read level ([verification](../database_design/product/verification.md)); Session done itself and the Route Handlers were not run. Needs migration `20261120000200_record_games_ranks_only`, which is **not on the shared database** (owner sign-off). The Player app's Not ranked list and note are not built (#1090) |
| Queue, Player, November 22 (shared database) | Migrations `20261120000100_admin_link_registration`, `20261122000100_club_trusted_hosts`, `20261122000200_session_hosts`, `20261122000300_session_host_snapshots`, `20261122000400_session_slot_transfers`, `20261122000500_slot_transfer_links`, `20261122000600_slot_transfer_accounting` and `20261122000700_session_payment_refunds` applied to the shared database 2026-11-22 at the owner's request (the deployed Club settings › Trusted hosts read failed without them), each with its `_prisma_migrations` row and file checksum | `20261120000200_record_games_ranks_only` is still not applied: owner sign-off needed ([D-2026-11-20-02](decisions/2026-11-20.md#d-2026-11-20-02)) | #1003–#1008, #1010–#1014, #922 | none | [queue.md](workstreams/queue.md) |
| Queue offline | connected; record offline, replay through Go and a Q-CONFLICT replayed locally on 2026-11-21 (one browser, the app's own offline switch plus a real network cut for the match steps, a local Postgres; not run on a phone or against Supabase) | Read-only device copy in IndexedDB (#477); outbox of offline commands applied by the existing reducers and replayed through the existing adapters, 409 → Q-CONFLICT, `playhistory.json` export/import (#722, [D-2026-11-11-04](decisions/2026-11-11.md#d-2026-11-11-04)). Guest review at Session done is a notice, not a gate (no guest → saved-player link column) | #721, #722 | guest review gate needs a schema decision | [queue-offline.md](workstreams/queue-offline.md) |
| Player access & Player Information | partially connected | Sign-in, session, sign-out, registration are real (#483); Admin-reviewed reset implemented in #491, schema applied; Your clubs, Join club and Leave club real (#703); registration from a club or session link joins that club (#707); club invite code `?k=` checked on the server and Regenerate link real (P08.7, #712; a plain club link is refused); profile visibility (three levels, Hide me from Player Information) and banners in real mode (P08.5, P08.6; [D-2026-11-12-01](decisions/2026-11-12.md#d-2026-11-12-01)); Account verification and the audited Admin override connected and locally verified (#915, migration applied); Admin registration link mock-only; rank empty until #247 | #244, #400, #483, #488 | [D-01](decisions/2026-11-07.md#d-2026-11-07-01), #491, #247 | [player.md](workstreams/player.md) |
| Admin | partially connected | Reset link (D-01), player create/archive/restore/remove (contact-change approve/apply/status and name/nickname edit are real, #575). A07 (#589, #644–#650): profile character library and Admin edit-everything in the mock app; registered Player full-form edit implemented in source with staged login-email changes and beta-only Admin password updates; club-only edit remains outside real-mode scope | #24, #25, #26, #244 | none (#377, #380, #395 decided November 11, 2026, [D-06](decisions/2026-11-11.md#d-2026-11-11-06), [D-07](decisions/2026-11-11.md#d-2026-11-11-07), [D-10](decisions/2026-11-11.md#d-2026-11-11-10)) | [admin.md](workstreams/admin.md) |
| Ranking | partially connected (settings and period standings) | Engine decided November 11, 2026: rating by wins ([D-2026-11-11-05](decisions/2026-11-11.md#d-2026-11-11-05)); constants and worked examples pending in #247; period leaderboards read wins from finalized matches (#918, batch verification pending) | #247 | none (constants in #247) | [ranking.md](workstreams/ranking.md) |
| Backend decisions / infrastructure | partially connected | Production data mode unknown; scheduled jobs parked for MVP ([D-2026-11-11-10](decisions/2026-11-11.md#d-2026-11-11-10)); offline sync routes unwired; #243 closed as overtaken; #244, #245, #247, #248 unblocked by the November 11 decisions | #241, #244, #245, #247, #248, #387 | [database open decisions](../database_design/product/open-decisions.md) | [backend.md](workstreams/backend.md) |

---

## 4. Milestones

Only what the owner stated ([D-2026-11-07-04](decisions/2026-11-07.md#d-2026-11-07-04)):

| Milestone | Status | Note |
|---|---|---|
| **M1 — ticket backlog complete** | open | Feature-completion milestone, **not** proof that no undiscovered gaps exist |
| Private regression handoff, November 9–13 | tentative | Discussed as a target, not a committed launch date. Reassess against actual remaining work |
| Launch | not dated | Requires offline. Online-only public launch is not approved |

---

## 5. MVP exit criteria

**Proposed — owner to confirm.** Derived from the MVP goal and approved decisions only.

- [ ] In real mode on `main`, a club operator can sign in, prepare a session, manage players and courts, queue and score matches, finish the session, and results are retained.
- [ ] Player Information exposes identities and history.
- [ ] Admin manages clubs and access.
- [ ] Offline operation works within [D-03](decisions/2026-11-07.md#d-2026-11-07-03): setup and start online; offline add of downloaded club players and guests, matches and scores; Session done only after reconnection, complete sync and Queue Master review of every unresolved guest.
- [ ] Admin-reviewed password recovery (#491) is verified with the hosted provider (schema applied after sign-off).
- [ ] The ranking work inside the frozen scope ([D-04](decisions/2026-11-07.md#d-2026-11-07-04)) is complete.
- [ ] Every approved MVP decision has an implementation ticket (no `Ticket: needed` left) and is `implemented`.
- [ ] M1: the ticket backlog is complete.

---

## 6. Open questions for the owner

Merged from both audits, deduped.

| # | Question | Blocks |
|---|---|---|
| 1 | Is production deployed with real data mode on? (Not in the repo.) | Backend, all |
| 2 | Should Generate matches drafts persist across reload/devices, or is device memory acceptable for MVP? | Queue core |
| 3 | Is club password change MVP? (Mock-only in real mode; the club name-change request and session defaults are real now, built but not yet run against a database; the Facebook post template is real since #473.) | Queue core |
| 4 | Server-rendered result-image export: needed, or is the client-side download enough? | Queue core |
| 5 | A new player entered with a phone: keep "lookup pending" profile matching on sync, or route it through D-03 Queue Master guest review? | Queue offline |
| 6 | Offline writes shipped in #722 (outbox, replay, conflict review, play-history file); connectivity, D-03 rules and the read-only device copy shipped in #721. Left: the guest review gate at Session done needs a column for the guest → saved-player link | Queue offline |
| 7 | Close epics #408, #10, #11, #12 now that every sub-issue is closed? | Queue core (housekeeping) |
| 8 | Settled by #491: Admin-reviewed submitted requests, no automatic email. D-01 updated | Player, Admin |
| 9 | Queue Master issuance is real (#483). Is the Admin registration link (mock only) also MVP? | Player, Admin |
| 10 | Are Admin player writes (create/edit/archive/remove), club price change and club-name review MVP? | Admin |
| 11 | Do session awards ship with the `prototype-reference` formula, or wait for #247? | Ranking |
| 12 | Resolved by D-2026-11-16-05. The lists use period wins independently of the skill-rating formula. | Ranking, Player |
| 13 | Are license-lapse refresh and retention sweep jobs MVP, and which scheduler runs them? | Admin, Backend |
| 14 | #491 uses a provider-generated recovery link plus a ROTRA request/digest table. Shared migration applied after owner sign-off | Admin, Player, Backend |

---

## 7. Docs that are now untrue

Remaining follow-ups from the audit (fixed rows removed 2026-11-07 and 2026-11-08). **Not fixed in this folder**; each needs its own change.

| File:line | Says | Reality / conflict |
|---|---|---|
| `AGENTS.md:174` | Testing switches back on when Supabase/Prisma is connected | Connected in real mode; trigger is ambiguous |
| `docs/screens/product/modules/queue/players-roster.md:71`, `:89`; `docs/business_logic/product/queue/modules/players/flow/add-player.md:6` | Phone makes identity matching eligible on sync; "Lookup pending" | Possible conflict with D-03 "never auto-link" (open question 5) |
| `packages/data/src/real/admin-audit.ts:12` (code comment) | Flags and ranking settings "wait on #402" | #402 is closed |
| `docs/mockup-changes/2026-11-01-queue-auto-queue-copy.md`, `…-queue-presence-batches.md`, `…-queue-live-session-settings.md`, `2026-10-31-queue-routed-prototypes.md` | `Status: NEW` | Work looks shipped (unverified) |

---

## 8. Agent rules

- Before creating a ticket, compare the current app route, `packages/data/src/real` adapter and `packages/db/src` service; documentation can lag code.
- Classify work with the [status vocabulary](#2-status-vocabulary). Do not label an unverified flow a bug.
- Follow [AGENTS.md](../../AGENTS.md), [ways of working](../ways-of-working.md), and product rules in [business logic](../business_logic/product/README.md). Keep implementation detail in issues/PRs.
- Never turn an audit finding or suggestion into a decision. Decisions come from the owner and go in [decisions/README.md](decisions/README.md).

### Updating this folder

- **Scope or status changed:** update the workstream page's *Current state* and *Remaining work*, then its row in the [status board](#3-status-board). Bump *Last verified* with the commit you checked.
- **New owner decision:** add an entry to that day's `decisions/YYYY-MM-DD.md` using the [template](decisions/README.md#entry-template), add it to the [index](decisions/README.md#index), and link it from the affected workstream pages.
- **Ticket created:** replace `Ticket: needed` with the issue number on the workstream page and in the decision entry.
- **Doc fixed:** remove its row from [§7](#7-docs-that-are-now-untrue).
