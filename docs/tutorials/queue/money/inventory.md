# Managing inventory

Group: money
Slug: inventory
Audience: Queue Master
Summary: Add shuttlecocks, equipment and other items to the club inventory, keep their stock counts right, and see which ones are running low.
Next: none
Status: published
Sources: docs/business_logic/product/queue/modules/financials/README.md#club-inventory, docs/business_logic/product/queue/modules/financials/README.md#session-cost-estimate, docs/screens/product/modules/queue/financials-inventory.md#q-inventory--club-inventory, docs/screens/product/modules/queue/financials-inventory.md#q-inventory-item--add-or-edit-item

The club keeps one inventory list shared by all its sessions. Only **Shuttlecocks** items can be chosen in a session's shuttle plan, and their cost per unit fills the cost estimate. Inventory sits behind the license gate: an expired club cannot open it.

## 1. Open the inventory

Screen: Q-INVENTORY
Route: /
Capture: setup=`wait:role=link[name=/Inventory/]`; highlight=`role=link[name=/Inventory/]`

- **Tap:** Tap **Inventory** in the left nav (it shows the item count).
- **Happens:** ROTRA lists the items in three sections, **Shuttlecocks**, **Equipment** and **Other**, each card with its cost per unit and stock.
- **Check:** The header reads "N items · stock worth ₱X", the sum of stock × cost per unit.

## 2. Add an item

Screen: Q-INVENTORY-ITEM
Route: /inventory
Capture: setup=`wait:role=button[name="Add item"]`; highlight=`role=button[name="Add item"]`

- **Tap:** Tap **Add item**.
- **Happens:** The **Add item** sheet opens with **Name**, **Category** (Shuttlecocks, Equipment or Other; new items start on Shuttlecocks), **Unit**, **In stock** and **Cost per unit (₱)**.
- **Check:** The name is required ("Give the item a name."); a blank unit saves as "piece", and blank stock or cost save as 0.

## 3. Fill it in and save

Screen: Q-INVENTORY-ITEM
Route: /inventory
Capture: setup=`role=button[name="Add item"]`; setup=`fill:role=textbox[name="Name"]=XP3`; setup=`fill:role=spinbutton[name="In stock"]=6`; setup=`fill:role=spinbutton[name="Cost per unit (₱)"]=980`; highlight=`role=dialog >> role=button[name="Add item"]`

- **Tap:** Type the name, the unit (for example "tube"), the stock and the cost per unit, then tap **Add item**.
- **Happens:** The item joins its section; a cost of 0 shows as "No cost".
- **Check:** The toast reads "NAME added to inventory" and the header's item count and stock worth update.

## 4. Step the stock up or down

Screen: Q-INVENTORY
Route: /inventory
Capture: setup=`wait:role=button[name=/^One more /]`; highlight=`role=button[name=/^One more /] >> nth=0`

- **Tap:** Tap **+** or **−** on an item's card.
- **Happens:** The shown stock changes at once and saves after a short pause as a whole count; stock never goes below zero, so **−** is disabled at 0.
- **Check:** The count beside the buttons and "stock worth" follow, and an item with 2 or fewer left reads **Running low** with a highlighted card.

## 5. Edit or remove an item

Screen: Q-INVENTORY-ITEM
Route: /inventory
Capture: setup=`wait:role=button[name="Edit"]`; highlight=`role=button[name="Edit"] >> nth=0`

- **Tap:** Tap **Edit** on a card to change its name, category, unit, stock or cost (then **Save item**), or × to remove it.
- **Happens:** A changed shuttlecock price fills the estimate the next time a session's setup or preparation opens; a saved estimate keeps the price it was saved with. Removing is immediate.
- **Check:** The toast reads "Item saved", or the card is gone after a remove.

## 6. Correct stock after a session

Screen: Q-INVENTORY
Route: /inventory
Capture: setup=`wait:role=button[name=/^One less /]`; highlight=`role=button[name=/^One less /] >> nth=0`

- **Tap:** After Session done, tap **−** or **+** when the night used a different number of tubes than planned.
- **Happens:** Session done already took each shuttle plan line's planned tubes off that item's stock, once, stopping at zero; the planned count is the only number ROTRA has, so you adjust the rest by hand.
- **Check:** The footer copy says that shuttlecock prices here fill in the session cost estimate and that Session done takes the planned tubes off the stock.

Note: The financials-inventory screen doc's footer copy still reads "Stock isn't deducted automatically yet; adjust it with − and + after a session.", while the financials module ([D-2026-11-26-01](../../../mvp/decisions/2026-11-26.md)) and the app say Session done deducts the planned tubes. The tutorial follows the module.
