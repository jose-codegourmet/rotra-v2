# Queue

## Purpose

Record the mock Queue behavior built by epic Q18 (#586): the Requests sheet (#616),
the Checked in themselves mark (#617) and the match request formats (#618). This
specification describes this branch's implementation on mock data; the business docs
remain authoritative for product behavior and `apps/mockup/queue-app/rotra-queue.html`
for appearance and copy. Real mode (November 12, 2026) persists `requestFormats`
(`queue_sessions.request_formats`) and runs match requests on the server with the same
rules: the Player app's `…/match-request` routes send, cancel and read them, the Queue
app's `GET …/requests` reads them with the live session read's `requestCount`, and
`POST …/match-requests/{id}/add` / `…/decline` decide them (Add to queue then runs Auto
Queue like any add). They close by themselves when anyone named stops being present and
when the session finishes, is marked invalid or is cancelled. In real mode the Requests
read carries match requests only; join requests come from the roster read.

## Requirements

### Requirement: Requests sheet with Join and Match tabs

The Queue app SHALL show one **Requests · N** button in place of every former
**Join requests · N** button, where N is pending join requests plus open drop-out
notices plus open match requests, taken from the session read's `requestCount`. It
SHALL open the Requests sheet with **Join** and **Match** tabs. The Preparation
card SHALL show while anything waits.

#### Scenario: Decide a join request
- GIVEN a pending join request from a ROTRA player
- WHEN the Queue Master opens Requests and picks a level
- THEN the card shows whether the player is already in the club or new to it, the
  shared rank hint and, if present, who invited them
- AND Confirm gives the player the slot, or the waitlist when slots are full
- AND Decline removes the request.

#### Scenario: Link a guest request to a saved player
- GIVEN a guest request whose phone matches a saved player
- WHEN the Queue Master selects Link
- THEN the toast "Linked to NAME" shows and confirming gives that saved player the slot
- WHEN the Queue Master selects Not them
- THEN the prompt is hidden.

#### Scenario: Handle a drop-out notice
- GIVEN a player said they can't make it
- THEN the Join tab lists them under "Can't make it" and the slot stays
- WHEN the Queue Master selects Remove from roster
- THEN the player leaves the roster and the slot frees
- WHEN the Queue Master selects Keep
- THEN the player stays on the roster.

#### Scenario: Add or decline a match request
- GIVEN an open match request on the Match tab
- WHEN the Queue Master selects Add to queue
- THEN a waiting match is added at the end of the Main Queue, protected like a manual
  match, with the toast "Match added to the queue"
- AND each Anyone spot is filled from present players not already named, fewest games
  (played plus queued) first, the same for every format size
- AND if the spots can't be filled, the toast says there are not enough present players
- WHEN the Queue Master selects Decline
- THEN the request closes with the toast "NAME's match request declined".

### Requirement: Checked in themselves and Left marks

The roster rows, roster cards and live Players cards SHALL show a muted line under
the presence control: "Checked in themselves" with the time while the player's own
I'm here stands, and "Left" with the time after their I'm leaving. The Queue Master's
last action SHALL win.

#### Scenario: Queue Master changes presence
- GIVEN a player with the Checked in themselves mark
- WHEN the Queue Master turns Present off or uses Mark all absent
- THEN the mark clears
- WHEN the Queue Master turns Present on or uses Mark all present on a player marked Left
- THEN the Left mark clears
- AND a later self check-in shows a new mark.

### Requirement: Request formats

The session setup SHALL offer a **Players can request** toggle per format (2 v 2,
1 v 1, 1 v 2, 3 v 3, 4 v 4, 5 v 5) stored as `requestFormats`. The Preparation Setup
card SHALL summarize the allowed formats. The owner decided the defaults on
2026-11-10 (option A).

#### Scenario: Default formats
- WHEN a new Queue Session is created, or one saved with no selection is opened
- THEN 2 v 2 is on, 1 v 1 follows the Singles switch, and 1 v 2, 3 v 3, 4 v 4 and
  5 v 5 are off.

#### Scenario: Turn formats on and off
- WHEN the Queue Master toggles a format
- THEN players can request only the formats that are on
- AND with none on, the setup shows that players can't send match requests.

### Requirement: Club-set profile pictures

Edit details on a Saved players row SHALL show a **Profile picture** field only for
**Guest** and **Unclaimed** players. A registered player keeps their own picture, and
Edit details does not open for them. The picture is an uploaded photo, a character
from the library, or initials, and each change applies at once, independent of
**Save details**.

#### Scenario: Upload a photo
- GIVEN a guest saved player in Edit details
- WHEN the Queue Master chooses Upload photo and picks an image up to 4 MB
- THEN the photo becomes the player's picture and the toast reads "Picture updated · NAME"
- AND a file that is not an image shows "Choose an image file"
- AND an image over 4 MB shows "Choose an image under 4 MB"
- AND an image that cannot be read shows "That image could not be read".

#### Scenario: Remove keeps the photo as previous
- GIVEN an unclaimed saved player with a photo
- WHEN the Queue Master chooses Remove
- THEN the player shows initials, the toast reads "Using initials · NAME"
- AND the removed photo becomes the previous picture.

#### Scenario: Use previous picture swaps
- GIVEN a saved player with a current and a previous picture
- WHEN the Queue Master chooses Use previous picture
- THEN the two pictures swap and the toast reads "Previous picture restored · NAME"
- AND only the current and the previous picture are kept.

#### Scenario: Pick a character
- GIVEN the character picker in Edit details
- WHEN the Queue Master opens it
- THEN it shows 8 characters per page with a pager
- AND choosing one sets it as the current picture without a file.

#### Scenario: Registered players
- GIVEN a registered saved player
- WHEN the Queue Master opens their row
- THEN no Edit details control shows that changes their picture.

### Requirement: Reserved session slots

A Queue Session SHALL carry a **Reserved slots** count: slots the Queue Master holds back
for players they expect, 0 by default and at most the slots the confirmed roster leaves
free. The count is a number only, with no named holds. Reserved slots count toward the
slot budget, are never taken by a join request, a member join or Fill N open slots, and
the public page shows them as **Reserved** tiles, never as Open. Only the Queue Master
reserves, assigns and releases.

#### Scenario: Public availability excludes reserved slots
- GIVEN a Queue Session with a budget of 24 slots and 4 reserved
- WHEN the public page computes the open slots
- THEN availability is 20 and the status reads "N slots left · 4 reserved" while any are open
- AND with none open it reads "All open slots taken · 4 reserved" and the join behaves as full (Be waitlisted).

#### Scenario: Queue Master assigns a reserved slot
- GIVEN a Queue Session with at least 1 reserved slot
- WHEN the Queue Master chooses Use a reserved slot in Add player, or Give a reserved slot on a waitlist row
- THEN the player joins the roster and the reserved count drops by 1
- AND the player's level band is ignored for that slot.

#### Scenario: Release one or all
- GIVEN a Queue Session with unassigned reserved slots and players on the waitlist
- WHEN the Queue Master confirms Release one or Release all in D-RELEASE-RESERVED
- THEN the freed slots fill from the front of the waitlist, first come, first served
- AND release frees unassigned reserved slots only, so the roster never goes over the budget.

#### Scenario: Start releases what is left
- GIVEN a Queue Session with unassigned reserved slots
- WHEN the Queue Master starts the session
- THEN every unassigned reserved slot is released and filled from the front of the waitlist.

#### Scenario: A shrinking budget clamps reserved first
- GIVEN a Queue Session with reserved slots
- WHEN the Queue Master lowers the slot budget below the roster plus the reserved slots
- THEN the reserved count shrinks first, clamped to what the roster leaves free
- AND only then does the last-added-to-the-waitlist rule apply.

#### Scenario: Slots per band add up to the rest
- GIVEN the Slots per band restriction is on
- WHEN the Queue Master sets the three band counts
- THEN they must add up to the budget minus the reserved slots.

#### Scenario: Only the Queue Master can release
- GIVEN a caller who is not the Queue Master of the session
- WHEN they call `POST /api/sessions/{id}/reserved-slots/release`
- THEN the route refuses the request and no reserved slot is released.

### Requirement: Tutorials and FAQ section

The Queue app SHALL have a Tutorials section for the Queue Master, built to the Queue prototype, with its content written in Markdown under `docs/tutorials/queue/` and its pictures published. The same static content is shown in mock and real mode.

#### Scenario: Tutorials entry and routes in the Queue app
- GIVEN the Queue app (`apps/queue`)
- WHEN the Queue Master opens the left nav or the phone Menu drawer
- THEN Tutorials is the last item, with the `nav-book` icon, and is highlighted on the index, on a tutorial and on the FAQ
- AND the routes are `/tutorials`, `/tutorials/<slug>` and `/tutorials/faq`, and an unknown slug shows the not-found page
- AND `/tutorials` is among the license-gated prefixes, so the section follows the same license gate as the rest of the Queue app.

#### Scenario: Index lists five groups and 20 tutorials
- GIVEN the Tutorials index (Q-TUTORIALS)
- WHEN it renders
- THEN it shows an FAQ card ("7 questions") and five group cards: Players and your club, Sessions, Queues and matches, Skill, balance and standings, Money and inventory
- AND each of the 20 tutorials is a row with its title, "N steps" and an FAQ chip when the topic has an FAQ entry
- AND a group with no tutorials shows "No tutorials yet.".

#### Scenario: A tutorial page shows step cards with two pictures
- GIVEN a tutorial page (Q-TUTORIAL), for example `/tutorials/add-saved-players`
- WHEN it renders
- THEN each step is a numbered card with Tap, Happens and Check lines and one picture
- AND the picture is 3:4 under 900 px (`<nn>-375.webp`) and 16:10 from 900 px (`<nn>-1280.webp`), from `apps/queue/public/tutorials/<slug>/`
- AND a picture that fails to load shows its alt text and "Picture not available"
- AND the page ends with a Next tutorial card and Back to Tutorials.

#### Scenario: FAQ entries link to tutorials
- GIVEN the FAQ page (Q-FAQ) with 7 entries in four groups
- WHEN the Queue Master reads an entry
- THEN the question, the answer and a "See: TUTORIAL" link to the tutorial that shows it are given
- AND a group without an entry (Money and inventory) is not shown.

#### Scenario: Loading states match the layout
- GIVEN the content is not yet available
- WHEN the index, a tutorial or the FAQ renders
- THEN a skeleton with the layout of that page is shown, and transitions are reduced under the reduced-motion preference.

#### Scenario: Offline through in-app navigation only
- GIVEN the Queue Master has opened the Tutorials section while online
- WHEN the device goes offline
- THEN the pages stay readable through in-app navigation, and a step picture not yet cached shows its text fallback
- AND a full reload needs the network, because there is no service worker (architecture §9).

#### Scenario: Markdown is the source of the content
- GIVEN the tutorial files under `docs/tutorials/queue/` (20 tutorials, 111 steps, 7 FAQ entries)
- WHEN `node apps/e2e/src/scripts/tutorials-sync.ts` runs
- THEN the prototype's tutorials block is regenerated from the Markdown
- AND `packages/data/src/tutorial/generate.ts` regenerates the checked-in `generated.ts` the app reads, and `make check` fails on a stale module or a missing step picture
- AND `apps/e2e/src/scripts/tutorials-capture.ts` regenerates the raw step captures (375 and 1280, dark) from the mock-mode Queue app, which are then passed through Higgsfield and saved as WebP.

### Requirement: A player can have a discount for one session

#### Scenario: Apply a discount
- GIVEN a session with a fee and a player who pays it
- WHEN the Queue Master opens the payment, picks Amount or Percent and taps Apply discount
- THEN the player owes the fee less the discount, rounded up to a whole peso, and the other players' fees stay the same
- AND no cash is recorded.

#### Scenario: Discounts stay private
- GIVEN a session where a player has a discount
- WHEN the payment status is shared publicly
- THEN it shows each player's status only, without amounts.

### Requirement: Matches can be prepared before Start

#### Scenario: Prepare and start
- GIVEN a session in Preparation
- WHEN the Queue Master adds, suggests or generates matches on the Main Queue tab
- THEN they wait in order, are not shown on the public page, and stay in the Main Queue after Start
- AND a match that is not valid at Start waits as Needs attention.

#### Scenario: Reusing players
- GIVEN a player already in a prepared match
- WHEN the Queue Master adds a match by hand, THEN that player can be picked again
- AND Suggest and Generate Queue leave that player out.

### Requirement: The Queue Master is warned about an overlapping session

#### Scenario: Add anyway
- GIVEN a registered or unclaimed player on another club's roster at an overlapping time
- WHEN the Queue Master adds them
- THEN a dialog says they are already in another club's session, without naming the club, and offers Cancel or Add anyway.

### Requirement: Saved-player cards filter the list

#### Scenario: Tap a card
- GIVEN the Saved players page
- WHEN the Queue Master taps a summary card
- THEN the list and the filters show those players, and the card is marked as selected.
