# Session financials and club inventory

**Last verified:** 2026-12-15 (player discounts, #1215). 2026-11-22 (Share payment status, #1010). 2026-11-01 for the rest.
**Status:** Agreed v1 target rules, added October 26, 2026 from the [ROTRA Queue prototype](../../../../../../apps/mockup/queue-app/rotra-queue.html). This replaces the earlier v1 exclusion of shuttle pricing, cost estimates, and paid/unpaid tracking. ROTRA still never collects or moves money.

## Purpose

Help the operator set a fair session fee before the night and keep track of who has paid. ROTRA estimates what the session costs to run and records what each player paid: a quick paid tick, or the amount received when it isn't the full amount. It does **not** collect money, issue receipts, split bills between named players, or connect to a payment gateway. Fees are still collected outside ROTRA.

## Session cost estimate

Every field is optional. A session can be created and run with no financial information.

| Input | Rule |
|---|---|
| Court fee | Amount per hour, per court. Prefilled from the chosen venue's saved rate, and still editable for this session; editing it here doesn't change the venue's saved rate. Empty means not set; otherwise 0 or more |
| Entrance fee per head | Optional **misc cost** some venues charge each player. Prefilled from the chosen venue (used first) or the club's **default entrance fee** in Club settings; still editable per session. Listed in the costs for transparency; it is **not** what players pay (decided October 26, 2026) |
| Payment per player | The **full amount** each player pays. **Break-even** (default), worked out automatically from the costs (entrance fees included) and player count, or **Custom amount**: a set amount per head, 0 or more, required when chosen. Every new session starts at break-even |
| Shuttlecocks | Zero or more lines, each one shuttlecock item from the club inventory plus a planned quantity of tubes |

Calculation:

- **Court cost** = court fee × number of courts × session length in hours, rounded to the nearest centavo (decided October 28, 2026).
- **Shuttle cost** = sum of (planned tubes × that item's cost per unit). The cost per unit is **snapshotted when the line is saved** (decided November 11, 2026, [D-2026-11-11-06](../../../../../mvp/decisions/2026-11-11.md#d-2026-11-11-06)); a later inventory price change does not rewrite a saved estimate. The prototype still shows the live price and follows through a ticket. Lines with no item or zero tubes are dropped on save.
- **Entrance fees** = entrance fee per head × player count (misc).
- **Total cost** = court cost + shuttle cost + entrance fees.
- **Per player to break even** = total cost ÷ player count, rounded **up** to a whole amount. Player count is the roster size, or the expected-player count before anyone is on the roster (minimum 1).
- **Players pay** = the break-even share, or the custom amount.
- **You'd collect** = players pay × player count, less every player discount (#1215, below). The club absorbs the discounts, so a break-even session with discounts shows a loss.
- **Result** = collected − total cost, shown as **₱X profit**, **₱X loss**, or **Breaks even**. On break-even the small surplus from rounding up is shown as “Breaks even · ₱X extra from rounding up”. With no costs entered: “No costs entered”. This is how the club tells whether a custom amount gains or loses money.

The default shuttle plan for a new session suggests the first shuttlecock item in inventory, at roughly **one tube per court every 1.5 hours** (rounded, at least 1). This is a rule of thumb shown to the operator, not a requirement.

The custom-amount field placeholder shows the break-even amount, and planning more tubes than are in stock shows a warning ("Only N tubes in stock") without blocking the save.

Money is shown in Philippine pesos (₱) as whole amounts. Other currencies are not specified for v1.

## Payments checklist

Each session has a **Payments** list of its roster players (waitlisted players aren't on it).

- **Amount due per player:** the full payment per head: the session's custom amount when one is set, otherwise the break-even share. Never the entrance fee alone; the intro notes when the amount includes it. With no estimate saved, there is no amount ("No fee set").
- The operator ticks a player as **paid** (one switch per player) or uses **Mark all paid**; unticking marks them not paid again. Each tick records the time and the amount due then, as the amount received.
- **Owner decision, November 7, 2026 (#479): full or partial amounts.** Payment is no longer a tick only. Tapping a player's card (not the switch) opens **Payment from <name>** to record the actual **amount received** (pesos, 0 or more), with **Full ₱X** and **Clear** shortcuts. The quick switch stays and works as before. Saving an amount first saves any pending switch changes. Entering 0 marks the player not paid. Cancelled and invalid sessions stay read-only.
  - Status always compares the amount received with the **current** amount due: equal → **Paid**; above 0 but below → **Partial**, "₱X left"; above → **Reimburse**, "₱X to return"; nothing recorded or 0 → **Unpaid**. With no fee set, any recorded payment is Paid.
  - Changing the session's pricing never rewrites amounts received; statuses and totals refresh against the new amount due.
  - **Reimburse** only tracks money to return; it is not a refund. ROTRA moves no money; money is still collected (and returned) outside ROTRA. Full refunds are recorded only as below (#1014).
  - A payment recorded before this change with no amount counts as paid in full at the current amount due.
- **Owner decision, November 1, 2026 (#300):** payment switches update optimistically, then save desired end states together after 800 ms without another switch. A switch returned to its accepted state in the window needs no write. Flush before Mark all paid and on tab/sheet/page exit. A failed batch rolls back only its changes, preserving newer intent. Show one summary toast per accepted batch; recorded amounts and storage stay unchanged.
- Totals (#479): **paid** count (e.g. 15/18) counts Paid and Reimburse players (fully covered), with "N partial" when any are partial; **collected** = sum of amounts received and kept (cash only, never a waiver; net of manual refunds, #1014), with "₱X refunded" shown apart when any; **still due** = sum over the roster of what each player still owes (amount due − received − waived, never below 0); **to reimburse** = sum of overpayments, shown only when above 0; and collected **against costs** (collected − estimated total cost).
- Filter: Everyone, Not paid (Unpaid and Partial), Paid (Paid and Reimburse). Players with no payment recorded are listed first.
- **Free players (owner request, November 27, 2026; proposed).** The Queue Master can mark a roster player **Free** (tap their card, **Plays free** switch) and switch it off again. A free player owes ₱0 and has no status. They **leave the head count of the break-even share** (total cost ÷ paying players, rounded up; at least 1 payer); a custom amount per player is unchanged, and costs (entrance fee included) stay. Totals: **paid** reads X of the paying players with "N free" apart; **still due**, **to reimburse** and **Mark all paid** skip free players; **collected** and **against costs** are unchanged. Filters: Not paid and Paid count paying players; **Free · N** always shows (owner, November 27, 2026). Payments are a guide only (owner, November 27, 2026), so setting a player with cash recorded to free clears that amount, with nothing to reimburse (a slot paid on a transfer can't be set free; [D-2026-11-27-01](../../../../mvp/decisions/2026-11-27.md#d-2026-11-27-01)); recording cash for a free player makes them a payer again. The payment status share lists free players apart or leaves them out. Free is per session and changes no player record.
- **Player discounts (owner decision, [D-2026-12-15-03](../../../../../mvp/decisions/2026-12-15.md#d-2026-12-15-03), #1215).** The Queue Master can give one roster player (registered, unclaimed or guest) a discount for **one session**: whole pesos (more than 0, up to the current fee) or a whole percentage (1 to 100; 0 removes it). Tap their card, then **Discount**. They can change or remove it.
  - **Amount due** for that player = fee − discount, never below ₱0 (also when the fee later drops under a fixed discount); or fee × (100 − p) ÷ 100, rounded **up** to a whole peso and never above the fee (15% off ₱333 leaves ₱284). ₱0 due behaves as a session fee of ₱0 does.
  - Everything that compares one player's money uses that amount: status, **still due**, **to reimburse**, the quick tick and **Mark all paid** (they record the discounted amount), slot transfers and refunds.
  - **The club absorbs it.** The session fee, the break-even share and the head count never change, for anyone. **You'd collect**, profit or loss and **against costs** count the discounts.
  - Setting, changing or removing a discount never touches an amount received.
  - **Free wins:** a free player owes ₱0 with no status; their discount is kept with no effect until they pay again. With no fee set there is nothing to discount. A slot that came by slot transfer, or was refunded, can't have its discount changed (the same rule as Plays free). Read-only where payments are read-only.
  - **Slots.** A player who steps down, is a no show or is removed keeps the discount on their session record, and it applies again if they return to the same session (like the paid mark). An approved **slot transfer** moves the discount with the slot: the waiver counts from the discounted amount, so the recipient is Paid in Full and owes ₱0. It never reaches another session.
  - **Queue Master only.** The type, the value and the original fee appear on no public or Player screen, and no public or Player read returns them.
- It is available before, during and after the session: on the preparation page, from **Payments** in the live console, and in the session record's Financials tab. Ticks are ordinary changes that work offline and sync. **After Session done** the Queue Master can still tick paid / not paid (decided November 11, 2026, [D-2026-11-11-06](../../../../../mvp/decisions/2026-11-11.md#d-2026-11-11-06)); payments are bookkeeping with an audit record and never reopen or change results.
- **Slots that came by slot transfer** (#1013, [D-2026-11-22-05](../../../../../mvp/decisions/2026-11-22.md#d-2026-11-22-05)): the recipient is **Paid** with the cash already collected for the slot ("₱500 received · via transfer") and the automatic waiver ("₱400 waived"). The waiver counts toward Paid but is **never cash**: **collected** counts the slot's cash once (the sender's payment is carried, not copied), **still due** subtracts waivers, **to reimburse** counts only cash above the amount due, and the Collected tile adds "₱X waived (not cash)". The card's switch is locked and its body opens **Slot history** (original payer, each transfer, what each giver paid, each waiver, approval times); quick ticks, Mark all paid and the amount editor never record a second payment for it. The sender's recorded payment is kept on their record, frozen. If the fee changes after the approval, the status follows the new amount due (a waiver never becomes money to return).
- **Demotion keeps the paid mark** (same decision): a paid player moved to the waitlist by a capacity change keeps the mark, and it shows again if they regain a slot.
- **Cancelled session** (owner decision, November 6, 2026): payment marks are kept on the read-only record and can no longer change ("Payments are not available for this session.", as for an invalid session). The cancel confirmation warns how many players are marked paid and that the record will list who to refund; refunds are recorded there (#1014, below). See [Cancelling a session](../sessions/README.md#cancelling-a-session-owner-decision-november-6-2026).

### Manual full refunds (#1014)

Epic #1009, owner decisions on #1015 (November 22, 2026), [D-2026-11-22-06](../../../../../mvp/decisions/2026-11-22.md#d-2026-11-22-06); [log](../../../../../mockup-changes/2026-11-22-queue-manual-refunds.md).

- **ROTRA moves no money.** A refund is a record that the Queue Master handed cash back outside ROTRA. No gateway, no payout, no receipt.
- **Full refunds only.** The amount is the whole cash collected for the slot: the holder's own payment plus cash carried in by approved slot transfers (#1013). A **waiver is never refunded** (it was never cash); a slot that holds only a waiver has nothing to refund.
- **Audit.** Each refund is kept for good (who, how much, why, when, and the rejected transfer when there is one), one per player per session, never changed or removed. The original payment is kept exactly as recorded and can no longer change once refunded.
- **Two ways in:**
  - **Reject and refund** on a pending slot transfer (see [Slot transfers](../players/README.md#slot-transfers-1011)): the sender's registration is cancelled and the freed slot goes to the first eligible waitlisted player (FIFO).
  - **Refund everyone who paid** on a cancelled session's record (owner decision, #1015): every roster player who paid cash (Paid, Reimburse or Partial), with the whole cash to refund each; **Record refund** per player after handing it back. Online only; recording twice changes nothing. Pending transfers were already cancelled with the session and their links stopped working.
- **What readers show** (net kept = cash received − cash refunded): Payments **Collected** is net kept, with "₱X refunded" apart; **Against costs** uses net kept; status and **Still due** follow net kept (a refunded player reads Unpaid); the payment status share and the public share count net kept. The cancelled record's roster shows what each player paid, "· refunded" once refunded. A refunded sender is off the roster, so in no total; their payment and refund stay in the audit. Admin Sales (license revenue) is unaffected.
- A refunded player's payment is locked; a refunded sender who rejoins the same session cannot have a new payment recorded for it yet (assumption, D-2026-11-22-06).

### Share payment status (#1010, epic #1009; owner decisions November 22, 2026, [D-2026-11-22-02](../../../../../mvp/decisions/2026-11-22.md#d-2026-11-22-02))

A text summary of who has paid, for the Queue Master to copy or send to the group chat.

- **Where:** a **Share status** button on the Payments checklist (preparation, live console, session record), and a **Share payment status** card on the public session page's Details tab. Both show the same dialog. ROTRA only writes the text; it moves no money.
- **Who:** every confirmed roster person, registered players and guests. Waitlisted people are never in it. Cancelled and invalid sessions have no share. On the public page, names are masked like the rest of that page.
- **Statuses and amounts** are the existing ones (Payments checklist above): Paid (Paid and Reimburse), Partial, Unpaid, compared with the **current** amount due. A **Reimburse** player is listed under Paid with "₱X to return".
- **Filter:** All, Paid, Partial, Unpaid. All prints the three lists in that order; a filter prints one. An empty list reads "None".
- **Each list** is numbered from 1 under a header with its count ("PAID (12)"). Each line: the name, **amount paid** and **balance** ("1. Maya Cruz · paid ₱500 · balance ₱200"); an Unpaid line shows only the balance. With no fee set there are no balances, and the text says "No fee set for this session."
- **Discounted players (#1215, [D-2026-12-15-03](../../../../../mvp/decisions/2026-12-15.md#d-2026-12-15-03)):** listed under Paid, Partial or Unpaid by name only, with **no amounts**, and their money is left out of the totals line; the list counts include them. This holds for the Queue Master's text (it goes to the group chat) and the public page, where the server sends only their status.
- **Collected total:** the last line, "Collected: ₱X · Balance: ₱Y", totals the people shown. **Collected is cash actually received.** A **waived** amount (slot transfers, [#1013](https://github.com/jose-codegourmet/rotra-v2/issues/1013)) lowers a person's balance and can make them Paid in full, but is never counted as collected or as money to return, and is listed as "₱X waived". Waivers are recorded by approved slot transfers ([D-2026-11-22-05](../../../../../mvp/decisions/2026-11-22.md#d-2026-11-22-05)); with no fee set, a slot that came by transfer is listed as Paid.
- **Copy / Share:** Copy text always; Share (the system share sheet) where the device has one. Facebook session sharing is a separate feature and is not changed.
- **Public page, real mode:** a visitor-safe read returns the confirmed roster's names masked on the server, the amount due per player (the session fee) and the amount received per person; for a discounted player only the status, with null amounts. It returns nothing for a cancelled or invalid session and carries no contacts, ids, times or costs.

This is a record kept by the operator, not proof of payment. ROTRA doesn't show players' contact details here; private phone and email rules still apply.

## Club inventory

The club keeps one inventory list shared by all its sessions.

| Field | Rule |
|---|---|
| Name | Required |
| Category | Shuttlecocks, Equipment, or Other |
| Unit | Free text such as tube, piece, case; defaults to "piece" when blank |
| In stock | Whole number, 0 or more |
| Cost per unit | Whole amount, 0 or more; 0 shows as "No cost" |

- The operator can add, edit, and remove items, and step stock up or down by one.
- **Owner decision, November 7, 2026 (#467):** stock − / + updates the shown stock at once, then saves each item's desired end stock (an absolute value, never a delta) after 800 ms without another tap, as payments do (#300). Returning to the saved stock in the window needs no write; taps during a save are kept and saved next, and an older response never overwrites newer intent. Stock never goes below zero. Flush on edit, unmount and page exit. A failed save shows an error toast and rolls back only to the saved stock, keeping newer intent.
- An item with **2 or fewer** in stock shows **Running low**.
- The inventory screen shows the total stock value (sum of stock × cost per unit).
- Only **Shuttlecocks** items can be chosen in a session's shuttle plan. Their cost per unit fills the estimate.
- **Session done deducts the planned tubes** (owner decision, November 26, 2026, [D-2026-11-26-01](../../../../../mvp/decisions/2026-11-26.md#d-2026-11-26-01)). When a Session is done, each shuttle plan line's tubes come off that item's stock, in the same step that finishes the Session, so it happens exactly once. Stock stops at zero and never goes below; planning more than is in stock never blocks Session done. A removed item is skipped. A session with no estimate, or an invalid session, deducts nothing. The planned count is the only number ROTRA has, so the Queue Master corrects stock by hand in Inventory when the night used a different amount.

Inventory is club data behind the license gate: an expired club cannot open it.

## Where it appears

- Session setup page 3 (**Costs and review**) holds the Financials section above Notes and review. The review step summarizes total cost, what players pay (custom or break-even), and the result.
- The preparation overview shows the estimate when one was saved.
- Setup links to the inventory and back, keeping the unsaved setup draft.
- Cost lines, break-even math and payment states are **not** shown on the public session page, result slides, or exports. The **payment per player** alone appears on the public session page's Details (“₱X per player · paid at the venue”, or “Free”; nothing when no estimate is saved), as the post template already publishes it (owner request, November 9, 2026).

## Boundaries

- No payment collection, receipts, refund execution, per-player bills, or gateways. Payments are manual records: a paid tick or an amount received (#479); Reimburse is a reminder, not a refund; a manual full refund (#1014) is a record of cash handed back outside ROTRA.
- No per-player charges. One session fee for everyone; the only differences are **Free** and a Queue Master's **discount** for one session, both absorbed as described above.
- The estimate does not change minimum-game targets, matchmaking, or results.
- Club license payments remain a separate, manual process in [Admin](../../../admin/modules/clubs-licenses/README.md).

See [estimate flow](flow/estimate-session-costs.md).
