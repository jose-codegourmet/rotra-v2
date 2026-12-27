# Queue generation and dispatch

**Last verified:** 2026-12-15 for [Prepared matches](#prepared-matches) (#1218); 2026-12-03 for fair share over Exhaustion, substituted-in games in a row ([D-2026-12-03-02](../../../../../mvp/decisions/2026-12-03.md#d-2026-12-03-02)); 2026-11-27 for Win chance and Even game ([D-2026-11-27-02](../../../../../mvp/decisions/2026-11-27.md#d-2026-11-27-02)); 2026-11-25 for Match making factors and Almost done in Plan Ahead ([D-2026-11-25-01](../../../../../mvp/decisions/2026-11-25.md#d-2026-11-25-01), [D-2026-11-25-02](../../../../../mvp/decisions/2026-11-25.md#d-2026-11-25-02); mockup only); 2026-11-11 for Bagging mode ([D-2026-11-11-11](../../../../../mvp/decisions/2026-11-11.md#d-2026-11-11-11), #739); 2026-11-06 for the rest.

**Status:** Confirmed v1 target rules. Updated October 26, 2026 to match the [ROTRA Queue prototype](../../../../../../apps/mockup/queue-app/rotra-queue.html). Updated November 6, 2026 for the owner's On court step and the Auto Queue / Manual Queue court switch ([log](../../../../../mockup-changes/2026-11-06-queue-on-court-and-sub-credit.md)).

> **Name change, November 6, 2026.** The draft generator was formerly called Auto Queue; renamed **Generate matches** on 2026-11-06. **Auto Queue** now names the court-fill switch ([below](#auto-queue-and-manual-queue-court-filling)). Code names (`AutoQueueMode`, `AutoQueueCount`, screen ID `Q-AUTO`) are unchanged for now.

## Ways to add waiting matches

| Choice | Behavior | Origin | Protected from Regenerate |
|---|---|---|---|
| Add match (manual) | Operator picks format and fills every Team A / Team B slot | Manual | Yes |
| Make match | Operator taps players in the Players view; ROTRA picks the format from the count; the operator confirms the teams in pick order or after Arrange to balance (by level) | Manual | Yes |
| Suggest | ROTRA proposes **one** lineup with a reason; operator adds it, replaces players in it, generates it again, or clears it and picks the players by hand | Suggested | No, unless edited |
| Generate matches | Generates alternative drafts; the Queue Master selects and explicitly adds them to the Main Queue | Auto | No |

Editing any waiting match makes it **Manual and protected**, and that includes switching two players between teams. Accepting a suggestion without edits keeps it unprotected, like transferred Generate matches output. A suggestion whose players were switched or replaced, or that was cleared and filled by hand, before it was added goes in protected.

**Switching sides.** Until **Start match**, the operator can move a player to the other team by swapping them with a player there. That includes a match that is On court (placed but not started). Team sizes stay the same, so a 1v2 stays 1v2. Swapping two teammates changes nothing. Once a match is Playing its teams are fixed. A change during play goes through a substitution.

All choices require the operator to confirm **Start match**. Nothing starts by itself when a court frees up, in Manual Queue or Auto Queue. Saving a lineup never takes a court; **putting a match on court** does (see [On court](../matches/README.md#lifecycle)).

### Make match

Selected-player count sets the format: 2 → singles, 3 → 1v2, 4 → doubles, 6 → 3v3, 8 → 4v4, 10 → 5v5. Other counts cannot make a match. Singles or doubles cannot be made when that format is off for the session. Teams are balanced by assigned level:

- Doubles: the pairing with the smallest difference in summed levels.
- Singles: higher level vs lower level. 1v2: the highest level alone against the next two.
- 3v3, 4v4, 5v5: sorted by level and dealt A, B, B, A, A, B, B, A, …

Confirmation (owner request, November 9, 2026): Make match first shows the teams on a court in **pick order** (the first picks are Team A), with each player's games played and skill level and each team's summed level. The balancing above is applied only when the operator taps **Arrange to balance**; the operator can also add the match in pick order. Nothing is added until the operator confirms. The match goes to the end of the queue.

### Manual editor

- Format buttons show the enabled standard formats plus all fun formats. The editor opens on Doubles if on, else Singles, else 3v3.
- Team sizes are fixed by the format. Every slot must be filled, and a player can take only one slot per match.
- A player who is playing now, or not present, can be placed in a later match. That match cannot start until they are free and present.

## Shared waiting list

There is **one queue for the session**, not one per court.

- Queue position is a **suggestion, not a rule**. Any waiting match that is ready can go on court, whatever its place.
- A free court proposes the **next eligible** match: the first ready match in queue order. If earlier matches were skipped, the court says why ("Skipped #1: Jom is playing on Court 2"). **Pick another** lists every waiting match with its status, and any ready one can be put on court there.
- Blocked matches keep their place.
- The operator reorders by dragging a match's handle (arrow keys on the handle do the same from the keyboard), and can remove a waiting match. Removing it records no game. **Clear queue** (owner request, November 9, 2026), after a confirmation, removes every waiting match at once, manual and automatic; On court, Playing and finished matches are untouched and no game is recorded.

### Match status

| Status | Kind | Example |
|---|---|---|
| Ready to start | Eligible | — |
| Needs attention | Broken lineup | "Lineup is incomplete"; "Kat and Jo are not present" |
| Blocked | Temporary; resolves itself | "Migs is playing on Court 1"; "Migs is on Court 1" (an On court match) |
| Waiting for courts | Temporary | "Waiting for a free court"; "Needs two free courts" (5v5) |

A player may appear in multiple waiting matches but can never be in two On court or Playing matches at once.

## Prepared matches

**Owner decision, December 15, 2026 ([D-2026-12-15-04](../../../../../mvp/decisions/2026-12-15.md#d-2026-12-15-04), #1218; [log](../../../../../mockup-changes/2026-12-15-queue-prepared-matches.md)).** While a session is in Preparation, the Queue Master can line up matches in its Main Queue, in Preparation's **Main Queue** tab. A prepared match is an ordinary waiting match; there is no separate list and no extra session state.

- **Same actions as live:** Add match, Suggest, Generate matches, edit, switch sides, reorder, remove, Clear queue. Regenerate and Plan Ahead are not offered.
- **Who can be picked:** every player on the confirmed roster, marked present or not; nobody from the waitlist. By hand, a player may be in more than one prepared match.
- **Suggest and Generate matches** use the whole confirmed roster, present or not. They leave out players already in a prepared match and players without a level. When too few are left: "Not enough free players."
- **No courts before Start:** nothing can be put on a court or started, and Auto Queue places nothing.
- **At Start session** the matches are already in the Main Queue, in the same order, each one once. Nothing is added, dropped or changed, so starting again after a lost reply adds nothing twice.
- **The live checks begin at Start.** A prepared match with someone who isn't present, withdrew or was moved to the waitlist is still in the queue and shows **Needs attention** until the Queue Master fixes it. Before Start only an incomplete lineup or someone no longer on the roster needs attention.
- **Private until Start:** prepared matches, and anything counted from them, show only to the club account. The session page, My night and the match page show nothing of them.
- **Cancel session** removes them. **Back to preparation** removes waiting matches, as before.

## Pairing presets

The club selects one preset for the session and displays it for transparency. These are default styles, not restrictions on operator judgment.

| Mode | Intended experience |
|---|---|
| Chill | Aim for roughly 30% easy games per player across the session |
| Fair | Mainly level-matched games, with roughly 10% easy games |
| Hard | Permit demanding runs, including 2–3 consecutive games |

An easy game means the player's **team is favored to win**, whether because of partner strength or weaker opponents. Percentages are flexible goals, not guaranteed quotas.

Balanced teams matter, but reaching the minimum-game target takes priority over mode preferences. In Generate matches this is the fair-share step of the [Exhaustion rule](#match-making-factors): a player below their fair share of the minimum, for the time they have been Present, is not held back as exhausted ([D-2026-12-03-02](../../../../../mvp/decisions/2026-12-03.md#d-2026-12-03-02)). A bagging pair ([below](#bagging-mode-and-bagging-pairs)) overrides fairness and level balance for its games when Bagging mode is on. Automatic generation uses present players (before Start, the [confirmed roster](#prepared-matches)) and the enabled singles/doubles formats; only Plan Ahead initially includes players currently playing. Fun formats are never generated.

### Match making factors

**Owner decision, November 25, 2026 ([D-2026-11-25-01](../../../../../mvp/decisions/2026-11-25.md#d-2026-11-25-01); built in the mock app and real mode, `@rotra/data` match/matchMaking.rules.ts; [log](../../../../../mockup-changes/2026-11-25-queue-match-making-factors.md)).** Generate matches picks each draft with three checks, in this priority order. It is a **ladder, not a points score**: a higher check always wins over a lower one. It applies in all five tabs, Catch Up included.

1. **Whose turn** (fair turns win over close games).
   - Each tab's own order, as before: load = games played plus planned (earlier drafts in this batch and kept drafts), with longest wait or rest breaking ties; Longest Wait puts the most matches rested first; Catch Up puts players below the target first; Plan Ahead breaks ties by the soonest free.
   - **Exhaustion rule:** a player who has played **2 games in a row** sits out at least one before Generate matches picks them again. **Hard** mode allows **3**. A player with a [handicap tonight](../players/README.md#handicap-tonight) is exhausted one game sooner (1, Hard 2).
   - **In a row** is a streak of the player's matches (completed, On court or Playing) with no match started in between that they sat out. A match that started after one of their games ended and before their next one began, without them, resets the streak. A match that starts on another court while they are still playing is not a match they sat out. Invalid matches don't add to the streak.
   - **A match the player was substituted into counts toward the streak**, with or without credit for the game, from that match's start ([D-2026-12-03-02](../../../../../mvp/decisions/2026-12-03.md#d-2026-12-03-02)). A player who has just played is not rested, whoever the game counted for.
   - **Below fair share beats Exhaustion** ([D-2026-12-03-02](../../../../../mvp/decisions/2026-12-03.md#d-2026-12-03-02)). An exhausted player whose games are below their **fair share** is ranked as rested.
     - Fair share = session minimum × minutes Present so far ÷ session minutes, not rounded down. Games = counted games, plus a game in progress (On court or Playing: it counts toward the streak, so it counts here too; this matters in Plan Ahead, whose pool has players still on a court), plus the games this batch already plans for them (waiting matches, kept drafts and earlier drafts).
     - It is measured against the time Present so far, not the full-night minimum; with the full-night number the Exhaustion rule would almost never apply.
     - An exhausted player at or above fair share still waits behind rested players.
     - **Limit:** minutes Present run from the later of the session start and the player's last Present on. A player who left and came back is measured from their return only, so their share is undercounted and they get this priority later than a true count would give. The roster keeps no presence history.
     - One shared rule, `match/restedForTurn`, in TypeScript and Go, with shared cases.
   - Within one batch, drafts are taken in order: a player in a draft adds one to their streak, and a player left out of a draft counts as sitting it out.
   - When there are too few players otherwise, rested players are used first, and exhausted players (at or above fair share) only to make the match possible.
2. **Fresh faces.** A player is not put with or against anyone they partnered or faced in either of **their last 2 games**: completed, On court or Playing, and earlier drafts in this batch. A **strong avoid**, inside Whose turn: the players more due than the last one Whose turn would pick always play; among the players tied with that last one, Generate matches takes the first group with no repeat. Only when no such group exists does it keep the repeat. A [bagging pair](#bagging-mode-and-bagging-pairs) still wins over Fresh faces for that pair.
3. **Even game.** Teams are split by each player's [Win chance](#win-chance) form rating (level, club win rate, best day, leaderboard, tonight's results and Upsets, games in a row, handicap), so the split is the one closest to 50% ([D-2026-11-27-02](../../../../../mvp/decisions/2026-11-27.md#d-2026-11-27-02); before that, level plus tonight's results only). Doubles takes the split with the smallest difference in summed ratings. **Chill** (about 30%) and **Fair** (about 10%) still pick the most uneven split on purpose for an easy game, as before.

**Reason line.** Each draft tile says what drove it, in a few words: the bagging pair ("Bagging pair: A and B are partners") or Whose turn ("Rested N matches" when everyone in it rested at least one match, otherwise "Fewest games", "Longest wait" or, in Catch Up, "Below N games"; "Not enough rested players" when an exhausted player had to be used), then Fresh faces when it mattered ("Avoided repeat partners", "Avoided repeat opponents", or "Couldn't avoid a repeat"), joined by " · ". Example: "Rested 2 matches · Avoided repeat partners". A draft with a player still on court shows its "Waits for Court N" line instead, as before.

Auto Queue (court filling), Main Queue regeneration, Add match and Make match are unchanged; Make match's Arrange to balance still uses the assigned level. Suggest picks its players as before but splits its teams by the same Win chance form rating ([D-2026-11-27-02](../../../../../mvp/decisions/2026-11-27.md#d-2026-11-27-02)).

### Win chance

**Owner decision, November 27, 2026 ([D-2026-11-27-02](../../../../../mvp/decisions/2026-11-27.md#d-2026-11-27-02); built in the mockup, the mock app and real mode, `@rotra/data` match/winChance.rules.ts; [log](../../../../../mockup-changes/2026-11-27-queue-win-chance.md)).** Every Queue Master match card shows each pair's **Win chance**; the two percents add up to 100. A pair at 65% or more is **Favored** (accent colour). A completed match the Favored pair lost is marked **Upset**. These cards are Queue Master only, and Win chance is never on the public page, in results or in exports. Finished games in ROTRA Player show it since [D-2026-11-27-03](../../../../../mvp/decisions/2026-11-27.md#d-2026-11-27-03) ([rules there](../../../player-information/README.md#win-chance)).

Each player has a form rating in level steps (Beginner Low = 0 … Advanced High = 8; no level = 4):

| Signal | Adjustment | Cap |
|---|---|---|
| Club win rate | (win rate − 50%) × 2 | ±1 |
| Guest, or fewer than 10 decided games at the club | Counts as 50% | |
| Best day | +0.25 when the session is on the weekday of their highest win rate (3 games at least) | |
| Club leaderboard place | +0.25 top quarter, −0.25 bottom quarter | |
| Leaderboard direction | +0.25 rising, −0.25 falling | |
| Tonight's results | 0.25 × (wins − losses) | ±1 |
| Upsets tonight | +0.25 per Upset win, −0.25 per Upset loss | ±0.5 |
| Games in a row before the match | −0.25 each | −0.5 |
| Handicap tonight | −0.5 | |

A team is the average of its players. **Win chance = 1 ÷ (1 + 10^((opponents − own team) ÷ 2))**, kept between 5% and 95% (the awards curve). A completed or invalid match is read from the first five rows only, so its Upset mark never moves later; nothing is stored on the match.

**Real mode today:** club win rate and best day come from the club's finalized sessions. Leaderboard place and direction are 0 until rank calculation is real (rank math is still [open](../../../open-decisions.md)). The mockup and the mock app use sample history per player.

### Previous prototype reference heuristic

> **Replaced for Generate matches** by [Match making factors](#match-making-factors) (D-2026-11-25-01, November 25, 2026). Kept as history; Main Queue regeneration (`generate` in the mockup) still uses steps 1–5.

The earlier single-batch prototype used this heuristic; it is not the approved Generate matches load or tie rule. It shows the intent; the exact strength model and pairing weights remain [open](../../../open-decisions.md).

1. Each present player has a load: games completed, plus 0.9 × waiting matches they are already in (not counted in Hard mode, which allows back-to-back games), plus a small random tie-breaker.
2. With both formats on, each run of three matches is two doubles then one singles (doubles only when at least 4 players are present).
3. Pick the lowest-load players for the match, then raise their load by one.
4. Split teams by the smallest level difference. In Chill (about 30% of the time) and Fair (about 10%), deliberately pick the most uneven split instead, to create an easy game.
5. A player with no level counts as a mid level.

Errors are explained, not hidden: "Singles and doubles are both off for this session" or "Only N players are present. Doubles needs 4."

### Suggest

The suggestion explains why: who is below the minimum (with games/target), or that everyone has met it and these players have the fewest games. Teams are split by assigned level to suit the mode. The suggestion text gives no win probabilities; the match cards carry the [Win chance](#win-chance) chips.

**Generate again** draws a different fair lineup (every slot filled, no longer counted as edited). **Clear** empties every slot and keeps the format (doubles 2 + 2, singles 1 + 1); the operator picks each player by hand, and the suggestion can't be added until every slot is filled (owner, December 14, 2026; [log](../../../../../mockup-changes/2026-12-14-queue-suggest-generate-again-clear.md)).

### Generate matches workspace

Formerly called Auto Queue; renamed 2026-11-06. The Main Queue is the shared accepted waiting list. Generate matches holds separate alternative drafts in five tabs: Available Players, Plan Ahead, Longest Wait, Fewest Games and Catch Up. Generate on request after choosing 2, 3, 4 or 6 matches; no count is preselected. Available means present, not in play at generation and **not already in any waiting match in the Main Queue**; only Plan Ahead includes players in play, identified as dependencies, and only those whose court's **expected finish** is Finishing soon, Could end any time or Running long, or whose court the Queue Master switched to **Almost done** ([matches › Almost done](../matches/README.md#almost-done), [D-2026-11-25-02](../../../../../mvp/decisions/2026-11-25.md#d-2026-11-25-02): 0 minutes left, whatever the time estimate) (from the scoring mode's typical and long match lengths and the minutes played); players on a court still mid-game or Getting ready are left out. Plan Ahead ranks free players and those finishing-soon players together by load; ties go to the soonest free (expected minutes left: the typical length minus the minutes played, 0 for free players, for a match past its typical length and for an Almost done court). This is an estimate from time only; ROTRA has no live score (mockup, November 23, 2026; [log](../../../../../mockup-changes/2026-11-23-queue-plan-ahead-court-finish.md)). A player who is already queued is never available in any tab ([D-2026-11-13-07](../../../../../mvp/decisions/2026-11-13.md#d-2026-11-13-07)). When too few players are free, Generate makes only as many matches as they allow and says how many players were left out because they are already in the Main Queue. Repeated appearances across drafts in the same batch are allowed; a player cannot be in two On court or Playing matches at once.

Generation accounts for earlier drafts within its batch as planned load (players in the Main Queue are left out, so their queued matches add no load to the drafts). Longest Wait and Fewest Games use that load with longest wait and stable player order for ties. Catch Up uses an explicitly chosen target for completed games, prioritizes players below it, and fills from eligible players with the lowest planned load. It stops when the target is met in the plan, the chosen batch limit is reached, or no valid match can make progress; show the reason. This target is not the session minimum. Played counts follow existing completed-match rules plus the Queue Master's games played adjustment ([players › Games played override](../players/README.md#games-played-override-717), #717); queued counts derive from current Main Queue waiting matches. A draft is not a completed result and alternative tabs do not increase the Main Queue count. Existing team-balancing heuristics are prototype references, not newly approved pairing weights.

Selections persist across tabs in selection order. Review that order before adding selected drafts to the Main Queue. Add all applies to the current tab. Clear this tab and Generate again act on drafts; Replace unselected preserves selected drafts, and Remove unselected removes the others. A Main Queue change makes existing drafts stale without hiding them; revalidate on transfer and show conflicts for attention. A draft cannot be transferred twice; a distinct intentional rematch is allowed. Main Queue regeneration remains a separate control and retains its existing protected-manual rules.

### Bagging mode and bagging pairs

**Owner decisions, November 11, 2026 ([D-2026-11-11-11](../../../../../mvp/decisions/2026-11-11.md#d-2026-11-11-11), #739; [log](../../../../../mockup-changes/2026-11-11-queue-bagging-mode.md)).** Bagging mode lets the Queue Master keep two players together as partners when Generate matches drafts doubles.

- **One switch for the session.** **Bagging mode** is a session-wide switch in the Generate matches workspace, off by default. It exists for **doubles only**: with no doubles in the session the switch is not offered. Only the Queue Master uses it. Switching it off keeps the pairs list; Generate matches then ignores it.
- **Bagging pairs list.** While the switch is on, the Queue Master keeps a list of pairs. A pair is two **present** roster players. A player is in **one pair at a time**: choosing someone already paired offers to replace that pair. There is no limit on the number of pairs. A pair can be removed at any time.
- **Which games.** Each pair says which of its games it plays together: **ALL**, or chosen game numbers from 1 up to the **session minimum** (a minimum of 4 offers 1 to 4). Picking every number, or none, means ALL. A pair's game number counts **games actually played together**: the lower of the two players' games played (including the Queue Master's games played adjustment) plus 1, never drafts. A pair applies to its next game when that number is picked, or always under ALL; games past the minimum count only under ALL. On the games a pair does not apply to, the two are not required to be together, and nothing special happens when they have played fewer games.
- **What Generate matches does.** In every tab, Catch Up included, a pair that applies keeps both players on the same team as partners. If one is among the players picked and the other is free, the partner is swapped in; if both are picked, they go on the same team. An applicable pair whose players are **both free leads the next doubles draft** (owner answer, November 11, 2026). If the partner is not free (playing, away, or already in a draft), the player is generated like anyone else and the pair stays listed. The pair wins over fairness and level balance; **court capacity still wins over the pair**. The draft tile's reason reads “Bagging pair: A and B are partners”.
- **What it does not touch.** Auto Queue (court filling), Suggest, Add match and Make match (matches built by hand) ignore the list; nothing about the Main Queue, protection or regeneration changes. A pair guides drafts only.

## Auto Queue and Manual Queue (court filling)

**Owner decision, November 6, 2026.** Each session has one switch on the live console's Courts section: **Manual Queue | Auto Queue**. It starts on **Manual Queue** and can change at any time during the session. It only decides how matches get **onto** courts. Neither mode ever starts a match: the operator always taps **Start match**.

| Mode | What a free court does |
|---|---|
| Manual Queue | Shows the next eligible match (with the existing skip explanations). The operator taps **Put on court** (or **Pick another**). The match lands **On court**, not Playing |
| Auto Queue | ROTRA places the next eligible match **On court** straight away. Copy: "Free courts get the next ready match. You still start each one." The one exception is the court a result just freed: it goes to the next-match picker first (below) |

**Auto Queue fills a court when:**

- the switch is turned on: every free open court is filled now, in court order;
- a court is freed by an invalid match or **Move to another court**. A court freed by a confirmed result is offered to the next-match picker first and filled only if the operator skips (below);
- a match is added to the queue while a court is free;
- a court opens or is added.

**Auto Queue skips:**

- 5v5 matches (always placed by hand, on two courts);
- courts that are not open yet;
- a match with a player who is on court at another club right now ([D-2026-11-29-02](../../../../../mvp/decisions/2026-11-29.md#d-2026-11-29-02)): it stays in the queue and the next ready match goes on.

The operator can still place those by hand. A court whose booking has ended **is** filled: its end time is a reminder, not a stop.

**Next-match picker after every result (owner decision, November 9, 2026, #579).** In both modes, Confirm result frees the court and opens a picker for it ([screen](../../../../screens/product/modules/queue/match-control.md#q-next-match--next-match-picker-after-a-result)). The candidates are the first five waiting matches in Main Queue order that are ready for that one court (one court needed, not blocked), the same readiness check Auto Queue uses; there is no new ranking. They show one at a time in a slider, #1 first (owner request, November 9, 2026; earlier: the first two, left or right). Picking places that match **On court** (never started). **Skip for now**, or closing the picker, places nothing: Manual Queue leaves the court free, and Auto Queue then fills that court as usual. While the picker is open Auto Queue does not fill that court; other free courts are filled as before. With no ready match the picker says so and offers only Close.

**Send back to queue in Auto Queue.** The sent-back match goes to the top of the queue, and the court is refilled with the next eligible match **other than** the one just sent back.

**Turning Auto Queue off** leaves On court matches where they are.

Generate matches and Regenerate never change On court matches; they are treated like Playing ones.

## Short on players

**Owner decision, November 6, 2026.** When the present players who aren't busy can't fill every free open court
with the session's standard format (doubles 4 a court, singles 2; doubles first when both are on), the live
console says so honestly:

- **Banner** above Courts, counting all present players against the open courts: how many courts can run and
  how many sit out each game, e.g. "7 players present: enough for 1 doubles court. 3 sit out each game."
  With both formats on it can read "enough for 1 doubles court and 1 singles court"; with too few for any
  game, "3 players present: not enough for a doubles game." The banner disappears once the free players can
  fill every free open court (or no court is free).
- **Free court:** a free open court that can't get a match because too few players are free says
  **"Not enough free players."** instead of "No waiting match can go on: …" or "The queue is empty."
  **Add match** stays available.
- Generate matches, Suggest and Auto Queue only fill what is possible; their existing copy and errors are
  unchanged. Nothing here changes queue order, pairing rules or the minimum.

## Attention and regeneration

When a player is no longer available, affected queued matches show **Needs attention** with the reason, using text and icon as well as color. The operator edits the lineup to swap the player.

**Regenerate is removed from the Main Queue** (owner artifact comment, November 19, 2026; [log](../../../../../mockup-changes/2026-11-19-queue-remove-regenerate.md)). The rules below describe the old action. They stay only until the owner confirms whether anything else (Clear queue, then Generate Queue) replaces it.

Regenerate (removed from the mockup):

1. Never changes On court or Playing matches.
2. Rebuilds automatic and suggested (unprotected) waiting matches.
3. Keeps protected manual matches unless they need attention.
4. Rebuilds protected matches that need attention.
5. Puts rebuilt matches back in the queue slots of the ones they replace.

Before applying, the operator sees counts: automatic matches rebuilt, healthy manual matches kept, manual matches needing attention rebuilt, games in play untouched (On court matches count as untouched too). Regenerate is unavailable when the queue is empty or nothing would be rebuilt. If generation fails, the queue is left exactly as it was.

See [generation and dispatch flow](flow/generate-and-dispatch.md).

## Exemption list (owner, November 19, 2026; mockup only)

A Queue Session keeps an **exemption list** of roster players that Generate Queue leaves out of every generated match, in every strategy. They stay on the roster, keep their games and presence, and can still be put in a match by hand (Add match, Make match, Suggest). Taking a player off the list makes them available again. ([log](../../../../../mockup-changes/2026-11-19-queue-generate-exemption-list.md))
