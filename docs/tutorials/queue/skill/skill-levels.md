# Skill levels: what they are and how to set them

Group: skill
Slug: skill-levels
Audience: Queue Master
Summary: Understand the nine playing levels, set or reassess a player's level for this club while preparing the roster or during play, and read the level ring and its games number on the console.
Next: set-handicaps
Status: published
Sources: docs/business_logic/product/queue/modules/players/README.md#levels, docs/business_logic/product/queue/modules/players/README.md#public-participant-names, docs/business_logic/product/queue/modules/queueing/README.md#win-chance, docs/product-terms.md#5-levels-and-ranking, docs/screens/product/modules/queue/players-roster.md#q-assess--club-level-selection, docs/screens/product/modules/queue/session-console.md#q-courts--court-cards

Every player, guests included, has one of nine **playing levels**: Beginner, Intermediate or Advanced, each Low, Mid or High. You assign it; a level is required to confirm a slot. The level shows as a coloured ring around the player's picture (blue Beginner, yellow Intermediate, red Advanced, grey with no level), and on the console the small badge on that ring is the player's completed games this session. Win chance reads the level as a step from Beginner Low = 0 to Advanced High = 8 (no level counts as 4). These steps use a prepared session.

## 1. Open Roster and levels

Screen: Q-ROSTER
Route: /sessions/s-next-partial/preparation
Capture: highlight=`role=tab[name=/Roster and levels/]`; highlight@375=`role=button[name=/^Preparation section/]`

- **Tap:** Tap the **Roster and levels** tab on the preparation page.
- **Happens:** ROTRA lists every confirmed player with a level select and, under it, how the level compares with the Player Information suggestion.
- **Check:** The header reads "Confirm each player's slot and set their level for this club. You can still change a level during play.", and the skill mix bar splits the roster into Beginner, Intermediate, Advanced and No level.

## 2. Open a player's level select

Screen: Q-ASSESS
Route: /sessions/s-next-partial/preparation?tab=roster
Capture: highlight=`role=button[name=/^Level for /] >> nth=0`

- **Tap:** Tap the level select on a player's row (it is named "Level for NAME at this club").
- **Happens:** The nine options open, grouped Beginner, Intermediate and Advanced, each with Low, Mid and High; with no level yet it reads "Choose a level…".
- **Check:** When Player Information has a suggestion, the select starts at that suggestion.

## 3. Pick the level for this club

Screen: Q-ASSESS
Route: /sessions/s-next-partial/preparation?tab=roster
Capture: setup=`role=button[name=/^Level for /] >> nth=0`; highlight=`role=listbox >> role=group[name="Intermediate"] >> role=option[name="Mid"]`

- **Tap:** Tap a level, for example **Intermediate Mid**.
- **Happens:** The level is saved for this club; you may choose any level, even one far below the shared rank, and your choice stands, while the saved assessment influences the shared rank as soon as it syncs.
- **Check:** Under the select the indicator reads "Matches suggestion", "May be too high · N levels above suggestion" or "May be too low · N levels below suggestion".

## 4. Set a level when adding a player

Screen: Q-ADD-PLAYER
Route: /sessions/s-next-partial/preparation?tab=roster
Capture: setup=`role=listbox >> role=group[name="Intermediate"] >> role=option[name="Mid"]`; highlight=`role=button[name="Add player"]`

- **Tap:** Tap **Add player**, pick a saved player, a Player Information profile or a new player, and choose a level when the sheet asks for one.
- **Happens:** A player who already has a level is added in one tap; a level step appears only when they have none yet, and the slot cannot be confirmed without it.
- **Check:** The sheet refuses to add a player without a level with "Choose a level for this club before adding."

## 5. Change a level during play

Screen: Q-POOL
Route: /sessions/s-tonight?tab=roster
Capture: highlight=`role=button[name=/^Edit /] >> nth=0`

- **Tap:** After the start, tap the pencil on the player's card in the **Players** tab, then pick a new level in the **Level** line under **Tonight** and tap **Save changes**.
- **Happens:** The level changes from now on: matches on court or in the queue keep their teams, and Make match, Arrange and Generate use the new level. The toast reads "NAME: LEVEL". A level outside the session's levels warns first, and **Change anyway** saves it.
- **Check:** The **Start session?** dialog reads "Every player has a level now. You can still change a player's level during play from Edit player.", and after the start each roster card reads "LEVEL · Change it in Edit player".
