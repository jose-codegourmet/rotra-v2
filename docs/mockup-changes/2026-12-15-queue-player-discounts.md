# Queue app: a discount for one player on Payments

Status: IN MOCK APP — #1215
Date: 2026-12-15
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › Payments (`paymentsPanel`), **Payment from <name>** sheet (`SHEETS.payAmount`, `discountRow`), Share payment status (`payShareText`); actions `discType`, `saveDiscount`
Route: /queue/sessions/s-tonight/preparation?tab=payments
Screen ID: Q-PAYMENTS
Artifact: none
Components: payments-checklist, payment-card, payment-amount-form, player-discount-form
Supersedes: none
Superseded by: none

## What changed
- **Payment from <name>:** under **Plays free** → a **Discount** row: None / Amount / Percent, one number field with ₱ or %, a live line “₱500 − ₱50 = ₱450 to pay” and **Apply discount**. None removes a saved discount at once. It saves apart from the amount received, so giving a discount never records cash. “Amount due”, the prefill, **Full** and the status preview use the player's own amount.
- **Card:** a discounted player gets a small neutral chip, “₱50 off” or “20% off”, beside the status; while nothing is recorded, the due line shows the fee struck through and the player's own amount.
- **Numbers:** still due, to reimburse, the quick switch, Mark all paid, slot transfers and refunds use the player's own amount. “You'd collect”, profit or loss and against costs count the discounts. The fee per player, the break-even share and the head count do not change.
- **Share payment status:** a discounted player is a name under Paid, Partial or Unpaid with no amounts, and their money is left out of the last line.
- **Slot transfer:** approving moves the discount with the slot, so the recipient still owes ₱0.
- **Sample data:** Bea Castillo (registered) has ₱50 off and Lia Bautista (guest) 20% off tonight's ₱900. Use Reset to see them over an older saved state.

## Why
- #1215, owner, December 1, 2026: the Queue Master gives some players a discount, as an amount or a percentage, and only the Queue Master knows.
- [D-2026-12-15-03](../mvp/decisions/2026-12-15.md#d-2026-12-15-03), December 15, 2026: the club absorbs it, round up, no amounts in the status text.

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: no discount; Amount and Percent, filled; invalid number; no fee (choices disabled with the reason); Plays free on (kept, no effect); paid, partial and to reimburse with a discount; a slot that came by transfer (no row); 100% off (₱0 due).
- Copy: “Discount”; “For this session only. Nobody else sees it, and the other players' fees stay the same.”; “ Plays free is on, so it has no effect now.”; “None”, “Amount”, “Percent”; “₱500 − ₱50 = ₱450 to pay”; “Apply discount”; “Enter whole pesos, more than 0 and up to ₱500.”; “Enter a whole number from 1 to 100.”; “No fee for this session, so there is nothing to discount.”; “₱50 off”, “20% off”; toasts “NAME: ₱50 off”, “NAME: discount removed”.
- Tokens: none
- Known differences: the mock app's own tonight roster has no guest, so its 20% sample is a registered player.

## Reuse plan
- Reuses as is: segmented-control, chip, text-input, button
- Extends: payment-card — `discount` and `amountDue` on the player; payment-amount-form — `discount`
- New: player-discount-form — it has its own fields, rules and save, so it can't be part of the amount form
- Shares work with: none

## Docs updated
- Business logic: queue/modules/financials/README.md — player discounts, the estimate, the status text, boundaries
- Database design: sessions-roster.md, financials-inventory.md, physical-schema.md, command-contracts.md — the two columns, the rule and the command
- Screen docs: queue/financials-inventory.md — Q-PAYMENTS; product-terms.md — Discount

## Real app work
- The same in the mock app and real mode: `amountDueFor` and its readers, the command and route, the migration, the public read's status-only rows.
