# Managing players: status, merge, archive, gender

Group: players
Slug: manage-players
Audience: Queue Master
Summary: See each saved player's status, move a duplicate guest into the right record, set a gender, and remove a player from your club.
Next: set-up-session
Status: published
Sources: docs/business_logic/product/queue/modules/players/README.md#identity-states, docs/business_logic/product/queue/modules/players/README.md#guests-and-incomplete-profiles, docs/screens/product/modules/queue/players-roster.md#q-saved-players--club-player-list, docs/screens/product/dialogs.md#d-delete-player--delete-saved-player, docs/mvp/decisions/2026-11-19.md#d-2026-11-19-01

Saved players is not a membership list and never combines two people on its own. Every change here is yours, one player at a time.

## 1. Check a player's status

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: highlight=`role=combobox[name="Right now"]`

- **Tap:** Use the **Account** filter (Everyone, Registered, Unclaimed, Details required, Guest) and the **Right now** filter (Anyone, Playing now, At the session, not playing, In the live session).
- **Happens:** The results line reads "Showing N of M · SESSION is live" (or "· No session is live right now", with the live options disabled).
- **Check:** Each card's footer chip gives the identity (**Registered**, **Unclaimed**, **Details required**, **Guest**, **Lookup pending**), and cards of players in the live session read "● Playing · Court 1" or "● At the session".

## 2. Merge a duplicate guest: add the email

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=combobox[name="Account"]`; setup=`role=option[name="Guest"]`; setup=`role=button[name=/Guest/] >> nth=0`; setup=`role=button[name="Edit details"]`; highlight=`label=Email (optional)`

- **Tap:** Open the duplicate guest's profile, tap **Edit details**, type the email that already belongs to the other saved player and tap **Save details**.
- **Happens:** Because that email is already one of your saved players, the sheet **Same person as NAME?** opens: "That email is already NAME in your saved players." and "GUEST's slots, games and payments here move to that record, and GUEST is removed from your saved players."
- **Check:** This is the only way to combine two records; there is no Link or merge-by-name button.

## 3. Tap Move to NAME

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`fill:label=Email (optional)=name@example.com`; setup=`role=button[name="Save details"]`; highlight=`role=button[name=/^Move to /]`

- **Tap:** Tap **Move to NAME** (or **Back** to keep both records).
- **Happens:** The guest's slots in live and upcoming sessions, their waitlist spots, games and payments move into that player's record; the guest leaves Saved players and the other player's profile opens with the toast "Moved to NAME".
- **Check:** Finished history stays on the hidden record, and a slot both held in one live session is refused.

## 4. Set a gender

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=button[name="Close"]`; setup=`role=button[name=/Unclaimed/] >> nth=0`; setup=`role=button[name="Edit details"]`; highlight=`role=group[name="Gender"]`

- **Tap:** In **Edit details**, pick **Male**, **Female** or **Not given** under **Gender (optional)**, then tap **Save details**.
- **Happens:** The profile's **Gender** row shows your pick; the hint explains "Sets the match category: Men's, Women's, Mixed or Genderless. Matches with a player whose gender isn't given count as Genderless."
- **Check:** A registered player's gender comes from their account and can't be changed here; their row reads "Not given yet · ROTRA reminds them to add it" until they add it.

## 5. Remove a player from your club

Screen: Q-SAVED-PLAYERS
Route: /saved-players
Capture: setup=`role=button[name="Close"]`; setup=`role=button[name=/Guest/] >> nth=0`; highlight=`role=button[name="Delete player"]`

- **Tap:** In the profile dialog's footer, tap **Delete player**.
- **Happens:** Outside the Active Session the player is deleted at once with the toast "NAME deleted"; in the Active Session the dialog **Delete NAME?** asks first (**Keep player** / **Delete player**), and a player on court or playing gets "Can't delete NAME yet" until that match is finished or substituted.
- **Check:** They leave Saved players, its counts and Add player, and their slots in prepared and upcoming sessions are released. Finished sessions, results and their ROTRA profile and rank are untouched, and adding a linked player again restores the same saved player.

Note: The Queue app has no Archive for saved players; the players module defines **Delete player** (removes the player from this club only, history kept), so this tutorial covers that under "archive". Archive and Restore exist in Admin only.
