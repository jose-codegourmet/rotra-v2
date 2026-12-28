# Product terms — ROTRA v1

**Last verified:** 2026-12-15 (Discount, D-2026-12-15-03, #1215; Prepared match, D-2026-12-15-04, #1218); 2026-12-03 (Reserved slot, D-2026-12-03-01, #1216); 2026-11-27 (Win chance, Favored, Upset); 2026-11-25 (Almost done, Match making factors, Handicap · tonight; Top quarterly, Club leaderboard, Podium; D-2026-11-25-04); 2026-11-22 (Trusted host, Host; Refund and Reject and refund, #1014; Waiver and Slot history, #1013; Transfer link, #1012); 2026-11-18 (leaderboard terms; scoring mode, deuce and best of 3) · **Owner:** product owner · **Single source of vocabulary.** If a word here
disagrees with a business, screen, or database doc, this file is wrong and must be fixed in the same PR.

**Read this when** a task uses a domain word, or names a type, component, route, query key, enum value,
or piece of UI copy. Rules behind each term live in the business docs linked per section.

---

## 1. Spelling and naming rules

| Rule | Right | Wrong |
|---|---|---|
| Product name is all caps in UI copy | ROTRA | Rotra, rotra |
| The one lowercase exception: the result-slide footer, exactly | powered by rotra | Powered by ROTRA |
| Queue, never the legacy "Que" (code, copy, docs) | Queue, Queue Session, Queue Master | Que, Que Session, Que Master |
| The player app's product name | Player Information | Players app, Profile app |
| Match done and Session done are different actions | Match done · Session done | Finish, Complete, End (ambiguous) |
| An invalid game is "invalid", never "void" or "unscored" ("Cancelled" is only a session status, never a match's) | Invalid match | Voided, Unscored, Cancelled |

The prototypes call the Player Information app "ROTRA Players"; that is a prototype title, not the product name.

---

## 2. Products, apps, and people

| Term | Meaning | In code |
|---|---|---|
| Queue | Club-operated session app; main v1 product | `apps/queue` |
| Player Information | Public profiles, shared rank, overall leaderboard; personal profile editing | `apps/player` |
| Admin | Platform owner's tools: clubs, licenses, players, settings, flags | `apps/admin` |
| World | Nearby-club discovery. **v2 — do not build anything for it** | — |
| Club | The organisation that runs sessions; has a fixed founding location | `Club` |
| Club account | The club's single username + password. One account = one operating authority | `ClubAccount` |
| Queue Master / QM / club operator | Whoever is signed in to the club account. Owner, manager, and QM are the same authority in v1 | — (not a role enum) |
| Platform owner | The person running ROTRA; the only Admin user | `AdminAccount` |
| Public viewer | Anyone with a link; no sign-in | — |
| Registered player | Player who claimed a profile (phone + email; signs in with Google, older accounts with a password) | `PlayerAccount` |
| Tutorial | One step-by-step guide for the Queue Master in the Queue app: title, summary, numbered steps (Tap, Happens, Check) with a still picture each. `Q-TUTORIAL`, route `/tutorials/[slug]` (#1220) | `tutorial` |
| Tutorials | The Queue app's guides section: the last left-nav item, an index of five topic groups plus the FAQ. Static content, readable offline. `Q-TUTORIALS`, route `/tutorials` | `tutorials` |
| FAQ | One page of short questions and answers for the Queue Master, grouped like the Tutorials, each linking to the tutorial that shows it. `Q-FAQ`, route `/tutorials/faq` | `faq` |

There is **no role switcher, manager invite, or per-person attribution** in v1. Actions are attributed to the
club account and device, not a human.

---

## 3. Sessions and capacity

Rules: [Sessions](business_logic/product/queue/modules/sessions/README.md) ·
[Players](business_logic/product/queue/modules/players/README.md)

| Term | Meaning |
|---|---|
| Queue Session | A whole club event, e.g. 8–11 PM. One club has at most one active session |
| Session states | **Prepared** (set up, not started) → **Active** (running) → **Finalized** (validly finished) or **Invalid** (untrusted records). A prepared session can instead become **Cancelled** (called off before Start session; final). DB proposal adds a transient `finalizing` and names finalized `completed` |
| Slot | An operator-confirmed place in a session |
| Slot budget | Players per court (club default 8) × courts = number of slots |
| Reserved slot | One of the slot budget the Queue Master holds back for a player they expect, set as a count in setup (**Reserved slots**, 0 by default). Counts toward the budget; never taken by a join request, a member join or **Fill N open slots**; the public page shows it as a **Reserved** tile and “N slots left · R reserved”. The Queue Master fills one through Add player (**Use a reserved slot**) or **Give a reserved slot**, ignoring the level bands, or releases it (**Release one** / **Release all**); Start releases every unassigned one, filled from the front of the waitlist. Code `QueueSession.reservedSlots` (the unassigned count), column `queue_sessions.reserved_slots` ([D-2026-12-03-01](mvp/decisions/2026-12-03.md#d-2026-12-03-01), #1216) |
| Waitlist | Players awaiting admission; prepared placement is first-come, while during an active session the Queue Master may choose anyone |
| Session link | The session's public page URL. Guests can send a join request from it (name, optional nickname and level; no phone since November 16, 2026, [D-2026-11-16-04](mvp/decisions/2026-11-16.md#d-2026-11-16-04)) |
| Join request | A request for a slot from the session link, by a guest or a signed-in ROTRA player ([D-2026-11-09-02](mvp/decisions/2026-11-09.md#d-2026-11-09-02)). Holds nothing until the QM confirms or declines. Not a Match request |
| No show (cancelled) | A rostered player who never turned up, taken off tonight's roster by the Queue Master after Start (away, no games, in no match). Their slot opens; **Back to roster** undoes it while a slot is free. Not a Drop-out notice (the player's own notice before start) and not a Cancelled session. Owes no fee; shown only on the Queue console. Owner comment, November 13, 2026; decided November 14, 2026 (D-2026-11-14-02) |
| Drop-out notice | **I can't make it** from a confirmed signed-in player before start. Shows under **Requests** (“Can't make it”); the slot frees only when the QM taps **Remove from roster** ([D-2026-11-09-03](mvp/decisions/2026-11-09.md#d-2026-11-09-03)) |
| Slot transfer | **Transfer my slot** from a confirmed signed-in player before start: a request to hand their slot to another registered ROTRA player, found by exact RTR ID. Shows under **Requests** (“Slot transfers”); nothing moves until the QM taps **Approve** (the recipient takes the slot, a waitlisted recipient leaves the waitlist, the slot count never changes) or **Reject** (the sender keeps the slot and payment), or **Reject and refund** (a recorded full **Refund**, the sender's registration cancelled, the slot to the first eligible waitlisted player, FIFO; #1014). Pending ones expire at Start. Not a Drop-out notice and not a Move to waitlist ([D-2026-11-22-03](mvp/decisions/2026-11-22.md#d-2026-11-22-03), #1011) |
| Transfer link | A single-claim link a confirmed player makes on **Transfer my slot** when the recipient has no ROTRA account (`/s/<slug>?transfer=<token>`). The first signed-in player to tap **Claim this slot** claims it; the Queue Master still approves or rejects. It works only while that transfer is pending and before Start: rejection, either side's withdrawal, Start and Cancel session end it, and the sender makes a new one. Not a Session invite and not a registration claim link ([D-2026-11-22-04](mvp/decisions/2026-11-22.md#d-2026-11-22-04), #1012) |
| Requests · N | Before Start: the preparation card for join requests, drop-out notices and slot transfers. After Start: the **Match requests · N** button at the upper right of the live console, match requests only, in the warn colour while any is waiting; join requests close at Start ([D-2026-11-09-05](mvp/decisions/2026-11-09.md#d-2026-11-09-05), [D-2026-11-11-11](mvp/decisions/2026-11-11.md#d-2026-11-11-11)) |
| Bagging mode | A session-wide switch in Generate matches (doubles only). While it is on, the **Bagging pairs** list guides every Generate tab, including Catch Up; Auto Queue and hand-built matches are untouched ([D-2026-11-11-11](mvp/decisions/2026-11-11.md#d-2026-11-11-11)) |
| Bagging pair | Two players the Queue Master keeps together as partners for the games picked in **ALL 1 … N** (N = the session minimum). A player is in one pair at a time; an applicable pair with both players free leads the next doubles draft |
| Move to waitlist | The Queue Master's action on a roster player (before Start, and after Start when the player is not in a match) that puts them at the end of the waitlist (strict first come, first served), keeping their level and paid mark. A player does the same to themselves with **Move me to the waitlist** on the session page |
| Over capacity | A roster past its slot count after the Queue Master adds someone anyway (**Add NAME anyway?**); the count reads 25/24 in the warn colour and expected games are recomputed |
| Participant profile card | The dialog a signed-in player opens by tapping a participant tile on the session page (and the Queue Master opens from any avatar): banner, picture, name, level, status, About and 90-day stats. Private players show only their picture and banner; guests show a “no profile yet” card; an unclaimed player's card is public ([D-2026-11-16-04](mvp/decisions/2026-11-16.md#d-2026-11-16-04)) |
| Session invite | A confirmed or waitlisted player's share card and link for one session, carrying a short invite code; the QM's join request card says “Invited by NAME” ([D-2026-11-09-08](mvp/decisions/2026-11-09.md#d-2026-11-09-08)) |
| Always require a request | The Session link card switch under Accept join requests ([D-2026-11-12-02](mvp/decisions/2026-11-12.md#d-2026-11-12-02)). Off (default): a **club member** (a registered ROTRA Player linked to one of the club's current saved player records) joins an upcoming session right away with **Join as NAME** / **Join the waitlist as NAME**, no join request; on: members send a join request like everyone else. Guests and non-members always request. Code `QueueSession.alwaysRequireRequest`, column `queue_sessions.always_require_request` |
| Join a slot · Be waitlisted | The player's choice on a join request ([D-2026-11-11-02](mvp/decisions/2026-11-11.md#d-2026-11-11-02)): a slot, or a waitlist place. Join a slot is unavailable before start while every slot is taken. Code value `placement`: `slot` · `waitlist` · `from_waitlist` |
| Join from waitlist | A waitlisted signed-in Player's request for a slot while slots are open; the Queue Master confirms it (**Give slot** / **Admit player**) and it never overfills before start ([D-2026-11-11-02](mvp/decisions/2026-11-11.md#d-2026-11-11-02)) |
| Scoring mode | How games are scored in one Queue Session, picked in setup (mockup and mock app; real mode reads 16/31 until the migration, [D-2026-11-18-04](mvp/decisions/2026-11-18.md#d-2026-11-18-04)): **16/31** (default), **16/31, no deuce**, **11/21**, **11/21 × 3**, **21 × 3**. Decides the valid game scores and whether a match is one game or a best of 3. Not the same as Session mode (Chill, Fair, Hard). Always "Scoring" in copy |
| Deuce | A game tied one point short of the target (30–30 for 31, 20–20 for 21) goes on until one pair leads by 2 (32–30, 33–31). No cap. Only in 16/31, 11/21 and 11/21 × 3. Write "Deuce" or "no deuce"; "slide" for a game going past the target is not a ROTRA word |
| Best of 3 | A match of up to 3 games to 21 in 11/21 × 3 and 21 × 3. The first pair to win 2 games wins; game 3 is played only at 1–1. Every game score is kept. Write "best of 3" |
| Session mode | Pairing preset: **Chill** (≈30% easy games), **Fair** (mostly level-matched, ≈10% easy), **Hard** (allows 2–3 games in a row) |
| Formats | Standard: singles, doubles. Fun: 1v2, 3v3, 4v4, 5v5 (5v5 uses two courts) |
| Calculated minimum | Minimum-games target estimated from courts, length, players, formats; operator can override |
| Planned start | A court booking start; the court is unavailable for dispatch until then |
| Open until | A court's planned end, fixed or following session end; a reminder, never a hard stop |
| Booking ended | A court past its closing time, free or with a match on it (warning style) |
| Short on players | Live console banner when the present players can't fill every open court: "7 players present: enough for 1 doubles court. 3 sit out each game." A free court that can't get a match says "Not enough free players." |
| Planned end | The session's scheduled end (in setup, also a court's). A reminder: the session never closes at it. Past it the console says "Planned end passed N ago" (Correct Queue Time Format: "N min", then "N h", from 24 hours "long time ago") |
| Set end time | Live action in **Courts and time** (header button, formerly **Extend time**): move the session end to any time after now; **Extend 30 min / 60 min** are shortcuts. The start time is fixed after Start session |
| Venue | A place the club plays; the club's founding location is separate and fixed |
| Session record | Read-only view of a finalized, invalid or cancelled session |
| Cancel session | Preparation action that calls off a prepared session before Start session. Final; optional reason. Not "Delete session" (a session nobody is confirmed in) |

---

## 4. Players, identity, and presence

Rules: [Players](business_logic/product/queue/modules/players/README.md) ·
[Identity](business_logic/product/player-information/modules/identity/README.md)

| Term | Meaning |
|---|---|
| Saved club player | A player the club remembers. Not necessarily a formal member |
| Guest | A name only, in one club's Saved players: no email, no phone, no account, no RTR ID. A guest's games never join an account by name or by themselves; they come along when the guest registers through their own invite link ([D-2026-11-18-07](mvp/decisions/2026-11-18.md#d-2026-11-18-07)), or after the club adds an email and the guest becomes unclaimed ([D-2026-11-16-04](mvp/decisions/2026-11-16.md#d-2026-11-16-04)) |
| Lookup pending | New player entered with an email or a social link while offline (the link since November 23, 2026, #1019: it is looked up first and wins over the email); when the device syncs, ROTRA links them to the player who already has that email (registered or unclaimed) or saves them as unclaimed with a new RTR ID ([D-2026-11-16-04](mvp/decisions/2026-11-16.md#d-2026-11-16-04); before November 16, 2026 the phone was the key) |
| Unclaimed (player / profile) | A person a club saved with a **required email** who hasn't registered (*since November 23, 2026, #1019:* an email **or a social link** — Facebook, Instagram, YouTube or LinkedIn — is the entry key; one normalized link = one unclaimed person across clubs, the link wins over the email when they point to different people, it is public on the profile, the club can edit or remove it, and with no email and no link left the record goes back to Guest; once the person registers the link is only a profile link). Gets an RTR ID when saved. One email = one person = one RTR ID across clubs (a thin shared ROTRA entry: email + RTR ID); each club keeps its own name, nickname, picture, level and optional phone for them and edits only its own. A club can never edit the email. Public, and on the leaderboard only while exactly one club has saved them ([D-2026-11-16-04](mvp/decisions/2026-11-16.md#d-2026-11-16-04)) |
| Details required | The tag on an older unclaimed record that has a phone and no email. The Queue Master adds an email or deletes the record ([D-2026-11-16-04](mvp/decisions/2026-11-16.md#d-2026-11-16-04)) |
| Player lookup | Finding a ROTRA player to add (Queue › Add player › Player Information, and Saved players › Add player): by any part of their **name or nickname** as it is typed, best match first, for registered and unclaimed players alike ([D-2026-12-09-01](mvp/decisions/2026-12-09.md#d-2026-12-09-01)); a full RTR ID or email returns that one player, and (since November 23, 2026, #1019) a full social link finds an **unclaimed** player. Unclaimed players are shown with the first club's name and picture ([D-2026-11-23-01](mvp/decisions/2026-11-23.md#d-2026-11-23-01)) and the club enters its own name for them. An **Always private** player is found only by their exact RTR ID or exact email, never by name, part of a name or nickname ([D-2026-12-26-02](mvp/decisions/2026-12-26.md#d-2026-12-26-02), built in real mode; mock mode still finds them by name). A player who chose Hide me from Player Information, an archived person or a guest is never found |
| Registered player | Claimed profile with required phone and email that signs in with Google (password accounts from before November 16, 2026 connect Google by the deadline, [D-2026-11-16-01](mvp/decisions/2026-11-16.md#d-2026-11-16-01)) |
| Verified | The status on top of Registered (the four statuses are Guest, Unclaimed, Registered, Verified). A registered player with Google connected, a phone on the account and the ROTRA email equal to the Google email. Shown on the **Verification** page and the own profile; others see only **Verified** or **Not verified** on the public profile, and Admin sees it in the Players list ([D-2026-11-23-07](mvp/decisions/2026-11-23.md#d-2026-11-23-07)); never typed in except by Admin ([D-2026-11-16-02](mvp/decisions/2026-11-16.md#d-2026-11-16-02)) |
| Verified by Admin | The Admin override that marks a player verified without the three checks ([D-2026-11-16-02](mvp/decisions/2026-11-16.md#d-2026-11-16-02)) |
| Sign-in methods | Google (required) and, for older accounts, email and password; shown in Privacy and contact |
| Notification | A private, in-app message to one signed-in player about something that happened (session, invite, club, rank, account) ([D-2026-11-16-03](mvp/decisions/2026-11-16.md#d-2026-11-16-03)) |
| ROTRA announcement | A message from the platform owner shown as the yellow band under the Player top bar and pinned in Notifications |
| Always private | The strictest **Profile visibility** level (Public · Private · Always private; default Private). Nobody but the player sees their name, level and games; the picture and banner stay public ([D-2026-11-11-11](mvp/decisions/2026-11-11.md#d-2026-11-11-11)) |
| Hide from Player Information | The player's switch **Hide me from Player Information**: clubs can't find them in Queue's Add player › Player Information lookup (by name, nickname, RTR ID or email), and they're left out of public club page member lists; Saved players, Admin and the public session page are unaffected ([D-2026-11-11-11](mvp/decisions/2026-11-11.md#d-2026-11-11-11)). A club that types their email in New player still links its record to their account and sees it ([D-2026-12-27-02](mvp/decisions/2026-12-27.md#d-2026-12-27-02)) |
| Profile banner | The strip across the top of a player's profile card, public like the picture. A player picks one of the predefined banners the platform owner manages in Admin › Settings › Profile banners; no uploads ([D-2026-11-11-11](mvp/decisions/2026-11-11.md#d-2026-11-11-11)) |
| Public club page | A club's public page at `/clubs/[clubId]` in Player Information (epic P07): header, members, upcoming sessions and a calendar. Not the club's session page and not the invite link ([D-2026-11-11-11](mvp/decisions/2026-11-11.md#d-2026-11-11-11)) |
| Player ID / RTR ID | A person's ROTRA identifier, e.g. `RTR-PH-CEB-031526-0001`. Given when a club first saves their email (unclaimed) or when they register, and kept on registration. The place part comes from the first club that entered the email. No club or player can change it; Admin can, by changing the registration place or date, and the new ID replaces the old one on every record that holds it. A retired ID (a mistyped email's record, deleted) is never reused ([D-2026-11-16-04](mvp/decisions/2026-11-16.md#d-2026-11-16-04)). Never a database key |
| Display name | How a player is named: their **nickname**, or their **full name** when they have none. A profile card shows the display name in bold, the full name under it when there is a nickname, then a small **Copy RTR ID** button. Applied to profile cards first ([D-2026-11-13-04](mvp/decisions/2026-11-13.md#d-2026-11-13-04)); other places follow in a later pass |
| Gender | A player's optional **Male** or **Female**, public on their profile. Not given until the player (or, for guests and unclaimed players, the Queue Master) adds it ([D-2026-11-19-01](mvp/decisions/2026-11-19.md#d-2026-11-19-01)) | Sex, M/F in UI copy |
| Match category | **Men's**, **Women's**, **Mixed** or **Genderless**, from the players' genders, shown with the format: “Men's Doubles”, “Mixed Doubles”, “Genderless Singles”. Any player without a gender makes the match Genderless. A label only ([D-2026-11-19-01](mvp/decisions/2026-11-19.md#d-2026-11-19-01)) | Open category, Unisex |
| Club nickname | A nickname a club's Queue Master gives a **registered** player, kept by that club. Shown only on the Queue Master's screens (console, roster, Saved players). Players, results and leaderboards see the nickname on the player's ROTRA account. Guests and unclaimed players have one nickname, the club's ([D-2026-11-18-03](mvp/decisions/2026-11-18.md#d-2026-11-18-03)) |
| Invite (link) / Registration invite | Per-player link for a guest or unclaimed player to create or claim an account. Never books a session ([D-2026-11-09-06](mvp/decisions/2026-11-09.md#d-2026-11-09-06)). It belongs to that player: registering through it claims that club record, a guest's too, so their games there stay with them ([D-2026-11-18-07](mvp/decisions/2026-11-18.md#d-2026-11-18-07)). Works once, lasts 7 days. Not the club invite link, which never claims a record |
| Club invite code | The secret `k` value of the club invite link (`/register/[clubId]?k=<code>`), stored in `clubs.invite_code`; every club has one, a plain link without a valid code is refused, and Regenerate link replaces it ([D-2026-11-12-01](mvp/decisions/2026-11-12.md#d-2026-11-12-01)) |
| Club invite link | One standing link per club (`/register/[clubId]`) with a share card; a new person registers through it and joins the club's Saved players (“Joined via club link”), a signed-in player taps once to join ([D-2026-11-09-06](mvp/decisions/2026-11-09.md#d-2026-11-09-06), [D-2026-11-09-08](mvp/decisions/2026-11-09.md#d-2026-11-09-08)) |
| Joined via | How a saved player entered the club: “Joined via club link”, “Joined via session link” or “Added by the club” ([D-2026-11-09-06](mvp/decisions/2026-11-09.md#d-2026-11-09-06)) |
| Guest linking | **Removed November 16, 2026** ([D-2026-11-16-04](mvp/decisions/2026-11-16.md#d-2026-11-16-04)): **Link** on a join request and **Link to saved player…** are gone. Adding an email to the guest does that job. If the email already belongs to a saved player in the same club, the Queue Master confirms (“Same person as NAME?”) and the guest's record moves into that player's |
| Trusted host | A club's saved player (registered, unclaimed or guest; no ROTRA account needed) that the club put on its **trusted-host list** in Club settings › Trusted hosts. Listed first in the session host picker; a linked ROTRA player shows a **Host** badge for that club on their profile. Informational only: never a role, permission or sign-in. Removing one never removes the saved player or past session hosts ([D-2026-11-22-01](mvp/decisions/2026-11-22.md#d-2026-11-22-01)) |
| Host (session host) | A saved player assigned to host one Queue Session, shown in its **Hosts** section (optional; zero is fine). Being a host also registers them as a playing participant, counted once toward capacity. Shown, not a permission ([D-2026-11-22-01](mvp/decisions/2026-11-22.md#d-2026-11-22-01)) |
| Self check-in | **I'm here** on the session page sets Present for a confirmed signed-in player; the roster shows “Checked in themselves · TIME”, the QM's last action wins, and the club setting **Players can check themselves in** can turn it off ([D-2026-11-09-03](mvp/decisions/2026-11-09.md#d-2026-11-09-03)) |
| Present | Operator switch: the player is available to automatic generation |
| Available | Present **and** not on a court right now |
| Wait time | Minutes since the player's last game ended (or since marked present). Derived, never stored as a status |

Phones and emails are **never public**, never in search results, participant cards, exports, or error text.

**Owner decisions, October 28, 2026:** a phone-linked profile and permanent RTR ID are matched/created as soon as the entry successfully syncs, without waiting for Session done. After a guest's identity is confirmed and linked, earlier valid games also contribute to personal history and ranking under the existing eligibility and rolling-window rules. Original dates, club history, and permanent results are preserved; linking never counts a game twice. Identity-confirmation evidence and mistaken-link handling still need specification.

**Updated November 11, 2026 ([D-2026-11-11-03](mvp/decisions/2026-11-11.md#d-2026-11-11-03)):** an unclaimed profile stays in its club and gets no RTR ID; the RTR ID is given on registration. On registration, every club's record with the same phone links to the account automatically, and the history rules above apply.

**Updated November 16, 2026 ([D-2026-11-16-04](mvp/decisions/2026-11-16.md#d-2026-11-16-04)):** this replaces the phone-based rules in the two notes above. The four statuses are **Guest**, **Unclaimed**, **Registered** and **Verified**. The email, not the phone, makes a record unclaimed and is what joins records to an account: on registration the person keeps the RTR ID and every club's record under that email joins the account with its games (original dates, each game once, permanent results unchanged). If more than one club saved the email, the person picks one club's version as their starting profile. The mockups and the mock data (`packages/data`, #923) follow this; the app screens are not wired to it yet, and real mode (the P08 schema and services) still follows the November 11 rules until the decision is built there. Still open: lookup by phone and by QR, QR codes and links already shared with an old RTR ID, the Confirm player step for another club's unclaimed player, whether a phone still links a record on registration, and which email is matched ([business open decisions](business_logic/product/open-decisions.md)).

---

## 5. Levels and ranking

Rules: [Ranking](business_logic/product/player-information/modules/ranking/README.md)

| Term | Meaning |
|---|---|
| Playing level | One of nine: Beginner, Intermediate, Advanced × Low, Mid, High (e.g. "Intermediate High") |
| Club assessment | The latest of the nine levels one club assigned to a player |
| Session playing level | The level the club set for this session. Set in preparation (late entries when added); the Queue Master can change it during play from Edit player, and the level at Session done is the night's level ([D-2026-12-14-01](mvp/decisions/2026-12-14.md#d-2026-12-14-01)) |
| Shared rank | Cross-club skill rank, based on wins weighted by opponent strength |
| Top annual, Top quarterly, Top monthly, Top weekly | The four leaderboard periods, on ROTRA’s cross-club leaderboard and on each club leaderboard. Each shows the top 50 by wins in standard matches for the calendar period (quarters: January to March, April to June, July to September, October to December). Top annual replaces the overall list. Players with the same wins and win rate share a place (D-2026-11-25-04) |
| Club leaderboard | A club's own leaderboard on its club page: the same four periods, counting only standard-match wins in that club's sessions; anyone who played in them can appear (D-2026-11-25-04) |
| Podium | The top three places above a leaderboard's list; always shown, empty steps included; players sharing a place are stacked on its step (D-2026-11-25-04) |
| Needs reassessment | Skill rank remains visible after three months without play and needs a fresh assessment |

---

## 6. Queueing

Rules: [Queueing](business_logic/product/queue/modules/queueing/README.md)

| Term | Meaning |
|---|---|
| Waiting queue | **One** ordered match list shared by all courts. Order is a suggestion; any ready match can start |
| Manual | Operator builds a lineup slot by slot |
| Make match | Operator picks players; ROTRA picks the format from the count and balances teams |
| Suggest | ROTRA proposes one lineup with a reason, for approval |
| Main Queue | Accepted shared waiting list used for dispatch |
| Prepared match | A waiting match the Queue Master lines up in the Main Queue during Preparation, from the confirmed roster, present or not ([D-2026-12-15-04](mvp/decisions/2026-12-15.md#d-2026-12-15-04)). Start session keeps it in the Main Queue, in order; only the club account sees it before that. Not a Draft, and not a separate list |
| Generate matches | Five alternative generation tabs holding drafts until explicitly transferred to the Main Queue. Formerly called Auto Queue; renamed 2026-11-06. Never "Generate Queues" (a session has one queue) |
| Auto Queue · Manual Queue | The per-session court-fill switch on the Courts section (owner decision, November 6, 2026). **Manual Queue** (default): a free court proposes the next ready match and the operator taps **Put on court**. **Auto Queue**: ROTRA puts the next ready match On court by itself. Neither mode ever starts a match |
| Put on court | Places a waiting match on a free court (two for 5v5). The match becomes On court; nothing starts |
| Send back to queue | Returns an On court match to the **top** of the queue and frees its court |
| Swap with the queue | Puts the next ready waiting match on an On court match's court and moves the On court match into that match's queue place |
| Available Players / Plan Ahead / Longest Wait / Fewest Games | Generate matches strategies |
| Expected finish | An estimate of when a Playing match ends, from time only: the session's scoring mode (its typical and long match minutes) and the minutes played. ROTRA has no live score, so it never knows the real score or a deuce. Shown on the Playing court card and used by Plan Ahead (mockup, November 23, 2026). Code: `finishOf` |
| Almost done | The Queue Master's optional switch on a **Playing** court card, flipped after asking the players. While on, the court reads “Almost done” in place of the expected finish and Plan Ahead treats those players as free soon (0 minutes left). It resets at Match done and whenever the match leaves Playing ([D-2026-11-25-02](mvp/decisions/2026-11-25.md#d-2026-11-25-02); mockup only). Code: `almostDone` |
| Match making factors | The three checks Generate matches uses, in priority order (a ladder, not a points score): **Whose turn** (fewest games, longest rest, and the exhaustion rule: 2 games in a row, Hard mode 3, then sit out at least one), **Fresh faces** (no one from the player's last 2 games as partner or opponent, unless no match is possible otherwise) and **Even game** (teams split by level adjusted by tonight's results only) ([D-2026-11-25-01](mvp/decisions/2026-11-25.md#d-2026-11-25-01); mockup only) |
| Handicap · tonight | Spots the Queue Master marks on a figure in the live Edit player sheet (shoulders, elbows, wrists, lower back, knees, ankles). Any handicap makes the player exhausted after 1 game in a row instead of 2 (Hard 2 instead of 3). Session only and Queue Master only: cleared when the session ends, never public ([D-2026-11-25-03](mvp/decisions/2026-11-25.md#d-2026-11-25-03); mockup only). Code: `handicap` |
| Win chance | Each pair's chance to win a match, in percent, on the Queue Master's match cards (never "Odds"). A pair at 65% or more is **Favored**; a completed match the Favored pair lost is an **Upset**. From each player's form rating: level, club win rate, best day, leaderboard, tonight's results, games in a row, handicap. Also what Even game balances by ([D-2026-11-27-02](mvp/decisions/2026-11-27.md#d-2026-11-27-02)). Players see it too, on finished games in ROTRA Player and from the lasting signals only ([D-2026-11-27-03](mvp/decisions/2026-11-27.md#d-2026-11-27-03)). There, a game with an Always private player other than the viewer reads **Hidden**, with no Upset ([D-2026-12-27-01](mvp/decisions/2026-12-27.md#d-2026-12-27-01)). Code: `winChance`, `PlayerForm` |
| Catch Up | Generate matches strategy with an explicitly chosen game target, separate from the session minimum. “Games each player should reach” prioritizes eligible players below that number; completed games, Main Queue waiting assignments and earlier drafts in this batch count toward reaching it in the plan. Planned games are not completed results |
| Draft | A suggested future lineup held outside the Main Queue; neither queued nor played |
| Regenerate | Rebuilds unprotected waiting matches; keeps protected manual ones |
| Protected manual match | Created or edited by the operator; survives regeneration unless it needs attention |
| Match number | Fixed creation-order number: Match 1, 2, … Never reused |
| Queue position | Current place in the waiting queue: #1, #2, … Changes as matches move |
| Ready to start | Waiting match whose players are present and free, with enough free courts |
| Next eligible | First ready match in queue order, proposed to a free court |
| Blocked | Waiting match held only because a player is busy (On court or Playing) or courts are busy |
| Needs attention | Waiting match with a broken lineup (incomplete, or a player not present) |

---

## 7. Matches and results

Rules: [Matches](business_logic/product/queue/modules/matches/README.md) ·
[Results](business_logic/product/queue/modules/results/README.md)

| Term | Meaning |
|---|---|
| Standard match | Singles or doubles; can count toward long-term performance |
| Fun match | 1v2, 3v3, 4v4, 5v5; counted locally only |
| On court | Match status between Waiting and Playing: placed on a court, not started. Lineup can still change; players are busy. Court chip **Getting ready** |
| Getting ready · Playing | Court card chips for an On court match and a started match. Playing also has a steady accent glow |
| Start match | Explicit operator tap that starts an On court match; the timer starts here. Never automatic, in Manual Queue or Auto Queue. Not "Start game" |
| Substitution | Swapping a player in a **Playing** match. By default neither the outgoing nor incoming player gets credit for that game. A replacement while On court is a lineup change, not a substitution |
| Game credit (Who gets this game?) | The substitution choice: Nobody (default), the incoming player, or the outgoing player, never both. The credited player gets the game, minimum credit and win/loss for the session only, never long-term performance or rank |
| Match done | Confirmed winner (+ optional score). **Permanent**; frees the court(s) |
| Invalid match | No game, win, loss, or minimum-game credit. **Permanent**; frees the court(s) |
| Live leaderboard | Operator's running standings during the session; not official history |
| Session done | Online finalization after sync and reconciliation, with no game in play |
| Invalid session | Unrecoverable or untrusted records; no performance contribution, no slides |
| Cancelled session | A prepared session called off before Start session (owner decision, November 6, 2026). Final, optional reason; roster, waitlist and payment marks kept read-only; refunds happen outside ROTRA and the record lists **Refund everyone who paid** to record each one (#1014); join requests close and pending slot transfers are cancelled; counts nowhere. Code value `cancelled`. Not an Invalid session, and not an invalid match |
| Result slides | Three private slides made at valid Session done: Standings, Awards (MVP, Most Improved), Off Day |
| Off Day | Below-baseline session performance. Private unless explicitly included when sharing |
| Publish | Optional sharing of chosen slides on the public page. Separate from profile/rank sync |
| Match request | A present, signed-in, confirmed player asks for a specific game (format from the six pills the session's **Players can request** setting allows, partners, opponents or “Anyone”). The QM sees it in **Requests › Match** with each player's games against the minimum, level and “On Court 2” / “In queue #3”, then **Add to queue** (a waiting match at the end of the Main Queue, Anyone spots filled from present players with the fewest games) or **Decline**. Closes by itself when anyone named stops being present or the session ends ([D-2026-11-09-05](mvp/decisions/2026-11-09.md#d-2026-11-09-05)) |

---

## 8. Offline and sync

Rules: [Offline](business_logic/product/queue/modules/offline/README.md) ·
[Experience contract § Save and sync language](screens/product/experience-contract.md#save-and-sync-language)

| Term | Meaning |
|---|---|
| Download (a session) | Copy a prepared session to this device so it can run offline |
| This device | The operator's current browser/device and what it has downloaded |
| Pending change | A local, durably saved change the server has not accepted yet |
| Reconciliation | Matching records across devices before Session done |
| Conflict | Two records disagree; needs operator review. Never resolved by last-write-wins |
| Interruption recovery | Continuing a session after a device was lost or closed mid-session |

Use the sync labels exactly: **Saving on this device**, **Saved on this device · waiting to sync**,
**Syncing**, **Synced**, **Needs attention**, **Changes could not be saved**.

---

## 9. Financials

Rules: [Financials](business_logic/product/queue/modules/financials/README.md)

| Term | Meaning |
|---|---|
| Cost estimate | Optional court + shuttle + entrance-fee cost for one session, with payment per player and profit or loss |
| Break-even | Total estimated cost ÷ players, rounded up. The default payment per player |
| Payment per player | What each player pays: break-even, or a custom amount (showing profit or loss) |
| Entrance fee | Per-head venue cost, listed for transparency, covered by the payment per player |
| Payments checklist | Manual record per player per session: a quick paid tick or the amount received (#479). **ROTRA never collects money** |
| Payment status | Amount received vs. today's payment per player (#479): **Paid** (equal), **Partial** (less; “₱X left”), **Reimburse** (more; “₱X to return”, a reminder only, never a refund), **Unpaid** (nothing). Code `PaymentStatus` kinds `paid` · `partial` · `reimburse` · `unpaid` |
| Discount | Whole pesos or a percentage off one roster player's payment for one session, set by the Queue Master on Payments (#1215, [D-2026-12-15-03](mvp/decisions/2026-12-15.md#d-2026-12-15-03)). The club absorbs it; shown only on the Queue Master's screens. Not **Free** (owes nothing, leaves the split) and not a **Waiver** (slot transfers) |
| Waiver | The part of a slot's amount due that an approved slot transfer records as no longer owed, so the recipient is Paid in Full and owes ₱0 (#1013, [D-2026-11-22-05](mvp/decisions/2026-11-22.md#d-2026-11-22-05)): amount due − cash collected for the slot − earlier waivers. **A record, never cash:** never counted as collected and never “to return”. Shown as “₱X waived”. Not a refund (#1014) |
| Refund | A **manual full refund** (#1014, [D-2026-11-22-06](mvp/decisions/2026-11-22.md#d-2026-11-22-06)): the record that the Queue Master handed a player's whole cash for the slot back **outside ROTRA** (ROTRA moves no money, no gateway). Full refunds only, never a waived amount; one per player per session, append-only; the original payment stays. Recorded by **Reject and refund** on a slot transfer or **Record refund** on a cancelled session's **Refund everyone who paid** list. Collected shows the cash kept (received − refunded) with “₱X refunded” apart. Not **Reimburse** (a reminder of an overpayment) and not a waiver |
| Slot history | The read-only chain of approved slot transfers behind a slot, opened from the holder's Payments card: original payer, each recipient, what each giver paid, each waiver, approval times (#1013). Append-only |
| Payment status share | Copyable text of the session's Paid, Partial and Unpaid people (numbered, with amounts paid, balances and the cash collected) for the Queue Master and the public session page (#1010). Confirmed players and guests only; a waived amount is never collected cash. Not a Facebook share |
| Inventory | Club's list of shuttlecocks, equipment, and items with stock and cost per unit |
| Running low | Inventory item with 2 or fewer left |

Financial estimates are operator-only: never on public pages or exports. Money is integer centavos (PHP).

---

## 10. Admin and licensing

Rules: [Clubs and licenses](business_logic/product/admin/modules/clubs-licenses/README.md) ·
[Configuration](business_logic/product/admin/modules/configuration/README.md) ·
[Player management](business_logic/product/admin/modules/player-management/README.md)

| Term | Meaning |
|---|---|
| License | Paid monthly or yearly access for a club, activated manually in Admin after payment outside ROTRA |
| License term | One activated period (start, end, amount). Expiry blocks access except finishing an active session |
| Club price | Each club's own monthly and yearly price. Yearly must be less than 12 × monthly |
| Free (tester) club | Club with ₱0 license terms; expiry still works the same |
| Add club | The only way a club is created: by the platform owner. There is no club application flow |
| Club name change | A request from the club, approved in Admin. The old name stays until approved |
| Contact-change request | A registered player's request to change phone or email, approved in Admin |
| Public-page retention | How long public session pages stay up; deleting a page never deletes history |
| Ranking settings | Admin-adjustable weights (70/30) and match requirement. Saving makes a new version |
| Device | `Device` | `devices` | A browser on a club account; not a person. Enrollment rules pending #246 |
| Device stream | `DeviceSessionStream` | `device_session_streams` | One device's numbered operations for one session (`generation_no` per re-enrollment) |
| Sync change | `SyncChange` | `sync_operations` | Device-local display projection in the mock phase |
| Operation receipt | `SyncOperation` | `sync_operations` | Stored, immutable upload envelope with its state: `received` · `waiting` · `accepted` · `rejected` · `conflicted` |
| Sync status | `SyncStatus` | — | Device connectivity, pending count and problem projection |
| Session integrity | `SessionIntegrity` | — | Mock completeness and recovery state; no gap detection |
| Sync conflict | `SyncConflict` | `sync_conflicts` | Read-only device evidence; authority-selection rule pending |
| Feature flag | Platform-wide on/off switch with a fixed key the apps check. New flags start off |

---

## 11. Documentation IDs

Screen and dialog IDs name **documentation surfaces, not routes or component names**.

| Prefix | Meaning | Index |
|---|---|---|
| `Q-` | Queue screens, e.g. `Q-CONSOLE`, `Q-SETUP`, `Q-PUBLIC-DETAILS` | [Queue screens](screens/product/modules/queue/README.md) |
| `P-` | Player Information screens, e.g. `P-LEADERBOARD`, `P-OWN-PROFILE` | [Player screens](screens/product/modules/player-information/README.md) |
| `A-` | Admin screens, e.g. `A-CLUBS`, `A-LICENSE` | [Admin screens](screens/product/modules/admin/README.md) |
| `D-` | Confirmation dialogs, e.g. `D-WINNER`, `D-SESSION-DONE` | [Dialogs](screens/product/dialogs.md) |

Tickets and PRs cite these IDs so a reviewer can find the contract and the prototype screen.

---

## 12. Term → code identifier

Proposed names that keep mock types, components, and the later Prisma models aligned. Table names come
from the [database design](database_design/product/README.md). Add a row here **before** inventing a new one.

| Term | TS type / Prisma model | Table (proposed) | Notes |
|---|---|---|---|
| Admin account | `AdminAccount` | `admin_accounts` | Platform owner only |
| Admin audit event | `AdminAuditEvent` | `admin_audit_events` | Append-only "Record of actions" line; the summary never carries passwords or tokens |
| Club | `Club` | `clubs` | |
| Club account | `ClubAccount` | `club_accounts` | |
| Club name change | `ClubNameChangeRequest` | `club_name_change_requests` | `state`: `pending` · `approved` · `rejected` · `cancelled`; one pending per club; takes effect only when the platform owner approves |
| Venue | `ClubVenue` | `club_venues` | |
| License term | `ClubLicenseTerm` | `club_license_terms` | `plan`: `Monthly` · `Yearly`; idempotent on `sourceCommandId`; a free club's term is ₱0 with `paidOn` null |
| Club access | `ClubAccessState` | — | Admin projection from terms and today: `active` · `expired` · `scheduled` · `none` (Queue's gate state is `ClubAccess`) |
| Club expiry cycle | `ClubExpiryCycle` | `club_expiry_cycles` | Six-month public-page countdown from the first unlicensed day; renewal cancels it, a later expiry starts a new one. The mock records cancelled cycles in `ClubRetentionRecord` and derives the running one |
| Public-page retention | `RetentionState` | — | Projection: `none` · `restored` · `stale` · `due` · `failed` · `deleted` |
| Club entitlement | `ClubEntitlement` | `club_entitlements` | Projection of effective access; not stored in the mock (computed with `accessOf`) |
| Saved club player | `ClubPlayer` | `club_players` | `playerId` null = guest (in the code today also a club-only unclaimed record, until [D-2026-11-16-04](mvp/decisions/2026-11-16.md#d-2026-11-16-04) is built); `joinedVia`: `club_link` · `session_link` · `added_by_club`; `linkedToClubPlayerId` after a guest's record moved into another saved player's ([D-2026-11-09-06](mvp/decisions/2026-11-09.md#d-2026-11-09-06); now only through the same-email confirmation) |
| Trusted host | `ClubTrustedHost` (code `trustedHost`) | `club_trusted_hosts` | One current row per saved player (`removedAt` null); removal sets `removedAt`, the row stays as history ([D-2026-11-22-01](mvp/decisions/2026-11-22.md#d-2026-11-22-01)) |
| Host (session host) | `SessionHost` (code `sessionHost`) | `session_hosts` | Proposed (#1004): one current row per session and saved player; snapshots kept for finished sessions (#1008) |
| Saved player statistics | `SavedPlayerStats` | — | Derived club-wide totals; `SavedPlayerStatsCarousel` renders them; `useSavedPlayerStats` reads them |
| Queue Session | `QueueSession` | `queue_sessions` | `state`: `prepared` · `active` · `finalizing` · `completed` · `invalid` · `cancelled` (November 6, 2026; from `prepared` only), with `cancelled_at` and a nullable `cancel_reason` (code: `cancelledAt`, `cancelReason`) |
| Join request | `SessionJoinRequest` | `session_join_requests` | `status`: `pending` · `confirmed` · `declined` · `closed` (November 6, 2026: pending requests closed when the session is cancelled; not a decline); `playerId`, `inviteCodeId`, `linkedClubPlayerId` for a signed-in player, a Session invite and QM guest linking (**Link** was removed on November 16, 2026, [D-2026-11-16-04](mvp/decisions/2026-11-16.md#d-2026-11-16-04); the field is still in the code); `placement`: `slot` · `waitlist` · `from_waitlist` ([D-2026-11-11-02](mvp/decisions/2026-11-11.md#d-2026-11-11-02)) |
| Match request | `MatchRequest` | `match_requests` | `status`: `open` · `added` · `declined` · `cancelled` · `closed`; `matchId` set by **Add to queue** ([D-2026-11-09-05](mvp/decisions/2026-11-09.md#d-2026-11-09-05)) |
| Drop-out notice | `SessionDropOutNotice` | `session_drop_out_notices` | `status`: `open` · `closed`; `decision`: `kept` · `removed` ([D-2026-11-09-03](mvp/decisions/2026-11-09.md#d-2026-11-09-03)) |
| Slot transfer | `SessionSlotTransfer` / `SlotTransfer` | `session_slot_transfers` | `status`: `pending` · `approved` · `rejected` · `withdrawn` · `expired` · `cancelled`; approval releases the sender's entry with `release_reason` `transferred` ([D-2026-11-22-03](mvp/decisions/2026-11-22.md#d-2026-11-22-03)) |
| Discount | `PlayerDiscount` (`type`: `fixed` · `percent`, `value`), `amountDueFor`, `PlayerDiscountForm` | `session_players.discount_type`, `discount_value` | fixed in centavos; both null means none |
| Waiver | `TransferPaymentSnapshot.waivedMinor` (+ `priorWaivedMinor`), `SlotPaymentTransfer.waivedMinor` | `session_slot_transfers.waived_minor`, `prior_waived_minor` (with `amount_due_minor`, `amount_paid_minor`, `currency`) | written once by the approval; rules `@rotra/data/slot-transfer/transferAccounting.rules` |
| Slot history | `SlotPaymentTransfer.steps` (`SlotTransferStep`), `SlotTransferHistory` | approved `session_slot_transfers` rows chained sender entry → recipient entry | read-only |
| Refund | `SessionPaymentRefund` (`reason`: `transfer_rejected` · `session_cancelled`), `RefundList`, `RefundConfirmSheet` | `session_payment_refunds` (one per `session_player_id`; `slot_transfer_id` for Reject and refund); a refunded sender's entry has `release_reason` `refunded` | append-only; rules `@rotra/data/session-payment/refund-rules` |
| Transfer link | `SessionSlotTransfer.linkTokenDigest` / `SlotTransfer.linkTokenDigest`, `TransferLinkView` | `session_slot_transfers.link_token_digest`, `claimed_at` | a pending transfer with no recipient until claimed; `TransferLinkState`: `open` · `yours` · `approved` · `claimed` · `own` · `closed` · `expired` · `cancelled` ([D-2026-11-22-04](mvp/decisions/2026-11-22.md#d-2026-11-22-04)) |
| Session invite | `SessionInviteCode` | `session_invite_codes` | One `code` per player and session ([D-2026-11-09-08](mvp/decisions/2026-11-09.md#d-2026-11-09-08)) |
| Self check-in | `SessionPlayer.selfCheckedInAt` | `session_players.self_checked_in_at` | Null once the QM turns Present off; `left_at` for **I'm leaving** ([D-2026-11-09-03](mvp/decisions/2026-11-09.md#d-2026-11-09-03)) |
| Waitlist entry | `SessionWaitlistEntry` | `session_waitlist` | Ordered by `added_at` |
| Roster entry (slot) | `SessionPlayer` | `session_players` | Slot order is `confirmed_at` |
| Court in a session | `SessionCourt` | `session_courts` | `startsAt` (`starts_at`) is the planned start, `openedEarlyAt` (`opened_early_at`) the Start anyway time; `openUntil: null` follows session end. `useUpdateCourt` edits booking windows; a used start is fixed |
| Session finalization | `SessionFinalization` | `session_finalizations` | `state`: `running` · `committed` · `done` · `failed`; `stage`: `checking` · `finishing` · `player_records` · `slides` (`FinalizationStage`) |
| Session done review | `SessionDoneReview` | — | Read model for Q-SESSION-DONE: games recorded, participants, pending changes, games in play, unplayed waiting, below minimum |
| Session record | `SessionRecordSummary` | — | Read model for Q-HISTORY totals; an invalid session counts no games or players |
| Result snapshot | `SessionResultSnapshot` | `session_result_snapshots` | Private; generated at the finalization `slides` stage with `calculationVersion: 'prototype-reference'`; never for an invalid session |
| Standings row | `StandingRow` | — | One line of the snapshot's standings; positions are unique |
| Award history | `PlayerAwardHistory` | — | Per club player: prior club sessions and baseline win rate behind Most Improved / Off Day |
| Publication | `SessionPublication` | `session_publications` | `publishedSlides` ⊆ `standings` · `awards`; `includeOffDay` is explicit on every publish |
| Publication event | `SessionPublicationEvent` | `session_publication_events` | Append-only log of each publish (selection, Off Day choice, time) |
| Export frame | `ExportFrame` | `result_exports` | One Download images frame; `ExportFormat`: `story` (14 rows) · `feed` (10 rows) |
| Public session page | `PublicSessionPage` | `session_publications` public projection | Public-safe read model of a session by its slug, from the last synced state: details, participants (masked names, no contacts, level or presence), masked waitlist names, open slots, and only the published slides (Off Day only when included). `MyJoinRequest` is the visitor's own request status |
| Generate matches strategy | `AutoQueueMode` | — | `available` · `ahead` · `wait` · `fewest` · `catchup`; `AutoQueueCount` is an explicit 2/3/4/6 choice. Code names keep "AutoQueue" until the real-app ticket renames them; in copy this is **Generate matches**, not Auto Queue |
| Draft lineup | `AutoQueueDraftLineup` | — | Stable draft ID, strategy, lineup, reason and input fingerprint; never a match number |
| Draft batch | `AutoQueueDraftBatch` | — | One alternative tab; its stopping reason and optional Catch Up target |
| Draft workspace state | `AutoQueueDraftState` | — | Per-session in-memory batches, selection order and committed draft IDs; `useAutoQueueDrafts` reads it |
| Match | `Match` | `matches` | `state`: `waiting` · `on_court` · `active` · `completed` · `invalid` (`on_court` = On court, November 6, 2026; `active` = Playing); `origin`: `manual` · `suggested` · `auto`. `placedAt` (`placed_at`) when put on court; `startedAt` set only at Start match |
| Court fill mode | `CourtFillMode` (`courtFillMode`) | `queue_sessions.court_fill_mode` | `'manual'` (default) · `'auto'`: the Manual Queue \| Auto Queue switch |
| Substitution game credit | `SubstitutionCredit` (`creditTo` on a substitution) | `match_participations.credit_to`, on the incoming player's row | `none` (default) · `incoming` · `outgoing`; locks when the match is done or invalid |
| Match format | `MatchFormat` | — | `singles` · `doubles` · `fun_1v2` · `fun_3v3` · `fun_4v4` · `fun_5v5` |
| Session mode | `SessionMode` | — | `chill` · `fair` · `hard` |
| Scoring mode | `ScoringMode` (`scoring`) | `queue_sessions.scoring_mode` (proposed) | Mockup keys `'31'` (default) · `'31nd'` · `'21'` · `'21x3'` · `'21x3nd'`, labels 16/31 · 16/31, no deuce · 11/21 · 11/21 × 3 · 21 × 3. A session with none reads as `'31'` |
| Game score | `games: [{ a, b }]` on a match (mockup) | `match_decision_games` (proposed) | Every game of a best of 3; `scoreA` / `scoreB` then hold games won |
| Player | `Player` | `players` | Global identity across clubs |
| Ranking settings | `RankingPolicyVersion` | `ranking_policy_versions` | One append-only saved version: weights in basis points (sum 10000) and the recent-standard-match threshold (1–40); the newest is in effect. `RankingSettings` {assessmentWeightPercent, matchRequirement} is the effective version's reader shape |
| Leaderboard entry | `LeaderboardEntry` | — | Public identity projection. Leaderboard rows add the period’s wins, losses, place and previous place |
| Player session record / player game | `PlayerSessionRecord` / `PlayerGame` | `player_match_facts` | Public read projection of valid finalized games |
| Player profile | `PlayerProfile` | — | Public identity, picture, and optional playing details; no contacts |
| Profile visibility | `profileVisibility` | `players.profile_visibility` | `public` · `private` (default) · `always_private`; replaces `profile_private` ([D-2026-11-12-01](mvp/decisions/2026-11-12.md#d-2026-11-12-01)) |
| Hidden from Player Information | `hiddenFromDirectory` | `players.hidden_from_directory` | Boolean, default false; left out of Queue's Add player › Player Information and RTR ID search and of public club member lists |
| Profile banner | `bannerId` | `players.banner_id` → `profile_banners` | Null = default banner; library managed in Admin; the default is the first shown banner |
| Player account | `PlayerAccount` | `player_accounts` | Claimed sign-in link for a player; `MyAccount` is the owner-only read of it in the mock phase |
| Player private contact | `PlayerPrivateContact` | `player_private_contacts` | Phone, email and phone privacy; never in a public projection |
| Player social link | `PlayerSocialLink` | `player_social_links` | Facebook, Instagram, YouTube or LinkedIn URL; a description, never a sign-in method |
| Player claim link | `PlayerClaimLink` (`ClaimLink` in the mock) | `player_claim_links` | Club-issued registration link for one existing profile; shows a masked email only (a masked phone before November 16, 2026, [D-2026-11-16-04](mvp/decisions/2026-11-16.md#d-2026-11-16-04)) |
| Contact-change request | `PlayerContactChangeRequest` (stored record) / `ContactChangeRequest` (the player's view) | `player_contact_change_requests` | A player's request to change their login phone or email; takes effect only after Admin approval and applying. One open at a time from the Player app. `status`: `pending` · `approved` · `applying` · `applied` · `rejected` · `failed`; `source`: `app` · `owner`; a retry keeps the same `providerOperationRef`. Admin reads it as `AdminContactRequestItem` / `AdminContactRequestDetail` (player, checks, next action) |
| History attribution | `PlayerHistoryAttribution` | `player_history_attributions` | Link from a club's record to a player so earlier valid games join their history; facts are never rewritten; revoked, never deleted. Since [D-2026-11-16-04](mvp/decisions/2026-11-16.md#d-2026-11-16-04) the records that join are the unclaimed records under the person's email, never a guest's |
| Projection job | `ProjectionJob` | `projection_jobs` | Retryable work from one source (finalization, assessment, attribution or ageing), unique per source, kind and version |
| Player rank | `PlayerRank` | `player_rank_current` | Public shared-rank projection; no numerical formula in the mock phase |
| Club assessment | `ClubAssessment` | `club_assessments` | |
| Inventory item | `InventoryItem` | `inventory_items` | |
| Shuttle plan line | `SessionShuttlePlanLine` | `session_shuttle_plan_lines` | Planned tubes from one inventory item |
| Payment mark | `SessionPaymentMark` | `session_payment_marks` | Amount received (`amountMinor`, #479) and when it was ticked or recorded |
| Cost estimate | `SessionCostEstimate` | `session_cost_estimates` | |
| Device | `Device` | `devices` | A browser on a club account; not a person. Enrollment rules pending #246 |
| Device stream | `DeviceSessionStream` | `device_session_streams` | One device's numbered operations for one session (`generation_no` per re-enrollment) |
| Sync change | `SyncChange` | `sync_operations` | Device-local display projection in the mock phase |
| Operation receipt | `SyncOperation` | `sync_operations` | Stored, immutable upload envelope with its state: `received` · `waiting` · `accepted` · `rejected` · `conflicted` |
| Sync status | `SyncStatus` | — | Device connectivity, pending count and problem projection |
| Session integrity | `SessionIntegrity` | — | Mock completeness and recovery state; no gap detection |
| Sync conflict | `SyncConflict` | `sync_conflicts` | Read-only device evidence; authority-selection rule pending |
| Feature flag | `FeatureFlag` | `feature_flags` | |

URL segments, component names, and query keys use the same words: `sessions/[sessionId]`, `MatchCard`,
`['queue-session', id]`. Never use a screen ID as a route.

---

## 13. Easily confused — check before you write

| Don't mix up | Difference |
|---|---|
| Match done ↔ Session done | One game's permanent result vs. the whole session's online finalization |
| Waiting queue ↔ Waitlist ↔ Join request | Matches waiting for courts vs. players waiting for a slot vs. a guest asking for a slot |
| Join request ↔ Match request ↔ Drop-out notice | Asking for a slot vs. a present player asking for a specific game vs. a confirmed player saying they can't come. Join requests and drop-out notices live in the preparation Requests card; match requests live in the live console's **Match requests · N** button |
| Match number ↔ Queue position | Fixed creation number vs. current, changing place in the queue |
| Present ↔ Available ↔ Wait time | Operator switch vs. present and not playing vs. derived minutes |
| Playing level ↔ Club assessment ↔ Session playing level ↔ Shared rank | The nine-level scale vs. one club's latest level vs. the level for one session (as at Session done) vs. cross-club rank |
| Blocked ↔ Needs attention | Temporarily busy players/courts vs. a broken lineup |
| Generate matches ↔ Auto Queue | The draft generator vs. the court-fill switch (before November 6, 2026, "Auto Queue" meant the generator) |
| Put on court ↔ Start match | Places a match on a court (On court, Getting ready) vs. starts it (Playing, timer runs) |
| Invalid match ↔ Invalid session | One game with no credit vs. a whole session with untrusted records |
| Invalid session ↔ Cancelled session | A session that ran but whose records can't be trusted vs. one called off before it started |
| Publish ↔ sync | Optional public sharing vs. automatic profile and rank updates |
| Guest ↔ Unclaimed ↔ Registered ↔ Verified | Name only, one club, no RTR ID vs. saved by a club with an email, has an RTR ID, not registered vs. claimed the account vs. registered and passing the three Google checks. Unclaimed and registered players are found across clubs, by any part of their name or nickname, or by exact RTR ID or exact email ([D-2026-12-09-01](mvp/decisions/2026-12-09.md#d-2026-12-09-01)); an **Always private** player by exact RTR ID or exact email only ([D-2026-12-26-02](mvp/decisions/2026-12-26.md#d-2026-12-26-02), built in real mode; mock mode still finds them by name); a player who chose Hide me from Player Information, never ([D-2026-12-27-02](mvp/decisions/2026-12-27.md#d-2026-12-27-02)) |
| Cost estimate ↔ Payments checklist | Planning numbers vs. a manual paid tick. Neither collects money |

---

## 14. Words that mean "not v1" — stop and ask

If a task, ticket, or old note uses one of these, it refers to a removed or deferred feature:

MMR · EXP · tiers · peer reviews / Skill Rating (six dimensions) · Umpire / Quick Umpire · tournaments ·
Quick Session · Friendly session · "Fun Games" session type · Facebook login · player self-booking ·
collecting fees, receipts, payment gateways · public Matches or Chat tabs · live spectator feeds · City /
National / World categories · multiple managers per club · World discovery.
