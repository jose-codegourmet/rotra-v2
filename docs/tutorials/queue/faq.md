# FAQ

## Players and your club

### Guest, unclaimed and registered: what is the difference?
A **guest** is a name only: no email, no social link, no phone and no RTR ID. Their games stay with your club for return visits and local awards and never join an account by name. An **unclaimed** player was saved with an email or a social link: they have an RTR ID, your club keeps its own name, nickname, picture and level for them, and they are not registered yet. A **registered** player has claimed their ROTRA profile, owns their own details and is added to a session in one tap at their Player Information level.
See: [Guest, unclaimed and registered: the difference](players/player-kinds.md)

### Why does ROTRA keep unclaimed players and set up accounts for them?
One email is one person and one RTR ID, so saving a player's email lets ROTRA give them an RTR ID right away and link the same person across clubs, without waiting for them to register. The record you make is meant for them: when they register through the invite link you share, that record becomes theirs and their earlier valid games here count toward their history and ranking under the existing eligibility rules. Nothing is merged by name alone; the link, or the email, is the proof. A guest's games can only join an account the same two ways: the guest registers through their own invite link, or you add their email and they register.
See: [Inviting players to claim their ROTRA profile](players/invite-to-claim.md)

## Sessions

### Offline mode is beta: what should I expect?
Offline mode is beta and can misbehave: durable offline sync is not finished yet (see the MVP status board), so download the session before the night and keep the device you ran it on. Starting and Session done always need internet; in between, a downloaded session keeps working offline and every offline action's toast ends "Saved on this device, waiting to sync", with the top bar reading "Offline · N waiting to sync" until you reconnect, when ROTRA syncs by itself and reports "Synced N changes". When it misbehaves: do not refresh the page, sign out or clear data to fix it, because unsynced records live on that device; keep it, reconnect, and open the top-bar **Sync status** to see what is still waiting. If the device dies or the session must move, use **Club settings › This device › Export play history** and **Import play history…** on the other device. A match the server disagrees about goes to a review the Queue Master decides, and a disputed match can be marked invalid; a session whose original records cannot be recovered becomes invalid, with no official results.
See: [Running a session](sessions/run-session.md)

## Queues and matches

### Main Queue or Generate matches: which one do I use?
The **Main Queue** is the one waiting list for the whole session: every match that is ready to go on a court is in it, in an order you can drag, and free courts take their next eligible match from it. **Generate matches** is where ROTRA drafts lineups for you in five tabs (Available Players, Plan Ahead, Longest Wait, Fewest Games, Catch Up); a draft is not queued or played until you select it and add it to the Main Queue. Use the Main Queue to see, reorder, edit or put on court what is already waiting, and use Generate matches when you want ROTRA to propose the next batch; **Add match**, **Make match** and **Suggest** also add straight to the Main Queue. Nothing ever starts by itself: you still tap **Start match**.
See: [Main Queue vs Generate matches](queues/main-queue-vs-generate.md)

## Skill, balance and standings

### What is a win rate, and what does the match win chance mean?
A player's **win rate** is their wins divided by their decided games in valid standard matches (singles or doubles) in valid finished sessions; fun games, games from a not-ranked session, a slot on either side of a mid-game substitution, and invalid matches or sessions do not count. The **win chance** on your match cards is each pair's chance to win in percent, the two adding up to 100, from each player's form rating: level, club win rate, best day, leaderboard place and direction, tonight's results and Upsets, games in a row and any handicap tonight. A pair at 65% or more is **Favored**, and a completed match the Favored pair lost is an **Upset**. The win chance on your match cards is for the Queue Master only; players see one on finished games in ROTRA Player, worked out without tonight's results, games in a row or handicap, and it reads **Hidden**, with no Upset mark, when another player in the game is **Always private**. It is never on the public page, in results or in exports.
See: [Skill levels: what they are and how to set them](skill/skill-levels.md)

### How are matches balanced?
Generate matches picks each draft with three checks in a fixed order, a ladder, not a points score: **Whose turn** (fewest games, longest rest, and a player who has played 2 games in a row sits one out, 3 in Hard mode, one game sooner with a handicap tonight), then **Fresh faces** (nobody from the player's last 2 games as partner or opponent, unless no match is possible otherwise), then **Even game** (teams split by win chance so the split is the one closest to 50%). The session mode shifts the balance on purpose: Chill aims for about 30% easy games, Fair about 10%, Hard allows demanding runs. A bagging pair stays together over fairness, and **Make match › Arrange to balance** splits the players you picked by their assigned level.
See: [Setting handicaps](skill/set-handicaps.md)

### What is the skill border, and the number in it?
The coloured ring around a player's picture is their level band for this club: blue for Beginner, yellow for Intermediate, red for Advanced, and grey while they have no level. It shows on courts, queue cards, player tiles and the public page, so the colour is the one level the public ever sees. The small badge on the ring is the player's completed games this session: the same count as "G/MIN games", so a credited substitute counts and the match being played does not until Match done. Tapping the badge opens that player's games tonight.
See: [Skill levels: what they are and how to set them](skill/skill-levels.md)
