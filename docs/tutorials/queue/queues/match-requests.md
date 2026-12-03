# Managing player-requested matches

Group: queues
Slug: match-requests
Audience: Queue Master
Summary: Open the match requests players sent from the session page, add one to the Main Queue or decline it, and see which formats players may request.
Next: skill-levels
Status: published
Before: run-session#4
Sources: docs/business_logic/product/queue/modules/matches/README.md#match-request-qm-side-d-2026-11-09-05, docs/business_logic/product/queue/modules/matches/README.md#match-request-player-side-d-2026-11-09-05, docs/screens/product/modules/queue/session-console.md#q-console--operator-workspace

A present, signed-in, confirmed player can ask for a specific game from the session page. Only you see the request; the players named are not asked or told, and nothing changes until you act. A request closes by itself when anyone named stops being present or the session ends. These steps use the live session started in "Running a session".

## 1. Open the match requests

Screen: Q-CONSOLE
Route: /sessions/s-tonight
Capture: setup=`wait:text=Live session`; highlight=`role=button[name=/^Match requests/]`

- **Tap:** Tap **Match requests · N** at the upper right of the console (it turns the warning colour while any request is waiting).
- **Happens:** The **Requests** sheet opens with the open match requests, oldest first.
- **Check:** The sheet reads "Match requests from players on the session page. Nothing changes until you act on one.", and each request starts "NAME asks for a doubles match" with one line per spot showing games against the minimum, level and "On Court 2" or "In queue #3"; an unnamed spot reads "Anyone".

## 2. Add a request to the queue

Screen: Q-CONSOLE
Route: /sessions/s-tonight
Capture: setup=`role=button[name=/^Match requests/]`; highlight=`role=dialog >> role=button[name="Add to queue"] >> nth=0`

- **Tap:** Tap **Add to queue** on the request.
- **Happens:** ROTRA makes a waiting match at the end of the Main Queue, protected like a manual match: the requester and partners on one side, the opponents on the other, and each "Anyone" spot filled from present players not already named, fewest games first; if not enough present players remain, nothing is added and you are told.
- **Check:** The request leaves the sheet, and the Main Queue's "N waiting" goes up by one.

## 3. Decline a request

Screen: Q-CONSOLE
Route: /sessions/s-tonight
Capture: highlight=`role=dialog >> role=button[name="Decline"] >> nth=0`

- **Tap:** Tap **Decline** on a request you do not want to queue.
- **Happens:** The request closes as declined; nothing tells the other players, and you judge fairness yourself.
- **Check:** The request leaves the sheet and the **Match requests · N** count goes down.

## 4. See which formats players may request

Screen: Q-CONSOLE
Route: /sessions/s-tonight?tab=settings
Capture: setup=`role=dialog >> role=button[name="Done"]`; highlight=`role=tab[name="Settings"]`; highlight@375=`role=button[name=/^Console view/]`

- **Tap:** Tap the **Settings** tab and look at the **Players** card.
- **Happens:** The card shows the match request formats the session allows under **Players can request**, with its own **Match requests · N** button.
- **Check:** A new session allows 2 v 2, and 1 v 1 when Singles is on; a fun format is offered only once you turned it on.

Note: Real mode does not save the **Players can request** selection yet (no Prisma column); a session saved without a selection behaves like the default until edited.
