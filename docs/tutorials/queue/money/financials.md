# Managing financials

Group: money
Slug: financials
Audience: Queue Master
Summary: Set the payment per player from the cost estimate, tick or record what each player paid on the Payments checklist, and share the payment status as text.
Next: inventory
Status: published
Sources: docs/business_logic/product/queue/modules/financials/README.md#session-cost-estimate, docs/business_logic/product/queue/modules/financials/README.md#payments-checklist, docs/business_logic/product/queue/modules/financials/README.md#share-payment-status-1010-epic-1009-owner-decisions-november-22-2026-d-2026-11-22-02, docs/screens/product/modules/queue/financials-inventory.md#q-financials--setup-step-5, docs/screens/product/modules/queue/financials-inventory.md#q-payments--payments-checklist

ROTRA never collects or moves money. It estimates what the session costs (courts, shuttlecocks, entrance fees), works out the **payment per player**, and keeps a manual record of who paid; fees are collected outside ROTRA. Every financial field is optional, and nothing here shows on the public page, result slides or exports except the payment per player. These steps use the prepared mock session **Sunday Night Queue** (`s-tonight`), which already has a payment per player set; the Payments checklist works the same on the live console (Settings › Costs › **Payments**) and the session record.

## 1. Open the costs of the session

Screen: Q-FINANCIALS
Route: /sessions/s-tonight/preparation?tab=settings
Capture: highlight=`role=region[name="Costs"] >> role=link[name="Edit costs"]`

- **Tap:** On the **Settings** tab, tap **Edit** on the **Costs** card.
- **Happens:** The session editor opens on **Costs and review** with the court fee, the entrance fee per head, the shuttlecock lines and the estimate card.
- **Check:** The intro reads "All optional. These are estimates to help you set a fair fee. ROTRA doesn't collect money. You can tick who has paid on the session's Payments list."

## 2. Set the payment per player

Screen: Q-FINANCIALS
Route: /sessions/s-tonight/edit?step=2
Capture: highlight=`role=radio[name="Custom amount"]`

- **Tap:** Under **Payment per player**, keep **Break-even · ₱X** or tap **Custom amount** and type the amount per head, then save the session.
- **Happens:** Break-even is the total cost (entrance fees included) divided by the player count, rounded up to a whole peso; a custom amount shows whether the session makes a profit or a loss against the costs.
- **Check:** The estimate card's **Result** reads "₱N profit", "₱N loss", "Breaks even · ₱N extra from rounding up" or "No costs entered".

## 3. Open the Payments checklist

Screen: Q-PAYMENTS
Route: /sessions/s-tonight/preparation?tab=payments
Capture: highlight=`role=tab[name=/^Payments/]`; highlight@375=`role=button[name=/^Preparation section/]`

- **Tap:** Tap the **Payments** tab.
- **Happens:** ROTRA lists every roster player (never the waitlist) with a paid switch, a status chip and the amount due, plus the totals **Paid**, **Collected**, **Still due** and **Against costs**.
- **Check:** The intro reads "₱X per player (break-even share)." or "₱X per player (custom amount …)", then "Tick players as they pay, or tap a card to record a partial amount. ROTRA only records it; money is collected outside the app."

## 4. Tick a player as paid

Screen: Q-PAYMENTS
Route: /sessions/s-tonight/preparation?tab=payments
Capture: highlight=`role=switch[name=/ paid$/] >> nth=0`

- **Tap:** Tap the paid switch on a player's card (or **Mark all paid**); tap it again to mark them not paid.
- **Happens:** The tick records the time and the amount due as the amount received; switches save together after a short pause, with one toast per batch.
- **Check:** The card's chip reads **Paid**, and the **Paid** tile count (for example "15/18") and **Collected** go up.

## 5. Record a partial amount

Screen: Q-PAYMENTS
Route: /sessions/s-tonight/preparation?tab=payments
Capture: setup=`role=button[name=/^Payment from /] >> nth=0`; setup=`fill:role=textbox[name="Amount received"]=200`; highlight=`role=dialog >> role=button[name="Save"]`

- **Tap:** Tap a player's card body (not the switch) to open **Payment from NAME**, type the **Amount received** (or use **Full ₱X** / **Clear**), then tap **Save**.
- **Happens:** The status compares the amount received with the current amount due: equal is **Paid**, less is **Partial** with "₱X left", more is **Reimburse** with "₱X to return" (a reminder only, never a refund), and 0 is **Unpaid**; **Plays free** in the same sheet makes the player owe ₱0 and leaves them out of the break-even split.
- **Check:** The toast reads "NAME paid ₱200" or "NAME marked not paid", and the card's chip and the totals follow.

## 6. Share the payment status

Screen: Q-PAYMENTS
Route: /sessions/s-tonight/preparation?tab=payments
Capture: setup=`role=dialog >> role=button[name="Save"]`; setup=`sleep:4500`; setup=`role=button[name="Share status"]`; highlight=`role=dialog >> role=button[name="Copy text"]`

- **Tap:** Tap **Share status** beside **Mark all paid**, pick **All**, **Paid**, **Partial** or **Unpaid**, then tap **Copy text** (or **Share** where the device has a share sheet).
- **Happens:** ROTRA writes a numbered text of the confirmed roster's Paid, Partial and Unpaid lists with each person's amount paid and balance, ending in "Collected: ₱X · Balance: ₱Y"; a waived amount from a slot transfer is listed as "₱X waived" and is never counted as cash.
- **Check:** The toast reads "Payment status copied", and the preview's header shows the session title, the date and "₱X per player".
