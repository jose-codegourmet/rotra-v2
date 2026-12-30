# Regression suite (apps/e2e)

A Playwright suite that runs whole club nights through the three apps in **real mode**, with every
`/api` call forwarded to the **Go API**, on a throwaway **local Postgres**. It checks that every player
gets their fair share of games when real-life disruptions happen. It also checks, over HTTP,
registration and sign-in, Admin-reviewed account requests, session standings and leaderboards, adding a
club and managing its identity in Admin, club licenses, from payment to expiry and renewal, a club's
saved players: adding them, finding them with Player lookup, editing, inviting, moving and deleting them,
a Queue Session's money: its cost estimate, the tubes taken off stock, the Payments checklist,
discounts and manual full refunds, a match's permanent outcome, invalid and not ranked sessions, the
session awards, who sees what on the public session page, its payment status, a player's privacy settings,
who may make a Player-side write in a session, what publishing the results puts on the public page, and what
Compare shows of the other players.
Decisions:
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
- Clubs added by tests: REG-56 to REG-157, REG-160 to REG-162, REG-170 to REG-179 and UI-18 add their own clubs through Admin, with a new name and username
  each time, and use the seeded clubs for nothing but REG-60's Queue Master and Player sign-ins. ROTRA
  has no club delete, so these clubs, their license terms and their sessions stay in the database until
  the next `make e2e` rebuilds it. Some never get a license. The clubs that REG-65b to REG-65g see
  expired are expired only while the clock is ahead: back at real time their one term is still running.
  The license terms that REG-61b, REG-64, REG-65 and REG-66 record on a moved clock start ahead of real
  time, and REG-66's sessions are planned ahead of it. Payments recorded then have the moved clock's day
  as date paid, except REG-61b's yearly one: the 15th of the month before.
- Saved players in the database: every club that REG-67 to REG-78 add gets a license. Their saved players
  and the Player accounts they register stay too (REG-74b, REG-77 and REG-78 move or delete some of their
  saved players). Player lookup reads every club and answers at most 20 people, so in REG-67 to REG-72 every
  name, nickname and email carries a new token on each run, and what a lookup types carries one too, or part
  of it, unless it is an RTR ID: earlier runs' players do not get in the way.
- Money tests (REG-79 to REG-104): three specs in `apps/e2e/tests/sim`, each with its helper file in
  `apps/e2e/src/api`: `reg-o-costs-stock.spec.ts` with `costs-stock.ts` (REG-79 to REG-86c),
  `reg-p-payments.spec.ts` with `payments.ts` (REG-87 to REG-95b) and `reg-q-discounts-refunds.spec.ts` with
  `discounts-refunds.ts` (REG-96 to REG-104d). Every session is in a new club of its own with a Free license,
  and its players are guests. The API speaks centavos and the documents pesos.
- Match outcome, session validity and award tests (REG-105 to REG-124): three specs in
  `apps/e2e/tests/sim`, each with its helper file in `apps/e2e/src/api`: `reg-r-match-outcomes.spec.ts` with
  `match-outcomes.ts` (REG-105 to REG-110), `reg-s-session-validity.spec.ts` with `session-validity.ts`
  (REG-111 to REG-118) and `reg-t-awards.spec.ts` with `awards.ts` (REG-119 to REG-124). REG-105 to REG-110
  share one new club, with new guests in every session. REG-111 to REG-118 each have a new club with four
  registered players of its own. REG-119 to REG-124 share one new club, and REG-123 also needs an earlier
  session at a second one; both have a yearly license, because the calendar spans almost four months.
- Public page, privacy and publishing tests (REG-125 to REG-157, REG-160 to REG-162 and REG-170 to REG-179): twelve specs in `apps/e2e/tests/sim`, each with
  its helper file in `apps/e2e/src/api`: `reg-u-session-page-privacy.spec.ts` with `session-page-privacy.ts`
  (REG-125 to REG-131), `reg-v-public-payment-status.spec.ts` with `public-payment-status.ts` (REG-132 to
  REG-135b), `reg-w-player-privacy.spec.ts` with `player-privacy.ts` (REG-136 to REG-145b, REG-153,
  REG-153b, REG-155 and REG-157), `reg-x-access-publishing.spec.ts` with `access-publishing.ts` (REG-146 to REG-152),
  `reg-y-published-standings-names.spec.ts` with `published-standings-names.ts` (REG-154 and REG-154b; UI-18 uses the same helper),
  `reg-z-lookup-archived.spec.ts` with `lookup-archived.ts` (REG-156), `reg-za-added-you-notice.spec.ts` with
  `added-you-notice.ts` (REG-160), `reg-zb-late-registered-privacy.spec.ts` with `late-registered-privacy.ts` (REG-161 to
  REG-161h), `reg-zc-edit-details-notice.spec.ts` with `edit-details-notice.ts` (REG-162),
  `reg-ze-compare-privacy.spec.ts` with `compare-privacy.ts` and `late-registered-privacy.ts` (REG-170 to REG-170c),
  `reg-zf-session-level-privacy.spec.ts` with `session-level-privacy.ts`, `session-page-privacy.ts` and `late-registered-privacy.ts` (REG-171 to REG-175;
  REG-175 also reads the page in a browser) and `reg-zh-session-level-followup.spec.ts` with the same three helpers (REG-176 to REG-179). Each test makes the clubs
  and players it needs, with a Free license, except REG-148 to REG-152 and REG-154 to REG-154b: each of these two groups
  shares one new club with a yearly license. REG-136 to REG-139, REG-144b and REG-145b need no club, except REG-136b. In the session page, player
  privacy and published names specs each name carries a token of its own, so one search of a whole answer finds any part of it.
- Network addresses: Go allows 30 registrations and claims together, and 30 reset calls (the request and
  the link's use), per address per hour, and the seed's 20 registrations all come from the suite's own
  address. So in REG-39 to REG-49, REG-67 to REG-78, REG-111 to REG-118, REG-125 to REG-155, REG-157, REG-160 to REG-162, REG-170 to REG-179 and UI-18, which make the accounts they need, each Player
  visitor that registers sends its own `X-Forwarded-For` address. Go also limits sign-ins per address (100 in 15 minutes),
  so in REG-56 to REG-60, REG-67 to REG-157, REG-160 to REG-162, REG-170 to REG-179 and UI-18 each Queue sign-in of an added club sends its own address too; the Admin sign-ins there use the suite's own. REG-61 to REG-66 sign in from
  the suite's own address.
- Clocks: the three app servers and the Go API each have a virtual clock, and `setClock`, `advanceClock`
  and `resetClock` move all four together. The Go clock exists only in the binary built with
  `go build -tags e2e` (done by `prepare`), only with `ROTRA_E2E_CLOCK=1`, only when `DATABASE_URL` is the
  local throwaway database, and its control endpoint is on `127.0.0.1:9193`. Every clock never runs
  earlier than real time. The Go HTTP rate limiter and snapshot cache treat a window that starts in the future as
  over, so a reset does not leave a key blocked.
- Month-long jumps: REG-62c, REG-64, REG-65, REG-65b to REG-65g and REG-66 move the shared clock past the
  end of a monthly license term, about a month ahead (REG-65 five days past the end). REG-61b moves it a
  day at a time until no payment is recorded as paid that day. A month's jump outlives every sign-in (30
  days for a club, 12 hours for Admin), so the tests sign in again after it. The licenses spec resets the
  clock in `afterEach`, which also runs after a timeout, and again in `afterAll`: left a month ahead, the clock
  would make every seeded license read as expired.
- Short jump: REG-77b moves the shared clock to its session's planned start, 10 to 11 minutes ahead. No
  other test in REG-67 to REG-78 moves it. The saved-player edits spec (REG-73 to REG-78) also resets the
  clock in `afterEach` and again in `afterAll`.
- Short jumps in the money tests: the Session done tests (REG-84 to REG-86b, REG-92 and REG-103b) move the
  server clock to the session's planned start, about 5 to 10 minutes ahead, and put it back. So do the
  tests that start a session and mark it invalid (REG-86c, REG-93b and REG-102b). The cost and the discount
  specs reset the clock in `afterEach` and again in `afterAll`; the payments spec only in `afterAll`.
- Clock in REG-105 to REG-118: every session starts at its planned start, so the server clock moves there first.
  The match outcomes spec puts it back only in `afterAll`; the session validity spec before its first test and
  in `afterEach`.
- Long jumps in the award tests: REG-119 to REG-124 play one calendar of sessions, from noon (Manila) tomorrow,
  day 0, to day 112. The earlier sessions are on days 0 to 94, and each test plays its own session, "tonight",
  on one of days 100 to 112, in file order. The clubs sign in again after a jump of 25 days or more. The spec
  resets the clock in `afterEach` and again in `afterAll`.
