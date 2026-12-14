# Setting handicaps

Group: skill
Slug: set-handicaps
Audience: Queue Master
Summary: Mark where a player has a handicap tonight so Generate matches rests them sooner, and clear it again.
Next: leaderboards
Status: published
Before: run-session#4
Sources: docs/business_logic/product/queue/modules/players/README.md#handicap-tonight, docs/business_logic/product/queue/modules/queueing/README.md#match-making-factors, docs/business_logic/product/queue/modules/queueing/README.md#win-chance, docs/screens/product/dialogs.md#d-edit-live-player--edit-player-during-a-session

**Handicap · tonight** is session only and Queue Master only: it clears at Session done and never shows on the public page, in the Player app, in results or in exports. A player with any handicap counts as exhausted after 1 game in a row instead of 2 (Hard mode: 2 instead of 3) in Generate matches, and their form rating for Win chance drops by 0.5. Nothing else changes. These steps use the live session started in "Running a session"; before the start the same sheet opens from the pencil on a **Roster and levels** card.

## 1. Open the Players tab

Screen: Q-POOL
Route: /sessions/s-tonight
Capture: setup=`wait:text=Live session`; highlight=`role=tab[name=/^Players/]`; highlight@375=`role=button[name=/^Console view/]`

- **Tap:** Tap the **Players** tab on the live console.
- **Happens:** ROTRA shows a card per roster player with the pencil **Edit player** on its top-right corner.
- **Check:** A player who already has a handicap shows a small warning-colour icon after their name, titled "Handicap: left knee, lower back".

## 2. Open Edit player

Screen: Q-POOL
Route: /sessions/s-tonight?tab=roster
Capture: highlight=`role=button[name=/^Edit /] >> nth=0`

- **Tap:** Tap the pencil on the player's card.
- **Happens:** The **Edit NAME** sheet opens with **Club nickname**, **Tonight** (Level, Games played, Availability) and **Handicap · tonight**; tapping the pencil never selects the card.
- **Check:** The **Handicap · tonight** section shows a front-facing figure with eleven spots and the chip **No handicap**.

## 3. Mark the spots

Screen: Q-POOL
Route: /sessions/s-tonight?tab=roster
Capture: setup=`role=button[name=/^Edit /] >> nth=0`; highlight=`role=dialog >> role=button[name="Left knee"]`

- **Tap:** Tap a spot on the figure, for example **Left knee**; tap it again to clear it.
- **Happens:** The spot fills with the warning colour and a chip appears under the figure; any number of the eleven spots (shoulders, elbows, wrists, lower back, knees, ankles) can be marked.
- **Check:** The hint reads "Tap a spot to mark it, tap again to clear. Generate matches rests NAME after 1 game in a row (Hard mode: 2). Only you see it, and it clears when the session ends."

## 4. Save the handicap

Screen: Q-POOL
Route: /sessions/s-tonight?tab=roster
Capture: setup=`role=dialog >> role=button[name="Left knee"]`; highlight=`role=dialog >> role=button[name="Save changes"]`

- **Tap:** Tap **Save changes**.
- **Happens:** The handicap is saved for tonight; presence, games played, level, results and Make match are untouched.
- **Check:** The toast reads "Changes saved · NAME" and the player's card shows the handicap icon next to their name.

## 5. Clear it when they are fine

Screen: Q-POOL
Route: /sessions/s-tonight?tab=roster
Capture: setup=`role=dialog >> role=button[name="Save changes"]`; setup=`role=button[name=/^Edit /] >> nth=0`; highlight=`role=dialog >> role=button[name="Left knee"]`
Note: In the app a marked spot clears when you tap it again on the figure; there is no × chip.

- **Tap:** Open **Edit player** again, tap the × on each handicap chip (or the spot itself), then **Save changes**.
- **Happens:** With no spot marked the player has **No handicap** and is rested after the usual 2 games in a row (Hard mode: 3).
- **Check:** The handicap icon is gone from the card.
