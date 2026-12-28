# Guest, unclaimed and registered: the difference

Group: players
Slug: player-kinds
Audience: Queue Master
Summary: Tell a guest, an unclaimed player and a registered player apart on Saved players, and know what each one can do.
Next: set-player-unclaimed
Status: published
Sources: docs/business_logic/product/queue/modules/players/README.md#identity-states, docs/business_logic/product/queue/modules/players/README.md#guests-and-incomplete-profiles, docs/business_logic/product/queue/modules/players/README.md#entry-and-identity, docs/screens/product/modules/queue/players-roster.md#q-saved-players--club-player-list

Every saved player is one of three kinds. A **guest** is a name only. An **unclaimed** player was saved with an email or a social link, has an RTR ID and is not registered yet. A **registered** player has claimed their ROTRA profile.

## 1. Filter Saved players by Account

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: highlight=`role=combobox[name="Account"]`

- **Tap:** Tap the **Account** filter and pick **Guest**.
- **Happens:** The list shows only guests and the results line reads "Showing N of M".
- **Check:** Every card has a grey status dot and the **Guest** chip in its footer.

## 2. Read a guest's profile

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=combobox[name="Account"]`; setup=`role=option[name="Guest"]`; highlight=`role=button[name=/Guest. Open profile/] >> nth=0`

- **Tap:** Tap a guest's card.
- **Happens:** The profile dialog opens with the line "Guest, no ROTRA profile", and under **In your club** the Email row reads "None on file".
- **Check:** A guest has no email, no social link, no phone and no RTR ID; their games stay with your club and never join an account by name.

## 3. Pick Unclaimed

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=button[name=/Guest. Open profile/] >> nth=0`; setup=`role=button[name="Close"]`; setup=`role=combobox[name="Account"]`; highlight=`role=option[name="Unclaimed"]`

- **Tap:** Pick **Unclaimed** in the **Account** filter and tap a card.
- **Happens:** The cards show an amber dot and the **Unclaimed** chip; the profile reads "Saved by your club with their email. Not registered with ROTRA yet" (or "with a social link").
- **Check:** The card shows your club's own name, nickname, picture and level for them, and the profile has an **RTR ID** copy button. Each club keeps its own details for an unclaimed player; for another club's unclaimed player, Player Information shows you the name and picture of the club that saved them first, never a level, and you still enter your own name for them.

## 4. Pick Registered

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=option[name="Unclaimed"]`; setup=`role=combobox[name="Account"]`; highlight=`role=option[name="Registered"]`

- **Tap:** Pick **Registered** in the **Account** filter and tap a card.
- **Happens:** The cards show a green dot and the **Registered** chip; the profile reads "Registered ROTRA player" with their registered city.
- **Check:** The card shows the player's own name and nickname from their ROTRA profile, not a copy you typed, and the footer has **Club nickname** instead of **Edit details**: registered players own their details.

## 5. Watch for Details required and Lookup pending

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=option[name="Registered"]`; setup=`role=combobox[name="Account"]`; highlight=`role=option[name="Details required"]`

- **Tap:** Pick **Details required** in the **Account** filter.
- **Happens:** The list shows older unclaimed records saved with a phone and no email; their profile carries the notice "Details required. An unclaimed player needs an email. Add their email in Edit details, or delete the player."
- **Check:** A card reading "Lookup after sync" is a **Lookup pending** player: you added them with an email while offline, and ROTRA links them or gives them an RTR ID when this device syncs.
