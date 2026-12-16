# Editing player profiles

Group: players
Slug: edit-player-profile
Audience: Queue Master
Summary: Change the name, nickname, picture, level and contact details your club keeps for a guest or an unclaimed player, and set a club nickname for a registered one.
Next: manage-players
Status: published
Sources: docs/business_logic/product/queue/modules/players/README.md#guests-and-incomplete-profiles, docs/business_logic/product/queue/modules/players/README.md#levels, docs/screens/product/modules/queue/players-roster.md#q-saved-players--club-player-list, docs/screens/product/dialogs.md#d-edit-live-player--edit-player-during-a-session

Your club owns the details of its guests and unclaimed players, and they prefill the player's registration. A registered player owns their own details; the one thing you set on them is a club nickname.

## 1. Open the player's profile

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: highlight=`role=button[name=/Unclaimed. Open profile/] >> nth=0`

- **Tap:** Tap a guest's or an unclaimed player's card.
- **Happens:** The profile dialog opens with their picture, name, identity chip and level badge.
- **Check:** The footer shows **Edit details**.

## 2. Tap Edit details

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=button[name=/Unclaimed. Open profile/] >> nth=0`; highlight=`role=button[name="Edit details"]`

- **Tap:** Tap **Edit details**.
- **Happens:** The sheet opens with **Profile picture**, Full or display name, Nickname, **Level for this club**, Email and **Gender (optional)**; an unclaimed player also has Phone, Playing style, Experience and Links.
- **Check:** An email already on file is read-only ("On file and kept private. It can't be changed here. Wrong email? Delete this player and add them again."), and a phone on file reads "Not their number? Ask ROTRA to change it."

## 3. Change the picture

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=button[name="Edit details"]`; highlight=`role=button[name="Upload photo"]`

- **Tap:** Tap **Upload photo** (any image up to 4 MB), or **Choose a character**, or **Remove** to go back to initials; **Use previous picture** swaps the current and the previous photo.
- **Happens:** The picture changes at once, before you save, with the toast "Picture updated · NAME" (or "Using initials · NAME", "Previous picture restored · NAME").
- **Check:** The new picture shows wherever this player appears in your club, the public session page included under its masking rules; only the current and the previous photo are kept.

## 4. Edit the details and tap Save details

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: highlight=`role=button[name="Save details"]`

- **Tap:** Change the name, nickname, **Level for this club** or **Gender (optional)**, then tap **Save details**.
- **Happens:** The toast reads "Details saved · NAME" and the profile dialog returns.
- **Check:** The card shows the new level; a level set later in a session wins when it is newer. These details fill in the player's registration, where they can change them.

## 5. Give a registered player a club nickname

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=button[name="Cancel"]`; setup=`role=button[name="Close"]`; setup=`role=button[name=/Registered. Open profile/] >> nth=0`; highlight=`role=button[name="Club nickname"]`

- **Tap:** On a registered player's profile, tap **Club nickname**, type it in **Club nickname (optional)** and tap **Save nickname**.
- **Happens:** The toast reads "Club nickname saved · NAME" (saving it empty: "Club nickname removed · NAME"); the console, roster and Saved players now name the player by it.
- **Check:** Only your club sees it; the public session page, Match history, finished-session results, leaderboards and share images keep the nickname on the player's ROTRA account. It never changes their account.