- Clock in REG-125 to REG-157, REG-160 to REG-162 and REG-170 to REG-179: Go shares one copy of the visitor's session page for about 10 seconds, so the
  session page spec moves the clock 11 seconds before a visitor's read (except one in REG-125b, which reads the
  shared copy on purpose), and so do the reads before publication in REG-148 and REG-150 and the visitor's reads in REG-171, REG-173 and REG-174. REG-175 moves it a minute before each page it opens. After a publish,
  REG-148 to REG-152, REG-154 and REG-154b read the page again until it has the new selection, for up to 15 seconds of real time. A
  session that starts does so at its planned start: in REG-125b, REG-126c and REG-129 to REG-131, in REG-135b, in
  REG-136b, REG-141 to REG-141c, REG-142, REG-157, REG-161 to REG-161h, REG-170 to REG-170c and REG-172 to REG-179, and in REG-146 and REG-147. REG-148 to REG-152, and REG-154 with REG-154b, play their sessions in
  `beforeAll`, three hours apart from noon (Manila) tomorrow, and each test then runs 5 minutes later than the
  one before. The five specs of REG-125 to REG-155 and REG-157, and those of REG-161 to REG-161h and REG-170 to REG-179, reset the clock in `afterEach`; the payment status spec, REG-148 to REG-152 and the published names spec
  also in `afterAll`. The specs of REG-156, REG-160 and REG-162 move no clock and only reset it before they start. UI-18 plays its session at noon (Manila) tomorrow and resets the clock before it starts and in `afterEach`.
- Timeouts: a test has 2 minutes (`playwright.config.ts`) unless its spec sets its own limit. REG-61 to
  REG-66 and REG-73 to REG-78 set 5 minutes each, and REG-79 to REG-86c, REG-111 to REG-124 and REG-136 to
  REG-155, REG-157, REG-160 to REG-162 and REG-170 to REG-179 3 minutes; REG-56 to REG-60, REG-67 to REG-72, REG-87 to REG-110, REG-125 to REG-135b and REG-156 keep the 2 minutes. The award tests' `beforeAll`,
  which plays the earlier sessions, has 10 minutes; those of REG-148 to REG-152 and of REG-154 and REG-154b have 5. UI-18 sets 5 minutes.
- The simulation client does what the real apps do: on 401 `expired` (the access pass lives 15 minutes
  on the test clock) it refreshes once and retries.
