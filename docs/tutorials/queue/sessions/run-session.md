# Running a session

Group: sessions
Slug: run-session
Audience: Queue Master
Summary: Download the session, start it, put matches on courts and start them, record each Match done, then close the night with Session done.
Next: manage-queues
Status: published
Sources: docs/business_logic/product/queue/modules/sessions/README.md#starting, docs/business_logic/product/queue/modules/sessions/README.md#running, docs/business_logic/product/queue/modules/sessions/README.md#ending, docs/business_logic/product/queue/modules/matches/README.md#start-and-completion, docs/business_logic/product/queue/modules/queueing/README.md#auto-queue-and-manual-queue-court-filling, docs/business_logic/product/queue/modules/offline/README.md#download-and-sync-status, docs/business_logic/product/queue/modules/offline/README.md#online-boundaries, docs/screens/product/modules/queue/session-setup.md#q-download--device-readiness, docs/screens/product/modules/queue/session-setup.md#q-start--start-review, docs/screens/product/modules/queue/session-console.md#q-console--operator-workspace, docs/screens/product/modules/queue/session-console.md#q-courts--court-cards, docs/screens/product/modules/queue/match-control.md#q-match-done--two-completion-paths, docs/screens/product/modules/queue/session-finalization.md#q-session-done--online-closure-review

**Match done** ends one game; **Session done** ends the event. Starting and finishing need internet; everything in between works offline on a session this device has downloaded. The mock session **Sunday Night Queue** (`s-tonight`) is prepared and ready to start.

## 1. Download the session to this device

Screen: Q-DOWNLOAD
Route: /sessions/s-tonight/preparation
Capture: highlight=`role=button[name="Download for offline use"]`

- **Tap:** On the **This device** card, tap **Download for offline use**.
- **Happens:** The chip goes from **Not downloaded on this device** through **Downloading…** to **Ready on this device**, with the toast "Ready on this device"; the button then reads **Update download**.
- **Check:** A download on one device doesn't prepare any other device. Downloading needs an internet connection.

## 2. Tap Start session

Screen: Q-PREPARE
Route: /sessions/s-tonight/preparation
Capture: setup=`role=button[name="Download for offline use"]`; setup=`wait:role=button[name="Update download"]`; setup@1280=`role=tab[name=/Roster and levels/]`; setup@375=`role=button[name=/^Preparation section/]`; setup@375=`role=menuitemradio[name=/Roster and levels/]`; setup=`role=button[name="Level for Dexter at this club: not set"]`; setup=`role=listbox >> role=group[name="Intermediate"] >> role=option[name="Mid"]`; highlight=`role=button[name="Start session"]`
Note: In the mock data one roster player (Dexter) has no level yet, so the capture sets it on **Roster and levels** first; until then the bar reads "1 player needs a level before you can start." and the button is disabled.

- **Tap:** In the bar at the bottom, tap **Start session**.
- **Happens:** The dialog **Start session?** lists Session, Courts, Formats, Mode, Scoring, Minimum and Roster ("N confirmed · M present") and says "Every player's level locks now. Players you add later get a level when you add them, and it locks too."
- **Check:** The button is disabled, with the reason in the bar, while a roster player has no level, another of your sessions is running, the device is offline or the license has ended. An empty roster does not block the start.

## 3. Confirm the start

Screen: Q-START
Route: /sessions/s-tonight/preparation
Capture: setup=`role=button[name="Start session"]`; highlight=`role=dialog >> role=button[name="Start session"]`

- **Tap:** Tap **Start session** in the dialog (set a **New end** first if the session was planned for another day).
- **Happens:** Every level locks, no match starts by itself, pending join requests close and unassigned reserved slots are released; the console opens on **Courts** with the toast "Session started · levels locked".
- **Check:** The header reads **Live session** with chips for the mode, scoring, formats and "Min N games", and the footer bar reads "0 games recorded · 0 in play · 0 waiting" with **Session done**.

## 4. Put a match on a free court

Screen: Q-COURTS
Route: /sessions/s-tonight
Capture: nav=after; setup=`role=dialog >> role=button[name="Start session"]`; setup=`wait:text=Live session`; highlight=`role=button[name=/^Court 1 is free/]`
Note: In the app a free court card reads **Free · Tap to fill**; tapping it offers **Pick from the queue** (then **Put on court** on a waiting match) or **Generate a match**. A card in the Main Queue has **Start**, which opens the same **Put match N on court** dialog.

