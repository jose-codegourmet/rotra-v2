# Adding players to your club

Group: players
Slug: add-saved-players
Audience: Queue Master
Summary: Add a ROTRA player or a new person to your club's Saved players without putting them in a session.
Next: player-kinds
Status: published
Sources: docs/business_logic/product/queue/modules/players/README.md#entry-and-identity, docs/business_logic/product/queue/modules/players/README.md#identity-states, docs/screens/product/modules/queue/players-roster.md#q-saved-players--club-player-list, docs/screens/product/modules/queue/players-roster.md#q-add-player--searchadd-to-roster

Saved players is the list of everyone your club has played with. Adding someone here saves them for next time; it does not give them a slot in any session.

## 1. Open Saved players

Screen: Q-HOME
Route: /
Capture: setup@375=`role=button[name="Menu"]`; highlight=`role=link[name=/^Saved players/]`

- **Tap:** Tap **Saved players** in the sidebar.
- **Happens:** The Saved players list opens with the line "N players this club has played with".
- **Check:** The header reads **Saved players** and the statistics cards start with **Total players**.

## 2. Tap Add player

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup@375=`role=link[name=/^Saved players/]`; highlight=`role=button[name="Add player"]`

- **Tap:** Tap **Add player** in the page header.
- **Happens:** The **Add player** sheet opens with "Adding to your saved players. They won't be added to a session."
- **Check:** The sheet has two tabs, **Player Information** and **New player**; there is no Saved players tab, because everyone there is already saved.

## 3. Find a ROTRA player by RTR ID or email

Screen: Q-ADD-PLAYER
Route: /saved-players
Capture: setup=`role=button[name="Add player"]`; highlight=`role=searchbox[name="Search Player Information"]`

- **Tap:** On the **Player Information** tab, type the player's full RTR ID or full email in **Search Player Information**.
- **Happens:** ROTRA lists the one player with that RTR ID or email, with their name, RTR ID and rank. Part of a name or nickname also finds players, except an **Always private** player, who is found only by their exact RTR ID or exact email. A player with **Hide me from Player Information** on is never found.
- **Check:** The row shows the player you expect. If it says "NAME is already in your saved players.", they are saved already.

## 4. Save the player

Screen: Q-ADD-PLAYER
Route: /saved-players
Capture: setup=`fill:role=searchbox[name="Search Player Information"]=RTR-PH-MNL-052126-0100`; highlight=`role=dialog >> role=button[name=/^Gretchen/]`
Note: In the app, tapping a registered player's row saves them right away at their Player Information level; the Player Information tab has no Level for this club or Save player button (New player has both).

- **Tap:** Tap the player's row, keep or set **Level for this club (optional)**, then tap **Save player**.
- **Happens:** The player is saved to your club with that level, the toast reads "NAME saved · LEVEL", and the sheet stays open and cleared for the next one.
- **Check:** The header count and the statistics cards go up, and the footer button now reads **Done**.

## 5. Add someone new

Screen: Q-ADD-PLAYER
Route: /saved-players
Capture: setup=`role=dialog >> role=button[name=/^Gretchen/]`; setup=`role=radio[name="New player"]`; setup=`fill:role=textbox[name="Full or display name"]=Pat Reyes`; highlight=`role=button[name="Save player"]`

- **Tap:** Open the **New player** tab, type their **Full or display name** (required), add a nickname, email, social link, phone, gender and **Level for this club (optional)** if you have them, then tap **Save player**.
- **Happens:** With an email or a social link they are saved as an **unclaimed** player and get an RTR ID (toast "NAME saved · unclaimed · RTR-…"); with neither they are saved as a **guest** (toast "NAME saved as a guest").
- **Check:** An email that already belongs to one of your saved players is refused with "That email is already NAME in your saved players."; same-name guests are kept separate.

## 6. Tap Done

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=button[name="Save player"]`; highlight=`role=button[name="Done"]`

- **Tap:** Tap **Done** to close the sheet.
- **Happens:** The new players appear in the A–Z list under their letter.
- **Check:** Each card carries an identity chip, **Registered**, **Unclaimed** or **Guest**, and "Added by the club" under the name.
