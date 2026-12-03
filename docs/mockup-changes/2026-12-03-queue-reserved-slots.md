# Queue reserved session slots: a Reserved slots count in setup, Reserved tiles on the public page, release before or at Start

Status: IN PROGRESS — #1216
Date: 2026-12-03
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › Q-SETUP step 1 (Reserved slots stepper), Q-PREPARE Overview Setup card, Roster and levels summary, Waitlist tab, Add player sheet, Start session, public session page (join card, Participants, Facebook post); apps/mockup/player-app/rotra-player.html › P-SESSION join card and Participants
Route: /queue/sessions/x-next-partial/preparation?tab=roster (6 open, 4 reserved) · /queue/sessions/x-next-reserved/preparation?tab=waitlist (0 open, 4 reserved) · /queue/sessions/x-next-reserved/edit (step 1) · /queue/s/x-next-reserved?tab=participants · /player/s/s-sat-doubles (Participants tab)
Screen ID: Q-SETUP, Q-PREPARE, Q-ROSTER, Q-ADD-PLAYER, Q-PUBLIC-JOIN, Q-PUBLIC-PARTICIPANTS, P-SESSION
Artifact: none
Components: count-stepper, session-setup-form (setup-courts-section), session-setup-card, slot-meter, skill-distribution-bar, roster-panel, waitlist-panel, add-player-sheet, confirm-sheet, join-request-card, public-participant-tile, public-participants, facebook-post-sheet
Supersedes: none
Superseded by: none

