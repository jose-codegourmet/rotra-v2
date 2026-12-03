# Setting up a session

Group: sessions
Slug: set-up-session
Audience: Queue Master
Summary: Create a session in three pages: details and venue, courts and time, formats, mode and scoring, then review and save.
Next: manage-roster
Status: published
Sources: docs/business_logic/product/queue/modules/sessions/README.md#creating-and-editing, docs/business_logic/product/queue/modules/sessions/README.md#formats, docs/business_logic/product/queue/modules/sessions/README.md#scoring-mode, docs/business_logic/product/queue/modules/sessions/README.md#minimum-games, docs/business_logic/product/queue/modules/sessions/README.md#recurring-sessions-and-clashes, docs/screens/product/modules/queue/session-setup.md#q-setup--create--edit-preparation-wizard

Only page 1 is required; every other field has a default you can change later. Saving needs an internet connection. A new session defaults to tomorrow, 7:00–10:00 PM, two courts, Doubles on, Singles off, Fair mode and 16/31 scoring.

## 1. Tap Create session

Screen: Q-HOME
Route: /
Capture: highlight=`role=button[name="Create session"]`

- **Tap:** Tap **Create session** in the club header on Home (or on a calendar day).
- **Happens:** The **Create session** wizard opens on page 1 of 3, **Date, venue and courts**, with the hint "Only page 1 is required; the rest uses sensible defaults you can change later. Create session is on page 3."
- **Check:** The step bar shows three pages; you can tap any page at any time.

## 2. Fill in the details

Screen: Q-SETUP
Route: /sessions/new
Capture: setup=`fill:label=Session title=Thursday Open Play`; highlight=`role=button[name=/Choose venue/]`

- **Tap:** Type the **Session title**, tap the **Venue** field to pick one of your saved venues in **Choose a venue** (or **+ Add a new venue**), then set the **Date**, **Starts** and **Ends**.
- **Happens:** Picking a venue fills its name, address and any saved court fee or entrance fee; the **Total duration** box shows the length, and the end can run into the next day with **Ends the next day** in the Ends dialog.
- **Check:** A session that overlaps another of your club's sessions can't be saved: "Venue clash: …" at the same venue, "Time clash: …" at another one, because a club runs one session at a time.

## 3. Set the courts

Screen: Q-SETUP
Route: /sessions/new
Capture: setup=`role=button[name=/Choose venue/]`; setup=`role=dialog >> role=button[name=/^RK Sports Center/]`; highlight=`role=button[name="Add a court"]`

- **Tap:** Set **Courts booked** (at least 1), **Players per court** (the club default, usually 8) and, if you are holding slots back, **Reserved slots**; press a court picture to edit its label and planned times in **Edit Court N**, and add **Hosts** if you have any.
- **Happens:** The slot budget follows the courts: "24 slots: 3 courts × 8 players. Anyone added after that goes on the waitlist."
- **Check:** A court's times are empty by default and follow the session; a court can open later or close earlier, never outside the session.

## 4. Choose formats, mode and scoring

Screen: Q-SETUP
Route: /sessions/new
Capture: setup=`role=button[name="Next"]`; highlight=`role=radio[name=/^Fair/]`

- **Tap:** Tap **Next**, then set the **Singles** and **Doubles** switches, tick the formats under **Players can request**, pick a **Restrictions** card, a **Mode** card (**Chill**, **Fair** or **Hard**), the **Scoring** (**31 points**, **21 points** or **21 × 3**, plus the **Deuce** switch) and leave **Record games** on unless tonight should not count toward the leaderboards.
- **Happens:** Generate matches uses only the formats that are on; a standard format that is off can't be added by hand either, while fun formats stay available. With both switches off the page warns "With both formats off, Generate matches has nothing to generate. Only manual fun games would be possible."
- **Check:** The scoring summary line reads the chosen mode, "16/31 · One game to 31. Change sides at 16. Deuce at 30–30." by default. Mode, formats, scoring and Record games are fixed once the session starts.

Note: The sessions module and screen docs mark Scoring as "mockup and mock app; real mode reads 16/31 until the migration". In real mode the saved session plays 16/31 whatever is picked here.

## 5. Check the minimum games

Screen: Q-SETUP
Route: /sessions/new
Capture: highlight=`role=button[name="Set it yourself"]`

- **Tap:** Keep the **Calculated** minimum, or tap **Set it yourself** and type a whole number (0 or more); **Use the estimate** switches back.
- **Happens:** ROTRA estimates "low–high games each" from your courts, duration and formats at 15–20 minutes a game and uses the low end as the minimum; **Expected players** follows your slot budget until you type a number.
- **Check:** The minimum is a target, not a closing rule: full fun games count toward it, partial and invalid games don't, and it updates with the roster until the session starts.

## 6. Review and tap Create session

Screen: Q-SETUP
Route: /sessions/new
Capture: setup=`role=button[name="Next"]`; highlight=`role=button[name="Create session"]`

- **Tap:** Tap **Next** to **Costs and review**, add a cost estimate and **Notes** if you want (notes show on the public session page), read the review list, then tap **Create session**.
- **Happens:** The session is saved as **Prepared** and its Preparation page opens with the toast "Session created"; with **Repeats** set, one prepared session is created per free date ("4 sessions created · 1 clashing date skipped").
- **Check:** Each review row has an **Edit** link back to its page. A page with an error shows "Fix the highlighted fields to continue." and saving jumps to the first page with an error.
