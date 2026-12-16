# Inviting players to claim their ROTRA profile

Group: players
Slug: invite-to-claim
Audience: Queue Master
Summary: Make an invite link for a guest or an unclaimed player and share it yourself, so they register and the record becomes theirs.
Next: edit-player-profile
Status: published
Sources: docs/business_logic/product/queue/modules/players/README.md#guests-and-incomplete-profiles, docs/business_logic/product/queue/modules/players/README.md#identity-states, docs/screens/product/modules/queue/players-roster.md#q-saved-players--club-player-list

ROTRA sends nothing. You make the link and hand it over in your group chat or in person. The link works once and lasts 7 days; making a new one cancels the earlier one. Making a link needs an internet connection.

## 1. Find the player

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=combobox[name="Account"]`; highlight=`role=option[name="Unclaimed"]`

- **Tap:** Filter **Account** to **Unclaimed** (or **Guest**).
- **Happens:** The list shows the players who have not registered yet.
- **Check:** Their cards end with an **Invite** button; registered players have none.

## 2. Tap Invite

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=option[name="Unclaimed"]`; highlight=`role=button[name=/^Invite /] >> nth=0`

- **Tap:** Tap **Invite** on the card (or in the profile dialog's footer).
- **Happens:** The dialog **Invite NAME to claim their profile** opens for an unclaimed player ("Your club saved them with their email. This link lets them turn that record into a ROTRA account"), or **Invite NAME to ROTRA** for a guest, and shows the invite link.
- **Check:** The hint reads "Works once and lasts 7 days. Opening Invite again makes a new link and cancels this one." Offline it says "Making an invite link needs an internet connection."

## 3. Tap Copy link

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=button[name=/^Invite /] >> nth=0`; highlight=`role=button[name="Copy link"]`

- **Tap:** Tap **Copy link**.
- **Happens:** The link is on your clipboard and the toast reads "Invite link copied".
- **Check:** Paste it to the player yourself; the link registers them for ROTRA Player and does not book a session.

## 4. Invite a guest from their profile

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=button[name="Done"]`; setup=`role=combobox[name="Account"]`; setup=`role=option[name="Guest"]`; setup=`role=button[name=/Guest. Open profile/] >> nth=0`; highlight=`role=dialog >> role=button[name="Invite"]`
Note: In the app the profile sheet's footer button reads **Invite**; the link and **Copy link** come in the next dialog.

- **Tap:** On a guest's profile dialog, under **Invite to ROTRA**, tap **Copy invite link** (or **Share** where the browser offers it).
- **Happens:** The guest's own registration link is made on the first press and reused while the dialog stays open; the toast reads "Invite link copied".
- **Check:** The section says "This record becomes theirs when they register: their games here stay with them." Nothing is merged by name; the link is the proof.

## 5. After they register

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=button[name="Close"]`; setup=`role=combobox[name="Account"]`; highlight=`role=option[name="Registered"]`

- **Tap:** Filter **Account** to **Registered** on your next visit.
- **Happens:** The player's card now carries the **Registered** chip and shows the name and nickname they chose when registering; the name and nickname you saved prefilled their form.
- **Check:** **Edit details** is gone for them (registered players own their details); their earlier valid games here count toward their history under the existing eligibility rules.
