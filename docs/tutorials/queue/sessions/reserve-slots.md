# Reserving slots

Group: sessions
Slug: reserve-slots
Audience: Queue Master
Summary: Hold part of the slot budget back for players you expect, hand those slots out yourself, and release the rest before or at Start.
Next: run-session
Status: published
Sources: docs/business_logic/product/queue/modules/players/README.md#slots-and-waitlist, docs/business_logic/product/queue/modules/sessions/README.md#creating-and-editing, docs/business_logic/product/queue/modules/sessions/README.md#starting, docs/screens/product/modules/queue/session-setup.md#q-setup--create--edit-preparation-wizard, docs/screens/product/modules/queue/session-setup.md#q-prepare--session-preparation-overview, docs/screens/product/modules/queue/players-roster.md#q-add-player--searchadd-to-roster, docs/screens/product/dialogs.md#d-release-reserved--release-reserved-slots

Reserved slots count toward the budget but are never taken by a join request, a member join, **Fill N open slots**, a confirmed request, an approved slot transfer or a host's registration: ordinary open slots = slots − roster − reserved. Only you reserve, assign and release them. The mock session **Doubles with Visitors** (`s-next-reserved`) has 12 of 16 slots taken, 4 reserved and 2 players waiting.

## 1. Set Reserved slots in setup

Screen: Q-SETUP
Route: /sessions/s-next-reserved/edit?step=0
Capture: highlight=`role=button[name="More reserved slots"]`

- **Tap:** On page 1, **Courts**, press **+** on the **Reserved slots** stepper (0 by default), then save with **Save changes** on page 3.
- **Happens:** The count can go up to the slots your confirmed roster leaves free and is clamped when the budget shrinks; the helper line reads "Reserved slots are held back for players you expect. They count toward your N slots; the public page shows them as reserved until you assign or release them."
- **Check:** With **Slots per level**, the three band counts add up to the budget minus the reserved slots. The Setup card on Preparation now reads "Slots · 8 a court · 4 reserved".

## 2. See the reserved count on Roster and levels

Screen: Q-ROSTER
Route: /sessions/s-next-reserved/preparation?tab=roster
Capture: highlight=`text=held by you`

- **Tap:** Open the **Roster and levels** tab.
- **Happens:** The summary reads "12/16 slots · 4 reserved · 0 left before the waitlist" ("left" counts ordinary open slots, so it is not Full) and a row under it reads **Reserved · 4 · held by you** with **Release one** and **Release all**.
- **Check:** The public page shows the same slots as **Reserved** tiles and "All open slots taken · 4 reserved", so a visitor sees they are held, not simply full.

## 3. Use a reserved slot from Add player

Screen: Q-ADD-PLAYER
Route: /sessions/s-next-reserved/preparation?tab=roster
Capture: setup=`role=button[name="Add player"]`; setup=`role=dialog >> role=button[name=/^Andrew/]`; highlight=`role=button[name="Use a reserved slot"]`

- **Tap:** Tap **Add player**, pick the player you held the slot for, then tap **Use a reserved slot** instead of **Add to waitlist**.
- **Happens:** The sheet warns "All 12 ordinary slots are taken · 4 reserved. Use a reserved slot, or add to the waitlist as #N."; the player joins the roster, the reserved count drops by one and the level bands are skipped (toast "NAME added · LEVEL · reserved slot · 3 reserved left").
- **Check:** A saved player with a level, normally added in one tap, shows the confirmation card first in this state so the waitlist stays a choice. With no reserved slot left the sheet offers the waitlist or **Add anyway** as usual.

## 4. Give a reserved slot from the waitlist

Screen: Q-PREPARE
Route: /sessions/s-next-reserved/preparation?tab=waitlist
Capture: highlight=`role=button[name="Give a reserved slot"] >> nth=0`

- **Tap:** On the **Waitlist** tab, tap **Give a reserved slot** on the player who should have it.
- **Happens:** They take one reserved slot with no confirmation and no overfill question; the toast reads "NAME got a reserved slot · 2 reserved left".
- **Check:** The waitlist header reads "Slots: 13 of 16 used (2 courts × 8 players) · 3 reserved · 0 open. First come, first served." and the player is gone from the list.

## 5. Release one or all

Screen: Q-ROSTER
Route: /sessions/s-next-reserved/preparation?tab=roster
Capture: highlight=`role=button[name="Release all"]`

- **Tap:** Tap **Release one** or **Release all** on the Reserved row, read **Release N reserved slots?** ("They become open slots. The first N on the waitlist get them." or "… Nobody is waiting."), then tap **Release** (or **Keep reserved**).
- **Happens:** The freed slots become ordinary open slots and fill from the front of the waitlist, first come, first served, skipping waiters without a level; the toast reads "N reserved slot(s) released · M filled from the waitlist".
- **Check:** Only unassigned reserved slots are released, so the roster never goes over the budget; the Reserved row shrinks or disappears.

## 6. Start releases the rest

Screen: Q-START
Route: /sessions/s-next-reserved/preparation
Capture: highlight=`role=button[name="Start session"]`

- **Tap:** When the night comes, tap **Start session** and confirm.
- **Happens:** Every reserved slot still unassigned becomes an open slot in the same step and the front of the waitlist fills them; the Start toast adds "· N reserved slots released, M filled from the waitlist".
- **Check:** A live session has no reserved slots: the Reserved row and the public page's Reserved tiles are gone, and late players are added by you through **Add late player**.
