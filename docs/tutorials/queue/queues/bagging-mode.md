# Using Bagging mode

Group: queues
Slug: bagging-mode
Audience: Queue Master
Summary: Turn on Bagging mode, keep two players together as partners in generated doubles, and choose which of their games the pair applies to.
Next: exclude-and-free-player
Status: published
Sources: docs/business_logic/product/queue/modules/queueing/README.md#bagging-mode-and-bagging-pairs, docs/screens/product/modules/queue/match-queue.md#q-auto--generate-matches-workspace, docs/screens/product/dialogs.md#d-bagging-pair--add-bagging-pair

Bagging mode is a session-wide switch in the Generate Queue workspace, off by default and offered only when the session has doubles. A bagging pair guides drafts only: Auto Queue, Suggest, Add match and Make match ignore it. These steps use the live session started in "Running a session".

## 1. Turn on Bagging mode

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=generate
Capture: setup=`role=tab[name="Generate Queue"]`; highlight=`role=switch[name="Bagging mode"]`

- **Tap:** Tap the **Bagging mode** switch in the Generate Queue header.
- **Happens:** The toast reads "Bagging mode on" and the **Bagging pairs** card appears.
- **Check:** The card reads "Bagging pairs · 0" with "No pairs yet. Add a pair to keep two players as partners." and an **Add pair** button.

## 2. Add a pair

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=generate
Capture: setup=`role=switch[name="Bagging mode"]`; highlight=`role=button[name="Add pair"]`

- **Tap:** Tap **Add pair**.
- **Happens:** The **Add bagging pair** sheet opens with two slots, **Selection 1** and **Selection 2**, the games row and a grid of every present player.
- **Check:** The slots read "Tap a player below" and "Then their partner", and **Add pair** stays disabled until both are filled.

## 3. Pick the two players

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=generate
Capture: setup=`role=button[name="Add pair"]`; setup=`role=dialog >> role=button[name=/Beginner|Intermediate|Advanced/] >> nth=0`; setup=`role=dialog >> role=button[name=/Beginner|Intermediate|Advanced/] >> nth=1`; highlight=`role=dialog >> role=button[name="Add pair"]`

- **Tap:** Tap two present players, then **Add pair**.
- **Happens:** The pair is added to the list; a player is in one pair at a time, so picking someone already paired offers **Replace pair** instead.
- **Check:** The toast reads "Bagging pair added · A and B" and the card shows one row for the pair with its games row.

## 4. Choose which games they play together

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=generate
Capture: setup=`wait:text=Bagging pairs · 1`; highlight=`role=group[name=/Games for/] >> role=button[name="Game 1"]`

- **Tap:** On the pair's row, leave **ALL** or tap game numbers from **1** up to the session minimum.
- **Happens:** The pair applies to those games, counted as games actually played together (the lower of the two players' games played plus 1); picking every number or none means ALL, and games past the minimum count only under ALL.
- **Check:** The picked numbers are highlighted on the row.

## 5. Generate with the pair

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=generate
Capture: setup=`role=radio[name="2"]`; highlight=`role=button[name="Generate 2 matches"]`

- **Tap:** Pick a count under **How many matches?** and tap **Generate N matches**.
- **Happens:** In every tab, Catch Up included, an applicable pair keeps both players on the same team; when both are free the pair leads the next doubles draft, and the pair wins over fairness and level balance but never over court capacity.
- **Check:** The draft's reason line reads "Bagging pair: A and B are partners".

## 6. Remove a pair or switch the mode off

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=generate
Capture: setup=`wait:text=Bagging pairs · 1`; highlight=`role=button[name=/Remove pair/]`

- **Tap:** Tap **Remove** on the pair's row, or tap the **Bagging mode** switch off.
- **Happens:** Removing drops that pair (toast "Pair removed · A and B"); switching the mode off keeps the list, and Generate matches then ignores it.
- **Check:** The card count changes, or the toast reads "Bagging mode off" and the Bagging pairs card is hidden.
