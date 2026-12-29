# Workstream — Admin

**Last verified:** 2026-11-12 (round-2 status lines; code trace of `main` @ `aca899f2` for the rest; traced, not run) · [MVP hub](../README.md)

Paths: `real/` = `packages/data/src/real/`, `api/` = `apps/admin/src/app/api/`, `db/` = `packages/db/`.

## Goal

Admin manages clubs and access.

## In scope

Admin sign-in; clubs, licenses, pricing and club-name requests; player directory, history and account verification;
configuration (feature flags, ranking settings); audit; contact-change review; the manual player reset
link ([D-2026-11-07-01](../decisions/2026-11-07.md#d-2026-11-07-01)).

## Out of scope / deferred

- Club accent persistence: **not for MVP** (#395 closed, [D-2026-11-11-10](../decisions/2026-11-11.md#d-2026-11-11-10)).
- Rank calculation itself → [ranking.md](ranking.md).

## Current state

| Capability | Status | Evidence | Tickets |
|---|---|---|---|
| Sign-in / session / sign-out | implemented | `admin-account/fetchers.ts:25,30,46` → `real/admin.ts:206-218` → `api/auth/{session,sign-in,sign-out}` → `db/src/auth/sign-in.ts:57,90,105` | #351 closed |
| Clubs list / detail / identity index | implemented | `club/fetchers.ts:140,162,207` → `real/admin.ts:112,131,163` → `db/src/admin/clubs.ts:260,274,344` | #24 open (epic) |
| Add club | implemented | `club/fetchers.ts:234` → `api/clubs/route.ts:25` → `stageClub` (`clubs.ts:108`) | — |
| License activate / terms / operation status | implemented | `license/fetchers.ts:110,140,205` → `real/admin.ts:175-198` → `db/src/admin/licenses.ts:110,188,199` | #377 open (decision) |
| Scheduled license-lapse refresh, retention sweep | not implemented | `refreshLapsedEntitlements` (`licenses.ts:221`), `runRetentionSweep` (`retention.ts:97`) have no caller | Ticket: needed (MVP scope: open question 13) |
| Change club price | implemented | `club/fetchers.ts` `changeClubPrice` → `real/admin.ts` `realChangeClubPrice` → `api/clubs/[clubId]/price` (PATCH) → `setClubPricing` (`clubs.ts`), audited as `club.price_changed`; recorded license terms keep their amounts | — |
| Club-name requests (list/approve/reject) | implemented | `club/fetchers.ts` → `real/admin.ts` `realReviewClubNameChange` / `realListClubNameRequests` → `api/clubs/[clubId]` (PATCH) → `reviewClubNameChange` | — |
| Player directory / detail / games | implemented | `admin-player/fetchers.ts:89,103,136,147` → `real/admin-players.ts` → `db/src/admin/players.ts:13,106` | #25 open (epic) |
| Player verification and audited Admin override | mock implementation in source, pending batch verification | Overview shows the status and three checks below Account for registered players. Set and Clear require a reason and refresh the record of actions. | #912 mock, #915 real mode |
| Unclaimed player history | implemented in source | Admin history reads the club-only record's finalized match facts by its club-player ID; a missing record is a not-found response, not an Admin permission denial | — |
| Player edit profile (name + nickname) | implemented (#575) | `admin-player/mutations.ts` → `real/admin-players.ts` → `PATCH api/players/[playerId]` → `updateAdminPlayerProfile` (`db/src/admin/players.ts`); audit `player.profile_updated`; unclaimed photo link mock-only | #575 |
| Player create/archive/restore/remove (Edit profile also sends an email change as an `owner` contact-change request, #564) | not implemented | `admin-player/mutations.ts` mock only | Ticket: needed (MVP scope: open question 10) |
| Feature flags | implemented | `real/configuration.ts:77-108` → `api/feature-flags{,/[key]}` → `db/src/admin/configuration.ts:62,95,154` | #402 closed, #26 open |
| Ranking settings (read/save versions) | implemented | `real/configuration.ts:123-157` → `api/ranking-settings` → `configuration.ts:72,190`; saving does not recalculate | #402 closed |
| Audit log (club, player, contact request) | implemented | `real/admin-audit.ts:13-21` → `api/audit-events` → `db/src/admin/audit.ts:105`; shown inside detail pages | #401 closed |
| Audit log (flags, ranking settings) | partially connected | Written by `configuration.ts`; reads exclude them (`real/admin-audit.ts:13`, `AuditReadTarget` `audit.ts:47`) | Ticket: needed |
| Contact-change reads + decline | implemented | `real/contact-change.ts:167-217` → `api/contact-change-requests/**` → `db/src/player/contact-change.ts:245,332` | #401 closed |
| Contact-change approve / apply / retry / status | implemented (#575) | `real/contact-change.ts` → `POST api/contact-change-requests/[requestId]/approve\|retry\|check` → `reviewContactChange`, `applyContactChange`, `reconcileContactChange` (`db/src/player/contact-change.ts`) with the Supabase admin adapter; gap: no audit line for a failed or retried application | #575; approval evidence still open in #244 |
| Admin-reviewed player reset link | implemented in #491; schema applied | `/requests/password-resets`, protected API, request table + audit, provider recovery token | #491 |
| Registration link from a player's Admin profile | not implemented | `admin-player/mutations.ts:229` `issueRegistrationLink` mock only (Queue issuance is real since #483, see [player.md](player.md)) | none found; MVP scope: hub open question 9 |
| Admin edits everything on a player + profile character library (A07, epic #589) | registered Player full-form edit implemented in source; club-only records excluded from real-mode edit | [D-2026-11-09-13](../decisions/2026-11-09.md#d-2026-11-09-13), [D-2026-11-09-14](../decisions/2026-11-09.md#d-2026-11-09-14) | #644–#650 |
| Profile banners (A-BANNERS), character picker 15 per page, image-library upload progress bar, Admin avatar full-photo viewer, license period (no start date), unclaimed club records in Players | implemented in source (P08.4, P08.6, P08.8, P08.9; #752, #754, #756, #757, #758); the `profile-banners` Storage bucket was created 2026-11-12; Admin › Players lists unclaimed club records under their club as “Not registered yet” with no RTR ID; Admin › Add player still creates an unclaimed `players` row with an RTR ID (open, [D-2026-11-12-01](../decisions/2026-11-12.md#d-2026-11-12-01)); not run against a database | [D-2026-11-11-11](../decisions/2026-11-11.md#d-2026-11-11-11), [D-2026-11-12-01](../decisions/2026-11-12.md#d-2026-11-12-01) | #748 |
| Club accent persistence | not implemented / deferred candidate | `real/admin.ts:88-89` hardcodes `accent: false`; no `accent` in `prisma/schema` | #395 open (blocked) |

## Admin implementation gap index

Moved from the MVP decision register; updated with the 2026-11-07 audit. This is an inventory, **not**
a claim that each gap has a dedicated implementation ticket.

| Gap | Decision / implementation state | Ticket coverage | MVP relevance |
| --- | --- | --- | --- |
| Contact-change approve, retry, status | Implemented in real mode (#575); approval evidence and audit lines for failed/retried application open | [#244](https://github.com/jose-codegourmet/rotra-v2/issues/244) and [Admin requests epic #25](https://github.com/jose-codegourmet/rotra-v2/issues/25); audit found **no dedicated implementation ticket** | MVP |
| Admin-reviewed player reset link | Owner-approved #491; implemented and locally verified; shared schema applied | #491; D-2026-11-07-01 | MVP |
| Ranking calculations from saved settings | Settings persist; calculations incomplete (audit: no approved algorithm, recalculation has no caller) | [#247](https://github.com/jose-codegourmet/rotra-v2/issues/247) and [Admin configuration epic #26](https://github.com/jose-codegourmet/rotra-v2/issues/26) | MVP scope under ranking decision |
| Club accent persistence | Open product/data-model decision; not completed | [#395](https://github.com/jose-codegourmet/rotra-v2/issues/395) | Lower priority / defer candidate |

Before agents implement, verify current `main` and the relevant ticket's actual scope. Do not create
duplicate issues merely because a related epic is open.

## Remaining work

- [ ] Contact-change approve / apply / retry / status Route Handlers over existing services. Ticket: needed (after #244 enforcement answers).
- [ ] Admin-reviewed password recovery (#491) is verified with the hosted provider (schema applied after sign-off).
- [ ] Admin player write routes (create/edit/archive/restore/remove/registration link). Ticket: needed — confirm MVP scope.
- [ ] Audit reads for feature flags and ranking settings. Ticket: needed.
- [ ] Scheduled license-lapse refresh and retention sweep runner. Ticket: needed — confirm MVP scope.
- [ ] Profile banners real mode: services and routes built (P08.6, #754) and the public Storage bucket `profile-banners` exists (created 2026-11-12); nothing was run against a database yet.
- [ ] A07 real mode (backend follow-up, ticket: needed): Supabase Storage for characters, `profile_characters` table, full-form PATCH, admin-set password via Supabase (MVP or beta only, no end date set).
- [x] Club accent: not for MVP (#395 closed, D-2026-11-11-10).

## Related decisions

- [D-2026-11-07-01](../decisions/2026-11-07.md#d-2026-11-07-01) — Admin issues the manual reset link.
- [D-2026-11-09-13](../decisions/2026-11-09.md#d-2026-11-09-13), [D-2026-11-09-14](../decisions/2026-11-09.md#d-2026-11-09-14) — profile character library; Admin edits everything.
- [D-2026-11-16-04](../decisions/2026-11-16.md#d-2026-11-16-04) — unclaimed players have an email and an RTR ID; Admin can edit the email and change the RTR ID (registration place and date), which cascades; mockup, components, mock data and the Admin screens wired (#923, #926); real mode built in P15.8 (#927): the Players list carries unclaimed entries and Details required, the email edit and the RTR ID change (registered and unclaimed) replace the old RTR ID on every record with no alias; migration `20261118000500_shared_player_entries` written and applied locally, not yet to the shared database.
- [D-2026-11-11-11](../decisions/2026-11-11.md#d-2026-11-11-11) — profile banners, 15 per page, upload progress, avatar photo viewer.
- [D-2026-11-07-04](../decisions/2026-11-07.md#d-2026-11-07-04) — scope freeze.
- [D-2026-12-29-07](../decisions/2026-12-29.md#d-2026-12-29-07) — unlinking a saved record from the wrong registered player starts as a UI in the Admin prototype ([jose-codegourmet/rotra-v2#1285](https://github.com/jose-codegourmet/rotra-v2/issues/1285)); not started.

## Blocking open decisions

- #244 contact-change approval evidence and audit lines for failed or retried application (application itself is real, #575). #377, #380 and #395 were decided November 11, 2026 ([D-2026-11-11-06](../decisions/2026-11-11.md#d-2026-11-11-06), [D-07](../decisions/2026-11-11.md#d-2026-11-11-07), [D-10](../decisions/2026-11-11.md#d-2026-11-11-10)).
- [Database open decisions](../../database_design/product/open-decisions.md) · [business open decisions](../../business_logic/product/open-decisions.md) · [screen open decisions](../../screens/product/open-decisions.md).
- Hub open questions 9, 10, 13, 14.

## Exit criteria

**Proposed — owner to confirm.**

- [ ] In real mode, the Admin manages clubs, licenses and the player directory.
- [ ] Contact-change requests can be approved, applied and checked, not only declined.
- [ ] Admin-reviewed password recovery (#491) is verified with the hosted provider (schema applied after sign-off).
- [ ] Every gap in the index above has a ticket or an owner ruling.
