# Match start, substitutions, and permanent outcomes

**Surfaces:** `Q-DISPATCH`, `Q-CHOOSE-MATCH`, `Q-ON-COURT`, `Q-ACTIVE-MATCH`, `Q-SUBSTITUTE`, `Q-MATCH-DONE`, `Q-NEXT-MATCH`, `Q-INVALID-MATCH`, `Q-MATCH-RECORD`.

**Last verified:** 2026-11-18 for Q-MATCH-DONE and Q-MATCH-RECORD scoring modes ([D-2026-11-18-04](../../../../mvp/decisions/2026-11-18.md#d-2026-11-18-04); [log](../../../../mockup-changes/2026-11-18-queue-scoring-modes.md); mockup only: the real app still asks for two free scores until its ticket).

**Source:** [match rules](../../../../business_logic/product/queue/modules/matches/README.md). Dialog language: [shared confirmations](../../dialogs.md). **Reference:** [ROTRA Queue prototype](../../../../../apps/mockup/queue-app/rotra-queue.html).

**Owner decision, November 6, 2026** ([log](../../../../mockup-changes/2026-11-06-queue-on-court-and-sub-credit.md)): getting a match going is two steps. **Put on court** places it (status **On court**, court chip **Getting ready**); **Start match** starts it (status **Playing**). Neither the Manual Queue nor the Auto Queue mode ever starts a match.

## Q-DISPATCH — Put a waiting match on court

**Court buttons (owner artifact comment, November 19, 2026; [log](../../../../mockup-changes/2026-11-19-queue-bigger-court-buttons.md)):** in Put on court and Move match, each free court is a large tile (at least 140 px wide, 76 px tall): the court name in bold, “Free now” under it, and a round check in the corner that fills when picked; the picked tile gets the accent border and tint.

**Entry (Manual Queue, or by hand in Auto Queue):** **Put on court** on a free court, **Put on court** on a ready queue card, or the row action in Q-CHOOSE-MATCH. In Auto Queue, ROTRA places the next eligible match itself, without this sheet, on every free court except the one a result just freed: that court goes through [Q-NEXT-MATCH](#q-next-match--next-match-picker-after-a-result) first, and Auto Queue fills it only if the operator skips; 5v5 matches and courts not open yet are always placed by hand here. A court whose booking ended still gets filled; the end is a reminder.

Sheet “Put match N on court”: format chip (plus **Fun game**), Team A vs Team B as picture cards (names and levels; drag a player onto the other team to switch sides, see [switch sides](match-queue.md)), and **Court** buttons for every free court — “Choose two free courts” for 5v5 with “5v5 uses two courts as one match.” The court that opened the sheet is preselected (plus a second free court for 5v5).

If the match is blocked, the reason appears and **Put on court** is disabled. **Put on court** is also disabled until the required number of courts is chosen.

At confirmation ROTRA rechecks players and courts. If anything changed: toast “Something changed. Review the match again.” and the sheet stays open. When a player is on court at another club, the message is **“NAME is playing at another club right now.”** instead ([D-2026-11-29-02](../../../../mvp/decisions/2026-11-29.md#d-2026-11-29-02), #1222); the same message shows for a swap, Replace player, Substitute and the next-match picker. Success closes the sheet; the court now shows the match as **Getting ready** ([Q-ON-COURT](#q-on-court--getting-ready)). Repeated taps cannot place twice. Placing does not start the timer.

Offline placement uses downloaded state and durable local recording. Disconnected devices cannot guarantee global exclusivity; later conflicts are reconciled.

## Q-CHOOSE-MATCH — Pick another match for a court

Sheet for one free court. Copy: “Any ready match can go next. Queue order is a suggestion, not a rule. A match only stays locked while one of its players is still on court or isn't present.”

One row per waiting match: “#P”, teams, “FORMAT · Ready to start” or the block reason, and **Put on court** (enabled only when ready), which opens Q-DISPATCH for that court.

## Q-ON-COURT — Getting ready

**Level on dialog player cards (owner artifact comment, November 19, 2026; [log](../../../../mockup-changes/2026-11-19-queue-dialog-cards-level-ring.md)):** every match dialog's player card (Put on court, Getting ready, Playing, Suggested match, results) shows the level as the picture's ring (Beginner, Intermediate, Advanced; grey with no level) instead of a level line. The name and games count stay; hovering the card names the level, and screen readers still hear it.

**Player cards (owner artifact comment, November 19, 2026; [log](../../../../mockup-changes/2026-11-19-queue-match-card-tap-swaps.md)):** tapping a player's card opens **Replace player** for that player; tapping their picture opens their profile. Each card shows a swap icon on the right. Dragging onto the other team still switches sides.

**Entry:** **Open match** on a court card showing **Getting ready**. The card's own primary **Start match** starts the match in one tap without opening this sheet.

Sheet for “Match N · Court X” with the **Getting ready** chip:

- **Teams** with switch sides (drag a player onto the other team, as on queue cards). The teams are not fixed until Start match.
- **Replace player:** swaps one player for a present player who is not busy. This is a plain lineup change: the new player is a full participant, no game-credit question is asked, and no substitution is recorded.
- **Move to another court:** lists free open courts (two for 5v5). Disabled when none is free.
- **Send back to queue:** the match goes to the **top** of the queue and the court frees. In Auto Queue the court is then refilled with the next eligible match other than this one. A match edited here goes back as a protected manual match.
- **Swap with #P** (in the row with Replace player and Move to another court; also in the court card's ⋯ menu as “Swap with #P · Match N”): a line under the row names the incoming match and says “this match takes its place at #P in the queue”. the next waiting match that is ready for this court (first in queue order, same number of courts, counting this match's players as free) goes on the court as Getting ready, and this match takes **that match's place** in the queue (not the top). Example: Match 1 on Court 1, queue Match 3, Match 4 → after the swap Match 3 is on Court 1 and the queue is Match 1, Match 4. Disabled when no other waiting match is ready. Like Send back, a match edited while On court goes back protected. Tapping it opens a confirmation, **Swap match N with #P?**: “Match M goes on Court X, getting ready. Match N takes its place at #P in the queue. Nothing starts until you tap Start match.”, then one before/after row for **Court X**: Match N (now) → Match M (after, accent border). Each card shows the match number and both teams; every picture carries the player's games this session as a badge (as on the court drawing) and, under the short name, minutes since their last game in the queue cards' wait colors (under 10 min plain, 10–15 min warning, 16+ error). The queue slot is described in the sentence only, not drawn. Actions **Cancel** (or **Back to match** when opened from this sheet) and **Swap matches**. Confirming rechecks that the same match is still next; if not: “Something changed. Review the match again.” Success closes the sheet with the toast “Match 3 swapped onto Court 1 · getting ready · Match 1 back to #1 in the queue”.
- **Start match** (primary): one tap, because the court is already chosen. ROTRA rechecks presence and busy players. On a problem: toast “Something changed. Review the match again.” and nothing starts. Success: “Match N started on Court X”. Repeated taps cannot start twice. The minutes-played timer starts now.

If a player in this match is marked not present, the sheet and the court card show the reason and **Start match** is disabled until the lineup is fixed (Replace player) or the match is sent back.

Players in a Getting ready match are busy: other matches that include them show “NAME is on Court X”.

## Q-ACTIVE-MATCH — Playing control

**Move to a free court** (owner artifact comment, November 19, 2026; [log](../../../../mockup-changes/2026-11-19-queue-move-playing-match.md)): a playing match can move to a vacant court, from the Playing court card's ⋯ menu or a button in this dialog (disabled with “No court is free” when none is). The Move match sheet reads “Now on Court X. It keeps playing on the new court; its time doesn't restart.” Confirming returns here; toast “Match N moved from Court X to Court Y · still playing”.

**Player cards (owner artifact comment, November 19, 2026; [log](../../../../mockup-changes/2026-11-19-queue-match-card-tap-swaps.md)):** tapping a player's card opens **Change NAME?** (Substitute or Replace); tapping their picture opens their profile. Players can also be dragged onto someone in the other pair to swap partners while playing (toast “Match N: A and B swapped partners”; arrow keys do the same on a focused card). Help line: “Drag a player onto someone in the other pair to swap partners. Tap a player's card to bring in someone from outside (substitute or replace), or their picture to see their profile.”

Elapsed times here and on the court cards follow Correct Queue Time Format: “N min”, then “N h”, from 24 hours “started long time ago” (owner, November 19, 2026; [log](../../../../mockup-changes/2026-11-19-queue-correct-time-format.md)).

**Pause match** (owner artifact comment, November 19, 2026; [log](../../../../mockup-changes/2026-11-19-queue-pause-match.md)): a secondary button with a pause icon, first in the footer (before **Mark invalid** and **Match done**), and on the Playing court card above **Match done**. It takes the match back to Getting ready on the same court(s) at once, closes the sheet and toasts “Match N paused · back to Getting ready on Court X”. **Start match** starts it again with a fresh start time.

**Almost done** (owner decision, November 25, 2026, [D-2026-11-25-02](../../../../mvp/decisions/2026-11-25.md#d-2026-11-25-02); mockup only): the switch lives on the Playing court card ([session console](session-console.md)), not in this sheet. Pause match, Mark invalid and Match done all turn it off; it only counts while the match is Playing.

Sheet “Match N · Court X” with the **Playing** chip: “FORMAT · started HH:MM · M min in”, both teams with levels, one line per substitution (“Kiko replaced Jom. Neither gets credit for this game.”, or with a credit choice “Kiko replaced Jom · Kiko got the game (QM choice)”), and “The court stays in use until you confirm a winner or mark the match invalid. Closing this doesn't end the game.”

Actions: **Mark invalid** (destructive style) and **Match done** (primary). To change a player, **tap the player** (hint under the teams: “Tap a player to substitute or replace them.”): a dialog “Change NAME?” shows their face, team and match, two big choice buttons with icons — **Substitute** (“Has to leave”) and **Replace** (“Fix a mistake”) — a **View NAME's profile** link and **Back to match**. Either choice opens its picker, a compact one-column dialog: **Who's coming out?** (that player already chosen), in the Replace picker **Swap from match** (owner artifact comments, November 19, 2026; [log](../../../../mockup-changes/2026-11-19-queue-replace-swap-from-match.md): the opponents of the player coming out in this same match, each marked “Team X · opponent”; picking one makes the primary **Swap players**, the line under it reads “A and B swap places: each joins the other's partner.”, and confirming swaps the two in this match, toast “Match N: A and B swapped places”; before anyone is chosen it reads “Choose who's coming out to see who they can swap with.”), **Suggestion** (was Suggested; seven free players, fewest games first, then an **Other** tile; a player picked from All players takes the first slot), the Replace notice or **Who gets this game?**, and the actions. **Other** on 900 px and wider widens the dialog to about 75% of the screen and adds, on its own darker panel on the right, **All players** (the tile becomes **Hide**); under 900 px it opens All players as a second dialog stacked on top, always a bottom sheet (full width, docked to the bottom edge, slides up, also between 641 and 899 px), closed by picking a player, × or the backdrop. **All players** (search; skill-level filter All levels / Beginner / Intermediate / Advanced; sort Longest wait / Fewest games / Name A–Z, tapping the selected one again reverses it (Shortest wait, Most games, Name Z–A) with an arrow; pages of 24; unavailable players greyed out); every player tile in these pickers (Suggestion and All players) shows the picture with the level ring and the games badge, like the Main Queue faces, with no “N/M ·” under the name, and a free player's “rest Nm” is warning from 10 min and error from 16 (owner, November 25, 2026; [log](../../../../mockup-changes/2026-11-25-queue-picker-level-games-rest.md)); Replace shows the “Replace fixes a mistake” notice ([log](../../../../mockup-changes/2026-11-13-queue-replace-during-play.md)). No switching sides or dragging during play.

## Q-SUBSTITUTE — Mid-game replacement

Only for a **Playing** match. Sheet “Substitute in match N”, showing “Started M min ago”:

1. **Who's coming off?** — tiles for everyone in the match, each noting Team A or B.
2. **Replacement** — tiles for present players who are not in this match and not busy elsewhere (not On court or Playing); “No present player is free right now.” when none.
3. **Who gets this game?** — one choice: **Nobody** (default, the usual case) · **KIKO (coming in)** · **JOM (going off)**, with the real names. Never both. Choosing a person for a team slot replaces any earlier credit choice for that same slot. There is no automatic minute threshold; it is the Queue Master's courtesy.

**Review substitution** opens **Confirm substitution**: Out, In (with level), Team, the credit choice, and the warning. With **Nobody**: “Neither player's partial game will count toward their minimum or long-term performance.” With a person chosen, the warning says that person gets this game's count, minimum credit and win or loss for tonight, and that neither player's partial game counts toward long-term performance. Actions **Back** and **Confirm substitution**. Success returns to Q-ACTIVE-MATCH with “Kiko in for Jom”.

The choice locks when the match is done or invalid; an invalid match still gives nobody anything. The outgoing player stays on the match record. A change before Start match (Q-MANUAL while waiting, Q-ON-COURT while On court) is not a substitution and never asks this question.

## Q-MATCH-DONE — Two completion paths

**Replaced November 20, 2026 ([D-2026-11-20-02](../../../../mvp/decisions/2026-11-20.md#d-2026-11-20-02); [log](../../../../mockup-changes/2026-11-20-queue-record-games-not-ranked.md); mock app #1079, real mode #1080):** with Record games off the games are recorded as usual; only their wins stay out of the leaderboards and win rate. Match done uses the normal result sheet (winner and score); the no-result “Finish match N?” sheet is removed. The November 18 text below is what the mock app still runs.

**Record games off (owner, November 18, 2026; [D-2026-11-18-06](../../../../mvp/decisions/2026-11-18.md#d-2026-11-18-06); [log](../../../../mockup-changes/2026-11-18-queue-record-games-option.md); mock app).** Match done opens a confirmation, not the result sheet: “Finish match N?”, Team A and Team B with their names and “Games aren't recorded in this session, so no result is entered. The game still counts toward each player's games.” Actions **Cancel** and **Match done**. Nothing is validated and no winner, score or scoring mode applies. Confirming ends the match with no result: the match counts toward each player's games and the minimum like any completed match, the freed court is handled as for a recorded result (Auto Queue fill, then the next-match picker), and the toast reads “Match N done · Court X free” (no “Team A wins”). A failed save keeps the sheet open with the error and claims nothing. Open: whether Match done should still take a winner or score for the night only ([D-2026-11-18-06](../../../../mvp/decisions/2026-11-18.md#d-2026-11-18-06)). The rest of this section is for recorded sessions.

Sheet “Match N result”. Since November 18, 2026 it follows the session's [scoring mode](../../../../business_logic/product/queue/modules/matches/README.md#scoring-modes-owner-november-18-2026-mockup-only) ("""+D+"""; """+LOG+"""; mockup and mock app, #988; real mode checks 16/31 and keeps no game scores yet). The sheet line reads “· Scoring · 16/31” (the mode's label).

**One game (16/31, 16/31 no deuce, 11/21):**

Owner, November 25, 2026 ([log](../../../../mockup-changes/2026-11-25-queue-result-score-boxes.md)): no **Went to deuce** switch and no “pick the winner first” step; the score boxes show from the start.

1. **Pick the winner** — two choice cards, Team A and Team B, with names. Picking one fills its box with 31 (21 for 11/21); picking the other team after a mistake trades the two scores.
2. Two boxes, always typeable: “Team A · names” and “Team B · names”. The winner's box is green (label “· won”) and can be changed, e.g. 32 for a deuce game. Typing the scores picks the winner by itself: the higher score wins, or one box alone at 31 or more. Hint: “Game to 31. Pick the winner or type the scores; the score is optional. Past 30–30, change the green box too, like 32–30.” (the last sentence only in deuce modes; 21 and 20–20 for 11/21).
3. Only the winner's box filled is a winner-only result. **Clear score** appears once both boxes are filled.

**Best of 3 (11/21 × 3, 21 × 3):** **Pick the winner** stays on top (picking only the winner still works), then **OR**, then **Enter each game** with the hint “Best of 3 to 21. The first pair to win 2 games wins. Scores are optional.” (plus “Past 20–20, change the green box too.” in 11/21 × 3) Rows **Game 1**, **Game 2**, and **Game 3** only when games 1 and 2 were split. Each row has a Team A / Team B pick for who won the game and the same two boxes (the pick fills the winner's box with 21; typing both scores picks the game's winner); no Deuce toggle (November 25, 2026). Above the rows: “Games won · Team A 2 – 1 Team B” and “Winner: Team A · names”. The top pick follows the games. **Clear scores** appears once anything is typed.

**Review result** refuses what the mode cannot produce. The sheet stays open with an inline message; nothing is only warned:

| Problem | Message |
|---|---|
| No winner picked | “Pick the winner.” |
| Only the loser's box filled | “Enter both scores, or clear them.” |
| A score not a whole number | “Scores are whole numbers.” |
| Level score | “A game can't end level. One pair needs 31.” |
| No deuce mode, not 31 against 0–30 | “The winner has 31 and the other pair 0 to 30.” |
| 31–30 in a deuce mode | “At 30–30 the game goes to deuce: the winner needs a 2-point lead, like 32–30.” (20–20 and 22–20 for 21; a best-of-3 row is prefixed “Game 2: ”) |
| Any other unfinished deuce score | “Enter a finished game: 31 against 0 to 29, or past 30–30 a 2-point lead, like 32–30.” |
| Games disagree with the top pick | “The games say Team A won, but Team B is picked. Fix one of them.” |
| A game played has no score while others do | “Enter a score for every game played, or clear them all.” |
| A game has no winner, or nobody has 2 games | “Pick who won each game. One pair must win 2 games to decide the match.” |

A winner-only result still confirms. Scores stay optional in every mode (placeholder; see [open decisions](../../open-decisions.md)).

The review step **Confirm match result** shows Winner “Team A: names”, “Against Team B: names”, the score “31–24 (Team A–Team B)”, for a best of 3 “2–1 · 21–18, 15–21, 21–19 (Team A–Team B)”, or “No score entered”, the court(s), and the warning “This result cannot be changed after confirmation. The court will become available.” (“Both courts” for 5v5). Actions **Back to result** and **Confirm Team A wins**.

After confirmation:

- Save durably before freeing the court(s).
- Lock winner and provided scores (every game score of a best of 3) permanently, including against Admin edits.
- No Undo, Change winner, Add score later, or Reopen.
- Toast: “Team A wins match N · Court X free”. Leaderboard and game counts update.
- Offline: the toast adds “Saved on this device, waiting to sync”.

Submission timeout: first establish whether the confirmation was saved; retry the same operation, never a competing outcome.

## Q-NEXT-MATCH — Next-match picker after a result

**Owner decisions, November 9, 2026** ([log](../../../../mockup-changes/2026-11-09-queue-next-match-picker.md), issue #579):

1. **Left and right are two equal options.** Neither side is preferred; swipe or tap toward the one you want. **Superseded on November 9, 2026** by the slider below ([log](../../../../mockup-changes/2026-11-09-queue-next-match-slider.md)).
2. **Candidates** are the first five (earlier: two) waiting matches in Main Queue order that are ready for the freed court: one court needed and not blocked (the same readiness check as Auto Queue and Q-CHOOSE-MATCH). No new ranking or pairing rule.
3. **The picker opens after every confirmed result**, in both Manual Queue and Auto Queue.

**Entry:** **Confirm Team X wins** on Q-MATCH-DONE. The match becomes done as before, then this sheet opens for the freed court (the first freed court of a 5v5 match; the other freed court is handled as before). With Auto Queue on, every other free court is filled as before, but the freed court is **not**: the picker replaces the automatic fill for that court.

**Sheet “Next on Court N”:** intro “Match N is done. Pick the match that goes on next. It goes on court getting ready; you start it from the court.” **Slider** (owner request, November 9, 2026, [log](../../../../mockup-changes/2026-11-09-queue-next-match-slider.md); replaces the two-card pair): one card at a time, full width, #1 first on the left, up to five ready matches. Each card: “#P” (queue position), the format chip, **Next in line** (warn chip) on the first card, “K of N” on the right; Team A's pictures with first names, “VS”, Team B's, each picture with a game-count badge (the console's `.pf-g`, “G games played”); and a full-width primary **Pick this** (aria-label “Put match #P on Court N: Team A vs Team B”). With more than one card: **‹** / **›** arrow buttons on both sides scroll one card; mouse or pen drag scrolls the slider and snaps to the nearest card on release; touch scrolls natively with snap. While more cards are to the right, the right edge fades out (gradient mask); the fade is gone at the last card and with one card. Note under it: “Only matches that can go on right now. The number on each face is that player's games so far.” plus, with more than one, “Drag, swipe or use the arrows to see the next one. Up to 5 are shown.” Swiping never picks. Footer: **Skip for now**.

**Fullscreen on phones** ([log](../../../../mockup-changes/2026-11-09-queue-next-match-fullscreen.md)): at phone width (640 px and narrower, the same breakpoint as the bottom sheet) the sheet fills the whole screen: top 0, full height (100dvh) and width, no rounded corners, safe-area padding top and bottom, slides up from the bottom (instant under reduced motion). The header (title and Close) stays at the top and **Skip for now** is pinned to the bottom; the body between them scrolls if needed. The intro sits at the top, then the slider grows to use the free height (the card centers its content, **Pick this** at the bottom). One candidate: the same card with no arrows and no fade. None: the notice sits at the top of the body. Wide screens keep the centered dialog.

**Pick:** rechecks, then places the match **On court** (**Getting ready**, timer not started), exactly like Put on court. Toast “Match N on Court X · getting ready”. It never starts the match. If the match is no longer ready: error notice “That match is not ready any more. Pick again.”, candidates refresh, nothing is placed.

**Skip for now** (also Close, Escape and the backdrop): places nothing. Manual Queue leaves the court free. Auto Queue then fills that one court exactly as before.

| Candidates | Shows |
|---|---|
| Two to five | The slider, one card at a time, #1 first; arrows and the right-edge fade |
| One | Only that card, with no arrows, no fade and no “Drag, swipe…” note; its **Pick this** is the only pick control |
| None | Notice “No ready match for Court N right now.” and only a **Close** button (behaves as Skip). No fake option |

**Touch swipe (superseded on November 9, 2026 by the slider; swiping no longer picks):** a horizontal drag on the card pair moves it with the finger (slight tilt, at most 6 degrees). Dragging left highlights the left card (accent border, scale 1.02); dragging right highlights the right card. Release picks that side when the drag is at least 96 px (or 30 % of the pair width, whichever is smaller) and horizontal movement clearly dominates vertical (|dx| > 1.5 × |dy|); otherwise the pair snaps back in 150 ms and nothing happens. Vertical scrolling is never taken for a swipe. With reduced motion, no tilt or movement, only the highlight. Desktop (fine pointer): no drag; the two buttons pick. Keyboard: Left and Right arrow keys move focus between the two **Pick this** buttons; Enter or Space picks.

## Q-INVALID-MATCH — End without a counted game

Dialog **Mark match invalid?**: “Match N on Court X”, both teams, and “No game, win, loss, or minimum-game credit will be recorded. This decision cannot be changed.” Actions **Keep playing** (back to the match) and **Confirm invalid match** (destructive). No reason field.

Success frees all occupied courts: “Match N marked invalid · Court X free”.

## Q-MATCH-RECORD — Read-only outcome

In the [session record](results-sharing.md#q-history--session-record), each match shows “#N”, its time range, a Fun chip when relevant, both teams with the winning side highlighted “✓ Won”, the score, for a best of 3 “2–1” with every game score under it, or “No score” (or an **Invalid** chip), and “S substitutions; partial games not counted”, plus one line per substitution with a credit choice, e.g. “Kiko replaced Jom · Kiko got the game (QM choice)”.

## Acceptance examples

- Winner-only confirmation succeeds with no score values.
- 16/31: Team A picked, losing score 24 → “31–24”. 31–31, 31–30 and a losing 30 or 31 in 16/31 no deuce are refused.
- 16/31: typing 30 and 32 picks the 32 side and confirms 30–32; 31–30 and 32–31 are refused.
- 11/21 × 3: games 21–18 and 15–21 need Game 3; 2–0 shows two rows.
- Closing the score sheet before confirming does not release the court.
- A failed local write cannot display Match done or free the court.
- Invalidating a 5v5 game frees both courts and adds zero games to everyone.
- Once confirmed, even the Admin product offers no result correction.
- A ready match at #4 can be put on court while #1 is blocked.
- Putting a match on court does not start its timer; Start match does.
- In Auto Queue, a court freed by Match done shows the next ready match as Getting ready; nothing plays until Start match.
- A player in a Getting ready match cannot be put on another court (“Migs is on Court 1”).
- Send back to queue puts the match at #1 and frees the court; in Auto Queue the court gets a different match.
- Swap with the queue: Match 1 on Court 1 with queue Match 3, Match 4 → Match 3 Getting ready on Court 1, queue Match 1, Match 4.
- Replacing a player while Getting ready records no substitution and asks no credit question.
- A substitution with **Nobody** gives neither partial player anything; one with the incoming player gives them the game, the win or loss and minimum credit for the session, never long-term performance.
- An invalid match gives a credited substitute nothing.

A court before its planned start is visible but is not eligible for placement, and Auto Queue skips it. The planned end is advisory and does not prevent a new match. A player already in play remains a temporary dependency for any future lineup.
