# Mockup changes — ROTRA

**Last verified:** 2026-11-09 · **Audience:** contributors and AI coding agents.

Every change to a mockup in [apps/mockup](../../apps/mockup/README.md) gets **one log file
here**. The log is what turns a design change into work on the real apps: an agent reads the `NEW` logs,
groups them, and writes tickets from them. Three rules hold every log together:

1. **Like for like.** The artifact the owner reviews *is* the mockup, and the real app ends up looking and
   behaving exactly like the mockup (§5).
2. **One true status.** Every log says where its change is right now (§4).
3. **Reuse first.** A log says which `@rotra/ui` components the change reuses or extends, so tickets are
   grouped by component and nothing is built twice (§6).

---

## 1. The flow

1. **A layout or UI change is requested.** Change the mockup first
   (`apps/mockup/<app>/<file>.html`), not the real app. The real app changes later, through a ticket.
2. **Show the owner the mockup itself.** If the change is reviewed as an artifact, publish it from the
   saved mockup file (or its `pnpm --filter @rotra/mockups build` output). Never hand-edit the published
   page or publish a separate copy; a fix asked in an artifact comment goes into the mockup file first,
   then the artifact is republished from it (§5.1).
3. **Write the log.** One new file in this folder, from the template in §3, with `Status: NEW`.
4. **Fix the docs the mockup made untrue, in the same change:**
   - business logic: `docs/business_logic/product/<product>/modules/<module>/`
   - database design: `docs/database_design/product/<product>/modules/`
   - screen docs, if the screen's layout, controls, states or copy changed: `docs/screens/product/`

   If nothing needed updating, say so in the log. If the change touches anything in an
   `open-decisions.md`, money, ranking math, auth or contacts, **ask first** (see
   [ways-of-working.md §10](../ways-of-working.md#10-stop-and-ask)).
5. **Ticket it** the efficient way (§6), then set the status to `TICKETED — #<n>`.
6. **Keep the status true** as the work moves (§4), then run
   `node docs/mockup-changes/status-index.mjs` to refresh the index in §7. Don't delete logs; they're the
   history.

---

## 2. File name

`YYYY-MM-DD-<app>-<short-slug>.md`, where `<app>` is `queue`, `player` or `admin`.

Example: `2026-10-31-queue-court-card-timer.md`. Two changes on the same day get two files. A follow-up
owner comment on the **same** change, the same day, is appended to the same log; a change that replaces an
earlier log's result gets a new log with `Supersedes:` (§3).

---

## 3. Template

```markdown
# <What changed, in one line>

Status: NEW
Date: YYYY-MM-DD
App: queue | player | admin
Mockup: apps/mockup/<app>/<file>.html › <screen / tab / control>
Route: <mockup URL path under pnpm mockups, e.g. /queue/sessions/s-tonight/preparation?tab=roster>
Screen ID: <from docs/screens, if it has one>
Artifact: <claude.ai artifact link the owner commented on> | none
Components: <@rotra/ui component folders touched, comma-separated, e.g. roster-card, skill-mix-bar>
Supersedes: <earlier log file this replaces> | none
Superseded by: none

## What changed
- <Before → after, in plain words>

## Why
- <The request or decision behind it; quote the owner's words>

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: <every state the mockup shows for this change: default, hover/focus, empty, disabled, error,
  loading, long text>
- Copy: <every new or changed string, exactly as the mockup has it>
- Tokens: <new or changed tokens with their dark and light values> | none
- Known differences: none | <a difference the owner approved, with the date>

## Reuse plan
- Reuses as is: <component> — <where>
- Extends: <component> — <new prop, variant or slot>
- New: <component> — only when nothing above fits; say why
- Shares work with: <other logs that touch the same components> | none

## Docs updated
- Business logic: <file> — <what> | none needed
- Database design: <file> — <what> | none needed
- Screen docs: <file> — <what> | none needed

## Real app work
- <What the ticket will change in apps/ and packages/ui> | none (then the status is `MOCKUP ONLY`)
```

The person changing the mockup writes **What changed**, **Why**, **Like for like** and **Docs updated**.
If they can't fill **Reuse plan**, the agent that tickets the log must fill it first (§6, step 2).

---

## 4. Statuses

One `Status:` line per log, always one of these:

| Status line | Meaning | Who sets it, when |
|---|---|---|
| `Status: NEW` | The change is only in the mockup. No ticket yet. | Whoever changes the mockup. |
| `Status: TICKETED — #<n>` | A ticket (or epic) exists; no PR has merged for it yet. | The agent that writes the ticket, in the same change. |
| `Status: IN PROGRESS — #<n> (PR #<m>)` | Being worked on: part of the work has merged, or a PR is open. | The PR that starts the work, when the change needs more than one PR (an epic). A single-PR change goes straight from `TICKETED` to `IN MOCK APP`. |
| `Status: IN MOCK APP — #<n> (PR #<m>)` | The real app (on mock data) matches the mockup like for like (§5.2). | The PR that finishes the work, in its last commit, so it is true the moment it merges. |
| `Status: IN REAL MODE — #<n> (PR #<m>)` | The real app in real mode matches the mockup like for like; the mock store was left as it was (owner decision, November 26, 2026). | The PR that finishes the work, in its last commit. |
| `Status: CANCELLED — <reason>` | The owner dropped it, or a later log replaced it before it was built. Say if the mockup was reverted. | Whoever records the owner's decision, or the ticketing agent for a superseded log. |
| `Status: MOCKUP ONLY — <reason>` | Nothing to build: prototype tooling, hosting, or the real app already behaves this way. | Whoever writes the log. |

- `#<n>` is the ticket, or the epic when the change spans many tickets. `(PR #<m>)` is the last PR that
  merged for it; leave it out until there is one. A change built without a ticket writes `— PR #<m>`.
- Only `NEW` logs are ticketed. Never ticket a log in any other status.
- `IN MOCK APP` is the end for now (`IN REAL MODE` is the end for batches built in real mode): real mode, durable offline and rank math arrive through their own
  epics, not through these logs.
- When a later log replaces a change that is already `IN MOCK APP`, the old log keeps its status and gets
  `Superseded by: <new log>`; the new log starts `NEW`.

---

## 5. Like for like

### 5.1 Artifact = mockup

The owner reviews and comments on artifacts. What they see must be the mockup file as committed:

- Publish from the mockup file (or the mockup build), never from a copy or a hand-written page.
- Every change asked in an artifact comment is made in `apps/mockup/…` first, logged, then republished.
- Put the artifact link on the log's `Artifact:` line, and quote the comment in **Why**.

### 5.2 Real app = mockup

A log moves to `IN MOCK APP` only when the real app matches the mockup **like for like**:

- Open the mockup (`nvm use && pnpm mockups`, the log's `Route:`) beside the real app on the same fixture
  data, at **375 px and 1280 px, in dark and light**.
- Same layout, order, sizes, spacing, icons, colors (through tokens), copy and states as listed in the log's
  **Like for like** section. Build to the mockup; don't improve it.
- Any difference is either fixed, or approved by the owner and written under **Known differences**.
- The PR says what was compared and what wasn't ([ways-of-working.md §7](../ways-of-working.md#7-verification)).
- For `IN REAL MODE`, the comparison is the mockup beside the real app in real mode.

---

## 6. Ticketing efficiently

An agent asked to ticket mockup changes does this, in order:

1. **Collect** every log with `Status: NEW` (the index in §7 lists them).
2. **Fill the Reuse plan** where it's missing: look up the components the change touches in
   `packages/ui/src/components/` and write them on the `Components:` line and in **Reuse plan**. Prefer
   extending an existing component (a prop, variant or slot) over a new one; a new component needs a reason.
3. **Resolve supersede chains.** When log B's "before" is log A's "after", A and B are one chain. Ticket
   the **latest** result only. If A was never built and B fully replaces it, set A to
   `CANCELLED — superseded by <B>` and fill A's `Superseded by:`. If B only changes part of A, ticket them
   together and give both the same ticket number.
4. **Group by component, not by log.** Logs that touch the same component become one component ticket
   (component + stories + `.meta.ts` for every new variant), then the screen tickets that wire it. One log
   may feed several tickets, and one ticket may cover several logs. Shared new tokens get one ticket.
5. **Order the tickets** the way every epic runs: components + Storybook → mock data → screens → states
   ([ways-of-working.md §3](../ways-of-working.md#3-how-work-is-organised)). A batch of logs that needs many
   tickets gets one epic (like #408 for the November 6 changes); ask the owner before creating it.
6. **Each ticket** links its logs, copies their **Like for like** section as acceptance criteria, and names
   the components to reuse or extend.
7. **Update every log** you ticketed to `TICKETED — #<n>` in the same change, and refresh the index.

---

## 7. Status index

Regenerate with `node docs/mockup-changes/status-index.mjs`. It fails on a missing or unknown status line;
`--check` only reports whether the index is stale.

<!-- status-index:start -->
NEW: 11 · IN PROGRESS: 1 · IN MOCK APP: 314 · IN REAL MODE: 24 · CANCELLED: 4 · MOCKUP ONLY: 9

| Log | Change | Components | Status |
|---|---|---|---|
| [2026-10-31-queue-routed-prototypes](2026-10-31-queue-routed-prototypes.md) | Give all three prototypes app routes and browser history | — | MOCKUP ONLY — prototype routing; the real apps already have these routes |
| [2026-10-31-queue-saved-player-stats](2026-10-31-queue-saved-player-stats.md) | Saved player statistics carousel | — | IN MOCK APP — #301 (PR #308) |
| [2026-11-01-admin-compact-player-selection](2026-11-01-admin-compact-player-selection.md) | Compact player selection and unclipped actions | — | IN MOCK APP — #392 (PR #394) |
| [2026-11-01-admin-players-management](2026-11-01-admin-players-management.md) | Players management overhaul | — | IN MOCK APP — #335 |
| [2026-11-01-admin-viewport-meta](2026-11-01-admin-viewport-meta.md) | Admin prototype: add the viewport meta | — | MOCKUP ONLY — the real app already sends the viewport meta |
| [2026-11-01-mockup-app-location](2026-11-01-mockup-app-location.md) | Move the canonical mockups into apps/mockup | — | MOCKUP ONLY — repository and hosting move, no UI change |
| [2026-11-01-player-viewport-meta](2026-11-01-player-viewport-meta.md) | Player prototype: add the viewport meta | — | MOCKUP ONLY — the real app already sends the viewport meta |
| [2026-11-01-queue-auto-queue-copy](2026-11-01-queue-auto-queue-copy.md) | Explain Auto Queue choices, Catch Up targets and results | — | IN MOCK APP — #322 (PR #334) |
| [2026-11-01-queue-auto-queue-draft-tiles](2026-11-01-queue-auto-queue-draft-tiles.md) | Auto Queue drafts look like queue tiles and are picked like players | — | IN MOCK APP — #321 (PR #366) |
| [2026-11-01-queue-court-window-preview](2026-11-01-queue-court-window-preview.md) | Add / Edit court previews show the validated booking window | — | IN MOCK APP — #320 (PR #329) |
| [2026-11-01-queue-expected-players-default](2026-11-01-queue-expected-players-default.md) | Session setup: Expected players follows the slot budget until edited | — | IN MOCK APP — #331 (PR #352) |
| [2026-11-01-queue-flexibility](2026-11-01-queue-flexibility.md) | Queue flexibility review prototype | — | IN MOCK APP — #283 (PR #312) |
| [2026-11-01-queue-layout-width](2026-11-01-queue-layout-width.md) | Queue pages fill the screen width | — | IN MOCK APP — #348 (PR #365) |
| [2026-11-01-queue-live-session-settings](2026-11-01-queue-live-session-settings.md) | Live sessions can reopen their preparation settings | — | IN MOCK APP — #323 (PR #347) |
| [2026-11-01-queue-payment-batches](2026-11-01-queue-payment-batches.md) | Debounce payment switches and summarize each batch | — | IN MOCK APP — #300 (PR #372) |
| [2026-11-01-queue-presence-batches](2026-11-01-queue-presence-batches.md) | Presence switches save in a background batch | — | IN MOCK APP — #324 (PR #349) |
| [2026-11-01-queue-saved-players-add-player](2026-11-01-queue-saved-players-add-player.md) | Saved players: Add player without a session | — | IN MOCK APP — #330 (PR #367) |
| [2026-11-01-queue-setup-next-submits](2026-11-01-queue-setup-next-submits.md) | Session setup: only page 3 saves, and Enter acts as Next | — | IN MOCK APP — #332 (PR #350) |
| [2026-11-01-queue-start-court-anyway](2026-11-01-queue-start-court-anyway.md) | Start anyway: open a court before its planned start | — | IN MOCK APP — #325 (PR #333) |
| [2026-11-02-queue-offline-copy-not-connected](2026-11-02-queue-offline-copy-not-connected.md) | Show unavailable device-download evidence truthfully | — | IN MOCK APP — #385 (PR #388) |
| [2026-11-06-queue-court-player-size](2026-11-06-queue-court-player-size.md) | Bigger players, names, game counts and wait timers on court and queue cards | — | IN MOCK APP — #408 |
| [2026-11-06-queue-delete-session](2026-11-06-queue-delete-session.md) | Delete session added to the Preparation header, next to Cancel session | — | IN MOCK APP — #408 |
| [2026-11-06-queue-example-sessions-and-cancel](2026-11-06-queue-example-sessions-and-cancel.md) | Example sessions, Demo scenarios, Cancelled sessions, and the short-on-players banner | — | IN MOCK APP — #408 |
| [2026-11-06-queue-on-court-and-sub-credit](2026-11-06-queue-on-court-and-sub-credit.md) | On court step, Auto Queue / Manual Queue court filling, and substitution game credit | — | IN MOCK APP — #408 |
| [2026-11-06-queue-roster-views](2026-11-06-queue-roster-views.md) | Roster and levels: level tabs, Group by and a List / Grid view | — | IN MOCK APP — #408 |
| [2026-11-06-queue-time-and-day](2026-11-06-queue-time-and-day.md) | Times always carry their day, one date-and-time picker, and live end-time changes | — | IN MOCK APP — #408 |
| [2026-11-07-queue-copy-invite-link](2026-11-07-queue-copy-invite-link.md) | Copy invite link added to the Preparation header, next to Preview public page | — | IN MOCK APP — #470 (PR #482) |
| [2026-11-07-queue-guest-invite-link](2026-11-07-queue-guest-invite-link.md) | Invite to ROTRA section on the guest player details dialog | — | IN MOCK APP — #478 (PR #482) |
| [2026-11-07-queue-join-guest-or-login](2026-11-07-queue-join-guest-or-login.md) | Request to join offers Continue as guest or Log in with ROTRA Player | — | IN MOCK APP — #476 (PR #482) |
| [2026-11-07-queue-payment-amounts](2026-11-07-queue-payment-amounts.md) | Payments: record full or partial amounts and flag reimbursements | — | IN MOCK APP — #479 (PR #482) |
| [2026-11-07-queue-preview-banner-session-link](2026-11-07-queue-preview-banner-session-link.md) | Public page preview banner shows the session link to share, with Copy link | — | IN MOCK APP — #469 (PR #482) |
| [2026-11-07-queue-public-masked-names](2026-11-07-queue-public-masked-names.md) | Public page shows masked participant and waitlist names | — | IN MOCK APP — #475 (PR #482) |
| [2026-11-07-queue-public-skill-mix](2026-11-07-queue-public-skill-mix.md) | Public page shows an aggregate skill mix above the participants | — | IN MOCK APP — #474 (PR #482) |
| [2026-11-07-queue-roster-skill-mix-bar](2026-11-07-queue-roster-skill-mix-bar.md) | Skill mix bar above the roster when grouped by Skill group | — | IN MOCK APP — #472 (PR #482) |
| [2026-11-07-queue-script-modules](2026-11-07-queue-script-modules.md) | Queue prototype script split into plain JS modules | — | CANCELLED — the module split was never committed; the Queue mockup keeps its single inline script, and apps/mockup/queue-app/js/ is not in the repository |
| [2026-11-07-queue-session-qr](2026-11-07-queue-session-qr.md) | Session QR button and sheet added to the Preparation header | — | IN MOCK APP — #471 (PR #482) |
| [2026-11-08-admin-club-sales-tab](2026-11-08-admin-club-sales-tab.md) | Club page gets a Sales tab | sales-stat-card, admin-nav | IN MOCK APP — #504 |
| [2026-11-08-admin-edit-profile-email](2026-11-08-admin-edit-profile-email.md) | Edit profile gets an Email field that sends a contact-change request | player-edit-form, player-review-changes | IN MOCK APP — #564 (superseded by docs/mockup-changes/2026-11-09-admin-edit-player-everything) |
| [2026-11-08-admin-password-reset-requests](2026-11-08-admin-password-reset-requests.md) | Admin-reviewed password reset requests | — | IN MOCK APP — #491 (PR #494) |
| [2026-11-08-admin-players-layout](2026-11-08-admin-players-layout.md) | Admin Players page gets a cleaner layout | admin-player-stats, admin-player-filters, admin-player-card, admin-player-bulk-bar, player-pagination, admin-player-quick-view, admin-player-history | IN MOCK APP — #503 (PR #566) |
| [2026-11-08-admin-sales-page](2026-11-08-admin-sales-page.md) | Admin gets a Sales page | sales-stat-card, admin-nav | IN MOCK APP — #504 |
| [2026-11-08-player-change-avatar](2026-11-08-player-change-avatar.md) | Players can change their profile picture | profile-picture-sheet, player-identity-card, edit-profile-form, player-profile | IN MOCK APP — #502 (superseded by 2026-11-08-player-picture-drafts) |
| [2026-11-08-player-claim-prefill-and-experience](2026-11-08-player-claim-prefill-and-experience.md) | Registration form is prefilled by the club; experience has linked Playing since | — | IN MOCK APP — PR #484 |
| [2026-11-08-player-compare-players](2026-11-08-player-compare-players.md) | Compare yourself with another player | compare-filter-bar | IN MOCK APP — #502 |
| [2026-11-08-player-email-sign-in](2026-11-08-player-email-sign-in.md) | Player sign-in takes an email only, not a phone number | — | IN MOCK APP — PR #483 |
| [2026-11-08-player-guest-registration](2026-11-08-player-guest-registration.md) | Guest invitations open registration | — | IN MOCK APP — #490 (PR #493) |
| [2026-11-08-player-picture-drafts](2026-11-08-player-picture-drafts.md) | Profile picture drafts, framing and save on Done | profile-picture-sheet, avatar | IN MOCK APP — #567 |
| [2026-11-08-queue-delete-player](2026-11-08-queue-delete-player.md) | Saved players: Delete player | — | IN MOCK APP — PR #487 |
| [2026-11-08-queue-edit-player-details](2026-11-08-queue-edit-player-details.md) | Queue Master can edit a guest's or unclaimed player's details before inviting them | — | IN MOCK APP — PR #484 |
| [2026-11-08-queue-invite-cancels-previous-link](2026-11-08-queue-invite-cancels-previous-link.md) | Invite cancels the previous registration link again | — | IN MOCK APP — PR #485 |
| [2026-11-08-queue-partial-payment-switch-yellow](2026-11-08-queue-partial-payment-switch-yellow.md) | Partial payment cards show the paid switch in yellow | switch, payments-checklist, saved-player-stats-carousel | IN MOCK APP — #498 |
| [2026-11-08-queue-phone-header-more-options](2026-11-08-queue-phone-header-more-options.md) | Preparation header keeps Session QR and Facebook post, rest goes under More options on phones | page-header, more-options-sheet, session-preparation | IN MOCK APP — #499 |
| [2026-11-08-queue-phone-tabs-dropdown](2026-11-08-queue-phone-tabs-dropdown.md) | Preparation and level tabs become styled dropdown menus on phones | roster-panel, preparation-roster, tab-menu, tabs, session-preparation | IN MOCK APP — #498 |
| [2026-11-08-queue-player-access](2026-11-08-queue-player-access.md) | Player access to the session queue and roster | public-session-queue, match-card, public-participants, join-request-form | IN MOCK APP — #569 |
| [2026-11-08-queue-public-join-card-layout](2026-11-08-queue-public-join-card-layout.md) | Public page "Want to play?" card gets a stacked layout | join-request-card | IN MOCK APP — #500 (PR #551) |
| [2026-11-08-queue-public-participants-plain-grid](2026-11-08-queue-public-participants-plain-grid.md) | Public page participants become a plain grid, not cards | public-participants | IN MOCK APP — #500 (PR #551) |
| [2026-11-08-queue-public-slots-left](2026-11-08-queue-public-slots-left.md) | Public session remaining-slot copy | join-request-card | IN MOCK APP — #570 |
| [2026-11-08-queue-public-waitlist-tiles](2026-11-08-queue-public-waitlist-tiles.md) | Public page waitlist shows as tiles with queue numbers | public-participants | IN MOCK APP — #500 (PR #551) |
| [2026-11-08-queue-roster-card-emphasis](2026-11-08-queue-roster-card-emphasis.md) | Roster grid card puts presence and level first | roster-card, segmented-control, roster-panel, preparation-roster | IN MOCK APP — #498 |
| [2026-11-08-queue-roster-skill-mix-progress](2026-11-08-queue-roster-skill-mix-progress.md) | Roster skill mix is one compact bar with hover counts, in non-green colors | theme.css, skill-distribution-bar, slot-meter, preparation-roster | IN MOCK APP — #498 (superseded by 2026-11-08-queue-roster-summary-one-box) |
| [2026-11-08-queue-roster-summary-one-box](2026-11-08-queue-roster-summary-one-box.md) | Roster tab: slots and skill mix in one box, one bar | slot-meter, preparation-roster | IN MOCK APP — #498 |
| [2026-11-08-queue-roster-view-toggle-icons](2026-11-08-queue-roster-view-toggle-icons.md) | Roster List / Grid toggle uses icons | roster-card, segmented-control, roster-panel, preparation-roster | IN MOCK APP — #498 |
| [2026-11-08-queue-saved-players-stats-fade](2026-11-08-queue-saved-players-stats-fade.md) | Saved player statistics: edge fade, and arrows only when the cards overflow | switch, payments-checklist, saved-player-stats-carousel | IN MOCK APP — #498 |
| [2026-11-08-queue-session-qr-share-card](2026-11-08-queue-session-qr-share-card.md) | Session QR becomes a branded share card with a logo in the QR | session-join-qr, session-preparation | IN MOCK APP — #499 |
| [2026-11-08-queue-setup-court-pictures](2026-11-08-queue-setup-court-pictures.md) | Session setup shows each court as a court picture that opens an edit dialog | setup-court-picture, session-setup-form, session-setup, add-court-form | IN MOCK APP — #501 |
| [2026-11-08-queue-setup-page1-rearranged](2026-11-08-queue-setup-page1-rearranged.md) | Session setup page 1 rearranged: venue up, steppers side by side, court times folded | session-setup-form, session-setup, add-court-form | IN MOCK APP — #501 |
| [2026-11-08-queue-setup-time-fields-layout](2026-11-08-queue-setup-time-fields-layout.md) | Setup: Starts and Ends side by side, next day becomes a small link | time-field, date-time-picker, session-setup-form, session-setup, add-court-form | IN MOCK APP — #501 (superseded by 2026-11-08-queue-setup-when-block) |
| [2026-11-08-queue-setup-when-block](2026-11-08-queue-setup-when-block.md) | Setup: date, start and end beside a total duration box | session-setup-form, session-setup, add-court-form | IN MOCK APP — #501 |
| [2026-11-08-queue-time-field-dialog](2026-11-08-queue-time-field-dialog.md) | Time fields open a time dialog instead of three dropdowns | time-field, date-time-picker, session-setup, add-court-form | IN MOCK APP — #501 |
| [2026-11-08-queue-time-picker-hour-minute](2026-11-08-queue-time-picker-hour-minute.md) | Time fields pick hour, minute and AM/PM from three short dropdowns | — | IN MOCK APP — PR #489 (superseded by 2026-11-08-queue-time-field-dialog) |
| [2026-11-08-queue-title-public-page-icon](2026-11-08-queue-title-public-page-icon.md) | Preparation title gets an "Open public page" icon button | page-header, more-options-sheet, session-preparation | IN MOCK APP — #499 |
| [2026-11-09-admin-edit-player-everything](2026-11-09-admin-edit-player-everything.md) | Edit player: Admin edits everything, with a picture picker and a beta-only password field | player-edit-form, profile-picture-picker, pager, avatar | IN MOCK APP — #589 |
| [2026-11-09-admin-profile-characters](2026-11-09-admin-profile-characters.md) | Settings › Profile characters: a plain grid of the character images players pick from | admin-rail, image-drop-zone, character-grid, toast (with Undo) | IN MOCK APP — #646 |
| [2026-11-09-player-avatar-character-pages](2026-11-09-player-avatar-character-pages.md) | The profile picture's character picker shows 8 per page with a pager | profile-picture-sheet, pager | IN MOCK APP — #588 |
| [2026-11-09-player-my-sessions](2026-11-09-player-my-sessions.md) | The own profile has a My sessions card | list-row, chip, empty-state, card (new: my-sessions-card) | IN MOCK APP — #588 |
| [2026-11-09-player-previous-picture](2026-11-09-player-previous-picture.md) | The profile picture picker keeps a previous picture | profile-picture-sheet, avatar | IN MOCK APP — #588 |
| [2026-11-09-player-private-profile](2026-11-09-player-private-profile.md) | Players can make their profile private | switch, leaderboard-row, leaderboard-list, profile-not-found, private-contact-card | IN MOCK APP — #588 |
| [2026-11-09-player-registration-from-links](2026-11-09-player-registration-from-links.md) | Registration from club, session and Admin links, email banner and Join club page | auth-card, field, notice, button, page-header (new: email-confirm-banner, join-club-card) | IN MOCK APP — #588 |
| [2026-11-09-player-share-cards](2026-11-09-player-share-cards.md) | Players share a rank card, a session result and a session's games as link, QR or post/story image | session-join-qr, segmented-control, skill-ladder, sheet, avatar | IN MOCK APP — #588 |
| [2026-11-09-player-your-clubs](2026-11-09-player-your-clubs.md) | The own profile has a Your clubs card with Leave club and Report a problem | avatar, club-logo, confirm-sheet, button, notice (new: player-clubs-card) | IN MOCK APP — #588 |
| [2026-11-09-queue-club-invite-link](2026-11-09-queue-club-invite-link.md) | Club invite link in settings, Share club invite on the dashboard | session-join-qr, club-settings, sheet, button | IN MOCK APP — #587 |
| [2026-11-09-queue-club-logo-previous](2026-11-09-queue-club-logo-previous.md) | Club logo: Use previous logo (only current and previous are kept) | club-logo, club-settings, button | IN MOCK APP — #587 |
| [2026-11-09-queue-club-set-player-pictures](2026-11-09-queue-club-set-player-pictures.md) | Clubs set profile pictures for guests and unclaimed players | edit-player-sheet, avatar, button | IN MOCK APP — #587 |
| [2026-11-09-queue-guest-linking](2026-11-09-queue-guest-linking.md) | Saved players: “Joined via” marks, and Link to saved player… on a guest's record | saved-player-card, player-profile-sheet, player-picker-sheet, sheet, button | IN MOCK APP — #587 |
| [2026-11-09-queue-main-queue-search](2026-11-09-queue-main-queue-search.md) | Find a player in the Main Queue | queue match card (qtile), search input | IN MOCK APP — #586 |
| [2026-11-09-queue-make-match-confirm](2026-11-09-queue-make-match-confirm.md) | Make match asks for confirmation on a court, with Arrange to balance | confirm-make-match sheet, court (pitch), player face with games badge | IN MOCK APP — #586 |
| [2026-11-09-queue-match-request-court](2026-11-09-queue-match-request-court.md) | Request a match: the request is laid out on a court | court-pitch, match-request-sheet | IN MOCK APP — #585 (PR #666) |
| [2026-11-09-queue-match-request-formats](2026-11-09-queue-match-request-formats.md) | Request a match: six format pills, gated by a session setting | match-request-sheet, segmented-control, session-setup-form, key-value-list, match-request-card | IN MOCK APP — #585 |
| [2026-11-09-queue-match-request-picker-filters](2026-11-09-queue-match-request-picker-filters.md) | Request a match: the partner / opponent picker gets tabs, a skill filter and a sort | player-picker-sheet, tabs, segmented-control, player-tile | IN MOCK APP — #585 (PR #666) |
| [2026-11-09-queue-next-match-fullscreen](2026-11-09-queue-next-match-fullscreen.md) | The next-match picker is fullscreen on phones | sheet, next-match-sheet | IN MOCK APP — #579 |
| [2026-11-09-queue-next-match-picker](2026-11-09-queue-next-match-picker.md) | After a result, a next-match picker offers two ready matches (left or right) | sheet, next-match-sheet | IN MOCK APP — #579 (superseded by 2026-11-09-queue-next-match-slider) |
| [2026-11-09-queue-next-match-slider](2026-11-09-queue-next-match-slider.md) | Next-match picker: a slider of up to five ready matches, #1 first | next-match-sheet, sheet, avatar, chip, button | IN MOCK APP — #586 |
| [2026-11-09-queue-player-cards-games](2026-11-09-queue-player-cards-games.md) | Players view cards show games played and games for the night | player-card (pc3), player grid | IN MOCK APP — #586 |
| [2026-11-09-queue-player-match-request](2026-11-09-queue-player-match-request.md) | Session page: Request a match (player side) | sheet, segmented-control, player-tile, player-picker-sheet, team-lineup, button | IN MOCK APP — #585 (PR #666) |
| [2026-11-09-queue-player-my-night-stats](2026-11-09-queue-player-my-night-stats.md) | Session page: My night shows games and Won / Lost as big numbers; Invite only before the start | card, progress-bar, stat-tile, button | IN MOCK APP — #602 |
| [2026-11-09-queue-player-my-night](2026-11-09-queue-player-my-night.md) | Session page: My night card, refresh bar, Courts now and own standing | card, button, chip, match-card, standings-slide, public-session-details | IN MOCK APP — #585 (PR #666) |
| [2026-11-09-queue-player-self-check-in](2026-11-09-queue-player-self-check-in.md) | Session page: players check themselves in, leave, and say they can't make it | button, card, notice | IN MOCK APP — #602 |
| [2026-11-09-queue-public-court-cards](2026-11-09-queue-public-court-cards.md) | Session page: Courts now shows the Queue Master's court cards, read-only | court-card, court-pitch, chip, avatar, public-session-details | IN MOCK APP — #585 |
| [2026-11-09-queue-public-payment-per-player](2026-11-09-queue-public-payment-per-player.md) | Session page: Details shows the payment per player | key-value-list, public-session-details | IN MOCK APP — #585 |
| [2026-11-09-queue-public-profile-links](2026-11-09-queue-public-profile-links.md) | Session page: signed-in Players open a participant's ROTRA profile | public-participant-tile, public-session-participants | IN MOCK APP — #585 |
| [2026-11-09-queue-public-queue-rows](2026-11-09-queue-public-queue-rows.md) | Session page: the Queue pins #1 and scrolls the rest as one-row matches | public-session-queue, match-card, chip, avatar | IN MOCK APP — #585 |
| [2026-11-09-queue-public-signed-in-names-join](2026-11-09-queue-public-signed-in-names-join.md) | Session page: full names and one-tap join for signed-in players, three ways in | public-participants, public-session-queue, join-request-card, segmented-control, notice, button | IN MOCK APP — #585 |
| [2026-11-09-queue-public-you-label](2026-11-09-queue-public-you-label.md) | Session page: the signed-in viewer's own tile is labelled You | public-participant-tile, chip | IN MOCK APP — #585 |
| [2026-11-09-queue-qm-clear-queue](2026-11-09-queue-qm-clear-queue.md) | Queued matches: a red Clear queue button removes every waiting match | button, confirm-sheet, match-queue-panel | IN MOCK APP — #586 |
| [2026-11-09-queue-qm-requests-tabs](2026-11-09-queue-qm-requests-tabs.md) | Requests · N with Join and Match tabs: ROTRA-player hints, drop-out notices, match request cards | join-requests-panel, join-request-card, tabs, sheet, notice, chip, list-row, button, level-select | IN MOCK APP — #586 |
| [2026-11-09-queue-qm-self-check-in](2026-11-09-queue-qm-self-check-in.md) | Roster: “Checked in themselves” mark, and the club setting Players can check themselves in | roster-row, roster-card, player-pool-card, switch, session-defaults-panel, list-row | IN MOCK APP — #586 |
| [2026-11-09-queue-session-invite](2026-11-09-queue-session-invite.md) | Session page: Session invite share card for confirmed and waitlisted players | session-join-qr, segmented-control, sheet, button | IN MOCK APP — #602 |
| [2026-11-10-player-games-share-avatars](2026-11-10-player-games-share-avatars.md) | Games share cards show teams and clear scores | session-games-share-card, share-card, avatar | IN MOCK APP — #682 |
| [2026-11-10-queue-prep-header-icons](2026-11-10-queue-prep-header-icons.md) | Preparation header: icon buttons, and Cancel/Delete session in a ⋯ menu | page-header, button, icon, overflow-menu, more-options-sheet | IN MOCK APP — #697 (PR #698) |
| [2026-11-10-queue-public-account-bar](2026-11-10-queue-public-account-bar.md) | Session page: account bar with Log in, or the signed-in Player and Sign out | public-account-bar (new), avatar, button | IN MOCK APP — #585 |
| [2026-11-11-admin-avatar-photo-viewer](2026-11-11-admin-avatar-photo-viewer.md) | Admin: Click an avatar or club logo picture to see it in a black-overlay dialog (#716, proposed) | avatar, club-logo, photo-viewer dialog | IN MOCK APP — #758 |
| [2026-11-11-admin-image-library-cards](2026-11-11-admin-image-library-cards.md) | Admin › Profile characters and Profile banners: each image is a card | image-library-page, image-card | CANCELLED — the owner tried the card layout and reverted it on November 11, 2026 |
| [2026-11-11-admin-license-no-start-date](2026-11-11-admin-license-no-start-date.md) | A-LICENSE: no Term starts field; the period is computed and shown read-only; history shows LIC number plus note | license-sheet, payment-history-table | IN MOCK APP — #756 |
| [2026-11-11-admin-profile-banners](2026-11-11-admin-profile-banners.md) | Admin › Settings › Profile banners: the owner manages the banners players can pick | image-library-page, drop-zone, image-tile | IN MOCK APP — #754 |
| [2026-11-11-player-avatar-photo-viewer](2026-11-11-player-avatar-photo-viewer.md) | Player: Tap a picture avatar to see the full photo in a black-overlay dialog (#716, proposed) | avatar (new optional view behaviour), photo-viewer dialog | IN MOCK APP — #758 |
| [2026-11-11-player-character-picker-circles](2026-11-11-player-character-picker-circles.md) | Profile picture sheet: characters as big circles, 5 in a row, 15 per page | profile-picture-sheet, character-picker | IN MOCK APP — #751 |
| [2026-11-11-player-edit-profile-links-rows](2026-11-11-player-edit-profile-links-rows.md) | Edit profile › Links: the four link fields stack one per row | edit-profile-form, text-field | IN MOCK APP — #751 |
| [2026-11-11-player-profile-banner](2026-11-11-player-profile-banner.md) | Profile page: a public banner across the top of the profile card, like Discord | profile-hero | IN MOCK APP — #754 |
| [2026-11-11-player-profile-visibility-hide-from-directory](2026-11-11-player-profile-visibility-hide-from-directory.md) | Player: Profile visibility has three levels, plus Hide me from Player Information (#715, proposed) | profile-visibility choice (radio group), settings switch, avatar | IN MOCK APP — #753 |
| [2026-11-11-player-public-club-page](2026-11-11-player-public-club-page.md) | Player: New public club page with members, upcoming sessions and a calendar (#737, proposed) | club-header (avatar plus facts and actions), member-row, session-row (reuses the My sessions row), month-calendar | IN MOCK APP — #737 |
| [2026-11-11-player-share-profile](2026-11-11-player-share-profile.md) | Player: Share profile card with QR, photo, level, stats and a copyable link (#738, proposed) | share-card (the share sheet and card used by Share rank, Share result and Share games), avatar | IN MOCK APP — #738 |
| [2026-11-11-queue-avatar-photo-viewer](2026-11-11-queue-avatar-photo-viewer.md) | Avatar photo viewer: tap a picture to see the full photo (#716, proposed; Queue part) | avatar, photo-viewer (new) | IN MOCK APP — #758 |
| [2026-11-11-queue-bagging-mode](2026-11-11-queue-bagging-mode.md) | Generate matches: bagging mode with a bagging pairs list (#739, proposed) | generate-matches-workspace, switch, segmented-control, bagging-pairs-card (new), bagging-pair-sheet (new), player-select | IN MOCK APP — #739 |
| [2026-11-11-queue-club-only-unclaimed](2026-11-11-queue-club-only-unclaimed.md) | Guests and unclaimed profiles stay in their club; Player Information search shows registered players only | add-player-sheet, saved-player-card, player-profile-sheet, invite-sheet, identity-chip | IN MOCK APP — #757 (superseded by 2026-11-16-queue-unclaimed-email-lookup.md (in part)) |
| [2026-11-11-queue-courts-and-time-sheet](2026-11-11-queue-courts-and-time-sheet.md) | Courts and time sheet: lists each court with its status and time; a court's time can change during a match | courts-time-sheet, court-row, court-menu | IN MOCK APP — #756 |
| [2026-11-11-queue-device-play-history-file](2026-11-11-queue-device-play-history-file.md) | Club settings › This device: Export play history and Import play history… | device-downloads-card, button, toaster | IN MOCK APP — #722 |
| [2026-11-11-queue-facebook-post-court-times-join-link](2026-11-11-queue-facebook-post-court-times-join-link.md) | Facebook post: court times on each court line and a join link (#730, proposed) | facebook-post-dialog, post-template-keys | IN MOCK APP — #730 |
| [2026-11-11-queue-hide-present-before-start](2026-11-11-queue-hide-present-before-start.md) | Preparation roster: no Present switches until the session has started | roster-row, roster-card, roster-panel | IN MOCK APP — #704 |
| [2026-11-11-queue-join-request-avatars](2026-11-11-queue-join-request-avatars.md) | Join requests: a signed-in Player's request shows their profile picture | join-requests-panel, avatar | IN MOCK APP — PR #702 |
| [2026-11-11-queue-join-request-slot-or-waitlist](2026-11-11-queue-join-request-slot-or-waitlist.md) | Join request: the player picks Join a slot or Be waitlisted, and can join from the waitlist | join-request-form, join-request-card, join-requests-panel | IN MOCK APP — #706 |
| [2026-11-11-queue-match-requests-live-only](2026-11-11-queue-match-requests-live-only.md) | Requests: join requests before Start, match requests after; the live console shows Match requests at the upper right | requests-panel, tabs | IN MOCK APP — #756 |
| [2026-11-11-queue-participant-profile-tap](2026-11-11-queue-participant-profile-tap.md) | Tap a participant on the session page to open their profile (#731, proposed) | participant-tile, player-profile-sheet (new public variant), private-profile-card (new), avatar | IN MOCK APP — #731 |
| [2026-11-11-queue-roster-grid-mobile](2026-11-11-queue-roster-grid-mobile.md) | Roster and levels › Grid view on phones: two compact columns | roster-card, roster-grid | IN MOCK APP — #752 |
| [2026-11-11-queue-roster-waitlist-overfill](2026-11-11-queue-roster-waitlist-overfill.md) | Admitted players can step down to the waitlist; Queue Master can overfill the roster (#735, proposed) | roster-card, roster-row, player-pool-card, slot-meter (roster summary), confirm-sheet, my-night-card | IN MOCK APP — #735 |
| [2026-11-11-queue-set-games-played](2026-11-11-queue-set-games-played.md) | Queue Master can set games played, for one player or everyone | set-games-sheet, player-pool-card, confirm-sheet, count-stepper, button | IN MOCK APP — #717 (PR #728) |
| [2026-11-11-queue-share-club-invite-copy-link](2026-11-11-queue-share-club-invite-copy-link.md) | Copy invite link on the Share club invite sheet | club-invite-card, share-card | IN MOCK APP — #708 |
| [2026-11-11-queue-start-session-online-only](2026-11-11-queue-start-session-online-only.md) | Start session is online only | start-session-sheet, start-session-bar | IN MOCK APP — #721 |
| [2026-11-11-queue-tab-focus-border](2026-11-11-queue-tab-focus-border.md) | Tabs: no thick focus border after a tap or click; thin ring for the keyboard (#736, proposed) | tabs | IN MOCK APP — #736 |
| [2026-11-12-admin-banner-crop-5-2](2026-11-12-admin-banner-crop-5-2.md) | Admin › Profile banners: uploads cropped to 5:2, tiles 5:2 | profile-banners-page, character-grid, image-drop-zone | IN MOCK APP — #765 |
| [2026-11-12-admin-pull-to-refresh](2026-11-12-admin-pull-to-refresh.md) | The request inboxes refresh when pulled down | pull-to-refresh (shared with the Queue log), data-table, list-row, password-reset-requests | IN MOCK APP — PR #763 |
| [2026-11-12-player-profile-banner-layout-dialog](2026-11-12-player-profile-banner-layout-dialog.md) | Player profile banner: 5:2, nothing overlaps it, banner pencil and a banner dialog | profile-hero, player-identity-card, edit-profile-form, banner-sheet (new; replaces banner-picker) | IN MOCK APP — #765 |
| [2026-11-12-player-profile-clubs-box](2026-11-12-player-profile-clubs-box.md) | Clubs on every readable profile as logo-and-name links; Leave club on the club page; no Report a problem | player-clubs-card, club-page-hero | IN MOCK APP — #766 |
| [2026-11-12-player-pull-to-refresh](2026-11-12-player-pull-to-refresh.md) | The leaderboard, a club's page and the own profile refresh when pulled down | pull-to-refresh (shared with the Queue log), leaderboard-list, club-next-up-card, club-calendar, my-sessions-card | IN MOCK APP — PR #763 |
| [2026-11-12-queue-member-join](2026-11-12-queue-member-join.md) | Club members join upcoming sessions right away; Always require a request | session-link-card, join-request-card | IN MOCK APP — #764 |
| [2026-11-12-queue-pull-to-refresh](2026-11-12-queue-pull-to-refresh.md) | The session page refreshes when pulled down, and when the tab comes back | pull-to-refresh (new), public-refresh-bar | IN MOCK APP — PR #763 |
| [2026-11-13-admin-default-banner-quick-view](2026-11-13-admin-default-banner-quick-view.md) | Admin: Quick view becomes the banner profile card with stats; Admin picks the default banner | player-quick-view, profile-banner, banner-library-tile | IN MOCK APP — #814 |
| [2026-11-13-club-profile-card](2026-11-13-club-profile-card.md) | Club profile card in the player card's style (Queue, Player, Admin) | club-profile-card (new, built on participant-profile-card), player-quick-view | IN MOCK APP — #814 |
| [2026-11-13-player-default-banner](2026-11-13-player-default-banner.md) | Player: the default banner comes from Admin; always-private players keep their own banner; stats count the calendar year | profile-banner, participant-profile-card | IN MOCK APP — #814 |
| [2026-11-13-player-game-row-court](2026-11-13-player-game-row-court.md) | Player app: games shown as a small badminton court | game-row (a thin wrapper on match-court's Player variant) | IN MOCK APP — #822 |
| [2026-11-13-player-latest-matches](2026-11-13-player-latest-matches.md) | Player profile: Recent games → Latest matches | profile-recent-games | CANCELLED — superseded the same day by 2026-11-13-player-latest-sessions.md before it was built; the mockup now shows Latest sessions (superseded by 2026-11-13-player-latest-sessions) |
| [2026-11-13-player-latest-sessions](2026-11-13-player-latest-sessions.md) | Player profile: Latest sessions, each opening that session's matches | profile-recent-games, session-matches-dialog | IN MOCK APP — #822 |
| [2026-11-13-player-leaderboard-profile-card](2026-11-13-player-leaderboard-profile-card.md) | Player leaderboard: tapping a player opens the profile card first | leaderboard-row, leaderboard-podium, participant-profile-card | IN MOCK APP — #814 |
| [2026-11-13-player-profile-hero-like-card](2026-11-13-player-profile-hero-like-card.md) | Profile page card matches the profile dialog | profile-hero (aligned with participant-profile-card) | IN MOCK APP — #822 |
| [2026-11-13-player-ranking-card](2026-11-13-player-ranking-card.md) | Profile: Leaderboard ranking replaces eligibility once a player qualifies | profile-ranking-card (reuses leaderboard-row) | IN MOCK APP — #822 |
| [2026-11-13-player-recent-sessions-games](2026-11-13-player-recent-sessions-games.md) | Profile: Recent sessions, Recent games, and a Sessions page | profile-sessions-card, profile-games-card, player-sessions-page | IN MOCK APP — #822 |
| [2026-11-13-player-share-cards-fill](2026-11-13-player-share-cards-fill.md) | Player share images: fill the Story and Facebook post sizes | share-card | IN MOCK APP — #822 |
| [2026-11-13-player-stats-visibility](2026-11-13-player-stats-visibility.md) | Privacy and contact: switches for profile stats and weekly performance | privacy-settings (two switches), weekly-performance-chart, participant-profile-card | IN MOCK APP — #822 |
| [2026-11-13-player-weekly-performance](2026-11-13-player-weekly-performance.md) | Games page: Weekly performance chart | weekly-performance-chart | IN MOCK APP — #822 |
| [2026-11-13-profile-card-name-layout](2026-11-13-profile-card-name-layout.md) | Profile cards: no title bar, banner to the top edge, nickname first with a Copy RTR ID button | participant-profile-card, player-quick-view, sheet | IN MOCK APP — #814 |
| [2026-11-13-profile-card-open-share](2026-11-13-profile-card-open-share.md) | Profile card: open in a new tab, Share profile | participant-profile-card, share-dialog | IN MOCK APP — #814 |
| [2026-11-13-profile-stats-redesign](2026-11-13-profile-stats-redesign.md) | Profile stats: Latest stats on the podium grid, a pixel fire that grows with the win rate | participant-profile-card, player-quick-view, profile-stats | IN MOCK APP — #822 |
| [2026-11-13-queue-awards-faces-share](2026-11-13-queue-awards-faces-share.md) | Awards: faces and a Share button per award | award-card, share-dialog (award image) | IN MOCK APP — #842 |
| [2026-11-13-queue-change-court-label](2026-11-13-queue-change-court-label.md) | Queue: Change court label in the court menu | — | IN MOCK APP — #832 |
| [2026-11-13-queue-finished-session-page](2026-11-13-queue-finished-session-page.md) | Finished session page: Match history replaces the Queue; a Leaderboard tab with your position | public-session-tabs, match-history-card, session-standings, public-queue | IN MOCK APP — #842 |
| [2026-11-13-queue-free-court-timer](2026-11-13-queue-free-court-timer.md) | Free courts show how long they have been free | court-card status chip | IN MOCK APP — #832 |
| [2026-11-13-queue-generate-excludes-main-queue](2026-11-13-queue-generate-excludes-main-queue.md) | Generate matches leaves out players already in the Main Queue | Generate matches batch result (chip / info notice) | IN MOCK APP — #832 |
| [2026-11-13-queue-level-select-menu](2026-11-13-queue-level-select-menu.md) | Roster level: a coloured select menu | level-select-menu (new; replaces the native select in the roster) | IN MOCK APP — #832 |
| [2026-11-13-queue-match-history-courts](2026-11-13-queue-match-history-courts.md) | Finished session page: Match history as courts | game-row court variant (shared with ROTRA Player) | IN MOCK APP — #842 |
| [2026-11-13-queue-no-show-cancelled](2026-11-13-queue-no-show-cancelled.md) | Queue: No show (cancelled) on the live Players view | — | IN MOCK APP — #832 |
| [2026-11-13-queue-profile-stats-banner](2026-11-13-queue-profile-stats-banner.md) | Queue profile dialogs: stats on the Queue Master's profile, and each player's own banner | participant-profile-card, profile-banner | IN MOCK APP — #814 |
| [2026-11-13-queue-public-faces-profile](2026-11-13-queue-public-faces-profile.md) | Public session page: every player face opens the profile card | public-court-card, public-queue-tile, participant-profile-card | IN MOCK APP — #814 |
| [2026-11-13-queue-replace-during-play](2026-11-13-queue-replace-during-play.md) | Playing match: Replace player (fix a mistake) next to Substitute | match-sheet actions, replace-player sheet | IN MOCK APP — #832 |
| [2026-11-13-queue-session-page-wide-layout](2026-11-13-queue-session-page-wide-layout.md) | Session page: two columns on wide screens | public-session-page (layout only) | IN MOCK APP — #842 |
| [2026-11-13-queue-session-title-link](2026-11-13-queue-session-title-link.md) | Session title opens the public page in a new tab | session-page-header | IN MOCK APP — #842 |
| [2026-11-13-rotra-logo](2026-11-13-rotra-logo.md) | The ROTRA logo replaces the text wordmark | rotra-logo (new), app-top-bar, sign-in, share-card, session-qr-card | IN MOCK APP — #808 |
| [2026-11-13-share-dialog-big](2026-11-13-share-dialog-big.md) | Share dialogs: big, full-size images, pick several, full-screen view | share-dialog, share-image-picker, share-image-viewer | IN MOCK APP — #808 |
| [2026-11-13-share-dialog-carousel](2026-11-13-share-dialog-carousel.md) | Share dialogs: compact carousel | share-image-picker (carousel) | IN MOCK APP — #808 |
| [2026-11-13-share-dialog](2026-11-13-share-dialog.md) | Share dialog: Story, Facebook post and Square, a big OR, and a copy field with the icon inside | share-sheet, share-card, copy-field (new) | IN MOCK APP — #808 |
| [2026-11-13-share-images-no-grid-no-qr](2026-11-13-share-images-no-grid-no-qr.md) | Share images: no grid background, no QR | share-card | IN MOCK APP — #808 |
| [2026-11-13-share-images-no-tagline](2026-11-13-share-images-no-tagline.md) | Share images: no “Run the game.” tagline | share-card, session-qr-card | IN MOCK APP — #808 |
| [2026-11-13-share-leaderboard](2026-11-13-share-leaderboard.md) | Share leaderboard: several images, pick which | share-dialog, leaderboard-share-card | IN MOCK APP — #842 |
| [2026-11-14-player-game-row-games-badge](2026-11-14-player-game-row-games-badge.md) | Player app: games badge on every face of a game court | match-court (Player variant), game-row | IN MOCK APP — PR #859 |
| [2026-11-15-queue-record-courts](2026-11-15-queue-record-courts.md) | Queue session record: How the night ran matches as courts | match-court (Queue variant), record-court-columns | IN MOCK APP — PR #862 |
| [2026-11-15-share-save-to-photos](2026-11-15-share-save-to-photos.md) | Share dialogs: Save to Photos on iPhone and iPad | share-image-picker, share-image-viewer, share-card (helpers: isAppleMobile) | IN MOCK APP — PR #868 |
| [2026-11-16-admin-phone-format](2026-11-16-admin-phone-format.md) | Admin app: phones are kept as the database holds them and shown in one grouped format | player-quick-view, admin-player-form, contact-change-review | IN MOCK APP — #911 |
| [2026-11-16-admin-unclaimed-rtr-id-edit](2026-11-16-admin-unclaimed-rtr-id-edit.md) | Admin › Players: unclaimed players have an email and an RTR ID; Admin can change the email and the RTR ID | admin-player-card, admin-player-filters, admin-player-quick-view, admin-player-clubs, admin-player-identity-card, admin-edit-player-form, player-account-chip, rank-status-chip, confirm-sheet, change-compare | IN MOCK APP — #900 |
| [2026-11-16-player-account-verification](2026-11-16-player-account-verification.md) | Player app: account verification page (Google, phone, matching email) with an Admin override | verification-card, verification-step, status chip, announcement-band, page-head | IN MOCK APP — #889 |
| [2026-11-16-player-google-sign-in](2026-11-16-player-google-sign-in.md) | Player app: Google sign-in (mandatory), invite landings and connecting Google to existing accounts | auth-card, google-button, invite-card, google-identity-row, announcement-band, sign-in-methods-card, sheet | IN MOCK APP — #892 |
| [2026-11-16-player-leaderboard-periods](2026-11-16-player-leaderboard-periods.md) | Player app: three leaderboards (Top annual, Top monthly, Top weekly) with movement marks | leaderboard-row, leaderboard-podium, your-position-card, segmented-control, profile-ranking-card, profile-leaderboard-chips, club-member-profile-sheet, compare-stats, profile-share-card, rank-share-card | IN MOCK APP — #891 (PR #946) |
| [2026-11-16-player-notifications](2026-11-16-player-notifications.md) | Player app: notifications page and bell | notification-bell, notification-item, notification-list, segmented filter | IN MOCK APP — #890 |
| [2026-11-16-player-phone-mask-format](2026-11-16-player-phone-mask-format.md) | Player app: every phone shown is masked and grouped; phones are kept as the database holds them | contact-details-card, private-contact-card, contact-change-request-form, claim-form | IN MOCK APP — #904 |
| [2026-11-16-player-unclaimed-identity](2026-11-16-player-unclaimed-identity.md) | Player app: unclaimed players are public, found by email, and pick an identity on registration | profile-card, leaderboard-row, claim-form, chip, sheet, share-image-picker (carousel) | IN MOCK APP — #900 |
| [2026-11-16-queue-unclaimed-email-lookup](2026-11-16-queue-unclaimed-email-lookup.md) | Queue app: unclaimed players need an email and get an RTR ID; lookup by RTR ID or email only; guest linking removed | add-player-sheet, saved-player-card, player-profile-sheet, edit-player-form, invite-sheet, join-request-row, join-request-form, participant-profile-card, chip | IN MOCK APP — #900 |
| [2026-11-17-player-legal-pages](2026-11-17-player-legal-pages.md) | Player app: Privacy Policy and Terms of Service pages | legal-document, auth-card, sign-in-form, page-header | IN MOCK APP — PR #928 |
| [2026-11-18-admin-player-verification](2026-11-18-admin-player-verification.md) | Admin player detail shows verification checks and the Admin override | card, verification-step, verification-status-chip, confirm-sheet, textarea, button, toaster | IN MOCK APP — #889 |
| [2026-11-18-admin-verification-full-phone](2026-11-18-admin-verification-full-phone.md) | Admin Verification card: “On file” shows the full phone, grouped | admin-player-verification-card | IN MOCK APP — PR #957 |
| [2026-11-18-legal-operator-details](2026-11-18-legal-operator-details.md) | Player app and rotra.club: operator name and address in the legal text | legal-document | IN MOCK APP — PR #951 |
| [2026-11-18-player-google-link-copy](2026-11-18-player-google-link-copy.md) | Player app: P-GOOGLE-LINK says Google can be changed, not disconnected | google-link-card | IN MOCK APP — #916 |
| [2026-11-18-player-legal-text-rewrite](2026-11-18-player-legal-text-rewrite.md) | Player app: fuller Privacy Policy and Terms of Service text | legal-document | IN MOCK APP — PR #940 |
| [2026-11-18-queue-club-nickname](2026-11-18-queue-club-nickname.md) | Queue app: a club nickname the Queue Master sets for a registered player, shown on Queue Master screens only | player-profile-sheet, saved-player-card, club-nickname-form (new) | IN MOCK APP — #900 |
| [2026-11-18-queue-guest-invite-claims-record](2026-11-18-queue-guest-invite-claims-record.md) | Queue app: a guest's invite link is their own, and registering through it claims that guest's record | player-profile-sheet, invite-sheet, claim-identity-check | IN MOCK APP — #966 |
| [2026-11-18-queue-record-games-option](2026-11-18-queue-record-games-option.md) | Queue app: a Record games switch per session; off runs the night and keeps no results | session-setup-form, session-setup-card, switch, chip, notice, confirm-result-sheet, public-session-details | IN MOCK APP — #961 (superseded by 2026-11-20-queue-record-games-not-ranked.md (what Off does: games are recorded as usual; only their wins stay out of the leaderboards and win rate)) |
| [2026-11-18-queue-scoring-modes](2026-11-18-queue-scoring-modes.md) | Queue app: a scoring mode per session, and a match result dialog that asks only for what the mode needs | match-result-form, confirm-result-sheet, session-setup-form, session-setup-card, active-match-sheet, match-history, public-match-history, public-session-details, game-row, segmented-control, switch, choice-group, key-value-list | IN MOCK APP — #944 |
| [2026-11-18-queue-shared-standings-positions](2026-11-18-queue-shared-standings-positions.md) | Queue app: players with the same wins and losses share a standings position, with their faces stacked | live-leaderboard, session-standings, leaderboard-share-card, avatar | IN MOCK APP — #961 |
| [2026-11-19-admin-player-gender](2026-11-19-admin-player-gender.md) | Admin app: the player detail shows the player's gender | key-value list (reuse) | IN MOCK APP — #1081 |
| [2026-11-19-auth-backgrounds](2026-11-19-auth-backgrounds.md) | Queue, Player and Admin apps: ROTRA background art on the auth pages | auth page frame | IN MOCK APP — #1081 |
| [2026-11-19-court-colors](2026-11-19-court-colors.md) | Queue and Player apps: ROTRA court colours (dark theme) | every drawn court (court card, match card court, setup court picture, player game cards) | CANCELLED — the owner asked to revert to the original court design on November 19, 2026; both mockups are reverted |
| [2026-11-19-player-club-page-join-needs-invite-link](2026-11-19-player-club-page-join-needs-invite-link.md) | Player: the public club page shows Join only to visitors who arrived with an invite link | club-page-hero | NEW |
| [2026-11-19-player-court-position-art](2026-11-19-player-court-position-art.md) | Player app: Higgsfield art on the Where you play cards | court-position card | IN MOCK APP — #1081 |
| [2026-11-19-player-details-step-mobile](2026-11-19-player-details-step-mobile.md) | Player app: a faster, mobile-first Your details step with clear Required fields | details step, Required pill, optional fold, fixed Continue footer | IN MOCK APP — #1081 |
| [2026-11-19-player-favorite-art](2026-11-19-player-favorite-art.md) | Player app: graphic on the favorite player step | step banner | IN MOCK APP — #1081 |
| [2026-11-19-player-gender](2026-11-19-player-gender.md) | Player app: optional gender on the profile, with a reminder until it is added | select field, notice, notification item (reuse) | IN MOCK APP — #1081 |
| [2026-11-19-player-home](2026-11-19-player-home.md) | Player app: Home for signed-in players | home page, current session card, upcoming sessions card, clubs card, rank card, weekly performance card, top bar | IN MOCK APP — #1081 |
| [2026-11-19-player-invite-onboarding](2026-11-19-player-invite-onboarding.md) | Player app: fullscreen onboarding after an invite link, with play style, shots and favorite player | onboarding frame (header with progress, fixed footer), court-position cards, shot chips, favorite-player chips | IN MOCK APP — #1081 |
| [2026-11-19-player-mobile-dock](2026-11-19-player-mobile-dock.md) | Player app: bottom dock for the main navigation on phones | top bar, mobile dock (new) | IN MOCK APP — #1081 |
| [2026-11-19-player-shots-others](2026-11-19-player-shots-others.md) | Player app: shots step gets a graphic and Others (players add their own shots) | step banner, shot chips with Others | IN MOCK APP — #1081 |
| [2026-11-19-queue-bagging-exempt-rings](2026-11-19-queue-bagging-exempt-rings.md) | Queue app: Bagging pairs and exemption chips show the level ring | picture with level ring (shared helper) | IN MOCK APP — #1061 |
| [2026-11-19-queue-bigger-court-buttons](2026-11-19-queue-bigger-court-buttons.md) | Queue app: bigger court buttons in Put on court and Move match | court pick tile (new) | IN MOCK APP — #1044 |
| [2026-11-19-queue-card-characters](2026-11-19-queue-card-characters.md) | Queue app: Rion and Tara drawn into the Mode and Scoring card art | art card (Mode and Scoring choices) | IN MOCK APP — #1071 |
| [2026-11-19-queue-card-faces-ring-games](2026-11-19-queue-card-faces-ring-games.md) | Queue app: Main Queue card pictures show the level ring and games played | queue card face (reuse the level ring and the court card's games badge) | IN MOCK APP — #1062 |
| [2026-11-19-queue-card-min-300](2026-11-19-queue-card-min-300.md) | Queue app: queued match cards are at least 450 px wide | queue match card grid (no new component) | IN MOCK APP — #1061 |
| [2026-11-19-queue-console-tabs](2026-11-19-queue-console-tabs.md) | Queue app: the live console has six tabs: Courts, Main Queue, Generate Queue, Players, Leaderboard, Settings | tab row and phone tab menu (as on preparation), match queue, generate matches workspace, session setup card | IN MOCK APP — #1058 |
| [2026-11-19-queue-correct-time-format](2026-11-19-queue-correct-time-format.md) | Queue app: Correct Queue Time Format: waiting times and the overdue line cap at hours, then “long time ago” | one shared time formatter (no new component) | IN MOCK APP — #1056 |
| [2026-11-19-queue-court-faces-ring](2026-11-19-queue-court-faces-ring.md) | Queue app: faces on the court cards show the level ring | court face (reuse the level colours) | IN MOCK APP — #1043 |
| [2026-11-19-queue-court-tap-opens-match](2026-11-19-queue-court-tap-opens-match.md) | Queue app: tapping a busy court's drawing opens the match | court card (reuse) | IN MOCK APP — #1042 |
| [2026-11-19-queue-dialog-cards-level-ring](2026-11-19-queue-dialog-cards-level-ring.md) | Queue app: match dialog player cards show the level as the picture's ring, not as text | dialog player card (reuse the level ring from the Players cards) | IN MOCK APP — #1045 |
| [2026-11-19-queue-drag-court-to-free](2026-11-19-queue-drag-court-to-free.md) | Queue app: drag a busy court's drawing onto a free court to move the match | court card (drag source and drop target), drag ghost (reuse the swap ghost) | IN MOCK APP — #1042 |
| [2026-11-19-queue-exemption-picker](2026-11-19-queue-exemption-picker.md) | Queue app: the exemption list uses a player picker, not a select menu | player picker sheet (reuse the player tiles and level filter), dashed empty-state button | IN MOCK APP — #1061 |
| [2026-11-19-queue-generate-exemption-list](2026-11-19-queue-generate-exemption-list.md) | Queue app: Generate Queue has an exemption list | card, select, player chip with remove (new, small) | IN MOCK APP — #1061 |
| [2026-11-19-queue-history-filter-pills](2026-11-19-queue-history-filter-pills.md) | Queue app: Match History's court filter is a row of pills with count badges | filter pill with count badge (new) | IN MOCK APP — #1052 |
| [2026-11-19-queue-leaderboard-rings](2026-11-19-queue-leaderboard-rings.md) | Queue app: the live Leaderboard's pictures show the level ring | leaderboard row pictures (reuse the level ring) | IN MOCK APP — #1055 |
| [2026-11-19-queue-level-restrictions](2026-11-19-queue-level-restrictions.md) | Queue app: Restrictions in session preparation (which levels can take a slot) | Restrictions choice cards, slots-per-level fields, join card warning | IN MOCK APP — #1071 |
| [2026-11-19-queue-live-edit-player](2026-11-19-queue-live-edit-player.md) | Queue app: the live Players card's pencil opens one Edit player form | sheet; reuse the club nickname field, the picture editor from Edit details, the games stepper from D-SET-GAMES, the segmented control | IN MOCK APP — #1042 |
| [2026-11-19-queue-live-match-history](2026-11-19-queue-live-match-history.md) | Queue app: the live console has a Match History tab | console tab and phone menu item; the session record's match court card (reuse); segmented court filter | IN MOCK APP — #1052 |
| [2026-11-19-queue-live-no-move-to-waitlist](2026-11-19-queue-live-no-move-to-waitlist.md) | Queue app: no Move to waitlist on the live Players card | player card, roster card | IN MOCK APP — #1042 |
| [2026-11-19-queue-live-settings-cards](2026-11-19-queue-live-settings-cards.md) | Queue app: the live Settings tab shows the setup as cards | card, chip, a stat tile and a label-value row (new, small), button row | IN MOCK APP — #1071 |
| [2026-11-19-queue-main-queue-slide-mode](2026-11-19-queue-main-queue-slide-mode.md) | Queue app: Main Queue cards slide sideways by default, with a grid mode switch | Main Queue card list (carousel, new), icon view switch (new), icon buttons (reuse) | IN MOCK APP — #1061 |
| [2026-11-19-queue-match-card-tap-swaps](2026-11-19-queue-match-card-tap-swaps.md) | Queue app: in the match dialogs, a player's card swaps the player and the picture opens the profile | dialog player card (split: picture button + card button), swap icon (new) | IN MOCK APP — #1042 |
| [2026-11-19-queue-match-category-gender](2026-11-19-queue-match-category-gender.md) | Queue app: matches show a category (Men's, Women's, Mixed, Genderless), and guests and unclaimed players get an optional gender | match card format chip, draft tile, court sheets (reuse); a segmented gender control (reuse the segmented control) | IN MOCK APP — #1061 |
| [2026-11-19-queue-match-history-timeline](2026-11-19-queue-match-history-timeline.md) | Queue app: Match History stacks the courts; each court's matches run newest-first from the top, time on top | match court card (reuse), a time column (new, small) | IN MOCK APP — #1052 |
| [2026-11-19-queue-mode-scoring-cards](2026-11-19-queue-mode-scoring-cards.md) | Queue app: Mode and Scoring cards get illustrations; Scoring picks the points first, then Deuce | illustrated choice card (art on top, title, text, check badge), Deuce switch row, scoring summary line | IN MOCK APP — #944 |
| [2026-11-19-queue-more-menu-no-settings](2026-11-19-queue-more-menu-no-settings.md) | Queue app: the live console's ⋯ menu drops Session settings | console header More menu | IN MOCK APP — #1058 |
| [2026-11-19-queue-move-playing-match](2026-11-19-queue-move-playing-match.md) | Queue app: a playing match can move to a free court | court menu item, a button in the match sheet, the Move match sheet (reuse) | IN MOCK APP — #1042 |
| [2026-11-19-queue-no-attention-border](2026-11-19-queue-no-attention-border.md) | Queue app: waiting matches that need attention lose the yellow border | queue match card (attention state) | IN MOCK APP — #1062 |
| [2026-11-19-queue-pause-match](2026-11-19-queue-pause-match.md) | Queue app: Pause match takes a playing match back to Getting ready | court card, match sheet footer (reuse buttons; pause icon new) | IN MOCK APP — #1042 |
| [2026-11-19-queue-player-card-compact-games](2026-11-19-queue-player-card-compact-games.md) | Queue app: the live player card's game counts become one compact strip, Current / Total | player card | IN MOCK APP — #1048 |
| [2026-11-19-queue-player-card-games-buttons](2026-11-19-queue-player-card-games-buttons.md) | Queue app: the Players card's Current opens Set games played | live player card (two small buttons in the games strip) | IN MOCK APP — #1042 |
| [2026-11-19-queue-player-card-nickname-ring](2026-11-19-queue-player-card-nickname-ring.md) | Queue app: the live Players card shows the level as a ring and one name (club nickname, nickname, full name) | live player card (reuse the level ring used on public tiles and Add bagging pair) | IN MOCK APP — #1048 |
| [2026-11-19-queue-players-not-here-waitlist](2026-11-19-queue-players-not-here-waitlist.md) | Queue app: the live Players tab filter adds Not here and Waitlist | segmented control, player cards, waitlist panel | IN MOCK APP — #1051 |
| [2026-11-19-queue-players-under-main-queue](2026-11-19-queue-players-under-main-queue.md) | Queue app: the Players picker sits under the Main Queue | Players pane (reuse as is) | IN MOCK APP — #1060 |
| [2026-11-19-queue-prep-settings-tab](2026-11-19-queue-prep-settings-tab.md) | Queue app: preparation gets a Settings tab; the Edit preparation button is gone | preparation tab row and phone tab menu, settings cards (same style as the live console's Settings) | IN MOCK APP — #1071 |
| [2026-11-19-queue-public-details-cards](2026-11-19-queue-public-details-cards.md) | Queue app: public session Details as cards | public details cards and fact tiles | IN MOCK APP — #1071 |
| [2026-11-19-queue-public-queue-compact](2026-11-19-queue-public-queue-compact.md) | Queue app: compact public Queue tiles with stacked players and a View match dialog | public queue tile, queue match dialog (new) | IN MOCK APP — #1071 |
| [2026-11-19-queue-public-skill-rings](2026-11-19-queue-public-skill-rings.md) | Queue app: level rings on the public page's Courts now and Queue | court face (`pf`), queue face (`qf`) | IN MOCK APP — #1071 |
| [2026-11-19-queue-ready-card-highlight](2026-11-19-queue-ready-card-highlight.md) | Queue app: a queued match that can go on a court now stands out | queue match card (ready state), pill label (new, small) | IN MOCK APP — #1062 |
| [2026-11-19-queue-remove-regenerate](2026-11-19-queue-remove-regenerate.md) | Queue app: the Main Queue drops the Regenerate button | Main Queue header actions, attention notice | IN MOCK APP — #1069 |
| [2026-11-19-queue-replace-swap-from-match](2026-11-19-queue-replace-swap-from-match.md) | Queue app: Replace player has a second row, Swap from match | player picker dialog (reuse tiles); a new section | IN MOCK APP — #1042 |
| [2026-11-19-queue-request-format-ticks](2026-11-19-queue-request-format-ticks.md) | Queue app: “Players can request” formats become tick boxes | multi-select tick tile (checkbox square + label) | IN MOCK APP — #1071 |
| [2026-11-19-queue-roster-name-order](2026-11-19-queue-roster-name-order.md) | Queue app: club-facing player lists show the club nickname first, then nickname, then full name | player name block in roster rows, roster cards and player lists | IN MOCK APP — #1048 |
| [2026-11-19-queue-session-link-split](2026-11-19-queue-session-link-split.md) | Queue app: Session link and the join switches are separate boxes | card (reuse), switch (reuse) | IN MOCK APP — #1071 |
| [2026-11-19-queue-set-games-compare](2026-11-19-queue-set-games-compare.md) | Queue app: Set games played shows Now and To side by side | comparison box (new): two panels with an arrow between, the right one holding the stepper | IN MOCK APP — #1047 |
| [2026-11-19-queue-settings-court-cards](2026-11-19-queue-settings-court-cards.md) | Queue app: Settings › Courts shows court cards with editable times | small court card (reuse the court drawing and status chips), time inputs, checkbox | IN MOCK APP — #1071 |
| [2026-11-19-queue-settings-court-widths](2026-11-19-queue-settings-court-widths.md) | Queue app: Settings court cards fill the width, 350 px minimum on wide boxes, two a row on small ones | settings court cards | IN MOCK APP — #1071 (superseded by 2026-11-19-queue-settings-courts-slider.md (phones only)) |
| [2026-11-19-queue-settings-courts-add-extend](2026-11-19-queue-settings-courts-add-extend.md) | Queue app: the Settings Courts box gets Add court and Extend buttons instead of Courts and time | settings court cards, Add court tile | IN MOCK APP — #1071 |
| [2026-11-19-queue-settings-courts-slider](2026-11-19-queue-settings-courts-slider.md) | Queue app: Settings courts are a one-court slider on phones (Embla Carousel) | settings court cards; a court slider (Embla Carousel) | IN MOCK APP — #1071 |
| [2026-11-19-queue-settings-layout](2026-11-19-queue-settings-layout.md) | Queue app: the live Settings tab is rearranged into an even grid | settings cards (also used by the preparation Settings tab) | IN MOCK APP — #1071 |
| [2026-11-19-queue-settings-until-editable](2026-11-19-queue-settings-until-editable.md) | Queue app: Settings court Until is always editable and drives Follows session end; time fields fill the card | settings court cards, time field | IN MOCK APP — #1071 |
| [2026-11-19-queue-share-dialog](2026-11-19-queue-share-dialog.md) | Queue app: one Share button on the session header opens a share dialog | header Share button, Share this session dialog (choice tiles) | IN MOCK APP — #1071 |
| [2026-11-19-queue-standings-no-gaps](2026-11-19-queue-standings-no-gaps.md) | Queue app: standings positions run on without gaps (1, 1, 2) | live-leaderboard, session-standings, leaderboard-share-card | IN MOCK APP — #1057 |
| [2026-11-19-queue-swap-partners-playing](2026-11-19-queue-swap-partners-playing.md) | Queue app: drag to swap partners also while a match is playing; tap a card to bring in someone from outside | dialog player card (reuse), drag swap (reuse) | IN MOCK APP — #1042 |
| [2026-11-19-queue-time-picker-standard](2026-11-19-queue-time-picker-standard.md) | Queue app: every time input opens the time picker dialog (Settings court times included) | date-and-time picker (time field + time dialog) | IN MOCK APP — #1071 |
| [2026-11-19-queue-upcoming-compact-cards](2026-11-19-queue-upcoming-compact-cards.md) | Queue app: the Courts tab's upcoming queued matches use compact cards | queue match card, compact variant (new): overlapping avatar stack with level rings | IN MOCK APP — #1061 |
| [2026-11-20-player-not-ranked-games](2026-11-20-player-not-ranked-games.md) | Player app: games from a not-ranked session show in history but don't count toward the leaderboards or win rate | game-row (note), session-row, chip, notice, tabs | IN MOCK APP — #1081 |
| [2026-11-20-queue-record-games-not-ranked](2026-11-20-queue-record-games-not-ranked.md) | Queue app: Record games off records the games as usual; only their wins stay out of the leaderboards and win rate | session-setup-form, session-setup-card, chip, notice, confirm-result-sheet, public-session-details | IN MOCK APP — #1071 |
| [2026-11-20-queue-session-invite-photo-link](2026-11-20-queue-session-invite-photo-link.md) | Queue public page: the Session invite shows the inviter's own picture and an Invite link copy field | share-card (SessionInviteCard), copy-field | IN MOCK APP — PR #992 |
| [2026-11-22-player-club-membership-leave](2026-11-22-player-club-membership-leave.md) | Player: Leave club says what happens to pending slot transfers | confirm-sheet (copy only, in the club page container) | IN MOCK APP — #1018 |
| [2026-11-22-player-host-badge](2026-11-22-player-host-badge.md) | Player profile Clubs card shows a Host badge for clubs where the player is a trusted host | player-clubs-card | IN MOCK APP — #1007 |
| [2026-11-22-queue-change-hosts](2026-11-22-queue-change-hosts.md) | Change a session's hosts before and during the session: a compact Hosts card | session-hosts-card, host-picker-sheet | IN MOCK APP — #1005 |
| [2026-11-22-queue-manual-refunds](2026-11-22-queue-manual-refunds.md) | Queue: Reject and refund on a slot transfer, FIFO waitlist promotion, and Refund everyone who paid after a cancellation | refund-confirm-sheet (new), refund-list (new), slot-transfer-row (extended with `onRejectAndRefund`), payments-checklist (extended with `totals.refunded`), cancel-session-sheet (copy), session-record-header (copy) | IN MOCK APP — #1014 |
| [2026-11-22-queue-past-session-hosts](2026-11-22-queue-past-session-hosts.md) | Finished sessions keep their hosts: Hosts on the session record | public-hosts, public-page-summary | IN MOCK APP — #1008 |
| [2026-11-22-queue-payment-status-share](2026-11-22-queue-payment-status-share.md) | Queue: Share payment status, numbered Paid, Partial and Unpaid text, in Payments and on the public page | payment-status-share-sheet (new), payments-checklist (extended with `onShareStatus`), sheet, segmented-control | IN MOCK APP — #1010 |
| [2026-11-22-queue-public-hosts](2026-11-22-queue-public-hosts.md) | Public session page: a compact Hosts section above Players and Waitlisted | public-hosts, public-participants | IN MOCK APP — #1006 |
| [2026-11-22-queue-session-hosts](2026-11-22-queue-session-hosts.md) | Session setup gets an optional Hosts field: pick several hosts, each registered as a player | setup-hosts-section, host-picker-sheet, session-setup-form, setup-notes-review-section | IN MOCK APP — #1004 |
| [2026-11-22-queue-slot-transfer](2026-11-22-queue-slot-transfer.md) | Queue: Transfer my slot, the player's request and the Queue Master's Approve or Reject before Start | slot-transfer-row (new), forms/slot-transfer-form (new), join-requests-panel (extended with `transfers`), my-night-card (extended with `onTransfer`, `transferPendingTo`, `onWithdrawTransfer`) | IN MOCK APP — #1011 |
| [2026-11-22-queue-transfer-accounting](2026-11-22-queue-transfer-accounting.md) | Queue: slot transfer accounting, the automatic waiver shown before Approve and the slot history | slot-transfer-history (new), slot-transfer-row (extended with `payment`), payments-checklist/payment-card (extended with `transfer`, `onOpenHistory`), payments-checklist (extended with `totals.waived`, `onOpenSlotHistory`) | IN MOCK APP — #1013 |
| [2026-11-22-queue-transfer-links](2026-11-22-queue-transfer-links.md) | Queue: transfer links for a recipient with no ROTRA account, first claimant and invalidation | transfer-link-sheet (new), transfer-link-card (new), forms/slot-transfer-form (extended with `onCreateLink`, `isCreatingLink`), my-night-card (extended with `transferLinkOpen`), slot-transfer-row (extended with `viaLink`) | IN MOCK APP — #1012 |
| [2026-11-22-queue-trusted-hosts](2026-11-22-queue-trusted-hosts.md) | Club settings gets a Trusted hosts section: add and remove trusted hosts from saved players | trusted-hosts-panel, club-settings-menu | IN MOCK APP — #1003 |
| [2026-11-23-admin-player-verified-status](2026-11-23-admin-player-verified-status.md) | Admin sees who is verified in the Players list and every player header | player-verification-card (reuse its status chip), admin player list row, admin player quick view, segmented control | IN MOCK APP — #1037 |
| [2026-11-23-player-public-verified-chip](2026-11-23-player-public-verified-chip.md) | The public profile shows whether a registered player is verified | profile hero (player-profile-card), status chip | IN MOCK APP — #1038 |
| [2026-11-23-queue-games-badge-session-matches](2026-11-23-queue-games-badge-session-matches.md) | Queue app: the games badge on a face opens that player's matches this session | court-card, match-card, session-games-dialog (new) | IN MOCK APP — #1061 |
| [2026-11-23-queue-generate-two-columns](2026-11-23-queue-generate-two-columns.md) | Queue app: Generate Queue in two columns on wide screens | auto-queue-workspace | IN MOCK APP — #1061 |
| [2026-11-23-queue-link-only-player-wording](2026-11-23-queue-link-only-player-wording.md) | Saved player profile and invite say "a social link" for a player saved without an email | player-profile-sheet, invite-sheet, add-player-sheet | IN MOCK APP — #1019 |
| [2026-11-23-queue-new-player-phone-picture](2026-11-23-queue-new-player-phone-picture.md) | Add player › New player takes a phone and, from Saved players, a profile picture | new-player-form, club-picture-field (moved out of edit-player-details-form) | IN MOCK APP — PR #1027 |
| [2026-11-23-queue-plan-ahead-court-finish](2026-11-23-queue-plan-ahead-court-finish.md) | Queue app: Plan Ahead and the Playing court card estimate when each court finishes, from the scoring mode | court-card, auto-queue-workspace, match-card | IN MOCK APP — #1061 |
| [2026-11-23-queue-public-skill-mix-capacity](2026-11-23-queue-public-skill-mix-capacity.md) | Public page: the Skill mix bar spans the slot budget | skill-distribution-bar, join-request-card | IN MOCK APP — PR #1024 |
| [2026-11-23-queue-saved-player-level](2026-11-23-queue-saved-player-level.md) | Saved players: the club gives a guest or unclaimed player a level outside a session, and edits it | player-profile-sheet, edit-player-details-form, new-player-form, saved-player-card | IN MOCK APP — PR #1028 |
| [2026-11-23-queue-session-new-player-picture](2026-11-23-queue-session-new-player-picture.md) | Add player › New player has the same fields in a session as in Saved players | new-player-form, add-player-sheet, club-picture-field | IN MOCK APP — PR #1031 |
| [2026-11-23-queue-social-link-entry-key](2026-11-23-queue-social-link-entry-key.md) | Add player: a social link saves an unclaimed player without an email (#1019) | add-player-sheet, add-player-form, edit-player-details-form | IN MOCK APP — #1019 |
| [2026-11-23-queue-unclaimed-name-search](2026-11-23-queue-unclaimed-name-search.md) | Player Information finds unclaimed players by name and shows their name and picture | add-player-sheet, player-confirm-card | IN MOCK APP — PR #1030 (superseded by 2026-12-09-queue-player-information-name-search.md (name search for registered players too, from the first letter)) |
| [2026-11-23-queue-waitlist-strict-order](2026-11-23-queue-waitlist-strict-order.md) | The waitlist is strictly first come, first served | waitlist-panel, session-setup-form (setup-courts-section) | IN MOCK APP — #1036 |
| [2026-11-25-admin-bulk-set-gender](2026-11-25-admin-bulk-set-gender.md) | Admin app: Set gender for the selected players, plus a Gender filter | admin-player-bulk-bar, admin-player-filters, admin-player-gender-form (new) | IN MOCK APP — PR #1101 |
| [2026-11-25-player-leaderboard-podium](2026-11-25-player-leaderboard-podium.md) | Player app: four leaderboard periods, shared places, an always-on podium with stacked places, full names, and a club leaderboard | top-three-podium, leaderboard-row, leaderboard-list, leaderboard-period-switch, leaderboard-search, leaderboard-rules-card, my-position-card, profile-leaderboard-chips, profile-ranking-card, club-member-profile-sheet, sheet, club-page-hero (page layout only) | IN MOCK APP — #1106 (PR #1107) |
| [2026-11-25-player-match-page](2026-11-25-player-match-page.md) | A public match page for every game, opened from any game court and from Share game | game-row (game court), share sheet, page head / back button, profile card (reused) | IN MOCK APP — PR #1103 (superseded by 2026-11-26-player-match-court-vs-card.md (the Before this game card only)) |
| [2026-11-25-queue-add-player-saved-filters](2026-11-25-queue-add-player-saved-filters.md) | Add player › Saved players: account and skill filters, level on each row, debounced search | add-player-sheet (saved players tab), segmented-control, select, skeleton | IN REAL MODE — #1135 |
| [2026-11-25-queue-almost-done-switch](2026-11-25-queue-almost-done-switch.md) | Queue app: an Almost done switch on the Playing court card | court-card, switch, match-card | IN REAL MODE — #1124 |
| [2026-11-25-queue-back-to-preparation](2026-11-25-queue-back-to-preparation.md) | Back to preparation: undo Start before any game begins | the console's More menu, ConfirmSheet | IN REAL MODE — #1136 |
| [2026-11-25-queue-drag-court-swap](2026-11-25-queue-drag-court-swap.md) | Courts: drag a busy court onto another busy court to trade courts | court card (drag source and drop target) | IN REAL MODE — #1124 |
| [2026-11-25-queue-early-day-start](2026-11-25-queue-early-day-start.md) | Start session on an earlier day than planned moves the planned start to now | start-session-sheet | IN REAL MODE — #1136 |
| [2026-11-25-queue-handicap-tonight](2026-11-25-queue-handicap-tonight.md) | Queue app: Handicap · tonight in the live Edit player sheet | edit-live-player-sheet, player-pool-card, chip | IN REAL MODE — #1134 |
| [2026-11-25-queue-leaderboard-podium](2026-11-25-queue-leaderboard-podium.md) | Queue leaderboards get the ROTRA Player podium, and a Leaderboards page joins the left nav | top-three-podium, live-leaderboard, session-standings, standings-faces, leaderboard-list, leaderboard-row, leaderboard-move, leaderboard-period-switch, leaderboard-rules-card | IN MOCK APP — #1106 (PR #1107) |
| [2026-11-25-queue-match-making-factors](2026-11-25-queue-match-making-factors.md) | Queue app: Generate matches picks drafts by Whose turn, Fresh faces and Even game | auto-queue-workspace, match-card | IN REAL MODE — #1123 |
| [2026-11-25-queue-picker-level-games-rest](2026-11-25-queue-picker-level-games-rest.md) | Replace and Substitute pickers: level ring, games badge, rest colours | the picker's player tile (Who's coming out, Swap from match, Suggestion, All players) | IN REAL MODE — #1134 |
| [2026-11-25-queue-players-sort-presence-bulk](2026-11-25-queue-players-sort-presence-bulk.md) | Players tab: sort buttons, All present / All away, and presence from the selection bar | segmented-control, select, selection-bar, the Players view container | IN REAL MODE — #1134 |
| [2026-11-25-queue-result-score-boxes](2026-11-25-queue-result-score-boxes.md) | Match result: two score boxes from the start, no deuce switch | match-result-sheet (score entry) | IN REAL MODE — #1135 |
| [2026-11-25-queue-settings-courts-arrange](2026-11-25-queue-settings-courts-arrange.md) | Queue app: the Settings tab's courts reorder by drag, rename from the label, and show how long they've been playing or free | settings-courts-box, settings-court-card, add-court-tile, court-label-form, chip | IN MOCK APP — #1105 |
| [2026-11-25-queue-standings-image-shared-rows](2026-11-25-queue-standings-image-shared-rows.md) | Standings images: one row per position, and previews that are the images | result-slide-frame, export-images-sheet (export-frame-preview) | IN REAL MODE — #1135 |
| [2026-11-25-queue-status-pills](2026-11-25-queue-status-pills.md) | Players cards and Main Queue: one status pill per player | player-pool-card, match-card (queue tile faces), a new status pill | IN REAL MODE — #1132 |
| [2026-11-25-queue-upcoming-side-by-side](2026-11-25-queue-upcoming-side-by-side.md) | Courts tab: pairs side by side on upcoming cards, faces on Next eligible | match-card (compact), court card (free state) | IN REAL MODE — #1121 |
| [2026-11-26-player-dock-settings-session](2026-11-26-player-dock-settings-session.md) | Player app: Settings page and a session slot in the main navigation | top bar, mobile dock, settings list (new) | IN REAL MODE — #1149 (superseded by 2026-11-28-player-remove-session-slot.md (the session slot)) |
| [2026-11-26-player-match-court-vs-card](2026-11-26-player-match-court-vs-card.md) | Player app: Game page is the court beside a VS card; stats only for a tapped player | match court (unchanged), VS card (new), player stats card (new) | IN REAL MODE — #1150 |
| [2026-11-26-player-session-button-options](2026-11-26-player-session-button-options.md) | Player app: four style options for the dock's session button | mobile dock | IN REAL MODE — #1149 (superseded by 2026-11-27-player-desktop-session-pill.md (desktop top-bar style only); 2026-11-28-player-remove-session-slot.md (the session slot)) |
| [2026-11-26-player-weekly-summary-box](2026-11-26-player-weekly-summary-box.md) | Player app: Weekly Performance summary in one box | weekly performance summary | IN REAL MODE — #1146 |
| [2026-11-26-queue-console-no-courts-and-time](2026-11-26-queue-console-no-courts-and-time.md) | Queue app: live session header trimmed; Payments becomes a console tab | live session header actions | IN REAL MODE — #1136 |
| [2026-11-26-queue-court-match-line](2026-11-26-queue-court-match-line.md) | Queue app: court card match line as #N header and pills | court card | IN REAL MODE — #1124 |
| [2026-11-26-queue-edit-player-name](2026-11-26-queue-edit-player-name.md) | Queue app: Edit player has Full name and Club nickname for every player | EditLivePlayerSheet | IN REAL MODE — #1132 |
| [2026-11-26-queue-free-court-flow](2026-11-26-queue-free-court-flow.md) | Queue app: free court flow (pick or generate), Suggested match rework, stacked dialogs go back | free court card, Court N is free (new), Put a match on Court N, Suggested match, Replace player (new), How courts get matches (new) | IN REAL MODE — #1125 |
| [2026-11-26-queue-inventory-deduct-at-session-done](2026-11-26-queue-inventory-deduct-at-session-done.md) | Session done takes the planned tubes off inventory stock | inventory-screen | IN MOCK APP — PR #1116 |
| [2026-11-26-queue-name-hierarchy](2026-11-26-queue-name-hierarchy.md) | Queue app: player names read club nickname › nickname › full name everywhere | player name label (all face and tile variants) | IN REAL MODE — #1133 |
| [2026-11-26-queue-player-status-icons](2026-11-26-queue-player-status-icons.md) | Queue app: player status pill uses icons; Players card footer holds edit and Present | StatusPill, LivePlayerCard | IN REAL MODE — #1132 |
| [2026-11-27-player-desktop-session-pill](2026-11-27-player-desktop-session-pill.md) | Player desktop session link returns to the green pill | player-nav | IN REAL MODE — #1156 (superseded by 2026-11-28-player-remove-session-slot.md (the session slot)) |
| [2026-11-27-player-win-chance](2026-11-27-player-win-chance.md) | Player app: Win chance on finished games, with a breakdown dialog | win-chance-chip, game-court (the game row court), match-page team cards, a new win chance dialog | IN MOCK APP — PR #1175 |
| [2026-11-27-queue-edit-player-limits](2026-11-27-queue-edit-player-limits.md) | Queue Edit player: only four fields; pencil on Roster and levels | edit-live-player-sheet, edit-pencil-button (new), player-pool-card, roster-card, roster-row, roster-panel | IN MOCK APP — PR #1170 |
| [2026-11-27-queue-free-players-in-payments](2026-11-27-queue-free-players-in-payments.md) | Queue Payments: a player can play free | payments-panel, payment-card, payment-amount-sheet | IN MOCK APP — PR #1171 |
| [2026-11-27-queue-free-tab-always](2026-11-27-queue-free-tab-always.md) | Queue Payments: the Free tab always shows | payments-checklist | IN MOCK APP — PR #1169 |
| [2026-11-27-queue-win-chance](2026-11-27-queue-win-chance.md) | Queue match cards: Win chance per pair, Upset mark, Even game by win chance | win-chance-chip (new), match-card, court-card, match-court, live-match-history, record-court-columns, auto-queue-workspace | IN MOCK APP — PR #1175 |
| [2026-11-28-player-game-nickname-full-name](2026-11-28-player-game-nickname-full-name.md) | Player Game page: nickname first, full name under it | match-vs-card, match-player-stats | NEW |
| [2026-11-28-player-profile-socials-clubs](2026-11-28-player-profile-socials-clubs.md) | Player profile: Socials icons on the card, Your clubs box, no About card | profile-hero-card, clubs-panel | NEW |
| [2026-11-28-player-remove-session-slot](2026-11-28-player-remove-session-slot.md) | Player navigation: the Play / Next up session slot is removed | player-nav | NEW |
| [2026-11-28-player-session-page-in-players](2026-11-28-player-session-page-in-players.md) | The public session page opens inside the Players mockup | session-page (`@rotra/session-page`) | MOCKUP ONLY — the real Player app already serves the page at `/s/[slug]` (D-2026-11-28-01, PR #1204); this brings the Players mockup up to it |
| [2026-11-28-queue-add-player-saved-paging](2026-11-28-queue-add-player-saved-paging.md) | Queue Add player › Saved players: every word matches, 3 rows then Show more | add-player-sheet | MOCKUP ONLY — the real app already behaves this way (PR #1165); this log brings the mockup up to it |
| [2026-11-30-admin-merge-records](2026-11-30-admin-merge-records.md) | Admin merges guests and unclaimed players into a registered player | admin-player-actions, admin-player-identity-card, confirm-sheet | NEW |
| [2026-11-30-share-image-tilt](2026-11-30-share-image-tilt.md) | Share dialogs: the share images tilt toward the pointer | share-image-picker | IN MOCK APP — #1213 |
| [2026-12-03-queue-reserved-slots](2026-12-03-queue-reserved-slots.md) | Queue reserved session slots: a Reserved slots count in setup, Reserved tiles on the public page, release before or at Start | count-stepper, session-setup-form (setup-courts-section), session-setup-card, slot-meter, skill-distribution-bar, roster-panel, waitlist-panel, add-player-sheet, confirm-sheet, join-request-card, public-participant-tile, public-participants, facebook-post-sheet | IN PROGRESS — #1216 |
| [2026-12-03-queue-tutorials](2026-12-03-queue-tutorials.md) | Queue Tutorials section: a Tutorials nav entry, an index of five groups, one tutorial page with steps and pictures, and an FAQ | tutorial-group-card, tutorial-header, tutorial-step, step-image-frame, faq-item, next-tutorial-link (proposed for #1227) | IN MOCK APP — #1229 |
| [2026-12-04-queue-tutorial-steps-layout](2026-12-04-queue-tutorial-steps-layout.md) | Queue Tutorials: steps as a numbered guide, pictures cropped to the tapped control, lazy loading, skeletons and a picture viewer | tutorial-step (changed), step-image-frame (changed), photo-viewer (extended), icon (expand), skeleton (reused) | IN MOCK APP — PR #1240 |
| [2026-12-09-queue-player-information-name-search](2026-12-09-queue-player-information-name-search.md) | Player Information search finds registered and unclaimed players by name or nickname as you type | add-player-sheet | IN MOCK APP — PR #1238 |
| [2026-12-14-queue-live-level-change](2026-12-14-queue-live-level-change.md) | The Queue Master changes a player's level during play from Edit player | edit-live-player-sheet, roster-row, roster-panel, start-session-sheet, add-player-sheet | IN MOCK APP — PR #1245 |
| [2026-12-14-queue-ranked-minimum](2026-12-14-queue-ranked-minimum.md) | Queue app: a ranked session needs 2 courts and 16 players present at Finish, or it finishes not ranked | session-setup-form, the live console header, the finalizing flow (finish toast) | NEW |
| [2026-12-14-queue-suggest-generate-again-clear](2026-12-14-queue-suggest-generate-again-clear.md) | Queue app: Suggested match gets Generate again (was Reshuffle) and Clear, so players can be picked by hand | Suggested match, lineup editor empty slot, lineup player picker | NEW |
| [2026-12-15-player-one-session-join](2026-12-15-player-one-session-join.md) | Player app: a join is declined while another session holds the player | join-request-card, notice | IN MOCK APP — #1223 |
| [2026-12-15-player-share-podium](2026-12-15-player-share-podium.md) | Share podium: share 1st, 2nd or 3rd place of a session's published leaderboard | podium-share-card, top-three-podium, share-image-picker | IN MOCK APP — #1219 |
| [2026-12-15-player-signed-out-names](2026-12-15-player-signed-out-names.md) | Signed-out visitors get one name and link rule on every Player page | game-row, match-page, player-stats-card, club-member-grid, club-member-list, profile-visibility-control | IN MOCK APP — #937 |
| [2026-12-15-queue-one-session-warning](2026-12-15-queue-one-session-warning.md) | Queue app: warn when a player is already in another club's session | overfill-confirm, add-player-sheet, join-requests-panel, confirm-sheet | IN MOCK APP — #1222 |
| [2026-12-15-queue-player-discounts](2026-12-15-queue-player-discounts.md) | Queue app: a discount for one player on Payments | payments-checklist, payment-card, payment-amount-form, player-discount-form | IN MOCK APP — #1215 |
| [2026-12-15-queue-prepared-matches](2026-12-15-queue-prepared-matches.md) | Queue app: prepare matches into the Main Queue before Start session | queue-grid, match-card, match-lineup-form, player-picker-sheet, swap-picker-sheet, replace-player-sheet, bagging-pair-sheet, auto-queue-workspace, start-session-sheet | IN MOCK APP — #1218 |
| [2026-12-15-queue-saved-player-cards-filter](2026-12-15-queue-saved-player-cards-filter.md) | Queue app: the six Saved players statistics cards are buttons that filter the list | saved-player-stats-carousel, saved-players-filter-bar | IN MOCK APP — #1221 |
| [2026-12-26-player-win-chance-hidden](2026-12-26-player-win-chance-hidden.md) | Player app: an Always private player reads "Hidden" in the Win chance dialog | win-chance-dialog | NEW (superseded by 2026-12-26-player-win-chance-percentage-only) |
| [2026-12-26-player-win-chance-percentage-only](2026-12-26-player-win-chance-percentage-only.md) | Player app: a game with an Always private player shows the Win chance percentage only | win-chance-dialog | NEW (superseded by 2026-12-27-player-win-chance-hidden-percentage) |
| [2026-12-27-player-win-chance-hidden-percentage](2026-12-27-player-win-chance-hidden-percentage.md) | Player app: Win chance reads "Hidden" in a game with an Always private player | win-chance-dialog, game-row, match-page, vs-card | NEW |
| [2026-12-27-queue-share-leaderboard-unclaimed-names](2026-12-27-queue-share-leaderboard-unclaimed-names.md) | Share leaderboard: unclaimed players show in full | leaderboard-share-card | MOCKUP ONLY — the real app already behaves this way in real mode |
| [2026-12-28-queue-tutorial-player-lookup-text](2026-12-28-queue-tutorial-player-lookup-text.md) | Tutorials: Player lookup also finds players by name | tutorial-step | MOCKUP ONLY — the Queue app reads the same generated tutorial text, corrected in the same commit, and Player lookup already works this way in real mode |
| [2026-12-28-queue-tutorial-win-chance-text](2026-12-28-queue-tutorial-win-chance-text.md) | Tutorials and FAQ: who sees Win chance, and what a club sees of another club's unclaimed player | faq-item, tutorial-step | MOCKUP ONLY — the Queue app reads the same generated tutorial text, corrected in the same commit |
| [2026-12-29-queue-always-private-level-hidden](2026-12-29-queue-always-private-level-hidden.md) | Public session page: an Always private player's level is hidden from everyone but them | public-participant-tile, public-hosts, match-court, public-session-queue, skill-distribution-bar | NEW |
<!-- status-index:end -->
