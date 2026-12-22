# Regression suite (apps/e2e)

A Playwright suite that runs whole club nights through the three apps in **real mode**, with every
`/api` call forwarded to the **Go API**, on a throwaway **local Postgres**. It checks that every player
gets their fair share of games when real-life disruptions happen. Decisions:
[D-2026-11-12-05](mvp/decisions/2026-11-12.md#d-2026-11-12-05) (the suite),
[D-2026-11-25-06](mvp/decisions/2026-11-25.md#d-2026-11-25-06) (Go and plain Postgres instead of Supabase).

- Servers: Queue 9100, Player 9101, Admin 9102 and the Go API 9103. The Go API counts as ready when
  `/readyz` answers (checked in `global-setup.ts` with the proxy secret).
- Database: `rotra_disposable_e2e` in the Docker container `rotra-e2e-pg` on `127.0.0.1:54329`
  (`postgres:16-alpine`). The guard (`apps/e2e/src/guard.ts`) refuses anything else, and refuses any
  Supabase variable that carries a value. There is no override. Never a hosted database.
- The apps run with `ROTRA_GO_API_URL`, `ROTRA_GO_MOVED_AREAS=/api`, a fixed local proxy secret and no
  Supabase variable. A route that exists only in TypeScript answers 404 from Go and shows up as a finding.
- Accounts: the seed writes the first admin's sign-in row (`auth_identities`, argon2id from Node's
  `crypto.argon2Sync`, Go's default parameters) and its `admin_accounts` row as SQL. The club and the
  players are created through the product's own routes, which write their sign-in rows in Go. The seed
  makes three clubs: the first with 12 registered players, the other two with 4 each (guests fill the
  rest of a roster).
- Clocks: the three app servers and the Go API each have a virtual clock, and `setClock`, `advanceClock`
  and `resetClock` move all four together. The Go clock exists only in the binary built with
  `go build -tags e2e` (done by `prepare`), only with `ROTRA_E2E_CLOCK=1`, only when `DATABASE_URL` is the
  local throwaway database, and its control endpoint is on `127.0.0.1:9193`. Every clock never runs
  earlier than real time. The Go HTTP rate limiter and snapshot cache treat a window that starts in the future as
  over, so a reset does not leave a key blocked.
- The simulation client does what the real apps do: on 401 `expired` (the access pass lives 15 minutes
  on the test clock) it refreshes once and retries.
- The browser journeys renew each page's access pass right after every clock jump (`jumpTo` in
  `apps/e2e/src/ui/time.ts`), outside the page, and wait for the page's `/api` calls to answer first.
  A jump runs out the access pass and the 30 second refresh grace window together, so a page load that
  cut off the page's own refresh ended the session at the next jump (backend open decision
  [B-64](backend/open-decisions.md#open)). This keeps the suite steady; it does not fix B-64.
- When a test fails, the Go API's log since the test started is attached as `go-api-log`, and a failed
  call's error carries `[request <id>]`, the Go `request_id` to look for in that slice. The whole log is
  `apps/e2e/.e2e/go-api.log`.
- The apps run **built** (`next build` + `next start`, into `.next-e2e`), locally and on GitHub, so
  the suite tests what ships. Each run builds first (a few minutes). `E2E_DEV=1` runs `next dev`
  instead, for fast restarts while writing a test.
- The four `ui` journeys (UI-01, UI-08, UI-12, UI-17) run: each creates its Queue Session through the
  browser's session form, and all four pass outright. A known defect is marked with `knownDefect` and passes only while its exact failure happens
  (none is marked now).
- One session at a time: a club cannot start a Queue Session while another of its sessions is running
  (Start session is disabled with "TITLE is already running. One session at a time."). All runs share
  one test club, and the smoke test (last in `sim`) leaves its session live. So before Start session each
  journey finishes any session still running (Session done through the API, as the Queue Master would;
  the sims' `finishRunningSessions`), then waits until no other session is running or finalizing.
- The Go API gets `ROTRA_PLAYER_ORIGINS` set to the Player app's origin: the public session page lives on
  the Player app (D-2026-11-28-01), and without it the page's POSTs (Request a match, I'm here, join)
  answer 403.
- Not part of `make check`. Run it on demand. Offline mode is not covered.

## Pass rules

- Every player reaches floor(minimum × (minutes Present − uncounted minutes) ÷ session minutes) counted
  games ([D-2026-12-03-02](mvp/decisions/2026-12-03.md#d-2026-12-03-02)). Uncounted minutes are the
  minutes the player spent in matches that counted for nobody for them: an invalid match, or a match
  they were in under a substitution that gave them no credit (from its start or their substitution in,
  to its end or their substitution out). The failure line shows them as `uncountedMinutes=Nm`, and the
  player table has an `uncountedMin` column.
- Players Present for the whole session differ by at most 2 **matches played**
  ([D-2026-12-03-04](mvp/decisions/2026-12-03.md#d-2026-12-03-04)): every decided match they took part
  in, including those that gave them no game (invalid, or a substitution not credited to them). The
  failure line says "counting matches played (uncounted included)", and the player table has a
  `played` column. The floor above stays on counted games.
- The below-minimum list in the Session done review matches the expected list.

## Commands

```bash
make e2e                                     # start or reuse the Postgres container, reseed, run all
make e2e E2E_ARGS="--project sim -g REG-08"  # one project, one scenario
make e2e-ui                                  # Playwright UI mode, watch mode on
make e2e-down                                # remove the Postgres container
E2E_SEEDS=5 make e2e                         # number of random seeds for REG-09
E2E_SEED=2189437517 make e2e E2E_ARGS="-g REG-09"   # replay one seed
E2E_DEV=1 make e2e E2E_ARGS="-g REG-01"      # next dev instead of the built apps
```

## Watch a scenario

The `sim` scenarios drive the Queue app through its Route Handlers and never open a page. With
`E2E_WATCH=1` (`src/sim/watch.ts`) a Queue Master browser follows along: it signs in on the Queue
sign-in screen, opens the live session console (`/sessions/{id}`) and, after every virtual minute
in which something happened, reloads it inside a step named after the events, for example
`t=38m · #7 Court 4 Match done · Team B wins · ...`. The browser clock follows the server clock.
At the end it opens the Session done review sheet (nothing is confirmed there), then the session
record and results after Session done. Watch mode turns on `trace` and `video` for `sim`; the
video is attached to the test as `watch-video`.

```bash
make e2e-ui                                  # UI mode: E2E_WATCH=1 unless you set it
E2E_WATCH=1 make e2e E2E_ARGS="--project sim -g REG-01 --headed"   # a real window
E2E_WATCH=1 make e2e E2E_ARGS="--project sim -g REG-01"            # then: make e2e-report
E2E_WATCH=0 make e2e-ui                      # UI mode without the browser
```

In `make e2e-ui` you can re-run tests freely; to start from a clean database, close UI mode and run it again (prepare reseeds).

Off by default for `make e2e` and CI: no browser starts. A watched run takes about 2.5 times as
long (REG-01: about 56 s against 21 s) and its trace is 50-180 MB.

## Prerequisites

- Docker, running (the only database tool: SQL runs through `docker exec`, so no `psql` is needed).
- Go (the version in `apps/api/go.mod`), to build the API with the test clock.
- Chromium for Playwright: `nvm use && pnpm --filter @rotra/e2e exec playwright install chromium`.

## Running on GitHub

1. Actions › **Regression** › **Run workflow**.
2. Pick `suite` (all, sim or ui) and `seeds`. No secrets are needed.
3. When it ends, download the `playwright-report` artifact.
4. Open a trace with `npx playwright show-trace <trace.zip>`.

## Disruptions and the controls they use

| Disruption | Control |
|---|---|
| Late | Not Present until arrival |
| Injured | Substitution with credit Nobody, then Present off. About 10% return after 20–60 min |
| Subbed | Substitution, rotating the credit choice |
| Tired | Present off after Match done for 10–30 min. Only when the roster is below the slot budget |
| Eating | Present off for 10–90 min |
| Court change | Add or remove a court |

## Session shapes

| Shape | Players | Courts | Length | Formats |
|---|---|---|---|---|
| Standard | 24 | 4 | 3 h | doubles + singles |
| Small | 12 | 2 | 2 h | doubles |
| Big | 40 | 6 | 4 h | doubles + singles |
| Not full | 18 | 4 | 3 h | doubles |

## Several clubs at once

A club runs one session at a time, so "several sessions live" means several clubs. `simulateTogether`
(`src/sim/together.ts`) gives each config its own seeded club and runs them inside one test, still on
one Playwright worker:

- Every server has one clock, so the sessions share it. All start at the same planned minute, every
  live session takes its Queue Master step at the same time, and the clock then moves to the earliest
  minute any of them needs.
- A session that reaches its end gets Session done there, while the others keep playing (the Small
  session ends one hour before the other two).
- Each session is held to the pass rules above.
- The clubs must stay apart. After Start session and after each Session done, every Queue Master tries
  to read the session, roster and queue of every other club and to set its court fill mode, and each
  call must answer 403 or 404. No other club's session may be in the session list.
- Session done in one club leaves the other sessions Active, and the finished session keeps no rows in
  `active_player_holds`.

No watch mode for these scenarios: `E2E_WATCH` is ignored. A trial on December 3, 2026 with one Queue
Master browser per club (three at once) sent about 470,000 `GET /api/sync` calls, the Go API answered
500 and then the proxy 503, and the run never got past the roster. Watch mode has not been tried again
since.

Investigated on December 21, 2026:

- **Cause:** a loop in the Queue app's data layer, not the Go API and not the installed clock. After a
  form sign-in the app did not know the account yet, so every read of the outbox told its listeners,
  and the listeners read `/api/sync` again with no delay.
- **Stopped by two changes:** sign-in now records the account (#1231), and the outbox tells its
  listeners only when it changed (#1244).
- **Measured on `go-stack` at `f7a7e78b`:** 0 to 2 sync calls per browser per minute while idle, with 1
  and with 3 browsers, on the real clock and the installed clock; every call answered 200.
- **With the December 3 data-layer code put back:** 34,000 to 38,000 calls per minute from one browser.
- **The 503:** seen once, under that restored storm. The Go API answered a roster batch with 200 after
  10.7 s; the proxy gives up at 10 s (`GO_FORWARD_TIMEOUT_MS`) and answered 503 for a write that was
  saved. The Go process stayed up.
- **The 500:** not seen in any run, so the trial's 500 is still unexplained.

**One player, two clubs (REG-38).** The rule is [D-2026-11-29-02](mvp/decisions/2026-11-29.md#d-2026-11-29-02):
a player is in one session at a time across clubs; the earliest place or request holds them, and the
Queue Master's own add gets a warning with Add anyway. REG-38 holds the Go API to it, for one
registered player and two clubs' sessions at the same planned times:

- Club 1's roster place holds the player. Club 2's Add player question
  (`POST …/roster/other-session`) answers `other_club`; the add itself is refused with 403 and the
  warning "NAME is already in another club's session at this time." (the club is not named), and
  nothing is added. Sent again with Add anyway (`allowOtherSession`), the player is on both rosters.
- While club 1 has the player On court, club 2's Add to Main Queue with that player adds the match,
  and Auto Queue skips it: it stays in the queue. Placing it by hand answers 409 with
  "NAME is playing at another club right now." (`playingElsewhere`). Club 1's match is untouched.
- After club 1's Match done, club 2 places the match On court.

The declined join request (the player's own later request) has no scenario yet.

## Strategies

Fewest Games is the default. Random mixes rotate Available Players, Longest Wait and Plan Ahead.

## Scenario index

Simulation (`tests/sim`):

- **REG-01** control, no disruptions: everyone reaches the full minimum.
- **REG-02a / 02b** late only, low end (10%, 1–10 min) and high end (30%, 60–90 min).
- **REG-03a / 03b** injuries only, early (first 30 min) and late (last 30 min).
- **REG-04** substitutions only, one per credit choice (Nobody, incoming, outgoing).
- **REG-05** tired only (Not full).
- **REG-06a / 06b** eating only, 10 min and 90 min.
- **REG-07** all disruptions, low end (Not full).
- **REG-08** all disruptions, high end, with match requests (Not full).
- **REG-09** random mixes of strategy and shape, with match requests, one per seed.
- **REG-10** stacked: one player 90 min late, then eats 90 min.
- **REG-11** short on players: Present count below court capacity.
- **REG-12** injury while On court: lineup change, not substitution; Start match refused until replaced.
- **REG-13** injured player in waiting matches: those need attention; Regenerate.
- **REG-14** overfilled roster 25/24 (Add anyway).
- **REG-15a / 15b / 15c** doubles only (Small), doubles + singles (Big), Bagging mode with one pair (Small).
- **REG-16a / 16b** calculated minimum, operator-set minimum (3).
- **REG-17** Add to queue: Anyone filled with fewest-games Present players, at the end of the Main Queue.
- **REG-18** Add to queue keeps named partners and opponents exactly.
- **REG-19** Decline: no match, the request closes, the Player sees none.
- **REG-20** a named partner Present off closes the request by itself.
- **REG-21** Session done closes every open request.
- **REG-23** court added mid-session, open now.
- **REG-24** court added with a later planned start: no match before it.
- **REG-25** court added with a later start, then Start anyway.
- **REG-26** Open until a set time: Booking ended, the court keeps working.
- **REG-27** free court closed mid-session.
- **REG-28** closing a busy court is refused (On court and Playing).
- **REG-29** closing the last court is refused.
- **REG-30** remove a court, then add one.
- **REG-DEF-01** Session done with a match left On court (never started): it succeeds and no match stays On court.
- **REG-31** self check-in: I'm here, I'm leaving, and the club switch off refusal.
- **REG-32** Courts now in the signed-in Player's session access read.
- **REG-33** a name-only guest's invite link registers onto the same club player.
- **REG-34** I can't make it: Keep and Remove from roster.
- **REG-35** the Session invite code is the same on every call.
- **REG-36** three clubs live at once (Standard, Small, Not full), no disruptions.
- **REG-37** three clubs live at once with disruptions: late, injured, subbed, eating and one invalid match in each session (Small: in minutes 20–90).
- **REG-38** one player in two clubs' live sessions: Add player warns and Add anyway adds; the second club's match is refused at the match step until the first is done.

Browser (`tests/ui`):

- **UI-01** a club night from Admin to Session done to the Player history. Passes.
- **UI-08** late player, injury and a meal break; Session done lists the shortfalls. Passes.
- **UI-12** injury On court: Start match waits for a replacement. Passes.
- **UI-17** Request a match: added to the queue, then a second one declined. Passes.
  When it fails it attaches `player-api-responses`: the Player page's `/api` calls (path, status, and
  an error's code and message only), kept because one run on 2026-12-03 never showed My night and its
  cause is not known yet.
- **UI-17 "I'm here"** (`test.fixme`, not written).

The journeys follow the live console as it is now: the tabs are Courts, Main Queue, Generate Queue,
Players, Leaderboard, Match History and Settings; Generate matches is on Generate Queue; the court
picture is the card's Open match button; an On court match's card chip reads Waiting.

## Known app defects (marked [known bug: …])

Fixes are the owner's. A test whose title ends in `[known bug: …]` wraps only the steps that hit
that bug in `knownDefect` (`apps/e2e/src/known-defect.ts`), with a pattern for that exact failure.
It passes (as an expected failure) only when that exact bug happens. Any other error, including
one in the steps before the bug, is an ordinary red failure. When the bug no longer happens, the
test runs on and shows a `defect-fixed` annotation: remove the wrapper and the title suffix then.

- **REG-DEF-01 (fixed 2026-12-04):** Session done returned 500 when a match was On court and never
  started: `dropUnstarted` set `released_at` without `release_operation_id`, which breaks
  `match_court_usage_release_check`. The release now names the Session done command (Go and
  TypeScript). Back to preparation had the same fault and names a server id. REG-DEF-01 and UI-08
  run as ordinary tests. The simulations still switch to Manual Queue at the planned end.
- **REG-08 and REG-09 #3 (no longer happen, wrappers removed 2026-12-22):** REG-08 (seed 3505436714)
  left P14, present all night, at 7 games against 8, spread 3
  ([#1098](https://github.com/jose-codegourmet/rotra-v2/issues/1098)); REG-09 #3 (seed 2189437517,
  Small) showed Longest Wait breaking wait ties by roster order, spread 3. Both happen on `0f1340ee`
  and neither on `ac251c58`, the merge of `main` of 2026-11-26, which changed Generate matches (match
  making factors #1112, Plan Ahead #1067, the exemption list #1068; which of the three was not
  isolated). The new rules draft a different night for these seeds (in REG-08, P14 is now injured at
  minute 87), so this does not show the defects are gone for other nights: #1098 stays open, and so
  does the question under Match-request defects.
- **Not a defect:** sheets that stayed on screen after closing (UI-08, UI-17) were the tests: with
  the browser clock installed, close animations never finished. The UI tests now use reduced
  motion, as watch mode does.
- **Finding, no test:** marking a session invalid keeps the active player holds of its On court
  matches. The next session that puts those players in a match gets 409 "This changed since you
  loaded it" (unique `active_player_holds_player_id_key`). This was the earlier UI-08 / UI-12 409:
  the UI cleanup left On court matches behind. It now sends them back before marking the session
  invalid, as the sims' `finishSession` does.
- **Not a defect: UI-17 Send request** stayed open with "Something went wrong" because the POST
  answered 403 `forbidden`: the e2e stack did not set `ROTRA_PLAYER_ORIGINS` on the Go API
  ([environment-setup.md](backend/environment-setup.md)). The stack sets it now; UI-17 runs as an
  ordinary test.
- **UI-17 "I'm here"** (`test.fixme`): the route exists since Q24.2 (REG-31 covers it over HTTP); the browser journey is not written yet.

- **Resolved (Small, low-end disruptions; REG-09 random mix #2):** a Small session (seed 1972098231)
  left P12 at 3 games against a floor of 4, and REG-09 random mix #2 left P07 at 4 against 5. Both had
  lost games to an invalid match and an uncredited substitution, and the Exhaustion rule had held them
  back for players with more games. Settled by [D-2026-12-03-02](mvp/decisions/2026-12-03.md#d-2026-12-03-02):
  below fair share beats Exhaustion, and the floor drops for uncounted minutes. REG-37's Small session
  runs the full mix again.
- **Settled, REG-09 random mix #2 (seed 2139104660, ordinary test):** after D-2026-12-03-02 it passed
  the floor but failed the fairness rule on counted games, spread 4 (P01=7, P05=P06=11). P01 had lost 3
  games: two substitutions the sim made with P01 coming in, credited to nobody (#5, #19), and the
  invalid #23; matches played ranged 9–11. The owner decided that the fairness check counts matches
  played ([D-2026-12-03-04](mvp/decisions/2026-12-03.md#d-2026-12-03-04)).

### Match-request defects

No route defects (REG-17..21 pass). One open product question: adding match requests can push a
player below the pass rule. With the requests plugin on its own random stream, REG-08 left P14
(present all 180 min) at 7 games against a target of 8, before the merge of `main` of 2026-11-26;
since then that run no longer happens on its seed (see Known app defects).
Undecided: should the Queue Master's Add to queue guard players below the minimum?
