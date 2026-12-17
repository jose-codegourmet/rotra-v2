# Sessions

**Last verified:** 2026-12-03 for reserved slots in setup and their release at Start ([D-2026-12-03-01](../../../../../mvp/decisions/2026-12-03.md#d-2026-12-03-01), #1216; mockup and docs); 2026-12-03 for below-minimum priority as fair share over Exhaustion ([D-2026-12-03-02](../../../../../mvp/decisions/2026-12-03.md#d-2026-12-03-02)); 2026-11-22 for session hosts, finished sessions keep their hosts (#1008) ([D-2026-11-22-01](../../../../../mvp/decisions/2026-11-22.md#d-2026-11-22-01), #1004; mockup, mock app and real mode; migration applied locally only); 2026-11-18 for the Scoring setting ([D-2026-11-18-04](../../../../../mvp/decisions/2026-11-18.md#d-2026-11-18-04); mockup and mock app, #988; real mode reads 16/31 until the migration); 2026-11-11 for join requests closing at Start, court time changes during a match and Bagging mode ([D-2026-11-11-11](../../../../../mvp/decisions/2026-11-11.md#d-2026-11-11-11)); 2026-11-06 for the rest.

**Status:** Confirmed v1 target rules. Updated October 26, 2026 to match the [ROTRA Queue prototype](../../../../../../apps/mockup/queue-app/rotra-queue.html).

## Session states

| State | Meaning |
|---|---|
| Prepared | Created online; roster, levels, and settings can still change |
| Active | Started; every roster player has a level (changeable from Edit player, [D-2026-12-14-01](../../../../../mvp/decisions/2026-12-14.md#d-2026-12-14-01)); matches run from the console |
| Finalized | Valid Session done; results exist |
| Invalid | Records could not be trusted; no official results |
| Cancelled | Called off before **Start session**; final; no games, no results; counts nowhere (owner decision, November 6, 2026) |

Only one session per club can be **Active** at a time. Preparing future sessions while one is active is allowed.

## Creating and editing

Sessions are created and edited online. An operator can fill in the setup form offline, but it cannot be saved, so an unsaved draft cannot be run offline.

Setup is **three pages** (decided October 26, 2026, to make setting up a queue faster), each holding two sections. Only page 1 has required fields: **Create session** is available on every page and fills everything else with the defaults below, so a quick session takes one page. The operator can jump between pages at any time.

| Page · section | Fields and rules |
|---|---|
| 1 · Details | **Title** (required), date, start time, end time, **venue** (required, one field chosen from the club's saved venues). The end is on the session date or the next day, chosen with day buttons (never guessed), after the start and at most 24 hours later. The duration is shown |
| 1 · Courts | Number of courts booked (at least 1) and a label for each, defaulting to "Court 1", "Court 2", …; **Reserved slots** ([D-2026-12-03-01](../../../../../mvp/decisions/2026-12-03.md#d-2026-12-03-01), #1216): a count of the budget held back for players the Queue Master expects, 0 by default, at most the slots the confirmed roster leaves free, clamped when the budget shrinks (see [Players › Slots and waitlist](../players/README.md#slots-and-waitlist)); the optional **Hosts** (see [Session hosts](#session-hosts)) |
| 2 · Formats and mode | Singles and Doubles switches for automatic generation; one session-wide mode: Chill, Fair, or Hard; **Scoring** (mockup and mock app, November 18, 2026; real mode reads 16/31 until the migration): one of five scoring modes, default 16/31 |
| 2 · Minimum games | Minimum completed games per player: calculated by default, or set by the operator. Expected players defaults to the slot budget (courts × players per court) and follows it until the operator types a number; clearing it follows the slot budget again. An untouched value is saved empty, so the session keeps following its slots |
| 3 · Financials | Optional cost estimate; see [Financials](../financials/README.md) |
| 3 · Notes and review | Optional notes shown on the public page, plus a summary with an Edit link per section |

A new session defaults to tomorrow, 7:00–10:00 PM, two courts, Doubles on, Singles off, Fair mode, 16/31 scoring, and expected players = the slot budget (courts × players per court) until the operator changes it.

The venue may differ from the club's fixed founding address and never changes it.

### Session hosts

([D-2026-11-22-01](../../../../../mvp/decisions/2026-11-22.md#d-2026-11-22-01), #1004; [log](../../../../../mockup-changes/2026-11-22-queue-session-hosts.md).) A Queue Session's **Hosts** are optional: zero hosts is valid, and several are allowed. A host is one of the club's saved players; hosting is shown on the session and grants no role, permission or sign-in.

- **Picking.** Setup page 1 › Courts › **Add host** lists the club's **trusted hosts** first (in list order), then the other saved players by name. A saved player already picked is not listed again. Picking another saved player asks first, because it **permanently adds them to the club's trusted-host list** ([players › Trusted hosts](../players/README.md#trusted-hosts)); confirming adds them to the list right away, even if the setup is not saved. A save refuses a new host who is not a trusted host by then.
- **Auto-registration.** Saving gives each new host a host record and registers them as a player, unless they (or another saved record of the same ROTRA player) already hold a slot or a waitlist place: no duplicate registration. A host takes one slot (two hosts on a 16-slot session = 2/16) with their saved level, or no level (set in Roster and levels before Start). Capacity follows the existing preparation rule: past the open slots, the remaining hosts go on the **waitlist** in the order picked ([Slots and waitlist](../players/README.md#slots-and-waitlist)); the setup says so before saving. The save toast adds “· N hosts registered” / “· N hosts waitlisted”.
- **Series.** Every date of a repeating series gets the same hosts, each registered on that date.
- **Editing.** In Edit preparation, removing a host ends only the host record; their slot or waitlist place stays. Hosts kept from before are left as they are. A session that is deleted takes its host records with it.
- **Changing hosts before and during the session** (#1005; [log](../../../../../mockup-changes/2026-11-22-queue-change-hosts.md)). The Overview of Q-PREPARE (prepared and live; the live console's Settings opens it) has a compact **Hosts** card with **Add host** and **Remove**, with club credentials and the existing queue controls only: no new role. Add host is the setup's picker, trusted-host confirmation included, with the same placement: a slot while one is open, otherwise the end of the waitlist, never a second registration. A host added to a live slot is present with their level, like any player admitted during play. Because a player who takes a place during play needs a level, a host who is not on the roster or waitlist and has no saved level is refused with a message to add them as a player with a level first.
- **Remove** ends only the host record. It never withdraws the player (their slot or waitlist place stays) and never touches the club's trusted-host list. The other way round, **withdrawing, sitting out, stepping down to the waitlist or a no-show never removes a host record**: the host stays listed and the card says “Not on the roster”. Withdrawal and rejoin stay with the existing roster and waitlist controls. Changing hosts is online only.
- A waitlisted host without a level (possible before Start) is skipped by the automatic fills; an explicit Give slot asks for a level first.
- **On the public page** (#1006; [log](../../../../../mockup-changes/2026-11-22-queue-public-hosts.md)). The session's current hosts show in a compact **Hosts** section above Players and Waitlisted, whether or not they are playing. The section is **optional**: with no hosts it is hidden. A host who plays is in Hosts and Players but counts once toward the player count and capacity (hosts are never counted separately). Names, pictures and the profile tap follow the same public rule as Players: masked for visitors, full for a registered player seen by a signed-in Player, never the club's nickname. The hosts are part of the existing public read; no new request. Ending a host record removes them from the section; their Players tile stays.
- **Finished sessions keep their hosts** (#1008; [log](../../../../../mockup-changes/2026-11-22-queue-past-session-hosts.md)). When the session ends (Session done, or Mark session invalid), the hosts current at that moment become its hosts for good, each with the name they had then. A host removed before the end is not a host of the finished session (the record stays as history). Removing a trusted host, deleting the saved player, renaming them or moving the record into another (Same person) changes nothing about a finished session: the public page and the session record keep showing those hosts, with the public page's masking. During an open session, Same person moves that session's current host record to the other saved player (or ends it, when that player already hosts the session), like the slot. A cancelled session is not frozen.
- The host picker's trusted part reads the current trusted-host list only, so a removed trusted host is listed with the other saved players (picking them asks to trust them again).

### Times and days (owner decision, November 6, 2026)

Every time carries its day; ROTRA never guesses "next day" from a clock time.

- **One date-and-time picker** for every time field: session start and end, each court's planned start and
  end (setup and Add / Edit court), the new end in Start session, and the live end in Courts and time. Day
  buttons appear only when the field can fall on more than one day; then a time field that opens a dialog with AM/PM, hour and minute buttons
  (owner decision, November 8, 2026) in 15-minute steps offering **only valid times**. An existing value off
  the grid (a court opened at 10:42 PM) stays pickable so it can be kept. Before start, the session date itself is chosen with the calendar.
- Valid times: a session end is after its start and at most 24 hours later; a court's planned start is not
  before the session start and before the session end; a court's end is after its start and not after the
  session end; a live session end is after now.
- **Every time shows its day:** today is a plain time; yesterday and tomorrow get a word ("Yesterday 10:42 PM",
  lower-case mid-sentence); other days get the date ("Sat, Nov 1 · 9:00 PM"). A range whose end falls on the
  next day marks it "· next day". Where a date is shown next to the time, plain times are fine.
- **Club time zone:** times are shown and entered in the club's time zone (Asia/Manila for v1), not the
  device's. Not built yet: the single-device prototype assumes device time is club time. How rank windows and
  ID dates cut over is a separate, still-open decision.

### Recurring sessions and clashes

When creating a session, the operator can repeat it every week, every 2 weeks or every month (same date, clamped to the month's last day) for 2–12 sessions. Each date becomes its own prepared session with the same settings, roster empty, editable one by one.

No session may overlap another of the club's sessions (invalid and cancelled sessions excepted):
- Same venue and overlapping times is a **venue clash**.
- Different venue but overlapping times is a **time clash**, because a club runs one session at a time.

A single clashing session cannot be saved. In a series, clashing dates are skipped and listed as skipped; if every date clashes, nothing is created. Editing a saved session's time or venue is checked the same way.

Sessions of **different clubs** may overlap. A player can be in only one of them at a time ([D-2026-11-29-02](../../../../../mvp/decisions/2026-11-29.md#d-2026-11-29-02); [Players](../players/README.md#slots-and-waitlist)), by the same overlap rule on planned times: the Queue Master is warned when adding them (#1222), and the player's own join is declined (#1223).

### Saved venues

The club keeps a list of venues it books: name (required, unique within the club), optional address, an optional **court fee per hour, per court**, and an optional **entrance fee per head** for venues that charge each player to get in. In setup the operator picks a venue from this list (searchable by name or area) or types a new name and saves it with its address and fee, so it appears next time. Venues can also be added and edited from the **Venues** page in the sidebar, which also shows each venue's rate, how many sessions were held there, the next one booked, and **Create session here**. Picking a venue fills in the session's venue name and address, its court fee when one is saved, and its entrance fee per head (a misc cost in the [estimate](../financials/README.md)) when one is saved. A venue's entrance fee takes priority over the club default.

### Formats

- Singles, Doubles, or both can be on. Automatic generation uses only the formats that are on.
- With both off, the session can still be saved. The operator is warned that Generate matches (formerly called Auto Queue) has nothing to generate and only manual fun games are possible.
- A standard format that is off **cannot** be added manually either. Fun formats (1v2, 3v3, 4v4, 5v5) are always available for manual matches.

### Scoring mode

**Owner, November 18, 2026 ([D-2026-11-18-04](../../../../../mvp/decisions/2026-11-18.md#d-2026-11-18-04); [log](../../../../../mockup-changes/2026-11-18-queue-scoring-modes.md); mockup only).** One session-wide setting that says how games are scored tonight. Five modes: **16/31** (default), **16/31, no deuce**, **11/21**, **11/21 × 3** and **21 × 3**. The valid scores, deuce and best of 3 are in [Matches](../matches/README.md#scoring-modes-owner-november-18-2026-mockup-only). A session saved before this setting reads as 16/31. In the prototype the mode is fixed after Start (a placeholder: whether it can change is open). It shows on Preparation, the console, the playing-match view, the Start session summary and the public Details.

### Record games

**Owner, November 18, 2026 ([D-2026-11-18-06](../../../../../mvp/decisions/2026-11-18.md#d-2026-11-18-06); [log](../../../../../mockup-changes/2026-11-18-queue-record-games-option.md); in the mock app, and in real mode since Q23.8 #976).** One session-wide switch on the session form, **on by default**. It can change while the session is Prepared and is fixed once the session starts. A session saved before this change reads as recorded.

While it is **off**, the games are recorded as usual, but **their wins don't count toward the leaderboards or win rate** (owner, November 20, 2026, [D-2026-11-20-02](../../../../../mvp/decisions/2026-11-20.md#d-2026-11-20-02); [log](../../../../../mockup-changes/2026-11-20-queue-record-games-not-ranked.md); mock app #1079, real mode #1080):

- Everything works as in a recorded session: the queue, courts, presence, payments and minimum games; **Match done** with a winner and score; the Leaderboard, Match History, standings, result slides, awards and Publish results; player records and each player's history in the Player app.
- **The only difference:** the wins and losses are not part of the Top annual / monthly / weekly leaderboards' wins, the win rate or the shared rank ([ranking](../../../player-information/modules/ranking/README.md)).
- The session shows a **Not ranked** chip (console, session record) and a **Rankings · Not ranked** tile on the public page.

Open points are listed in the decision.

**Ranked minimum (owner, December 14, 2026, [D-2026-12-14-02](../../../../../mvp/decisions/2026-12-14.md#d-2026-12-14-02); [log](../../../../../mockup-changes/2026-12-14-queue-ranked-minimum.md); mockup only).** Checked only at **Finish**: when the Queue Master confirms Session done, before player records are updated, a Record games session stays ranked only with **at least 2 courts** and **at least 16 players present**. A roster entry counts if it is marked present at Finish or played in any match of this session (a player who played and then left still counts). Short of that, the session finishes with Record games off, so it is not ranked as above; the finish toast adds “(fewer than 16 players present)”. Start does not check it. With fewer than 2 courts the switch on the session form is Off and disabled, and saving stores Record games off. While live, the console shows “16 players present needed to rank · N now” when short. The first version (roster counted at Start) was replaced the same day.

### Minimum games

The minimum is a target, not a guarantee and not a closing rule. Full fun games count toward it; partial and invalid games do not.

**Calculated minimum (default).** ROTRA estimates games per player and uses the low end:

- Players on court per game: doubles 4, singles 2, both formats on about 3.33 (generation runs roughly two doubles for every singles game).
- Usable courts = the smaller of booked courts and (players ÷ players per game, rounded down), at least 1.
- Games per player = usable courts × (session minutes ÷ game length, rounded down) × players per game ÷ players, rounded down.
- The low end uses 20-minute games; the high end uses 15-minute games. The **minimum is the low end**, so everyone can reach it.
- Player count is the roster size. Before anyone is added, the operator enters **expected players** (whole number, at least 1).
- While the session is prepared, the calculated minimum updates as the roster changes. It is fixed once the session starts.

**Set by the operator.** The operator can switch to a manual whole number (0 or more), with the estimate still shown for reference, and can switch back with **Use the estimate**.

### Preparation

The preparation overview shows setup, the estimate, this device's download state, roster and levels, and Start. The operator can edit the preparation, preview the public page, download for offline use, add or remove roster players, set levels, mark players present (one at a time or **Mark all present**), and start.

**Deleting a session.** A prepared session can be deleted while nobody is confirmed in it. Any confirmed player (roster slot) blocks the delete: the operator removes them from the roster first. Waitlist entries and pending join requests do not block it and are removed with the session, as are its courts, cost estimate and public link. Deleting needs internet and cannot be undone. A session that has started cannot be deleted; in a recurring set, only that one date is deleted.

### Cancelling a session (owner decision, November 6, 2026)

A **prepared** session can be **cancelled** from its Preparation page (**Cancel session**, destructive, away
from Start session). Cancel is the way to call off a session that already has joiners; deleting stays for a
session nobody is confirmed in.

- **Only before Start session.** An active, finalized or invalid session cannot be cancelled. A started
  session ends with Session done (or is invalid), never Cancelled.
- **Final.** There is no undo. To play anyway, the club creates a new session.
- **Confirm first.** The confirmation names the session, its date and time, how many players joined and how many
  are on the waitlist, warns when any are marked paid (the record will list who to refund and how much), and takes an optional
  **reason** (up to 120 characters). See [D-CANCEL-SESSION](../../../../../screens/product/dialogs.md#d-cancel-session--cancel-session).
- **What it keeps.** The cancelled time and the reason (if any) are recorded. The roster, waitlist and payment
  marks stay on the session, read-only. ROTRA moves no money: the Queue Master refunds outside ROTRA. The record
  then lists **Refund everyone who paid** (paid and partially paid players with the whole cash to refund each) and
  the Queue Master records each manual refund (#1014, owner decision November 22, 2026;
  [Financials › Manual full refunds](../financials/README.md#manual-full-refunds-1014)). Payment marks can no
  longer change; payment and refund records both stay in the history.
- **What it removes.** [Prepared matches](../queueing/README.md#prepared-matches) leave the Main Queue; no game is recorded.
- **What it cancels.** Pending slot transfers are cancelled, so their transfer links stop working (#1011, #1012).
- **What it closes.** Pending join requests close; the public page shows **Cancelled** and the reason, and no
  join form. The session no longer counts toward venue or time clashes, and is not offered for download.
- **What it counts toward.** Nothing: no games, standings, result slides, minimum, player records or ranking.
- The session opens as a read-only **session record** with a **Cancelled** chip
  ([Results › Session record](../results/README.md#session-record)). Opening its Preparation leads to that record.
- **Cancelled ≠ Invalid.** Invalid is a session that ran but whose records can't be trusted. Cancelled is a
  session that never ran.

## Starting

Start session is blocked when any of these is true:

- A roster player has no level.
- Another session at the club is active.
- The device is offline and has no downloaded copy.
- The club license has ended.

An empty roster or no present players does not block the start.

Starting needs every roster player to have a level and starts no match. During play the Queue Master can still change a level from the live Edit player sheet ([D-2026-12-14-01](../../../../../mvp/decisions/2026-12-14.md#d-2026-12-14-01)). The console opens on the Session view.

**Prepared matches carry over at Start** ([D-2026-12-15-04](../../../../../mvp/decisions/2026-12-15.md#d-2026-12-15-04), #1218): matches lined up in Preparation stay in the Main Queue, in order and once. One with a player who isn't present, or who left the roster, shows Needs attention there ([Queueing › Prepared matches](../queueing/README.md#prepared-matches)).

**Reserved slots are released at Start** ([D-2026-12-03-01](../../../../../mvp/decisions/2026-12-03.md#d-2026-12-03-01), #1216): every reserved slot still unassigned becomes an open slot in the same transaction, and the front of the waitlist fills the freed slots (first come, first served, D-2026-11-23-06); the Start toast adds “· N reserved slots released, M filled from the waitlist”. A live session has no reserved slots.

**Join requests end at Start (owner decision, November 11, 2026, [D-2026-11-11-11](../../../../../mvp/decisions/2026-11-11.md#d-2026-11-11-11); [log](../../../../../mockup-changes/2026-11-11-queue-match-requests-live-only.md)).** Starting closes every pending join request (kept on the record as `closed`, not declined; the Start toast adds “· N join requests closed”), and from then on the public page offers no **Request to join**: it says “The session has started, so online join requests are closed. Ask the Queue Master at the venue to add you.” A late player is added by the Queue Master ([Players › Join requests](../players/README.md#join-requests-from-the-session-link)). Drop-out notices only exist before Start; match requests only after it.

**Late or other-day start (owner decision, November 6, 2026).** When now is after the planned end, or on a
different calendar day than the planned start, Start session first asks for a **New end**: "This session was
planned for 6:00–9:00 PM yesterday. Set a new end time to start." It is pre-filled with now plus the planned
length, rounded up to the next 15 minutes, and must be after now (at most 24 hours ahead). Start stays disabled
until it is. Starting saves the new end; courts that follow the session end move with it, courts with their own
set times do not.

**Starting on an earlier day than planned (owner, November 25, 2026, [log](../../../../../mockup-changes/2026-11-25-queue-early-day-start.md)).**
When the planned start is still ahead (a session planned for tomorrow started today), Start also moves the
planned start to now, so the session's window is now → the new end and the end never falls before the start.
The notice adds "Starting now moves its start to now." Courts that follow the session start open now; a court
with its own later start keeps it, and one that would open at or after the new end blocks Start until it is
edited. The minimum still freezes from the planned window. Before this, such a start failed with "Something
went wrong."

**Back to preparation (owner, November 25, 2026, [log](../../../../../mockup-changes/2026-11-25-queue-back-to-preparation.md)).**
Until any game starts, the Queue Master can undo Start from the live console's ⋯ menu (**Back to
preparation…**, confirmed in [D-BACK-TO-PREP](../../../../../screens/product/dialogs.md#d-back-to-prep--undo-start)). It is refused once any match is active,
completed or invalid, and offline. Confirming makes the session prepared again: the start time clears, levels
are set again in Roster and levels, the planned start and end and each court's planned start go back to what they were before
Start (a late or other-day start had changed them), and matches waiting in the Main Queue or put on court
are removed. Join requests closed at Start stay closed; the session link takes new join requests again. How
the real database keeps the pre-Start planned times is still an open question (see the log).

The actual start time (`startedAt`) is fixed once play begins: "Start time is fixed: it records when play began."

## Running

**Owner decision, November 1, 2026 (#323):** active sessions expose **Session settings**, the read-only preparation summary. Mode, formats, minimum, saved fee/costs, notes and roster levels can be inspected; fixed fields (mode, formats, scoring, Record games, minimum) explain that they are fixed after start. A player's level is changed from the live Edit player sheet ([D-2026-12-14-01](../../../../../mvp/decisions/2026-12-14.md#d-2026-12-14-01)). Existing live controls remain available through their current sheets (courts/time, adding players, match requests, payments; join requests end at Start). This does not authorize editing preparation during play.

- The operator can add players at any time, including offline; late players get a level when added, which the Queue Master can change later from Edit player.
- **Add court:** label (defaults to the next "Court N") and **Open until** — either until the session ends (moves when the end time changes) or until a set time within the session; the planned start determines when the court becomes available, unless the operator opens it early with **Start anyway**.
- **Court order (owner, November 25, 2026; [log](../../../../../mockup-changes/2026-11-25-queue-settings-courts-arrange.md)):** the courts keep one order for the session. New courts go last; the Queue Master changes the order during play by dragging a court card by its handle in the Settings tab (or with the arrow keys on the handle), and it saves at once. That order is used everywhere: the Courts tab, the public page, and Auto Queue, which fills free courts in court order ([court filling](../queueing/README.md#auto-queue-and-manual-queue-court-filling)).
- **Court labels may repeat (owner, November 25, 2026):** a label is required and up to 20 characters; two courts in a session may share one. The Queue Master renames a court from the Courts tab's ⋯ menu or by pressing its label in the Settings tab.
- **Remove court:** only a free court, and a session keeps at least one court. Removing a court is blocked while any match (On court or Playing) is on it.
- **Change a court's time while a match is on it (owner comment, November 11, 2026; [log](../../../../../mockup-changes/2026-11-11-queue-courts-and-time-sheet.md)):** the court's **end** (until the session ends, or a set time) and its label can change even while a match is On court or Playing, and the match is not touched. The planned start stays fixed once the court has been used. This replaces the earlier rule that editing a court was blocked while a match was on it.
- **Bagging mode (November 11, 2026):** a session-wide Generate matches setting for doubles sessions, changed by the Queue Master during play: on or off, and a list of bagging pairs. See [Queueing › Bagging mode](../queueing/README.md#bagging-mode-and-bagging-pairs).
- **Manual Queue | Auto Queue:** a per-session switch for how free courts get matches, starting on Manual Queue and changeable at any time. Neither mode starts a match. See [court filling](../queueing/README.md#auto-queue-and-manual-queue-court-filling).
- Each court shows its closing time. After that time it shows **Booking ended**, whether the court is free or has a match on it. ROTRA never stops a game at a closing time; it is a reminder for the operator.
- **Set end time** (owner decision, November 6, 2026): in **Courts and time** the end can move to any time after now, later or earlier, up to 24 hours after play began. **Extend 30 min** and **Extend 60 min** stay as shortcuts. Courts that follow the session end move with it; a court with its own set time does not, and blocks a new end before its booking ends or before it opens (edit that court first). The public page shows the new end after it syncs.
- **Overdue reminder:** after the planned end the console says "Planned end passed N ago" (N in minutes under an hour, whole hours under a day, then "Planned end passed long time ago") and offers **Set end time** and **Session done**. The session never closes by itself; Session done stays the operator's call.
- Changing mode, formats, or the minimum during play has not been decided. These values stay visible and fixed.
- Players below the minimum take priority in automatic scheduling. In Generate matches, "below" means below their **fair share** of the minimum for the time they have been Present (minimum × minutes Present ÷ session minutes), and it outranks the Exhaustion rule: an exhausted player below fair share is ranked as rested ([D-2026-12-03-02](../../../../../mvp/decisions/2026-12-03.md#d-2026-12-03-02); see [Queueing › Match making factors](../queueing/README.md#match-making-factors)). The operator can still override lineups.
- Show an indicator when a player **exceeds** the minimum.
- Presence is an operator switch, not a resting/eating workflow.
- **Short on players** (owner decision, November 6, 2026): when the present players can't fill every open
  court, the console says so honestly instead of suggesting courts are about to fill. See
  [Queueing › Short on players](../queueing/README.md#short-on-players).

## Ending

**Match done** ends one game; **Session done** ends the event.

Session done requires internet and records that are fully synced and reconciled. The review shows games recorded, participants, sync state, waiting matches never played, and players below the minimum.

- **Games still in play block Session done.** Any **Playing** match blocks it: the operator must finish or invalidate it first. This is the agreed v1 behavior until a policy for closing unfinished games is decided.
- **On court matches never started** are dropped like waiting matches (owner decision, November 6, 2026). The confirmation says "N matches on court weren't started and will be dropped."
- **Waiting matches never played** are dropped from results. What else happens to them is still open.
- **Minimum shortfall:** the operator sees each player below the minimum (completed of target) and can continue anyway. Low game counts alone never suggest a sync problem or invalidate a session.
- **Pending sync:** confirmation stays disabled until all changes on this device have synced.

See [lifecycle](flow/session-lifecycle.md), [offline recovery](../offline/README.md), and [results](../results/README.md).

## Individual court windows (owner decision, October 31, 2026)

Each court has a planned start and end within the Queue Session, including an explicitly indicated next-day end for an overnight session. Before its start the court is shown but excluded from dispatch, unless the Queue Master opens it early: **Start anyway** on the court (or **Open all courts now** for every court not open yet, or Start anyway in the Put on court sheet) asks for confirmation, then makes the court available for matches and Auto Queue at once, with no time window. The planned start stays as booked; the early open is recorded separately, counts as use (so the start becomes fixed) and lasts for the rest of the session. **Undo early open** returns a free court to Not open yet (amended November 1, 2026, #325). The end is advisory: it neither interrupts an active match nor prevents a new one; the Queue Master may move it later, even after it passes. A start can be edited until the court has hosted a match, then is fixed. Session-end courts follow every change to the session end; explicit ends do not. Manual closure removes only a free court, retaining at least one court. No abort or reopen lifecycle is implied. These windows do not change the approved cost or minimum-games formulas.

## Actual start and court previews (owner decision, November 1, 2026, #320)

Once the Queue Session is live, new court windows are bounded by the actual start (`startedAt`),
not the scheduled start. Courts using the default session start open at Start session; deliberately
staggered court starts keep their times. Retain the scheduled session time and existing earlier
court starts when editing a booking (used starts remain fixed). This does not change cost or
minimum-games calculations. Closing times remain advisory.

The Add / Edit court preview validates the same window as submit, immediately marks the offending
field, and never shows success for a rejected window. Booking duration is planned start to close;
“opens in” counts down to the planned start. An already-open booking shows time left; a passed
booking shows Booking ended. Session-end bookings explain that they follow the session end, and every time shows its
day (see [Times and days](#times-and-days-owner-decision-november-6-2026)).
