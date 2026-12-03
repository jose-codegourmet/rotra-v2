# Excluding a player from dispatch and setting them free

Group: queues
Slug: exclude-and-free-player
Audience: Queue Master
Summary: Keep a player out of every generated match with the Exemption list, and take them off it when they can play again.
Next: match-requests
Status: published
Before: run-session#4
Sources: docs/business_logic/product/queue/modules/queueing/README.md#exemption-list-owner-november-19-2026-mockup-only, docs/business_logic/product/queue/modules/players/README.md#presence, docs/screens/product/modules/queue/match-queue.md#q-auto--generate-matches-workspace

The Exemption list is kept per Queue Session. Players on it stay on the roster, keep their games and presence, and are left out of every match Generate Queue makes, in every strategy; you can still put them in a match by hand with Add match, Make match or Suggest. These steps use the live session started in "Running a session".

Note: "Exclude from dispatch" is read here as the Exemption list of the Generate Queue workspace. Marking a player **Not here** (the Present switch on the Players tab) also keeps them out of Generate matches and Suggest, but that is presence, covered in the players group.

## 1. Open the Exemption list

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=generate
Capture: highlight=`role=button[name="Choose players"]`

- **Tap:** On the **Exemption list · N** card, tap **Choose players** (it reads **Edit list** once someone is on it).
- **Happens:** The **Exemption list** picker opens with a search box, a level filter and a tile per roster player.
- **Check:** The card's line reads "Generate Queue leaves these players out. They stay on the roster, and you can still put them in a match yourself."

## 2. Pick the player to leave out

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=generate
Capture: setup=`role=button[name="Choose players"]`; highlight=`role=dialog >> role=button[name=/^Aaron/]`

- **Tap:** Tap the player's tile.
- **Happens:** The tile is selected with the accent border and a check badge; tapping it again unselects it.
- **Check:** The footer reads "N exempt · Clear all".

## 3. Save the list

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=generate
Capture: setup=`role=dialog >> role=button[name=/^Aaron/]`; highlight=`role=button[name=/^Save list/]`

- **Tap:** Tap **Save list · N**.
- **Happens:** The player is exempt: Generate Queue leaves them out of every generated match, while their roster place, games and presence are untouched.
- **Check:** The toast reads "NAME added to the exemption list" and a chip with their picture sits on the card.

## 4. Generate and confirm they are left out

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=generate
Capture: setup=`role=button[name=/^Save list/]`; setup=`role=group[name="How many matches?"] >> role=button[name="2"]`; highlight=`role=button[name="Generate 2 matches"]`

- **Tap:** Pick a count and tap **Generate N matches**.
- **Happens:** ROTRA drafts matches from the other available players only.
- **Check:** No draft tile shows the exempt player; they can still be added by hand from Add match, Make match or Suggest.

## 5. Set the player free again

Screen: Q-AUTO
Route: /sessions/s-tonight?tab=generate
Capture: setup=`role=button[name="Generate 2 matches"]`; highlight=`role=button[name=/^Take .* off the exemption list/]`

- **Tap:** Tap the × on the player's chip (or open **Edit list** and unselect them, then **Save list**).
- **Happens:** The player comes off the list and is available to Generate Queue again from the next generation.
- **Check:** The toast reads "NAME taken off the exemption list" and the card count goes down.