## What changed
- **Q-SETUP step 1 › Courts:** before, two stepper cards (Courts booked, Players per court). Now a third card **Reserved slots** (− / count / +, min 0, max = slots − confirmed roster; a new session: the whole budget) and a helper line under the three cards. Edit preparation shows the same card. A budget that shrinks below the reserved count clamps it (reserved shrinks first, then the existing last-added-to-waitlist rule).
- **Slots per band:** the three band counts now add up to the budget **minus** the reserved slots (the error and the “N of M slots” hint say so; the auto split uses the same number). A reserved slot ignores the bands.
- **Q-PREPARE › Overview › Setup card:** the Slots stat reads “Slots · 8 a court · 4 reserved” when any are reserved.
- **Roster and levels summary:** “14/24 slots · 4 reserved · 6 left before the waitlist …” (the “· N reserved” part only when > 0; with every ordinary slot taken it reads “0 left before the waitlist”, not “Full”). The grey remainder of the bar is open + reserved, tooltip “6 open slots · 4 reserved”. Below the box, while the session is prepared and any slot is reserved: a row **Reserved · 4 · held by you** with **Release one** and **Release all**, both opening [D-RELEASE-RESERVED](../screens/product/dialogs.md#d-release-reserved--release-reserved-slots).
- **Waitlist tab:** header “Slots: 20 of 24 used (3 courts × 8 players) · 4 reserved · 0 open. First come, first served.” **Fill N open slots** counts ordinary open slots only. When no ordinary slot is open and reserved slots are left (prepared), the row button reads **Give a reserved slot** (primary) and takes one reserved slot with no D-OVERFILL question; with both at 0 it stays **Give slot anyway**.
- **Add player sheet (prepared, every ordinary slot taken, reserved slots left):** warning “All 20 ordinary slots are taken · 4 reserved. Use a reserved slot, or add to the waitlist as #N.” and two buttons, **Use a reserved slot** (primary; skips the band check) and **Add to waitlist**, on the confirmation card and the New player tab. A one-tap saved player shows the confirmation card first in this state, so the waitlist choice stays. With no reserved slot the sheet is unchanged.
- **Start session:** every unassigned reserved slot is released and the front of the waitlist fills the freed slots; the Start toast adds “· N reserved slots released, M filled from the waitlist”.
- **Public page (Queue prototype and Player prototype alike):** slot status “6 slots left · 4 reserved”; with no ordinary slot open “All open slots taken · 4 reserved” and the join behaves as full (Be waitlisted). Participants: after the Open tiles, one **Reserved** tile per reserved slot (dashed ring with a lock glyph). Facebook post waitlist key: “None yet. 6 slots left · 4 reserved.”
- **Demo data:** `x-next-partial` (Beginners and Friends) has 4 reserved slots; new `x-next-reserved` (Doubles with Visitors, 12 of 16 joined, 4 reserved, 2 waiting) shows the ordinary-full-with-reserved state; the Player prototype's `s-sat-doubles` has 4 reserved slots (9 of 16 joined).

## Why
- Ticket #1216 “Queue · QM-managed visible reserved session slots”: “Let the Queue Master hold a portion of a session's capacity for specific expected attendees and release it when ready. … Players can see that slots are reserved, not simply full.”
- Owner decisions, December 3, 2026 ([D-2026-12-03-01](../mvp/decisions/2026-12-03.md#d-2026-12-03-01)): mockup first, then mock and real mode in the same PR; a count only (no named holds, no invitation or claim flow); the band counts add up to budget minus reserved; manual release (one or all) and automatic release at Start, freed slots filled from the front of the waitlist like a budget increase ([D-2026-11-23-06](../mvp/decisions/2026-11-23.md#d-2026-11-23-06)).

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: setup with 0 reserved (card at 0, − disabled); reserved at the maximum (+ disabled); prepared with ordinary open slots and reserved slots (summary, waitlist header, public “N slots left · R reserved”); prepared with 0 ordinary open and reserved left (summary “0 left before the waitlist”, **Give a reserved slot**, Add player two-button sheet, public “All open slots taken · R reserved”); D-RELEASE-RESERVED with and without waiters; after Release (toast with or without “· M filled from the waitlist”); live session (no Reserved row, reserved 0 after Start); finished session (no Open or Reserved tiles).
- Copy: “Reserved slots”; “Fewer reserved slots” / “More reserved slots” (aria); “Reserved slots are held back for players you expect. They count toward your N slots; the public page shows them as reserved until you assign or release them.”; “Slots · 8 a court · 4 reserved”; “14/24 slots · 4 reserved · 6 left before the waitlist”; “20/24 slots · 4 reserved · 0 left before the waitlist”; “6 open slots · 4 reserved” (bar tooltip); “Reserved · 4 · held by you”; “Release one”; “Release all”; “Release 1 reserved slot?” / “Release N reserved slots?”; “They become open slots. The first N on the waitlist get them.” / “They become open slots. The first on the waitlist gets one.” / “They become open slots. Nobody is waiting.”; “Keep reserved”; “Release”; “N reserved slot(s) released · M filled from the waitlist”; “Slots: 20 of 24 used (3 courts × 8 players) · 4 reserved · 0 open. First come, first served.”; “Give a reserved slot”; “NAME got a reserved slot · 3 reserved left”; “All 20 ordinary slots are taken · 4 reserved. Use a reserved slot, or add to the waitlist as #N.”; “Use a reserved slot”; “Add to waitlist”; “NAME added · LEVEL · reserved slot · 3 reserved left”; “Session started · levels locked · N reserved slots released, M filled from the waitlist”; “6 slots left · 4 reserved”; “All open slots taken · 4 reserved”; “Reserved” (tile); “None yet. 6 slots left · 4 reserved.”; slots-per-band: “The slots add up to N; this session has 20 (3 courts × 8 − 4 reserved).” and “N of 20 slots · matches the session · plus 4 reserved”.
- Tokens: none (the Reserved tile reuses `--border-strong` and `--fg3`).
- Known differences: none

## Reuse plan
- Reuses as is: count-stepper — the third card in setup-courts-section; confirm-sheet — D-RELEASE-RESERVED; public-participant-tile — the Reserved tile is the Open tile with a lock glyph and label.
- Extends: session-setup-form (setup-courts-section) — `reservedSlots` field and helper line; slot-meter / skill-distribution-bar / roster-panel — the “· N reserved” count, the bar tooltip and the Reserved row with Release one / Release all; waitlist-panel — the header's reserved count and the **Give a reserved slot** button; add-player-sheet — the reserved warning and the two buttons; join-request-card — “· N reserved” and “All open slots taken”; public-participants — Reserved tiles after the Open tiles; session-setup-card — the Slots stat; facebook-post-sheet — the waitlist key.
- New: none.
- Shares work with: none

## Docs updated
- Business logic: `docs/business_logic/product/queue/modules/players/README.md` (Slots and waitlist › Reserved slots), `docs/business_logic/product/queue/modules/sessions/README.md` (setup table, Starting), `docs/business_logic/product/open-decisions.md` (Reserved slots row)
- Database design: `docs/database_design/product/queue/modules/sessions-roster.md` (`queue_sessions.reserved_slots`, derived slot math, band CHECK), `docs/database_design/product/command-contracts.md` (release command, `useReservedSlot`)
- Screen docs: `docs/screens/product/modules/queue/session-setup.md`, `players-roster.md`, `public-session.md`, `docs/screens/product/dialogs.md` (D-RELEASE-RESERVED), `docs/screens/product/open-decisions.md`; `docs/product-terms.md` (Reserved slot); `docs/mvp/decisions/2026-12-03.md` (D-2026-12-03-01)

## Real app work
- #1216: `QueueSession.reservedSlots` in `@rotra/data` (mock store) and `queue_sessions.reserved_slots` in `packages/db` (migration), the slot math above in the shared fetchers and services, the setup form field, the roster summary row and dialog, the waitlist and Add player paths, Start's release, the public read model and the Player app's session page.
