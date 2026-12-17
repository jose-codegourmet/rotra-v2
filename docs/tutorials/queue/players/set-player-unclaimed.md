# Setting a player as unclaimed

Group: players
Slug: set-player-unclaimed
Audience: Queue Master
Summary: Turn a guest into an unclaimed player by adding their email in Edit details, so they get an RTR ID and their games follow them.
Next: invite-to-claim
Status: published
Sources: docs/business_logic/product/queue/modules/players/README.md#guests-and-incomplete-profiles, docs/business_logic/product/queue/modules/players/README.md#identity-states, docs/screens/product/modules/queue/players-roster.md#q-saved-players--club-player-list

A guest becomes an unclaimed player the moment you save an email for them. Check the email with the player first: a club can't change an email once it is saved.

## 1. Open the guest's profile

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=combobox[name="Account"]`; setup=`role=option[name="Guest"]`; highlight=`role=button[name=/Guest. Open profile/] >> nth=0`

- **Tap:** Filter **Account** to **Guest**, then tap the guest's card.
- **Happens:** The profile dialog opens with "Guest, no ROTRA profile".
- **Check:** The footer shows **Edit details** and **Invite**.

## 2. Tap Edit details

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=button[name=/Guest. Open profile/] >> nth=0`; highlight=`role=button[name="Edit details"]`

- **Tap:** Tap **Edit details**.
- **Happens:** The **Edit details** sheet opens with Profile picture, Full or display name, Nickname, Level for this club, Gender and **Email (optional)**.
- **Check:** The email hint reads "Add an email to save them as an unclaimed player. They get an RTR ID, and their games here follow them when they register. It can't be changed after you save. Never shown publicly." A guest has no Phone field.

## 3. Type their email

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=button[name="Edit details"]`; highlight=`label=Email (optional)`

- **Tap:** Type the player's email in **Email (optional)**.
- **Happens:** Nothing is saved yet; a badly formed email shows "Enter an email address, like name@example.com."
- **Check:** The address is exactly what the player gave you. A mistyped email can only be fixed by deleting the player and adding them again.

## 4. Tap Save details

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`fill:label=Email (optional)=faye.dimaculangan@example.com`; highlight=`role=button[name="Save details"]`
Note: The capture types the email of a player the club already saved, so the next step shows the "Same person as NAME?" question.

- **Tap:** Tap **Save details**.
- **Happens:** The toast says what happened: "Details saved · NAME · unclaimed · RTR-…" (a new RTR ID), "· already on ROTRA · RTR-…" (another club saved that email too), "· linked to their ROTRA account" (a registered player has it) or, offline, "· profile lookup after sync".
- **Check:** The profile now reads "Saved by your club with their email. Not registered with ROTRA yet", the chip is **Unclaimed**, and the Email row reads "On file and kept private".

## 5. Same person as NAME?

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=button[name="Save details"]`; highlight=`role=button[name=/^Move to /]`

- **Tap:** If the email already belongs to another of your saved players, the sheet **Same person as NAME?** opens instead; tap **Move to NAME** only when it is the same person, otherwise **Back**.
- **Happens:** Move to NAME moves the guest's slots, games and payments here into that player's record, removes the guest from Saved players and opens that player's profile with the toast "Moved to NAME".
- **Check:** Only the email decides this; two records with the same name are never combined on their own.