- **Tap:** On a free court card showing "Next eligible: #P · FORMAT", tap **Put on court** (or **Pick another** when more than one match is waiting). With the **Auto Queue** switch on, free courts get the next ready match by themselves.
- **Happens:** The match lands on that court as **Waiting** (On court), not Playing; its players are now busy and can't be put on another court.
- **Check:** The court's status chip reads **Waiting** and the card shows **Start match**. Every session starts on Manual Queue, and "A match never starts by itself when a court frees up. You start each one."

## 5. Tap Start match

Screen: Q-ON-COURT
Route: /sessions/s-tonight
Capture: setup@1280=`role=tab[name=/Generate Queue/]`; setup@375=`role=button[name=/^Console view/]`; setup@375=`role=menuitemradio[name=/Generate Queue/]`; setup=`role=group[name="How many matches?"] >> role=button[name="4"]`; setup=`role=button[name=/^Generate /]`; setup=`role=button[name=/^Draft /] >> nth=0`; setup=`role=button[name=/^Draft /] >> nth=1`; setup=`role=button[name=/Add \d+ to Main Queue/]`; setup=`role=dialog >> role=button[name="Add to Main Queue"]`; setup@1280=`role=tab[name=/^Courts/]`; setup@375=`role=button[name=/^Console view/]`; setup@375=`role=menuitemradio[name=/^Courts/]`; setup=`role=button[name=/^Court 1 is free/]`; setup=`role=dialog >> role=button[name=/^Pick from the queue/]`; setup=`role=dialog >> role=button[name=/^Put on Court/] >> nth=0`; highlight=`role=button[name="Start match"] >> nth=0`
Note: The capture first generates two drafts and adds them to the Main Queue so a match is ready for the court.

- **Tap:** Tap **Start match** on the Waiting court.
- **Happens:** ROTRA rechecks presence and busy players, then starts the timer with the toast "Match N started on Court X"; if something changed it refuses with "Something changed. Review the match again."
- **Check:** The card now has the accent glow, the **Playing** chip and the minutes, and offers **Pause match** (back to Waiting, for a match started by mistake) and **Match done**.

## 6. Tap Match done

Screen: Q-MATCH-DONE
Route: /sessions/s-tonight
Capture: setup=`role=button[name="Start match"] >> nth=0`; highlight=`role=button[name="Match done"] >> nth=0`

- **Tap:** Tap **Match done** on the Playing court, pick the winner (or type the scores) in **Match N result**, and confirm.
- **Happens:** The game is recorded, the court frees for the next match, and the standings update; Match done ends this one game only.
- **Check:** The footer count "G games recorded" goes up, the **Match History** tab reads "N played", and the **Leaderboard** chip names who leads.

## 7. Tap Session done

Screen: Q-SESSION-DONE
Route: /sessions/s-tonight
Capture: setup=`role=button[name="Match done"] >> nth=0`; setup=`role=radio[name=/^Team A/]`; setup=`role=button[name="Review result"]`; setup=`role=button[name=/^Confirm Team A wins/]`; setup=`role=button[name="Skip for now"]`; highlight=`role=button[name="Session done"]`
Note: After **Match done** the app asks **Match N result** (pick the winner, **Review result**, **Confirm Team A wins**) and then offers the next match for that court (**Next on Court N**, with **Skip for now**).

- **Tap:** When the night is over, tap **Session done** in the footer bar.
- **Happens:** The review lists Session, Games recorded, Participants and Sync; any **Playing** match blocks it ("N games are still in play … Finish or invalidate them first."), On court matches never started and waiting matches are dropped, and players below the minimum are listed.
- **Check:** The button is disabled offline with "Connect to finish and sync this session." The session never closes by itself: after the planned end the console only reminds you with "Planned end passed N ago".

## 8. Confirm Session done

Screen: Q-SESSION-DONE
Route: /sessions/s-tonight
Capture: setup=`role=button[name="Session done"]`; setup=`role=button[name="Review shortfalls"]`; setup=`role=button[name="Continue to finish session"]`; highlight=`role=button[name="Confirm Session done"]`

- **Tap:** Tap **Continue** (or **Review shortfalls**, then **Continue to finish session**), read **Finish this session?**, then tap **Confirm Session done**.
- **Happens:** ROTRA checks the records, finishes the session, updates player records and prepares the result slides, then opens the results with "Session finished · player records updated". Nothing is published until you choose to.
- **Check:** **Confirm Session done** stays disabled while "N changes are still syncing." or the device is offline; it needs "All records on this device are synced."
