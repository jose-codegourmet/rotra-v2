# Shared match queue and generation

**Last verified:** 2026-12-15 for [before Start](#before-start-prepared-matches) (#1218); 2026-11-11 for Bagging mode in Q-AUTO ([D-2026-11-11-11](../../../../mvp/decisions/2026-11-11.md#d-2026-11-11-11)); 2026-11-06 for the rest.

> **Name change, November 6, 2026.** The draft generator was formerly called Auto Queue; renamed **Generate matches** on 2026-11-06 ([log](../../../../mockup-changes/2026-11-06-queue-on-court-and-sub-credit.md)). **Auto Queue** now names the court-fill switch on [Q-COURTS](session-console.md#q-courts--court-cards). The screen ID `Q-AUTO` and code names (`AutoQueueWorkspace`, `AutoQueueMode`, `AutoQueueCount`) are unchanged until the real-app ticket.

**Surfaces:** `Q-QUEUE`, `Q-MANUAL`, `Q-PICK-PLAYER`, `Q-SUGGEST`, `Q-AUTO`, `Q-REGENERATE`.

**Source:** [queueing business rules](../../../../business_logic/product/queue/modules/queueing/README.md). **Reference:** [ROTRA Queue prototype](../../../../../apps/mockup/queue-app/rotra-queue.html).

## Q-QUEUE — One waiting list

Header “Queued matches” with **Add match**, **Suggest**, and **Generate matches** (**Regenerate** was removed November 19, 2026, owner artifact comment; [log](../../../../mockup-changes/2026-11-19-queue-remove-regenerate.md); the attention notice now reads “… need attention. Edit the lineup to swap the player.”), then a solid red **Clear queue** (owner request, November 9, 2026; disabled when no match is waiting) that opens [D-CLEAR-QUEUE](../../dialogs.md#d-clear-queue--remove-every-waiting-match).

Attention notice: “N waiting matches need attention. Edit the lineup to swap the player.” Context: “One waiting list for every court. MODE mode guides suggestions; you can override any of it.”

**Slide mode (default) and grid mode (owner artifact comment, November 19, 2026; [log](../../../../mockup-changes/2026-11-19-queue-main-queue-slide-mode.md)):** above the cards, “N waiting” on the left; on the right, in slide mode, previous and next arrow buttons, then a two-icon switch **Slide mode** · **Grid mode** (icons only, with labels for screen readers and tooltips). Slide mode shows the cards in one row in queue order (#1 first), 450 px each (86% of the width on phones), scrolling sideways with a snap per card; the right edge fades out (gradient mask) while there are more cards to the right, the left edge while there are cards to the left. The help line reads “Order runs left to right. Swipe or scroll sideways, or use the arrows, to see more. Switch to grid mode to see them all.” Dragging by ⠿ still reorders. Grid mode is the layout below. The choice stays on this device.

**Layout (grid mode):** cards in a grid with as many columns as fit the content width (tiles of 450 px or more, 10 px gaps, no upper limit; owner artifact comments, November 19, 2026: 300 px, then 450 px; was 220 px, [log](../../../../mockup-changes/2026-11-19-queue-card-min-300.md); narrower phones get one full-width column). Order runs in a **snake**: left to right, then right to left on the next row, with small flow arrows between cards. Copy: “Drag a card by ⠿ to reorder (arrow keys work on the handle too). Drag a player onto someone on the other team to switch sides. Any card marked ready can go on court now, whatever its place.”

**Queue card:**

- **Pictures** (owner artifact comment, November 19, 2026; [log](../../../../mockup-changes/2026-11-19-queue-card-faces-ring-games.md)): each player's picture has the level ring (Beginner, Intermediate, Advanced; grey with no level) and a small badge on the ring with their games so far, as on the court cards. The name and wait stay under it. Tapping the badge opens [D-SESSION-GAMES](../../dialogs.md#d-session-games--a-players-games-this-session) (that player's matches this session, highlighted; owner, November 23, 2026 ([log](../../../../mockup-changes/2026-11-23-queue-games-badge-session-matches.md))); the rest of the picture opens the profile.
- **Needs attention** has no border colour (owner artifact comment, November 19, 2026: “remove the yellow ones, green is enough”; [log](../../../../mockup-changes/2026-11-19-queue-no-attention-border.md)): such a card keeps its warning status line (icon and text) and the Main Queue header's “N need attention”; only ready cards are highlighted. Generate Queue drafts keep their warning border.
- **Ready for court** (owner artifact comment, November 19, 2026; [log](../../../../mockup-changes/2026-11-19-queue-ready-card-highlight.md)): a card that can go on a court now has the accent border, a light accent tint, the brand's accent glow (`shadow-accent`), a solid accent pill “✓ READY FOR COURT” on its top edge, the “Ready to start” status line and a primary **Put on court**. Other cards stay plain. The same card shows on the Courts tab's upcoming row.
- Head: position “#P”, format chip (with the match category in front: “Mixed Doubles”, “Men's Doubles”, “Genderless 3v3 fun”; [D-2026-11-19-01](../../../../mvp/decisions/2026-11-19.md#d-2026-11-19-01); [log](../../../../mockup-changes/2026-11-19-queue-match-category-gender.md)), origin (**Generated**, **Suggested**, or a lock icon for Manual · protected), flow arrow, drag handle ⠿.
- Team A pictures and short names, “VS”, Team B. Tapping a picture opens the profile. Pictures are 44 px with 15 px names (46 px on touch screens).
- **Status pill** under each name during a live session, the same as the Players cards (owner, November 25, 2026, [log](../../../../mockup-changes/2026-11-25-queue-status-pills.md)): **Wait 2m** (free; minutes since their last game or arrival), **In queue 2m** (in a waiting match; still the minutes waiting), **Playing 1m** (since the match began; hovering names the court, “Playing on Court 1”), **Getting ready** (on court, not started; hover names the court) or **Away**. Times read “2m”, “1h 5m”, “1d+”. Wait and In queue turn warning from 10 min and error from 16 min; Playing and Getting ready are accent; Away is muted with a dashed border; [session console](session-console.md#q-pool--players-view)). In the Main Queue a present player who is not on court reads **In queue**. Before: a bare wait timer (“M min”), “Playing”, “On court” or “Not here”. Since November 26, 2026 the pill is an icon plus the time ([log](../../../../mockup-changes/2026-11-26-queue-player-status-icons.md)).
- Status line: **✓ Ready to start**; **⚠ reason** for needs attention (warning style, card highlighted); **ⓘ reason** for blocked or waiting for courts.
- Actions: **Put on court** (primary, enabled only when ready; opens [Q-DISPATCH](match-control.md#q-dispatch--put-a-waiting-match-on-court)), **Edit**, Remove ×. No Earlier / Later buttons; reordering is on the drag handle.

**Find a player (owner request, November 9, 2026; [log](../../../../mockup-changes/2026-11-09-queue-main-queue-search.md)).** A search field, placeholder “Find a player in the queue” (name or nickname, case-insensitive), sits above the cards. While it has text, every card holding a matching player glows in the warning color with that player's picture ringed and name bold; all other cards fade. A result line under the field reads “N queued match(es) with TEXT” or, muted, “Not in any queued match”. The first highlighted card scrolls into view when the text changes. Clearing the field restores every card. The search is view-only: it changes no order or lineup.

Empty: “No waiting matches. Use Generate matches to make a few, or add one yourself.”

**Switch sides by dragging (decided October 27, 2026).** A player's picture on a queue card, in Q-SUGGEST, in Q-MANUAL, in Q-DISPATCH and in Q-ON-COURT can be dragged onto a player on the **other** team to swap the two. Switching sides is allowed until **Start match**, including while the match is On court (decided November 6, 2026). This works the same in all five places:
- **Mouse or pen:** the drag starts after a few pixels of movement, so a plain click still opens the profile (or, in Q-MANUAL, the slot picker).
- **Touch:** press and hold briefly to lift the player. A quick swipe still scrolls the page.
- **During the drag:** a copy of the card follows the pointer and the source dims. Only players on the other team are highlighted as targets (dashed accent outline). Dropping anywhere else, or on a teammate, changes nothing.
- **Keyboard:** with a player focused, ← or → swaps them with the player opposite (same position on the other team, or its last player when that team is smaller). Focus follows the moved player.
- **Results by place:**
  - On a queue card or in Q-DISPATCH, the waiting match changes and becomes protected (“Match N: Kat and Jo switched sides · protected from regeneration”).
  - In Q-ON-COURT, the On court match's lineup changes. It is not a substitution. If the match is later sent back to the queue, it goes back protected.
  - In Q-SUGGEST, only the shown lineup changes (toast “Kat and Jo switched sides”). Adding it then puts it in protected.
  - In Q-MANUAL, the slots change until **Save lineup**. Dropping onto an empty slot on the other team moves the player there.
- **Not available:** Playing matches (Q-ACTIVE-MATCH, Q-INVALID-MATCH) have no dragging. Use Q-SUBSTITUTE.

| Card condition | Status line |
|---|---|
| Ready | Ready to start |
| Lineup incomplete | Needs attention: “Lineup is incomplete” |
| Player not present | Needs attention: “Kat and Jo are not present” |
| Player still playing | Blocked: “Migs is playing on Court 1” |
| Player in an On court match | Blocked: “Migs is on Court 1” |
| No free court | “Waiting for a free court” / “Needs two free courts” |

Reordering works by pointer drag (mouse and touch) on the ⠿ handle, or from the keyboard: with the handle focused, ←/↑ move the match one place earlier and →/↓ one place later, keeping focus on the handle (label “Reorder match N: drag, or use the arrow keys”). Toasts: “Queue order changed”, “Match N moved to #P”. Removing: “Waiting match N removed” — no game is recorded.

Protected cards still show attention problems; protection only affects regeneration.

### Before Start: prepared matches

[D-2026-12-15-04](../../../../mvp/decisions/2026-12-15.md#d-2026-12-15-04), #1218 ([log](../../../../mockup-changes/2026-12-15-queue-prepared-matches.md)). Preparation's **Main Queue** tab shows this screen and its sheets with these differences:

- Context line: “These matches wait in the Main Queue when you start the session.”
- Cards have no **Put on court** and no status line, except **Needs attention** for an incomplete lineup or someone no longer on the roster. The help leaves out “Any card marked ready…”.
- Q-MANUAL and Q-PICK-PLAYER list every confirmed player with their level; no Show filter, no “Not present”, no “Playing”.
- Q-SUGGEST and Q-AUTO draw on the confirmed roster, present or not, without players already in a prepared match or without a level. Q-AUTO has no **Plan Ahead** tab; Available Players reads “Matches from the confirmed roster, present or not.” and, when too few are left, “Not enough free players.” The bagging list is titled “Confirmed players”.
- D-CLEAR-QUEUE's muted line is only “You can add or generate matches again afterwards.”

## Q-MANUAL — Add match / Edit lineup

Sheet titled **Add match** or **Edit lineup**.

- **Format** buttons: enabled standard formats, then 1v2 fun, 3v3 fun, 4v4 fun, 5v5 fun. Fun formats show “Counts toward session games and the minimum; excluded from long-term player performance.” and for 5v5 “5v5 occupies two courts.” Changing format trims extra slots.
- **Team A / Team B** slot columns, sized by format. Empty slot: **+ Choose player**. Filled slot: picture, name, “LEVEL · g/min” plus “· not present” or “· playing now”, **Change**, and clear ×.
- Copy: “Drag a player onto a slot on the other team to switch sides. A player who's playing now can go into a later match. That match can't start until they're free. Saving doesn't take a court.”
- Errors: “Fill every slot. Team sizes are fixed by the format.”; “Each player can only take one slot in a match.”
- Primary **Add to queue** / **Save lineup**. Saving an edit marks the match protected: “Lineup saved · protected from regeneration”. The console switches to the Queue tab.

## Q-PICK-PLAYER — Choose a slot's player

Sheet titled “Choose Team A · player N”.

- Search by name or nickname.
- Filter: **Available now** (default), **All present**, **Everyone**.
- Large player tiles: picture, name, level, “g/min games”, status (“Playing · Court X”, “Not present”, “Resting M min”). Players already in another slot are disabled with “Already in this match”.
- Sorted: off-court first, present first, fewest games, longest rest.
- Copy: “Fewest games first. A player who is playing now can go into a later match, but it can't start until they're free.” Footer **Back to lineup**.

## Q-SUGGEST — One suggested lineup

Sheet **Suggested match**: format chip and “MODE mode” chip, then **Team A** VS **Team B**, each player a clickable card with their picture (or initials), name, level, and games against the minimum (“0/7 games”, amber when below). Tapping a card opens that player's profile dialog, whose footer is **Back to suggestion**; it returns to the same lineup with focus on that player. Then a **Why this lineup** card:

- “Kat and Jo are below the minimum (Kat 2/6, Jo 3/6).” or “Everyone here has met the minimum; they have the fewest games among present players.”
- “Teams are split by win chance to suit MODE mode.”

Actions: **Generate again** and **Clear** at the top right, **← Back** and **Add to queue** in the footer (adds as Suggested, unprotected unless players were switched, replaced or picked by hand). **Skip suggestion** and **Edit then add** were removed on November 26, 2026; **Reshuffle** was renamed **Generate again** on December 14, 2026 (details in [session-console.md](session-console.md), Suggested match). Under the teams: “Tap a player to replace them. Drag a player onto someone on the other team to switch sides.”, or “Tap an empty spot to choose a player.” while a slot is empty. No fatigue scores.

When no lineup is possible, the sheet shows the reason (both formats off, or “Only N players are present. Doubles needs 4. Mark arrivals present in Players.”) with **Close**.

## Q-AUTO — Generate matches workspace

**Exemption list (owner artifact comment, November 19, 2026; [log](../../../../mockup-changes/2026-11-19-queue-generate-exemption-list.md)):** a card under the heading (after Bagging pairs when on): “Exemption list · N” with **Choose players** (or **Edit list** once someone is on it) that opens the **Exemption list** picker (owner artifact comment, November 19, 2026: no select menu; [log](../../../../mockup-changes/2026-11-19-queue-exemption-picker.md)): a search box, a level filter (All levels, Beginner, Intermediate, Advanced), and a grid of player tiles (picture with level ring, short name, games, “· away”); tapping a tile toggles it (selected: accent border, check badge), “N exempt · Clear all”, then **Cancel** / **Save list · N**. Under the header, the line “Generate Queue leaves these players out. They stay on the roster, and you can still put them in a match yourself.”, and a chip per player (picture, short name, × to take them off; empty: a dashed “+ No one is exempt. Choose players to leave out.” button that opens the picker). Toasts “NAME added to the exemption list” / “NAME taken off the exemption list”. The pictures in **Bagging pairs** and on these chips carry the level ring (owner artifact comment, November 19, 2026; [log](../../../../mockup-changes/2026-11-19-queue-bagging-exempt-rings.md)).

Formerly called Auto Queue; renamed 2026-11-06.

**UI component:** `AutoQueueWorkspace` in `@rotra/ui/auto-queue-workspace`. Its props carry draft batches, selection order, session minimum and eligible-player state; the `AutoQueue` container owns mock generation and transfer validation. Drafts are in memory, not durable persistence.

Main Queue and Generate Queue are separate console tabs (owner artifact comment, November 19, 2026; [log](../../../../mockup-changes/2026-11-19-queue-console-tabs.md); mockup only); there is no switch between them inside the view. Generate Queue has Available Players, Plan Ahead, Longest Wait, Fewest Games and Catch Up tabs with retained draft batches. The Queue Master selects a match count (2 / 3 / 4 / 6; no default), explicitly generates, and chooses a Catch Up target when applicable. No draft starts or enters Main Queue automatically. Players already in any waiting match in the Main Queue are never available to Generate, in any tab ([D-2026-11-13-07](../../../../mvp/decisions/2026-11-13.md#d-2026-11-13-07)).

**Layout (owner artifact comment, November 23, 2026; [log](../../../../mockup-changes/2026-11-23-queue-generate-two-columns.md)).** From 1280 px wide, Generate Queue has two columns under its heading and intro: the strategy tabs, count, Generate, results, drafts and selection bar on the left, in one card; Bagging pairs (when Bagging mode is on) and the Exemption list on the right (300–360 px). Narrower, it stacks with those two cards first. Drafts fill their column.

**Draft tiles.** Drafts use the Main Queue tile (`MatchCard` with `draft`) in the same grid: format chip, pictures with the level ring and the games badge (no “N played”, “N queued”, “N suggested” or “Playing now” chips; owner artifact comment, November 23, 2026; the badge opens D-SESSION-GAMES), short names, VS, and the status line (the generation reason, which says what drove the draft per the [match making factors](../../../../business_logic/product/queue/modules/queueing/README.md#match-making-factors) ([D-2026-11-25-01](../../../../mvp/decisions/2026-11-25.md#d-2026-11-25-01), [log](../../../../mockup-changes/2026-11-25-queue-match-making-factors.md); mockup only): “Rested N matches”, “Fewest games”, “Longest wait”, “Below N games” (Catch Up) or “Not enough rested players”, then, when it mattered, “Avoided repeat partners”, “Avoided repeat opponents” or “Couldn't avoid a repeat”, joined by “ · ”, e.g. “Rested 2 matches · Avoided repeat partners”; a bagging draft starts with “Bagging pair: A and B are partners”; when a player is busy, the court the draft waits for, which is the busy match that finishes last among its players: “Waits for Court 2 · ends in about 3 min”, “· finishing soon”, “· almost done” (the court's Almost done switch is on), “· could end any time”, “· running long” (warn tone) or “· not started yet”; on two or more courts “Waits for Court 1 and Court 2 · Court 2 ends in about 8 min” with the same phase wording; or a warn-tone attention reason; [log](../../../../mockup-changes/2026-11-23-queue-plan-ahead-court-finish.md)). A **Draft** chip replaces #position; there is no handle and no Put on court / Edit / Remove. The border is dashed until picked. Drafts need wider tiles than queued matches (230 px or more) so a doubles team keeps its chips on one row. Under each name, small chips: “{n} played”, “{n} queued”, “{n} suggested” (only when another draft in the batch has them too) and “Playing now” (warn tone, Plan Ahead). Zero values are hidden and there is no mode prefix.

**Picking works like Players.** The whole tile is a toggle (`role="button"`, `aria-pressed`; Space or Enter). Its accessible name is the match (“Draft Doubles: Migs and Dani vs Marco and Paolo, picked 2”), not “Select Doubles”. Picked tiles get the accent border, the inset ring and a pick-order badge, so the state does not rely on colour alone. Pick order across tabs is the order drafts are added in.

Header hint: “Drafts are suggestions. Nothing joins the Main Queue until you add it.”

**Bagging mode (owner decisions, November 11, 2026, #739; [log](../../../../mockup-changes/2026-11-11-queue-bagging-mode.md); rules: [Queueing › Bagging mode](../../../../business_logic/product/queue/modules/queueing/README.md#bagging-mode-and-bagging-pairs)).** The workspace header carries a **Bagging mode** switch (off by default; hidden when the session has no doubles; toasts “Bagging mode on” / “Bagging mode off”). While on, a **Bagging pairs** card sits under the header: title “Bagging pairs · N”, the helper “Pairs guide Generate matches. Auto Queue and matches you build by hand are not affected.”, **Add pair**, and one row per pair: two avatars, “A and B”, the games row **ALL** then **1** to **N** (N = the session minimum; accessible names **Game N**; tapping every number or none falls back to ALL) and **Remove** (toast “Pair removed · A and B”). Empty: “No pairs yet. Add a pair to keep two players as partners.” **Add pair** opens the wide sheet [D-BAGGING-PAIR](../../dialogs.md#d-bagging-pair--add-bagging-pair) (“Add bagging pair”; toast “Bagging pair added · A and B”). A draft built from a pair shows the reason line “Bagging pair: A and B are partners” on its tile. Switching the mode off keeps the list; Generate then ignores it.

| Tab | Description |
|---|---|
| Available Players | Matches from players who are here and not on a court right now. |
| Plan Ahead | Also uses players whose court is finishing soon, ranked with free players. Their matches wait until that game ends. A busy player counts only when their court's expected finish is Finishing soon, Could end any time or Running long, or the Queue Master switched the court to Almost done (D-2026-11-25-02); courts still mid-game (Ends in about N min) or Getting ready are left out. Free and finishing-soon players rank together by load; ties go to the soonest free (expected minutes left, free and Almost done = 0). |
| Longest Wait | Puts the players who have waited longest since their last game first. |
| Fewest Games | Puts the players with the fewest games (played + already queued) first. |
| Catch Up | Helps players who are behind reach a number of games you choose. |

**How many matches?** offers 2 / 3 / 4 / 6 with no default. Catch Up additionally shows
**Games each player should reach**, with an empty value and “e.g. {minimum}” placeholder. Its hint is:
“Players below this number get matches first. Games already played and games already planned in the
Main Queue both count. Earlier drafts in this batch count too. Example: with 3, a player who has
played 1 and is queued for 1 needs 1 more match. This is separate from the session minimum
(Min {minimum} games).” The minimum is the current session's value, not a preselected target.
Invalid targets show “Enter a whole number of games, 1 or more.” beside the field.

One primary action at a time. The controls row has **Generate {n} matches** (“Generate matches” before a count is chosen), which becomes **Generate again** once the tab has drafts. The other draft actions sit in a ⋯ menu (“More draft actions”), each with what it does:

| Menu item | Description |
|---|---|
| Replace unselected | “Keeps the drafts you picked and makes new ones for the rest.” |
| Remove unselected | “Keeps only the drafts you picked.” |
| Clear this tab (danger) | “Removes every draft in this tab.” |

**Selection bar.** The Players tab's `SelectionBar` (“Selected drafts”), sticky above the console footer while the tab has drafts or anything is picked: the picked drafts' players' faces, “**{n} selected** · added in the order you picked” (or “tap drafts to pick them”), **Add all {n}** (this tab's batch, secondary), **Clear** (ghost; unpicks every draft in every tab) and the primary **Add {n} to Main Queue**. Both Add buttons open the review sheet.

Disabled controls have a title and accessible description pointing to a visible explanation: “Choose how many matches first.”; “Choose a game target first.” (or its validation error); “Generate matches in this tab first to replace or remove drafts, or add them to the Main Queue.” A disabled menu item shows its reason in place of the description. Pending controls explain the current operation and “Please wait.”

Batch results are never errors. A full batch shows as a neutral chip; a shortfall or Catch Up note is an info notice. Use singular “game” / “match” and “is” for a count of one:

- Full batch: “Made {n} of {n} matches.”
- Not enough players: “Made {k} of {n}: not enough free players for another match.” Plan Ahead says “free or finishing-soon” in place of “free”.
- Catch Up met in the plan: “Everyone available reaches {target} games with these matches.” Only eligible players are counted; currently playing players are excluded from Catch Up.
- Catch Up unable to progress: “Made {k} of {n}: no other match helps anyone reach {target} games.”
- Catch Up still short: append “{s} more games are still needed to reach {target}.”
- Players left out because they are queued ([D-2026-11-13-07](../../../../mvp/decisions/2026-11-13.md#d-2026-11-13-07)): when the batch has fewer drafts than asked for and present players were left out because they are already in a waiting match, drop the result's final full stop and append “ · {q} players are already in the Main Queue” (“1 player is” for one), e.g. “Made 0 of 4: not enough free players for another match · 6 players are already in the Main Queue”.

Before generating, empty copy is “Choose how many matches, then Generate.”; Catch Up without a valid
target says “Choose a game target, then Generate.” After choosing inputs, “Generate matches to see
suggestions here.” No eligible players: “No one is free to play right now. Try Plan Ahead to include
players whose court is finishing soon.” In Plan Ahead with nobody present: “No present players. Mark arrivals
present in Players.” In Plan Ahead with players present but none free and no court finishing soon: “No one is free
and no court is finishing soon. Try again in a few minutes.” A completed generation with no drafts shows its result without a contradictory
prompt to generate.

Checkbox selections persist across tabs in selection order. The review says “Matches are added in
the order you picked them. We check them again before adding.” Drafts that changed must be reviewed
again. Main Queue changes keep cards and selections visible with: “The Main Queue changed since
these were made. Check them before adding, or generate again.” Revalidation before transfer blocks
conflicts and retains the drafts for correction. Distinct rematches are allowed, but the same draft
cannot be submitted twice. Counts update from the Main Queue immediately when a waiting match is
removed or started; played changes only after eligible Match done.

## Q-REGENERATE — Main Queue rebuild

This separate existing control reviews automatic matches rebuilt, healthy manual matches kept, manual matches needing attention rebuilt and games in play untouched. On court (Getting ready) matches are never changed and count as untouched. The Queue Master confirms before changes; failure restores the previous queue. Draft regeneration never silently changes Main Queue.

The Queue mock app now uses `AutoQueueWorkspace` through the `AutoQueue` container. Draft batches and ordered selection live in the in-memory mock store and survive console-view switches. Generation and clearing do not write accepted matches or sync entries. Transfers are atomic: any invalid selection keeps all lineups and the review open; retry uses the same confirmation ID. A valid stale selection can be accepted after revalidation. Non-Plan-Ahead players who began playing need attention. Reload and Reset mock data discard draft state; no durable storage or API is implied.
