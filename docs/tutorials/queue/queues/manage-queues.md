# Managing queues

Group: queues
Slug: manage-queues
Audience: Queue Master
Summary: Add a match to the Main Queue, put a ready match on a court, reorder or remove waiting matches, and choose between Manual Queue and Auto Queue.
Next: main-queue-vs-generate
Status: published
Before: run-session#4
Sources: docs/business_logic/product/queue/modules/queueing/README.md#ways-to-add-waiting-matches, docs/business_logic/product/queue/modules/queueing/README.md#shared-waiting-list, docs/business_logic/product/queue/modules/queueing/README.md#auto-queue-and-manual-queue-court-filling, docs/business_logic/product/queue/modules/matches/README.md#start-and-completion, docs/screens/product/modules/queue/match-queue.md#q-queue--one-waiting-list, docs/screens/product/modules/queue/session-console.md#q-courts--court-cards

A Queue Session has one Main Queue shared by every court. Its order is a suggestion: any waiting match that is ready can go on court, whatever its place. Nothing starts by itself; you always tap Start match. These steps use the live session started in "Running a session".

## 1. Open the Main Queue

Screen: Q-CONSOLE
Route: /sessions/s-tonight
Capture: setup=`wait:text=Live session`; highlight=`role=tab[name=/Main Queue/]`; highlight@375=`role=button[name=/^Console view/]`

- **Tap:** Tap the **Main Queue** tab on the live console.
- **Happens:** ROTRA shows the Main Queue: every waiting match in queue order, with **Add match**, **Suggest**, **Generate Queue** and **Clear queue** above the cards.
- **Check:** The tab reads "N waiting", and each card shows its position "#P", its format and its status line.

## 2. Add a match by hand

Screen: Q-MANUAL
Route: /sessions/s-tonight?tab=queue
Capture: highlight=`role=button[name="Add match"]`

- **Tap:** Tap **Add match**.
- **Happens:** The **Add match** sheet opens with the session's formats and empty Team A and Team B slots.
- **Check:** Every slot reads "+ Choose player", and the format buttons show the enabled standard formats, then the fun formats.

## 3. Fill the slots and add it to the queue

Screen: Q-MANUAL
Route: /sessions/s-tonight?tab=queue
Capture: setup=`role=button[name="Add match"]`; setup=`role=button[name="Choose Team A player 1"]`; setup=`role=dialog >> role=button[name=/^Aaron/]`; highlight=`role=dialog >> role=button[name="Add to queue"]`

- **Tap:** Tap **+ Choose player** for each slot, pick a player, then tap **Add to queue**.
- **Happens:** The match goes to the end of the Main Queue as a manual match, protected from regeneration; saving takes no court.
- **Check:** A new card appears with the lock icon, and "N waiting" goes up by one.

## 4. Put a ready match on court

Screen: Q-QUEUE
Route: /sessions/s-tonight?tab=queue
Capture: setup=`role=dialog >> role=button[name="Cancel"]`; setup@1280=`role=tab[name=/Generate Queue/]`; setup@375=`role=button[name=/^Console view/]`; setup@375=`role=menuitemradio[name=/Generate Queue/]`; setup=`role=group[name="How many matches?"] >> role=button[name="2"]`; setup=`role=button[name=/^Generate /]`; setup=`role=button[name="Add all 2"]`; setup=`role=dialog >> role=button[name="Add to Main Queue"]`; setup@1280=`role=tab[name=/Main Queue/]`; setup@375=`role=button[name=/^Console view/]`; setup@375=`role=menuitemradio[name=/Main Queue/]`; highlight=`role=article[name="Queue position 1"] >> role=button[name="Start"]`
Note: In the app the waiting card reads **Ready for court** and its button is **Start**; it opens **Put match N on court**, where you pick the court and tap **Put on court**. The capture generates two matches first so the queue has cards.

- **Tap:** On a card marked **READY FOR COURT**, tap **Put on court**.
- **Happens:** The sheet **Put match N on court** opens with one large tile per free court ("Free now"); a 5v5 needs two courts.
- **Check:** Only free, open courts are offered; the match is still waiting until you confirm.

## 5. Confirm the court

Screen: Q-DISPATCH
Route: /sessions/s-tonight?tab=queue
Capture: setup=`role=article[name="Queue position 1"] >> role=button[name="Start"]`; setup=`role=dialog >> role=button[name=/^Court 2/]`; highlight=`role=dialog >> role=button[name="Put on court"]`

- **Tap:** Tap a court tile, then **Put on court**.
- **Happens:** The match becomes On court on that court; its players are busy, but nothing starts and the timer does not run.
- **Check:** The Courts tab shows the match on the court with the status **Waiting** and a **Start match** button.

## 6. Reorder or remove a waiting match

Screen: Q-QUEUE
Route: /sessions/s-tonight?tab=queue
Capture: setup=`role=dialog >> role=button[name="Put on court"]`; highlight=`role=button[name=/^Reorder match/] >> nth=0`

- **Tap:** Drag a card by its ⠿ handle to a new place (arrow keys on the handle do the same), or tap × to remove it.
- **Happens:** Reordering changes queue positions; removing a waiting match records no game.
- **Check:** The toast reads "Queue order changed" or "Waiting match N removed", and the "#P" positions update.

## 7. Choose Manual Queue or Auto Queue

Screen: Q-COURTS
Route: /sessions/s-tonight
Capture: highlight=`role=switch[name="Auto Queue"]`

- **Tap:** On the Courts header, tap the **Auto Queue** switch (off is Manual Queue, the default for every session).
- **Happens:** With Auto Queue on, every free open court gets the next ready match On court at once, in court order, and keeps getting one whenever a court frees; with Manual Queue, a free court only proposes the next eligible match and waits for your **Put on court**.
- **Check:** The helper reads "Free courts get the next ready match. You still start each one.", and free courts show **Waiting** matches with **Start match**.

Note: The queueing module describes a **Manual Queue | Auto Queue** switch; the app (and the session console screen doc) shows one **Auto Queue** switch with an ⓘ that opens **How courts get matches**, where **Turn on Auto Queue** / **Switch to Manual Queue** also flips it.
