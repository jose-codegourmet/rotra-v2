# Main Queue vs Generate matches

Group: queues
Slug: main-queue-vs-generate
Audience: Queue Master
Summary: Tell the Main Queue apart from Generate matches, make drafts, and add only the ones you want to the Main Queue.
Next: bagging-mode
Status: published
Before: run-session#4
Sources: docs/business_logic/product/queue/modules/queueing/README.md#ways-to-add-waiting-matches, docs/business_logic/product/queue/modules/queueing/README.md#generate-matches-workspace, docs/business_logic/product/queue/modules/queueing/README.md#match-making-factors, docs/screens/product/modules/queue/match-queue.md#q-auto--generate-matches-workspace

The **Main Queue** is the accepted waiting list that courts are filled from. **Generate matches** (the Generate Queue tab) makes alternative drafts in five tabs; a draft is neither queued nor played until you add it to the Main Queue. These steps use the live session started in "Running a session".

## 1. Look at the Main Queue

Screen: Q-QUEUE
Route: /sessions/s-tonight
Capture: setup=`wait:text=Live session`; highlight=`role=tab[name=/Main Queue/]`; highlight@375=`role=button[name=/^Console view/]`

- **Tap:** Tap the **Main Queue** tab.
- **Happens:** ROTRA shows the one waiting list for every court, in queue order; any card marked ready can be put on court from here.
- **Check:** Each card shows its position "#P" and its origin: **Generated**, **Suggested** or a lock for a protected manual match.

## 2. Open Generate Queue

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=queue
Capture: highlight=`role=tab[name=/Generate Queue/]`; highlight@375=`role=button[name=/^Console view/]`

- **Tap:** Tap the **Generate Queue** tab.
- **Happens:** The workspace opens with the strategy tabs **Available Players**, **Plan Ahead**, **Longest Wait**, **Fewest Games** and **Catch Up**, and nothing in the Main Queue changes.
- **Check:** The hint reads "Drafts are suggestions. Nothing joins the Main Queue until you add it."

## 3. Generate drafts

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=generate
Capture: setup=`role=group[name="How many matches?"] >> role=button[name="4"]`; highlight=`role=button[name="Generate 4 matches"]`

- **Tap:** Under **How many matches?** pick 2, 3, 4 or 6, then tap **Generate N matches**.
- **Happens:** ROTRA drafts matches from present players who are not in play and not already in any waiting match, using the match making factors in order: Whose turn, Fresh faces, Even game.
- **Check:** Each draft tile carries a **Draft** chip, a dashed border and a reason line such as "Rested 2 matches · Avoided repeat partners"; the result reads "Made N of N matches." and the Main Queue count is unchanged.

## 4. Pick the drafts you want

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=generate
Capture: setup=`role=button[name="Generate 4 matches"]`; highlight=`role=button[name=/^Draft /] >> nth=0`

- **Tap:** Tap a draft tile to pick it; tap it again to unpick it.
- **Happens:** Picked drafts get the accent border and a pick-order badge; picks are kept across the five tabs in the order you made them.
- **Check:** The selection bar reads "N selected · added in the order you picked".

## 5. Add the picks to the Main Queue

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=generate
Capture: setup=`role=button[name=/^Draft /] >> nth=0`; setup=`role=button[name=/^Draft /] >> nth=1`; setup=`role=button[name=/Add \d+ to Main Queue/]`; highlight=`role=dialog >> role=button[name="Add to Main Queue"]`

- **Tap:** Tap **Add N to Main Queue** (or **Add all N** for this tab), review the order in **Add selected to Main Queue?**, then tap **Add to Main Queue**.
- **Happens:** ROTRA checks each draft again, adds them as unprotected waiting matches at the end of the Main Queue in pick order, and returns to the Main Queue tab; a draft can never be added twice.
- **Check:** "N waiting" has gone up by the number added, and the new cards are marked **Generated**.