- The browser journeys renew each page's access pass right after every clock jump (`jumpTo` in
  `apps/e2e/src/ui/time.ts`), outside the page, and wait for the page's `/api` calls to answer first.
  A jump runs out the access pass and the 30 second refresh grace window together, so a page load that
  cut off the page's own refresh ended the session at the next jump (backend open decision
  [B-64](backend/open-decisions.md#open)). This keeps the suite steady; it does not fix B-64.
- When a test fails, the Go API's log since the test started is attached as `go-api-log`, and a failed
  call's error carries `[request <id>]`, the Go `request_id` to look for in that slice. The whole log is
  `apps/e2e/.e2e/go-api.log`. REG-50 to REG-55 play their session in `beforeAll`, before that slice
  starts: look for those calls (setup, matches, Session done) in the whole log. When one of them fails,
  the test it fails has no `go-api-log` attached. The same goes for the earlier sessions of REG-119 to
  REG-124 and the sessions of REG-148 to REG-152, REG-154 and REG-154b, also played in `beforeAll`. When a refusal check in REG-61 to REG-66
  fails, its message may have no request id: look for the call's path in the slice. In REG-67 to REG-78 a
  refusal with the wrong status names its request id, except in REG-72 and in REG-77's check that a
  registered player's details are refused; a wrong error code alone does not name it.
  In REG-87 to REG-104d a refusal with the wrong status names its request id too; REG-83's refused − does not.
  So does one in REG-105 to REG-110, but not in REG-114 and REG-114b.
  It does in REG-136 to REG-145b, but not in REG-146, REG-147 and REG-150.
- The apps run **built** (`next build` + `next start`, into `.next-e2e`), locally and on GitHub, so
  the suite tests what ships. Each run builds first (a few minutes). `E2E_DEV=1` runs `next dev`
  instead, for fast restarts while writing a test.
- The five `ui` journeys (UI-01, UI-08, UI-12, UI-17 and UI-17 "I'm here") run: each creates its Queue Session through the
  browser's session form, and all five pass outright. UI-18 is no journey: it makes its club and session through
  the API, and the browser only reads the public page. A known defect is marked with `knownDefect` and passes only while its exact failure happens
  (marked now, 26 tests, all in `sim`: REG-42, REG-47b, REG-57b, REG-58c, REG-58d, REG-58e, REG-62b,
  REG-62c, REG-62d, REG-63b, REG-63c, REG-65b to REG-65g, REG-69d, REG-70b, REG-71b, REG-73b, REG-82,
  REG-121d, REG-121e, REG-122 and REG-140b).
- Size of the suite on `go-stack`, counted on December 30, 2026: 277 tests in 39 files (1 `setup`, 270 `sim`, 6 `ui`), 26 of them marked
  as known defects and none skipped. Counted with `playwright test --list` in `apps/e2e` (nothing runs), the titles there that have
  `[known bug`, and a search of the specs for `skip`, `fixme` and `skipUntilInGo` calls. The specs call `knownDefect` in only 20 places,
  because some calls serve more than one test.
- One session at a time: a club cannot start a Queue Session while another of its sessions is running
  (Start session is disabled with "TITLE is already running. One session at a time."). All runs share
  the seeded clubs (REG-56 to REG-157, REG-160 to REG-162, REG-170 to REG-179 and UI-18 add their own), and the smoke test (last in `sim`) leaves its session
  live in the first one. So before Start session each
  journey finishes any session still running (Session done through the API, as the Queue Master would;
  the sims' `finishRunningSessions`), then waits until no other session is running or finalizing.
- The Go API gets `ROTRA_PLAYER_ORIGINS` set to the Player app's origin: the public session page lives on
  the Player app (D-2026-11-28-01), and without it the page's POSTs (Request a match, I'm here, join)
  answer 403.
- Not part of `make check`. Run it on demand. Offline mode is not covered.

## Pass rules

REG-39 to REG-157, REG-160 to REG-162 and REG-170 to REG-179 are not held to these rules; they have their own checks (see the Scenario index).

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

The `sim` scenarios call the apps' `/api` routes and never open a page. For a simulated session, with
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

REG-39 to REG-157, REG-160 to REG-162 and REG-170 to REG-179 have no watch mode: no Queue Master browser opens for them.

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

REG-50 to REG-55 share one session of their own shape in the first club: 16 players (12 registered, 4
guests), 2 courts, 1 h, doubles, with seven fixed matches. A smaller one, such as Small, finishes not
ranked ([D-2026-12-14-02](mvp/decisions/2026-12-14.md#d-2026-12-14-02)) and would not move the
leaderboards. The leaderboards are read after Start session and again after Session done, before the
results are published. The leaderboard checks compare the two reads, so earlier scenarios' games do
not matter.

REG-65 and REG-66 make small sessions in their own clubs: 4 guests, 1 court, doubles, 1 h (90 minutes
for the REG-66 session that is live when the license ends). Each plays one match, except REG-66's second
session, which starts after the renewal and gets Session done with no match.

REG-77b plays one session of that kind in its own club: 4 guests, 1 court, doubles, 1 h, one match, then
Session done. REG-74b, REG-75, REG-76 and REG-77 only prepare a session (1 court, doubles, 1 h, planned
about an hour ahead) with 1 to 3 saved players on the roster; it never starts.

The money tests make small sessions in their own clubs. REG-84 to REG-86c play one match in a session of 4
guests, 1 court, doubles, 1 h; then it gets Session done, or in REG-86c is marked invalid. The REG-79 to
REG-82 sessions are only prepared (1 to 3 courts, 1 h to 2 h 30 min, no roster or 4 guests); REG-83 has no
session. REG-87 to REG-95b have 2 courts, 2 h and 2 to 5 guests; REG-96 to REG-104d have 1 court, 2 h and 4
guests (3 in REG-99). Of those, only REG-92, REG-93b, REG-102b and REG-103b start, and they play no match.

REG-105 to REG-110 play sessions of 4 guests, 1 court, doubles, 1 h, with one or two matches.

REG-111 to REG-118 play sessions of 16 players (4 registered, 12 guests), 2 courts (1 in REG-116b), doubles,
1 h: exactly the ranked minimum. The four registered players play the same two matches in each session that
plays any (REG-114 and REG-114b play none), and no guest plays. In REG-111 and REG-112 a
ranked session first gets Session done, then a second one is marked invalid.

The award tests' sessions have 3 courts, doubles, 2 h, and guests as players (unclaimed players in REG-123).
Players come in fours who only meet each other, except in REG-119b. The earlier sessions that get Session done have
at least 16 players Present, and setup checks that each finished ranked; the one marked invalid (REG-123b) has
only its four.
Each test's own session has 4 to 8 players; the tests do not check whether it is ranked.

REG-125 to REG-131 prepare sessions of 1 court, doubles, 30 min, with 1 to 14 players on the roster and, in
REG-128 and REG-128b, 5 on the waitlist. REG-125b, REG-126c and REG-129 to REG-131 start theirs, with four players
and one match (in REG-129 and REG-130 it only waits in the Main Queue).

REG-132 to REG-135b prepare sessions of 1 court (2 in REG-133), doubles, 2 h, with 2 to 6 guests (in REG-134 a
registered player, an unclaimed one and 2 guests). Only REG-135b starts, and it plays no match.

REG-136b, REG-141 to REG-141c, REG-142 and REG-157 each play one session like those of REG-111 to REG-118, with the same two
matches, and setup checks that it is ranked after Session done. REG-145 only prepares a session (1 court, doubles,
1 h) with one saved player. The other player privacy tests have no session.

REG-161 to REG-161h, REG-170 to REG-170c, REG-174 and REG-179 each play one session of that same kind, with the same two matches. One of the four players in them is
a saved player with no account, who registers after Session done (in REG-170 and REG-170c they never do). Setup checks that both matches were played, not that
the session is ranked. REG-162 has no session.

REG-171 to REG-173 and REG-175 each prepare one session like those of REG-125 to REG-131, with four players on the roster
and one on the waitlist. REG-171 does not start it; the others start it with one match.
REG-176 to REG-178 each start a session of that kind too, with four players on the roster and nobody on the waitlist. REG-176 adds one
match and reads it in the Queue and then on court; REG-177 and REG-178 add none, and in REG-177 three of the players send a match request.

REG-146 and REG-147 start a session of the same 16 players and 2 courts and play no match. REG-148 to REG-152 share
one night of 8 players and 13 matches (3 courts, doubles, 2 h), one of them a registered Player who is in only two
of the matches. Nine earlier sessions of 16 players come before it, all ranked, with one match each and 18 in the
first, which REG-150 publishes.

REG-154 and REG-154b share one night of 8 players and 4 matches: a Public player, two Private and two Always private
ones, and 3 guests. Five earlier sessions of 16 players come before it, all ranked, with one match each.

UI-18 plays one session of 5 players and 2 matches (3 courts, doubles, 2 h): a Public, a Private and an Always
private player, a guest and an unclaimed player.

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
- **REG-39** registration through the Admin link: signed in at once, signs in again on another device; the account and profile reads show the details and Private, and the player is in no club.
- **REG-40** a club invite link with a wrong or missing code is refused and makes no account; the right code names the club and registers the player into it.
- **REG-41** registering with an email that already has an account answers only `account-match` and signs nobody in; the first account still signs in, its phone unchanged.
- **REG-42** a password of 5 characters is refused and makes no account, one of exactly 8 lower-case letters is accepted; one of 7 must be refused too (known bug).
- **REG-43** a wrong password, an unknown email and a phone number all get the same sign-in answer; after sign-out the account read and a refresh with the old cookies are refused.
- **REG-44** a signed-in Player joins a second club by its invite code (the code of the club they registered through is refused) and is in both clubs; Leave club removes them from the Saved players.
- **REG-45** password reset: known and unknown emails get the same answer, a repeat reuses the request, no link until Admin verifies ownership; after the link is used only the new password signs in.
- **REG-46** a password reset link works once: a replaced link and a second use are refused and change nothing.
- **REG-47** contact change (email) approved: nothing changes while it waits; then the new email signs in to the same account with the same RTR ID and the old one does not.
- **REG-47b** contact change before the email is confirmed must be refused with "Confirm your email first." (known bug).
- **REG-48** contact change (email) declined: the account reads as before, and the new email does not sign in.
- **REG-49** a Player's session cannot use the Admin review routes for password reset and contact-change requests, through the Player app (404) or the Admin app (401 or 403); both requests stay as they were.
- **REG-50** session standings: only players with a counted game, credited substitutes and guests included; most wins, then fewest losses, with shared positions and no gaps.
- **REG-51** an invalid match, and either side of a mid-game substitution (credited or not), add nothing to the ROTRA leaderboard or the Club leaderboard.
- **REG-52** Club leaderboard on Queue and Player, all four periods: rises by exactly the session's wins and losses; most wins, then higher win rate, with shared places.
- **REG-53** ROTRA leaderboard, all four periods: the same rise in each registered player's own standing, nobody else changes; the same order as the Club leaderboard; the name search finds a Private player (Top annual).
- **REG-54** the other clubs' leaderboards do not change.
- **REG-55** a player's session share: no position before the club publishes the standings, their position after; their game history gives the matching W–L, without the invalid match.
- **REG-56** a club added in Admin shows in the list and the detail with its name, username, founding address, city, price and no license term; the password is never shown again; the username and password sign in to Queue, a wrong password does not.
- **REG-56b** no Admin or Queue edit sent with another founding address and city changes them, on Admin, Queue or the Player club page (city only); an Admin edit with only those fields is refused.
- **REG-57** without a license a new club cannot add a venue, saved player, inventory item or Queue Session (403 `entitlement_required`) and nothing is saved; once Admin activates one, the same calls work, and so do the reads of REG-57b and the session list.
- **REG-57b** without a license the reads of saved players, inventory, venues, club settings, club invite link and trusted hosts must be refused (known bug).
- **REG-58** a duplicate club name and a duplicate username are each refused (409); no second club exists, the first club's sign-in is unchanged, and the refused clubs' own name and username are still free.
- **REG-58b** usernames of 3 and 30 characters and with dots are accepted and sign in; an initial password of 7 characters is refused and makes no club, one of 8 is accepted.
- **REG-58c** a username of 2 or 31 characters must be refused (known bug).
- **REG-58d** a username with upper case must be refused (known bug).
- **REG-58e** a username with a hyphen, an underscore, a space, a leading dot or a double dot must be refused (known bug).
- **REG-59** club name change: the old name shows on every Queue, Admin and Player read checked until Admin approves it, then the new one; a second request while one is pending is refused (409).
- **REG-59b** a cancelled club name change changes nothing and can no longer be approved (409); the club can send the next request.
- **REG-60** a Queue Master's or Player's session, by cookies or access pass, cannot use the Admin club routes (list, taken names, detail, Add club, name approval, price, license): 401 or 403, and nothing changes; the same approval and Add club work for the platform owner.
- **REG-61** activating a license records one payment in the club's license payment history: date paid, plan, a month's period, the amount entered, a `LIC-####` number and the note; sending it again records nothing new. A yearly renewal adds a second payment, with its own number and a year's period, and leaves the first as it was.
- **REG-61b** recorded payments are in Admin Sales for that club, in the month each was paid and in the six-month total, and keep their amount after a price change; the one paid today is in Recent payments.
- **REG-62** a first term starts today; a sent start date is refused and records nothing; an early renewal leaves the current term as it was, does not overlap it and starts at most a day after it ends.
- **REG-62b** an early renewal must start the day after the current term's last day (known bug).
- **REG-62c** a club with an early renewal must still have access (Add venue) once the first term has ended (known bug).
- **REG-62d** a second early renewal must start after the first one ends (known bug).
- **REG-63** a zero, negative or fraction-of-a-centavo price, or a yearly price of twelve times the monthly one or more, is refused and changes nothing; a new price is for the next payment, the recorded one keeps its amount.
- **REG-63b** a monthly price with centavos must be refused (known bug).
- **REG-63c** a yearly price with centavos must be refused (known bug).
- **REG-64** a Free club's term is recorded at ₱0 with no date paid, gives access (Add venue) and expires; the last paid price stays through Free and is the price again when the club goes back to paid, and the next payment has it.
- **REG-65** after expiry the club cannot read a saved player's details or a past session, its roster, matches and results, add a venue or create a session (403 `entitlement_required`); a renewal starts today and every read, those of REG-65b to 65g included, answers as before.
- **REG-65b** an expired club's read of its saved players must be refused (known bug).
- **REG-65c** the same for its inventory (known bug).
- **REG-65d** the same for its venues (known bug).
- **REG-65e** the same for its club settings (known bug).
- **REG-65f** the same for its club invite link (known bug).
- **REG-65g** the same for its trusted hosts (known bug).
- **REG-66** a session live when the license ends still takes Match done and Session done, and its match counts for all four players; meanwhile Add venue, reading the club's other session and starting it are refused, and that session starts after a renewal.
- **REG-67** a new player with a name only is saved as a guest, with no RTR ID, email or phone; one with an email as unclaimed, with that email and an RTR ID, which the add's answer names too.
- **REG-67b** a new player with a phone but no email or link is refused (422) and nobody is saved; the same phone with an email is saved, as unclaimed.
- **REG-68** a new player whose email one of the club's saved players has is refused (409), under another name or the same one; the club's saved players and their details read as before.
- **REG-68b** two guests with the same name stay two saved players.
- **REG-69** a new player typed with a registered player's email, and a registered player picked from Player lookup, are each saved as one registered saved player, linked to that player and with their RTR ID.
- **REG-69b** a registered or an unclaimed player the club already saved is refused (409), picked again or typed as a new player with their email; the list does not change, and Player lookup by that email answers the name they are saved under instead of a person.
- **REG-69c** the Saved players list shows a registered player's own name and nickname, not the ones the club typed; for an unclaimed player it shows the club's.
- **REG-69d** the list must show the level the club gave an unclaimed player when adding them (known bug).
- **REG-70** Player lookup finds another club's unclaimed player, and a registered one, by the start or middle of a first name or nickname, by first and last name in either order or a name with the nickname, and in upper or lower case; a word that matches nothing finds nobody, alone or next to one that matches; the full RTR ID or email answers that one player only.
- **REG-70b** Player lookup must find an accented name typed without the accent, registered or unclaimed (known bug).
- **REG-71** another club cannot find a guest with Player lookup, nor open a guest's or an unclaimed player's details by id (403 or 404). It finds the unclaimed player with the RTR ID and the first club's name, without level, email or phone; once it saves them, its list and details show its own name and not the first club's name, nickname, level or phone. A third club still sees the first club's name, and the first club's own records do not change.
- **REG-71b** a club that saved another club's unclaimed player by RTR ID must not be shown the email the first club typed (known bug).
- **REG-72** another club's Queue Master gets only their own club's list and cannot open this club's saved players' details (403 or 404); a Player's session, by cookies or access pass, can read neither (401 or 403). No answer has the saved players' names, ids or RTR ID.
- **REG-73** the club edits the name, nickname and level of its guest and its unclaimed player in Edit details, and the name and nickname through the name route, which keeps the level; the same edits of a registered player are refused (403) and change neither the saved player nor their profile.
- **REG-73b** the list must show the level set in Edit details, for a guest and an unclaimed player (known bug).
- **REG-74** adding an email in Edit details makes a guest unclaimed, with an RTR ID; sending another email afterwards changes nothing.
- **REG-74b** giving a guest the email of another saved player answers with that player (Same person) and leaves the guest a guest; Move then gives that player the guest's roster slot in a prepared session, and the guest is gone from Saved players.
- **REG-75** a club nickname is refused for a guest and an unclaimed player (403). A registered player's shows in Saved players and on the Queue Master's roster, next to their own nickname, and not on their profile, the session page reads or another club's Saved players; saving it empty removes it.
- **REG-76** a new registration link cancels the earlier one, for a guest and an unclaimed player: the earlier one no longer opens (404) or registers anyone (403). Registering through the guest's link makes that same saved player registered, with their roster slot and no second record; a registered player gets no link (409).
- **REG-77** deleting a guest and a registered player takes them off this club's Saved players and releases their slots in a prepared session; another club's saved record of the registered player and their ROTRA profile are unchanged, and adding the registered player again brings back the same saved player.
- **REG-77b** a player in a match cannot be deleted (409), On court or Playing, and nothing changes; the match then gets its result and the session Session done.
- **REG-78** a trusted host who is deleted, or moved into another saved player, is no longer on the trusted-host list; another host stays on it.
- **REG-79** the court cost is court fee × courts × hours, to the nearest centavo: ₱350 for 2 courts and 1 h 40 min is ₱1,166.67, and with nothing else entered that is the total cost.
- **REG-79b** a session created with no estimate has none; editing it to 3 courts, 2.5 hours and a court fee saves an estimate with the court cost for the new courts and length.
- **REG-80** court cost, shuttle cost of two items, entrance fees for the expected players, and their total; the break-even share is the total over the expected players, rounded up to a whole peso, and is what each player pays.
- **REG-80b** with 4 guests on the roster of a session that expects 7, the total cost (entrance fees) and the break-even share count the 4.
- **REG-81** with a custom amount each player pays that amount, You'd collect is that amount × players, and the result is a profit at ₱500 and, after an edit, a loss at ₱300; the total cost stays.
- **REG-82** a new cost per unit in the inventory must leave a saved estimate's shuttle cost as it was (known bug).
- **REG-83** + and − change an item's stock by exactly one; − at zero is refused (422) and the stock stays 0; another item's stock does not change.
- **REG-84** Session done takes the planned tubes off each item's stock, two lines of the same item both counted, and not before; the same command again and a new Session done take nothing more. An item not planned keeps its stock.
- **REG-85** with 5 tubes planned and 2 in stock, Session done goes through and the stock is 0.
- **REG-86** a planned item removed from the inventory does not block Session done and its stored stock stays; the other planned item's tubes come off.
- **REG-86b** Session done on a session with no estimate leaves the stock as it was.
- **REG-86c** a session marked invalid after a match leaves its planned item's stock as it was.
- **REG-87** a paid tick records the amount due (the break-even share) as received, with its time; unticking leaves nothing received and does not change another player's tick.
- **REG-88** with ₱300 due, an amount received below it reads Partial, exactly it Paid, above it Reimburse, and 0 Unpaid, with what is left or to return in the totals.
- **REG-89** changing the price down and then up keeps every amount received and the time it was recorded; the statuses and totals follow the new amount due.
- **REG-90** Mark all paid records the current amount due for the players with nothing recorded; earlier payments keep their amount and time, so one paid at an older, lower price stays Partial.
- **REG-91** the totals of a roster with Paid, Partial, Reimburse and Unpaid players: paid count (Reimburse included), partial count, collected, still due (not lowered by an overpayment), to reimburse and against costs.
- **REG-92** after Session done a paid tick and an untick are accepted and read back, and the session stays done.
- **REG-93** on a cancelled session a tick, an untick, an amount received, Mark all paid and Plays free are each refused (422, "Payments are not available for this session."), and the whole checklist stays as it was.
- **REG-93b** on an invalid session the same five are refused with the same words, the payments read has no checklist, and the stored amounts are as recorded, with nobody set free.
- **REG-94** at break-even a free player owes nothing and the share is the same total cost over the paying players, rounded up; switching Plays free off brings the first share back.
- **REG-94b** with everyone free the break-even share is worked out for 1 payer, and nothing is still due.
- **REG-94c** on a custom amount a free player owes nothing and the amount per player stays.
- **REG-94d** setting a player with cash recorded to free clears the amount and adds nothing to reimburse; the amount does not come back when they pay again.
- **REG-94e** recording an amount received for a free player makes them a payer again, and the break-even share counts them.
- **REG-94f** Mark all paid records the share for the paying players and nothing for a free player.
- **REG-95** with no fee set there is no amount due; an amount received counts as Paid, not Partial, and as collected, with nothing to reimburse.
- **REG-95b** a paid tick with no fee set gets no server error and records no amount: the player counts as paid only if the tick was accepted, and collected stays 0.
- **REG-96** a fixed discount lowers that player's amount due by its pesos, to ₱0 for the whole fee; it is kept and the amount due stays ₱0 when the fee drops below it, saving it again is then refused (422), and it applies in full at a higher fee.
- **REG-96b** a fixed discount of 0 or less, above the fee or not in whole pesos is refused (422), for a player with or without a discount, and nothing changes.
- **REG-97** a percentage discount rounds the amount due up to a whole peso (15% off ₱333 leaves ₱284), never above the fee; an exact result gains no peso, 100% leaves ₱0 and 0% removes the discount.
- **REG-97b** a percentage above 100, below 0 or not whole is refused (422), for a player with or without a discount, and nothing changes.
- **REG-98** a tick and Mark all paid record the discounted amount, which counts as Paid; the whole fee received from a discounted player then counts as Reimburse, by the discount.
- **REG-99** the club absorbs a discount: the total cost, break-even share, head count and other players' amounts stay; You'd collect, the result (a loss while there is a discount) and against costs count it.
- **REG-100** setting, changing and removing a discount leave an amount received and its time as recorded; it counts as Partial, Paid or Reimburse against the discounted amount due.
- **REG-101** a player with a fixed or a percentage discount who is set to Plays free owes nothing and keeps the discount, which takes nothing off You'd collect; when they pay again it applies, and a tick records the discounted amount.
- **REG-102** on a cancelled session setting, changing and removing a discount are each refused (422, "Payments are not available for this session."), and the payments read stays as it was.
- **REG-102b** the same refusals on an invalid session; You'd collect and the rest of the cost read stay as they were.
- **REG-102c** with no fee set a fixed and a percentage discount are refused (422) and nobody gets one.
- **REG-103** a refund on a prepared session is refused (409) and changes nothing; the same refund is recorded once the session is cancelled.
- **REG-103b** a refund after Session done is refused (409) and changes nothing.
- **REG-104** on a cancelled session a refund of a Paid, Partial or Reimburse player is recorded only for the whole cash received; any other amount tried is refused (409) and changes nothing.
- **REG-104b** recording the same refund twice is accepted and changes nothing the second time: one refund, for that player only.
- **REG-104c** after each refund collected and against costs count only the cash kept, the refunded amount is shown apart, and the refunded player counts as Unpaid and as still due.
- **REG-104d** a player with no cash recorded cannot be refunded (409), for the fee or for 0, and nothing changes.
- **REG-105** another result for a Done match (the other winner, with or without scores, or the same winner with another score) is refused (409); the stored record stays, and the game counts once for each of the four players.
- **REG-105b** scores sent later for a match that was Done with the winner only are refused (409), and the stored record stays without a score.
- **REG-105c** the identical result sent again for a Done match leaves the stored record unchanged, and the game counts once; the answer itself is not checked.
- **REG-106** Mark invalid on a Done match is refused (409); the match stays Done with its winner and scores, and the game still counts.
- **REG-107** a result for an invalid match is refused (409), with or without scores; the match stays invalid, with no winner, score or counted game.
- **REG-107b** after Session done another winner for a Done match, Mark invalid on it and a winner for an invalid match are each refused (422); both records and the standings, which count only the Done match, stay.
- **REG-108** Match done without a winner is refused (422), with or without scores, and the match stays Playing; the winner alone is then accepted, with no score stored.
- **REG-108b** Match done with a winner and scores is accepted, and the scores read back: 31–24, and 31–33 for Team B.
- **REG-109** Session done is refused (409) while a match is Playing: the review names it as what blocks, the session stays Active, the match stays Playing and no standings are saved. After Match done it succeeds, and the standings count that game.
- **REG-110** the same refusal; after Mark invalid Session done succeeds, and the standings list nobody.
- **REG-111** a session marked invalid after two Done matches changes none of its four registered players' wins and losses, in all four periods, in their own ROTRA leaderboard standing or on the Club leaderboard; those from an earlier ranked session stay.
- **REG-112** an invalid session and its games are not in its registered players' own game history, which still has the earlier ranked session; its results read is null, so it holds no standings or awards.
- **REG-113** with Record games off from the start, Session done saves the standings as usual, and each registered player's history lists the session's two games with their results, marked not ranked.
- **REG-113b** with Record games off, 2 courts and 16 players present, the session's wins and losses are not added to the registered players' own ROTRA leaderboard standing or the Club leaderboard, in any period.
- **REG-114** Record games can be turned off and on again while the session is Prepared; turning it off once the session is Active is refused (422) and it stays on.
- **REG-114b** Record games that is off cannot be turned on once the session is Active (422), and stays off.
- **REG-115** 2 courts but 15 players counted at Session done (a guest who played no match left): Session done turns Record games off, the leaderboards do not change, and the standings and the players' history are kept, the games marked not ranked.
- **REG-116** 16 players present but 1 court left at Session done: Session done turns Record games off, and the leaderboards do not change.
- **REG-116b** a session with 1 court sent with Record games on is saved with it off; it is still off at Session done, and the leaderboards do not change.
- **REG-117** 2 courts and 16 players present, exactly the minimum: Record games stays on, the registered players' own ROTRA leaderboard standing and the Club leaderboard rise by exactly the session's wins and losses in all four periods, and their history marks the games as counted.
- **REG-118** a player who played and then left still counts toward the 16: with 15 marked present the session stays ranked, and the leaderboards rise as in REG-117.
- **REG-119** when nobody has two counted games there is no MVP; an invalid match is not a second game.
- **REG-119b** a player with one counted game is not MVP when others have two, even after beating two much stronger players; the MVP is one of the three with two games.
- **REG-120** with four earlier sessions at the club, Most Improved and Off Day are empty.
- **REG-121** with five earlier sessions, Most Improved is the player with the largest rise in win rate, and Off Day lists both players whose win rate dropped by 0.30 or more.
- **REG-121b** a rise of exactly 0.15 (1/10 to 1/4) is Most Improved, and a drop of exactly 0.30 (3/10 to 0/4) is on Off Day.
- **REG-121c** rises of up to 0.10 and a drop of 0.25 name nobody.
- **REG-121d** a rise of exactly 0.15 from 9/20 to 3/5 must be Most Improved (known bug).
- **REG-121e** a drop of exactly 0.30 from 7/10 to 2/5 must be on Off Day (known bug).
- **REG-122** an earlier session more than three months old must not count toward the five (known bug).
- **REG-122b** an earlier session less than three months old (84 days) counts toward the five.
- **REG-123** an earlier session of the same people at another club does not count toward the five.
- **REG-123b** an earlier session marked invalid does not count toward the five.
- **REG-124** tonight's session is not one of the five, and its games are not in the win rate it is compared with.
- **REG-125** a visitor sees every participant of a prepared session (registered at each visibility level, unclaimed and guest) as first letters only, such as A*** B***; no name, nickname, player ID or RTR ID is anywhere in the answer.
- **REG-125b** a visitor's page stays masked after a signed-in Player opened the same page: while the session is Prepared, once it is Active and after Session done.
- **REG-126** a signed-in Player with no slot sees every participant's full name and nickname, unclaimed players and guests included; only the Always private player is masked.
- **REG-126b** a player everyone signed in could see is masked for every other signed-in Player once they choose Always private, with no nickname or RTR ID; they still see themself in full.
- **REG-126c** the same rule on Courts now, the Queue, My night, Request a match and, after Session done, Match history: a Player in the session sees the others' names, and the Always private player masked; that player's own Match history names them.
- **REG-127** with 14 on the roster a visitor gets 12 participant tiles and the count 14, and nobody is named; a signed-in Player with no slot gets all 14 names.
- **REG-128** a visitor sees everyone on the waitlist as first letters only, with no name, nickname or ID in the answer.
- **REG-128b** a signed-in Player, on the waitlist or not, sees the names on the waitlist, except the Always private player's; that player sees their own.
- **REG-129** a prepared match changes nothing in the session page reads of a visitor, of two Players in it or of a Player with no slot; after Start session the three Players' reads show it in the Queue.
- **REG-130** Handicap marked for a player, before Start session and again during play, changes nothing in the reads of a visitor or any Player, the marked one included.
- **REG-130b** Almost done switched on for a Playing match changes nothing in the reads of a visitor or any Player, those on the court included.
- **REG-131** a visitor and signed-in Players get the payment per player; the court fee, entrance fee, shuttle item and its cost, the cost lines, total, break-even, You'd collect and the profit or loss are in no read, while the session is Prepared, once it is Active and after Session done.
- **REG-132** a visitor's payment status read has the roster with masked names, the session fee and the amount received per person (Paid, Partial, Reimburse and Unpaid), the same on the Queue and Player apps; no word of a name is in it.
- **REG-132b** a new payment, a changed amount and a new session fee are in the visitor's next read; the new fee leaves the amounts received as they were.
- **REG-132c** a waitlisted player is not in the read, by name or masked name.
- **REG-133** a discounted player shows Paid, Partial or Unpaid and no amount (an overpaid one shows Paid), while the others keep their amounts; the discounts, the discounted amounts due, what those players paid and the totals are nowhere in the read.
- **REG-133b** another discount that leaves the same statuses leaves the read exactly as it was, one that changes a status changes it, and removing the discounts brings the amounts received back.
- **REG-134** for a roster of a registered player, an unclaimed one and two guests, the read has no name, nickname, email, phone, RTR ID or other id, no payment, slot or start time, and no cost line, total, break-even or loss.
- **REG-135** once the session is cancelled the read returns nothing, straight away; the club's own record keeps the amount received.
- **REG-135b** starting the session leaves the read as it was; once the session is marked invalid it returns nothing.
- **REG-136** a visitor reads a Public player's profile with name and nickname, is refused a Private one (401) and gets an Always private one with a masked name and no nickname.
- **REG-136b** a visitor and another Player find neither the name, level nor games of an Always private player on the profile, club page, game page (Win chance apart: REG-141b and REG-141c) or games read, where a visitor found them while the player was Public; the player still sees their own.
- **REG-137** another signed-in Player sees a Private player's name and nickname on the profile, and only a masked name once it is Always private; the player sees their own in full.
- **REG-138** the rank read answers everyone for a Public player, refuses a visitor for a Private one (401) and refuses everyone but the player for an Always private one (403); a refusal names nobody. The rank itself is not checked.
- **REG-139** RTR ID search finds a Public player for a visitor; for a Private or an Always private one it gives a visitor the same 404 as an unknown RTR ID. Another signed-in Player still finds the Private one, not the Always private one, and the player always finds themself.
- **REG-140** a club's members list shows a visitor, on the Player and the Queue app, a Public member's name and nickname, and a Private or an Always private one with a masked name only, with no player ID or nickname.
- **REG-140b** a signed-in Player must see a Private member's name in a club's members list (known bug).
- **REG-141** the game page shows a visitor a Public player's name, and a Private or an Always private one with a masked name only, with no player ID; another signed-in Player sees the Private one's name. The Always private player's level and earlier games are not on their face for either, and they see their own name.
- **REG-141b** in a game with an Always private player, the game page gives a visitor and another Player no Win chance percentage and no Upset, for that game and for the earlier game on the page, and no row, form rating or team average, so the player's level cannot be worked out; while the player was Public the same viewers got all of it. The finished mark stays.
- **REG-141c** an Always private player gets all of the game page's Win chance in their own game, the same as while they were Public; a visitor and another Player get only the finished mark and the four players' places. With a second Always private player in the game, both of them and a visitor get only that too.
- **REG-142** a Club leaderboard shows a visitor, on the Player and the Queue app and in all four periods, the full name and nickname of a Public, a Private and an Always private player.
- **REG-143** with the phone hidden, the club's Saved players and another club's Player lookup both mark it hidden and neither answer has the number; shown again, neither marks it.
- **REG-144** with Hide me on, another club's Player lookup does not find the player by RTR ID, email, name, part of a name or nickname, and the club page's members leave them out, without even a masked row; it found and listed them before.
- **REG-144b** with Hide me on, RTR ID search answers 404 to a visitor, another Player and the player, who all found them before; a Public player's profile still opens for a visitor.
- **REG-145** with Hide me on, a club that saved the player still has them in Saved players and can add them to a prepared session from there; the public session page shows them, named for a signed-in Player and masked for a visitor.
- **REG-145b** changing profile visibility, phone privacy or Hide me leaves the other two as they were; a new player starts Private with Hide me off.
- **REG-146** a signed-in Player who is saved in the club but has no roster slot is refused (422) I can't make it before Start session, and Request a match, I'm leaving and I'm here once it is Active; the club's roster and Requests do not change. The same writes by a Player on the roster are accepted.
- **REG-147** the same four refusals for a Player removed from the roster before Start session, whose own I can't make it was accepted while they had the slot.
- **REG-148** after Session done and before publication the public page has no results, and none of the numbers of the standings, Most Improved or Off Day anywhere; once all are published it has them, and its standings match the club's.
- **REG-149** before publication a signed-in Player's Match history has only their own two matches and My night their own record; after Standings is published it has all 13 matches.
- **REG-150** publishing with no selection is refused (422), with an empty selection or none sent, and the public page still has no results; the same call with Standings publishes them.
- **REG-151** publishing Standings only shows no awards; publishing again with Awards only shows MVP and Most Improved and no standings.
- **REG-152** Off Day is not on the page when a publication leaves it out, is there when the next one includes it, and is gone again when the one after leaves it out.
- **REG-153** the Player lookup of a club that has not saved them does not find an Always private player by full name, part of the first name, last name, nickname, part of the nickname or part of the RTR ID; each of these finds them while they are Public or Private.
- **REG-153b** another club's Player lookup finds an Always private player by exact RTR ID and by exact email, as the only result. The name the result shows is not decided and not checked.
- **REG-154** published Standings show every player's full name to a visitor and a signed-in Player, whatever the profile visibility, in the same places and with the same records as the club's; the participant each row points to stays masked.
- **REG-154b** beside those Standings, MVP, Most Improved, Off Day and the participants stay masked for players without a Public profile, with no part of a name or nickname anywhere else in the answer. The standings rows of Private and Always private players and of the three guests carry the masked name for the Share leaderboard image (`shareName`), and a Public player's has none.
- **REG-155** with Hide me on, another club's Player lookup answers the player's exact email and exact RTR ID with the same status and body as an email and an RTR ID that belong to nobody; it found them by both before.
- **REG-156** another club's Player lookup answers the exact email and exact RTR ID of an unclaimed person archived by Admin with the same status and body as an email and an RTR ID that belong to nobody; it found them by both before. The club that saved them still gets its own name for them.
- **REG-157** a player's list of games gives a visitor and another Player no Win chance percentage and no Upset for a game with an Always private player, who still gets both, on their own list and on another player's; a Private player hides neither. With a second Always private player in the game, the first one and a visitor get neither.
- **REG-160** a player with Hide me on is told once when a club adds a New player with their email: one "CLUB added you" notice, also when the same add is sent again, and one saved player linked to their account. The club's Player lookup did not find them by that email.
- **REG-161** a person saved with an email plays a game, then registers and chooses Always private: the game's page hides the game's Win chance percentage, Upset and their level row from a visitor and another Player, as it does for a player who was Always private before the game. Before they register, the same page shows all three.
- **REG-161b** the same person: another player's list of games hides the Win chance percentage and Upset of those games from a visitor and another Player.
- **REG-161c** the same as REG-161 for a person saved by name only, whose email the club adds in Edit details after the game.
- **REG-161d** the same as REG-161b for that person.
- **REG-161e** the person of REG-161: the game's page gives another signed-in Player only their masked name, where it gave the full name before they registered. A visitor gets the masked name both times.
- **REG-161f** the same person: another player's list of games gives a visitor and another Player only their masked name.
- **REG-161g** the same person: the game's page hides their earlier games in that session and their win-loss record from a visitor and another Player.
- **REG-161h** the same person, signed in, still sees all of it: their full name, level, earlier games and record on the game's page, and the Win chance percentage and Upset there and in the list of games.
- **REG-162** a registered player is told once when a club adds their email to a guest in Edit details, with Hide me on or off: one "CLUB added you" notice, and one saved player linked to their account. Saving again is refused (403) and adds no notice. A save with no email tells nobody, and an email nobody on ROTRA has makes the guest unclaimed.
- **REG-170** two players compare: an Always private player who was in their games shows a masked name and no level, with the name, player ID and picture the game's page gives. The counts and stats are the same as while that player is Public, when Compare does show the name and level.
- **REG-170b** the same for a person who registered after the games and chose Always private. Before they register, Compare shows their saved name with no level and no player ID. The counts and stats do not change.
- **REG-170c** an Always private player can compare, and sees their own name and level. Another Player who compares with them is refused (403), and a visitor cannot compare with anyone (401).
- **REG-171** a visitor gets no level for an Always private player in Players, Waitlist and Hosts of the public session page, and Skill mix counts them as No level. While they were Private the page gave their level. Public, Private and unclaimed players keep theirs.
- **REG-172** another signed-in Player gets no level for them in Players, Waitlist, Hosts, the Queue and Courts now, with or without a slot in the session. The Always private player gets their own level, and not that of another one.
- **REG-173** after Session done, Match history gives a Player who played with them no level for them, and gives them their own. The finished session's page hides it too, from a visitor and that Player.
- **REG-174** the same for a person who registered after the session and chose Always private: the level the club gave them is hidden from a visitor and another Player, and they still get it themselves. Before that, and while they are Private, it shows.
- **REG-175** in a browser, the session page still draws an Always private player for a visitor and a signed-in Player, with no level on their tile. A visitor's Skill mix counts one more with no level; for the signed-in Player their profile card has no level and their face in Courts now reads "No level yet".
- **REG-176** My night gives a Player no level for an Always private partner or opponent, in the Queue and on court, and gives the levels of the others. While that player was Private it gave their level. The Always private player gets the levels of the other three.
- **REG-177** the same for a match request that names them, in the match request's own read and in My night.
- **REG-178** Request a match still offers an Always private player, with no level; before they chose it, it gave their level. They are offered the others with theirs.
- **REG-179** the options, read after Session done, hide the level a club gave someone who registered only after the session and chose Always private. Before that, and while they are Private, it shows.

**Not decided, not checked (REG-57b, REG-65 to REG-65g):** whether Go must refuse `GET /api/license` and
`GET /api/sessions` to a club with no license or an expired one. The Queue app's license gate reads
both: whether the license has ended, and which session may still be finished. It is an open owner
decision, so no test checks for a refusal. REG-61 does read `GET /api/license` before the
club's first license, and needs an answer.

**Not written down, either answer passes (REG-74):** whether Go refuses an edit that sends another email for a
player who already has one, or accepts it and leaves the email out. The test cites the rule that a club
cannot change a saved email, and checks only that the call does not answer 500 or above and that nothing
changed.

**Not decided, either answer passes (REG-95b):** whether a paid tick with no fee set is recorded or refused.
Go refuses it today; the rule is undecided (open ticket
[#245](https://github.com/jose-codegourmet/rotra-v2/issues/245)).

**How the money tests read a result:**

- The payments read (`GET /api/sessions/{id}/payments`) has no status or amount due per player. REG-87 to
  REG-104d check statuses through the amounts received and the totals.
- An invalid session's payments read is empty. So REG-93b checks the stored marks in the throwaway database,
  and REG-102b checks the cost read (`GET /api/sessions/{id}/cost`).

**Not decided, only the stored record is checked (REG-105c):** what Go answers when the identical result is sent
again for a Done match. The test checks that the stored record and the counted games do not change, not the
answer.

**How the match outcome and session validity tests work around the app:**

- A refused outcome that contradicts the stored one leaves an open sync conflict (see Known app defects), which
  blocks Session done. So REG-105, REG-105b, REG-106 and REG-107 read the counted games, where they check them,
  from the Session done review, and the cleanup marks their sessions invalid. REG-107b sends its outcomes after
  Session done.
- Go answers an invalid session's results read (`GET /api/sessions/{id}/results`) with a null body. REG-112
  checks that null; there are no standings or awards to look into.
- A session with 1 court cannot be saved with Record games on. So REG-116 starts with 2 courts and removes one
  during play; REG-116b covers the save.
- The ranked minimum ([D-2026-12-14-02](mvp/decisions/2026-12-14.md#d-2026-12-14-02)) is implemented in Go, and
  the decision is marked implemented (mockup, mock store, real services). The [sessions](business_logic/product/queue/modules/sessions/README.md#record-games) and
  [results](business_logic/product/queue/modules/results/README.md#session-standings) modules still say "mockup
  only".

**Not decided, not checked (REG-119 to REG-124):** which player is MVP, any MVP score, ties, the order of the Off
Day list, whether a not ranked session counts toward the five earlier sessions (every earlier session that
gets Session done in the tests is ranked), and whether Most Improved and Off Day need two counted games tonight. Go requires two for all three
awards; the [results module](business_logic/product/queue/modules/results/README.md#mvp) says it only for MVP.
In the Most Improved and Off Day tests everyone has at least two.

**Names in published results (REG-148 to REG-152):** these tests do not check how names show. REG-154 and REG-154b
do: Standings show full names to everyone, awards and Off Day stay masked
([D-2026-12-26-03](mvp/decisions/2026-12-26.md#d-2026-12-26-03), which amends
[B-56](backend/open-decisions.md#settled) for standings rows). UI-18 checks
the names on the Share leaderboard image itself. Not checked in this suite: the image's two known
gaps, in the same decision (a Go test asserts the deleted record one).

**Not checked after Session done (REG-130, REG-130b):** Handicap is checked before Start session and during play,
and Almost done during play. Go clears both by Session done (Almost done already at Match done), so nothing is
left to hide.

**Only the hidden mark tells the difference (REG-143):** the club's Saved players and Player lookup answers never
carry a phone number, hidden or not. So the test checks the mark that says the phone is hidden.

**No scenario yet:** license refunds, the payment history CSV, and public pages after expiry. For saved
players: the `delete-impact` read, a registration link used a second time after it registered someone and
its 7-day lifetime, waitlist spots, games and payments on Move, waitlist spots on Delete, deleting a player
who is in the Active Session but not in an On court or Playing match, pictures, saved-player statistics,
and social links. For
money: slot transfers, Reject and refund, waivers and Slot history; a discount kept
when its player steps down, is a No show or is removed; another club trying the money routes; and the browser
side of Payments. Club
names that differ only in case or spaces are not tested either: whether they are duplicates is not decided
([#245](https://github.com/jose-codegourmet/rotra-v2/issues/245)).

Browser (`tests/ui`):

- **UI-01** a club night from Admin to Session done to the Player history. Passes.
- **UI-08** late player, injury and a meal break; Session done lists the shortfalls. Passes.
- **UI-12** injury On court: Start match waits for a replacement. Passes.
- **UI-17** Request a match: added to the queue, then a second one declined. Passes.
  When it fails it attaches `player-api-responses`: the Player page's `/api` calls (path, status, and
  an error's code and message only), kept because one run on 2026-12-03 never showed My night and its
  cause is not known yet.
- **UI-17 "I'm here"** a signed-in Player on the roster, not yet Present, taps I'm here on My night and sees Checked in, also after a
  reload. The club's roster then shows them, and nobody else, Present and marked as checked in themselves. Passes.
  It attaches `player-api-responses` on a failure too.
- **UI-18** a visitor opens Share leaderboard on a finished session's public page: the Standings name everyone, and the
  image masks the Private and the Always private player and the guest, and names the Public and the unclaimed player in full.

The journeys follow the live console as it is now: the tabs are Courts, Main Queue, Generate Queue,
Players, Leaderboard, Match History and Settings; Generate matches is on Generate Queue; the court
picture is the card's Open match button; an On court match's card chip reads Waiting.

## Known app defects (marked [known bug: …])

Fixes are the owner's. A test whose title ends in `[known bug: …]` wraps only the steps that hit
that bug in `knownDefect` (`apps/e2e/src/known-defect.ts`), with a pattern for that exact failure.
It passes (as an expected failure) only when that exact bug happens. Any other error, including
one in the steps before the bug, is an ordinary red failure. When the bug no longer happens, the
test runs on and shows a `defect-fixed` annotation: remove the wrapper and the title suffix then.

- **REG-42 (open, marked):** registration accepts a password of 7 characters. The rule is at least 8
  ([D-2026-11-11-08](mvp/decisions/2026-11-11.md#d-2026-11-11-08),
  [identity module](business_logic/product/player-information/modules/identity/README.md)); Go's shared
  password check still has the old minimum of 6 (`MinLength` in
  `apps/api/internal/auth/password/validate.go`).
- **REG-47b (open, marked):** Go accepts a contact change (201) from an account whose email is not
  confirmed. It must be refused with "Confirm your email first." until then
  ([D-2026-11-09-06](mvp/decisions/2026-11-09.md#d-2026-11-09-06),
  [identity module](business_logic/product/player-information/modules/identity/README.md)); the Go route
  has no such check.
- **REG-57b (open, marked):** Go answers a new club's reads of its saved players, inventory, venues, club
  settings, club invite link and trusted hosts before it has a license. A club without a license cannot
  use the Queue app ([clubs and licenses, Adding a club](business_logic/product/admin/modules/clubs-licenses/README.md#adding-a-club);
  the test also cites [Club entitlement](screens/product/state-matrix.md#club-entitlement) and
  [Q-ACCESS, Q-VENUES and Q-CLUB](screens/product/modules/queue/access-home.md)). These Go reads do not
  check the license. The test passes only while all six are answered.
  `GET /api/license` and `GET /api/sessions` are left out: see Not decided, above.
- **REG-58c, REG-58d, REG-58e (open, marked):** Add club takes a username of 2 or 31 characters (58c), one
  with upper case, saved in lower case (58d), and one with a hyphen, an underscore, a space, a leading dot or
  a double dot (58e). A username is lowercase letters and numbers, optionally separated by dots, 3–30 characters
  ([clubs and licenses, Adding a club](business_logic/product/admin/modules/clubs-licenses/README.md#adding-a-club)).
  Go only trims it, puts it in lower case and refuses an empty one (`NormalizeUsername` in
  `apps/api/internal/rules/club/identity.go`, `apps/api/internal/adminwrites/clubs.go`).
- **REG-62b (open, marked):** an early renewal starts on the current term's last day. It must start the day
  after the current term ends ([D-2026-11-11-06](mvp/decisions/2026-11-11.md#d-2026-11-11-06),
  [clubs and licenses, Commercial model](business_logic/product/admin/modules/clubs-licenses/README.md#commercial-model)).
  Go starts it at the instant the current term ends (`apps/api/internal/adminwrites/licenses.go`).
- **REG-62c (open, marked):** a club that renewed early is refused (403 `entitlement_required`) once its
  first term ends, although the renewal covers that day. The test cites the
  [Commercial model](business_logic/product/admin/modules/clubs-licenses/README.md#commercial-model): the renewal
  gives access for the period it covers. Go works out when access ends only when a license is recorded, from
  the terms that have started by then, so a renewal that starts later is left out (`refreshEntitlement` in the
  same file).
- **REG-62d (open, marked):** a second early renewal covers the same period as the first. Terms stack, and
  a renewal never overlaps the current term ([D-2026-11-11-06](mvp/decisions/2026-11-11.md#d-2026-11-11-06); the test reads it as no two terms
  overlapping). Go starts each renewal where the club's access ends, and that is still the first term's end.
- **REG-63b, REG-63c (open, marked):** Go saves a monthly price of ₱1,500.50 (63b) and a yearly price of
  ₱15,000.50 (63c). Prices are whole amounts in pesos
  ([clubs and licenses, Commercial model](business_logic/product/admin/modules/clubs-licenses/README.md#commercial-model));
  Go only checks for whole centavos (`CheckPaid` in `apps/api/internal/rules/club/price.go`).
- **REG-65b to REG-65g (open, marked):** Go still answers an expired club's reads, one test each; none of
  these reads checks the license. An expired club cannot use the Queue app
  ([clubs and licenses, Expiry](business_logic/product/admin/modules/clubs-licenses/README.md#expiry)). `GET /api/license` and `GET /api/sessions` are
  left out: see Not decided, above. The tests cite, for each:
  - **REG-65b** saved players (`GET /api/club/players`): Expiry, which names saved players.
  - **REG-65c** inventory (`GET /api/inventory`): [financials](business_logic/product/queue/modules/financials/README.md),
    an expired club cannot open it.
  - **REG-65d** venues (`GET /api/venues`): [Q-VENUES](screens/product/modules/queue/access-home.md), license-gated.
  - **REG-65e** club settings (`GET /api/club`), **REG-65f** club invite link (`GET /api/club/invite`) and
    **REG-65g** trusted hosts (`GET /api/club/trusted-hosts`):
    [Club entitlement](screens/product/state-matrix.md#club-entitlement) and
    [Q-ACCESS](screens/product/modules/queue/access-home.md), no club settings with an expired license.
- **REG-69d, REG-73b (open, marked):** the Saved players list (`GET /api/club/players`) shows no level for a
  player the club gave one, when adding them (69d, an unclaimed player) or in Edit details (73b, a guest and an
  unclaimed player). The level must show on their card
  ([D-2026-11-23-04](mvp/decisions/2026-11-23.md#d-2026-11-23-04) and
  [Identity states](business_logic/product/queue/modules/players/README.md#identity-states) for 69d;
  [Level outside a session](screens/product/modules/queue/players-roster.md) for 73b).
  Go saves the level, and Edit details reads it back, but the list
  takes its level only from the latest session assessment (`ListQueueClubPlayers` in
  `apps/api/internal/db/queries/signedin_queue_club.sql`). REG-73b passes only while both players are listed
  with no level.
- **REG-70b (open, marked):** Player lookup does not find a registered "José" typed as "jose", nor an
  unclaimed "Niña" typed as "nina". Accents are ignored ([D-2026-12-09-01](mvp/decisions/2026-12-09.md#d-2026-12-09-01),
  [Entry and identity](business_logic/product/queue/modules/players/README.md#entry-and-identity)).
  Go takes the accents off the typed words, but its SQL
  search compares them with the saved names as they are, accents included (`SearchRegisteredPlayersByName`
  and `SearchUnclaimedRecordsByName` in the same file). The test passes only while both players are missed.
- **REG-71b (open, marked):** a club that saved another club's unclaimed player by RTR ID is shown the email
  the first club typed, in the detail read (`GET /api/club/players/{id}`, `profile.email`). An unclaimed
  player's email stays private ([D-2026-11-16-04](mvp/decisions/2026-11-16.md#d-2026-11-16-04),
  [identity module, Accepted risk](business_logic/product/player-information/modules/identity/README.md#identity-states)).
  The owner confirmed on December 25, 2026 that this email must be hidden from a club that did not type it;
  the decision register has no entry for that yet. Go answers the email of the unclaimed player's shared
  entry, whichever club typed it (`queueClubPlayerDetails` in `apps/api/internal/signedin/queue_players.go`).
- **REG-82 (open, marked):** a saved estimate's shuttle cost follows the item's current cost per unit: after a
  change in the inventory, the cost read (`GET /api/sessions/{id}/cost`) prices the planned tubes again. The
  cost per unit is fixed when the shuttle plan line is saved
  ([D-2026-11-11-06](mvp/decisions/2026-11-11.md#d-2026-11-11-06),
  [Session cost estimate](business_logic/product/queue/modules/financials/README.md#session-cost-estimate)).
  Go saves only the item and the tubes on the line, and takes the price from the inventory at each read
  (`estimateForCtx` in `apps/api/internal/signedin/queue_money.go`). The test passes only while the shuttle
  cost is exactly the planned tubes at the new cost per unit.
- **REG-121d, REG-121e (open, marked):** some changes in win rate of exactly 0.15 or 0.30 name nobody: a rise
  from 9/20 to 3/5 is not Most Improved (121d), and a drop from 7/10 to 2/5 is not on Off Day (121e). Most
  Improved is the largest rise of at least 0.15, and Off Day lists every drop of 0.30 or more
  ([Reference award formula](business_logic/product/queue/modules/results/README.md#reference-award-formula)).
  Go subtracts the win rates as floating-point decimals, so these changes come out just short of the threshold
  (`apps/api/internal/rules/sessionresult/sessionresult.go`); those of REG-121b come out exactly on it. Each test
  passes only while nobody is named for either award.
  **For the owner:** the prototype compares the same way, and its formula is approved "as is"
  ([D-2026-11-11-05](mvp/decisions/2026-11-11.md#d-2026-11-11-05)). Whether that covers this rounding is not
  decided.
- **REG-122 (open, marked):** a session more than three months old counts toward the five earlier sessions, so
  Most Improved and Off Day name players who have only four recent ones. The five must be within the preceding
  three months
  ([Most Improved and Off Day](business_logic/product/queue/modules/results/README.md#most-improved-and-off-day)).
  Go's award baseline takes every earlier finished session at the club, with no date limit
  (`ListPriorSessionSummaries` in `apps/api/internal/db/queries/queue_writes_finalization.sql`). The test passes
  only while the awards are exactly those that five earlier sessions give.
- **REG-140b (open, marked):** a signed-in Player sees a Private member of a club masked in the club page's members
  list (`GET /api/clubs/{id}`), as a visitor does, although the profile read gives them the name. Signed in, Private
  players show ([D-2026-12-15-01](mvp/decisions/2026-12-15.md#d-2026-12-15-01),
  [club page, Who is listed](screens/product/modules/player-information/club-page.md)). Go reads no sign-in on this
  route and answers every caller as a visitor (`visitorMembers` in `apps/api/internal/publicreads/clubpage.go`).
  The test passes only while the name is exactly the masked one.
- **REG-161 to REG-161d (fixed 2026-12-28):** a person who played as a saved player with no account, then registered and
  chose Always private, still counted as a guest in the games from before they registered, so others saw the Win chance percentage,
  Upset and their level row there. Go and TypeScript now also look at the player the saved record is linked to now
  ([D-2026-12-28-02](mvp/decisions/2026-12-28.md#d-2026-12-28-02)). They run as ordinary tests, with REG-161e to REG-161h for the
  name, the earlier games and what the player sees. What is still open is listed under
  [Still open, December 28](mvp/decisions/2026-12-28.md#still-open-december-28).
- **REG-141b, REG-141c (fixed 2026-12-26):** the game page's Win chance gave every viewer an Always private player's
  rows, form rating and team average ([D-2026-12-26-01](mvp/decisions/2026-12-26.md#d-2026-12-26-01)). Since
  2026-12-27 everyone but that player gets no percentage and no Upset either
  ([D-2026-12-27-01](mvp/decisions/2026-12-27.md#d-2026-12-27-01)). Both run as ordinary tests.
- **REG-153 (fixed 2026-12-26):** Player lookup found an Always private player by name, nickname or part of the RTR ID.
  Now only the exact RTR ID or exact email finds them
  ([D-2026-12-26-02](mvp/decisions/2026-12-26.md#d-2026-12-26-02)). It runs as an ordinary test.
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
- **Finding, no test:** when a running session's match is Done or invalid and a contradicting outcome is sent, Go
  refuses it (409) and keeps it as an open sync conflict (`decidedAlready` in
  `apps/api/internal/queuewrites/match_control.go`). Session done then answers 409 (`open_conflicts`), and no
  route resolves the conflict, so REG-105 to REG-107 clean up by marking the session invalid. How to resolve two
  different outcomes is not decided.
- **Not a defect: UI-17 Send request** stayed open with "Something went wrong" because the POST
  answered 403 `forbidden`: the e2e stack did not set `ROTRA_PLAYER_ORIGINS` on the Go API
  ([environment-setup.md](backend/environment-setup.md)). The stack sets it now; UI-17 runs as an
  ordinary test.
- **UI-17 "I'm here" (written 2026-12-28):** it was a `test.fixme` placeholder. It runs as an ordinary test now; REG-31 covers the
  refusals over HTTP.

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
