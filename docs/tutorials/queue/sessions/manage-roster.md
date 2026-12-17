# Managing the roster

Group: sessions
Slug: manage-roster
Audience: Queue Master
Summary: Confirm slots and levels, act on join requests, drop-out notices and slot transfers, and run the waitlist before the session starts.
Next: reserve-slots
Status: published
Sources: docs/business_logic/product/queue/modules/players/README.md#slots-and-waitlist, docs/business_logic/product/queue/modules/players/README.md#join-requests-from-the-session-link, docs/business_logic/product/queue/modules/players/README.md#self-check-in-im-leaving-i-cant-make-it-d-2026-11-09-03, docs/business_logic/product/queue/modules/players/README.md#slot-transfers-1011, docs/business_logic/product/queue/modules/players/README.md#levels, docs/business_logic/product/queue/modules/players/README.md#roster-changes, docs/screens/product/modules/queue/session-setup.md#q-prepare--session-preparation-overview, docs/screens/product/modules/queue/players-roster.md#q-roster--confirmed-slots-and-presence

You add and confirm every slot. Players never take or release a slot themselves: a join request, a drop-out notice and a slot transfer all wait for you. The mock session **Sunday Night Queue** (`s-tonight`) has one of each waiting.

## 1. Open Roster and levels

Screen: Q-ROSTER
Route: /sessions/s-tonight/preparation?tab=roster
Capture: highlight=`role=button[name=/^Level for /] >> nth=0`

- **Tap:** Open the **Roster and levels** tab and set each player's level in the row's level select.
- **Happens:** A level saves at once with the toast "NAME: LEVEL"; under it the roster says "▲ May be too high", "▼ May be too low" or "✓ Matches suggestion" against the Player Information suggestion, and your choice stands.
- **Check:** The summary box reads "N/M slots · K left before the waitlist" and the warning "N players need a level before the session can start." disappears once everyone has one. You can still change a level during play.

## 2. Open the Requests card

Screen: Q-PREPARE
Route: /sessions/s-tonight/preparation
Capture: highlight=`role=heading[name=/^Requests/]`
Note: In the app the Requests card on the Overview is always open; there is nothing to tap.

- **Tap:** On the **Overview** tab, tap **Requests · N**.
- **Happens:** The **Requests** sheet opens with **Can't make it · N** on top, then **Slot transfers · N**, then **Join requests · N**, oldest first. "Nothing changes until you act on one."
- **Check:** N counts all three kinds. After Start the card is gone: join requests close at Start and the live console shows match requests only.

## 3. Confirm or decline a join request

Screen: Q-PREPARE
Route: /sessions/s-tonight/preparation
Capture: highlight=`role=button[name=/^Confirm guest/]`

- **Tap:** On a request, check it is a real person you expect, set the level for this club (preset to the middle of the level they said, or a ROTRA player's shared rank), then tap **Confirm guest** (or **Confirm** for a ROTRA player, **Confirm to waitlist** when they asked to be waitlisted or every slot is taken, **Give slot** for a waitlisted player who asks for a slot) or **Decline**.
- **Happens:** Confirming saves them as a club player and gives them a slot, or a waitlist place in request order; the toast names their level. A ROTRA player new to your club is saved as "Joined via session link".
- **Check:** The request shows the player's own choice in bold, **Asks for a slot** or **Asks to be waitlisted**, and the roster count goes up. A request is never a booking.

## 4. Handle a drop-out notice

Screen: Q-PREPARE
Route: /sessions/s-tonight/preparation
Capture: highlight=`role=button[name="Remove from roster"]`

- **Tap:** Under **Can't make it · N** ("Says they can't make it · TIME"), tap **Remove from roster** or **Keep**.
- **Happens:** Remove from roster frees the slot with the toast "NAME removed from the roster"; Keep closes the notice with "NAME stays on the roster".
- **Check:** The slot never frees by itself: the line reads "The slot stays until you remove the player."

## 5. Decide a slot transfer

Screen: Q-PREPARE
Route: /sessions/s-tonight/preparation
Capture: highlight=`role=button[name=/^Approve transfer/]`

- **Tap:** Under **Slot transfers · N**, read who the slot goes to, set the recipient's level, then tap **Approve**, **Reject** or, when cash was collected for the slot, **Reject and refund**.
- **Happens:** Approve takes the sender off the roster and gives the recipient the slot in the sender's place; the slot count stays the same, the recipient is Paid in Full and whatever the slot still owed is recorded as a waiver (toast "SENDER's slot now belongs to RECIPIENT · ₱400 waived"). Reject changes nothing: the sender keeps the slot and every payment.
- **Check:** The row states what approval records, like "₱500 paid · ₱400 will be waived.", before you tap. ROTRA moves no money; Start expires every pending transfer.

## 6. Run the waitlist

Screen: Q-PREPARE
Route: /sessions/s-next-reserved/preparation?tab=waitlist
Capture: highlight=`role=button[name=/^Give /] >> nth=0`
Note: The picture uses **Doubles with Visitors** (`s-next-reserved`): in the mock data it is the session with players waiting, and because its open slots are gone the button reads **Give a reserved slot**.

- **Tap:** On the **Waitlist** tab, tap **Give slot** on one player, **Fill N open slots** to admit from the front of the line, or **×** to remove someone; on the roster, **Move to waitlist** sends a player to the end of the waitlist (before Start only).
- **Happens:** The waitlist is first come, first served: "Slots: 14 of 24 used (3 courts × 8 players) · 10 open." When the roster is full, **Give slot anyway** asks first with **Add NAME anyway?** and the count then reads over capacity (25/24).
- **Check:** A moved player keeps their level and paid mark and gets them back with a slot; a player in a waiting, On court or Playing match can't step down ("Finish or remove NAME's match first.").
