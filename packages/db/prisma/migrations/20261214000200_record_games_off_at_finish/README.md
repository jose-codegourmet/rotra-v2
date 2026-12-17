# Record games turns off at Session done: the ranked minimum

Decision [D-2026-12-14-02](../../../../../docs/mvp/decisions/2026-12-14.md#d-2026-12-14-02); mockup change
[2026-12-14-queue-ranked-minimum](../../../../../docs/mockup-changes/2026-12-14-queue-ranked-minimum.md).
`migration.sql` is hand-written: one replaced trigger function, under a header comment.

**Status: applied to a local disposable database 2026-12-14. Not applied to the shared database.**

## Why

A ranked session (Record games on) stays ranked only if, at Finish, it has at least 2 live courts and
at least 16 counted players (present at Finish, or took part in a started match). Otherwise Session
done turns Record games off before the player records and the rank job are written, and the session
finishes Not ranked. `queue_sessions_record_games_lock` (20261119000100) refused every change once
the session was not prepared, so that write could not be stored.

## What it changes

| Object | Rule |
|---|---|
| `queue_sessions_record_games_lock()` (function, replaced) | prepared: any change, as before. Active or finalizing: exactly `true → false`. Anything else after Start (turning it back on, or any change once completed, invalid or cancelled): refused, `restrict_violation` |

The trigger itself (`BEFORE UPDATE`, only when `record_games` changes) is unchanged. No table, column,
constraint or row changes. The function stays revoked from PUBLIC. Rollback: re-run the function body
from `20261119000100_session_record_games`.

## How the services use it

- `finalizeSession` (`src/queue/finalization.ts`) counts live courts and players with
  `rankedAtFinish` / `presentPlayerCount` from `@rotra/data` under the session lock, and when the
  session falls short writes `record_games = false` while the row is still `active`, before the facts,
  the summaries and the projection jobs. No `player_rank` job is enqueued, so leaderboard, win-rate and
  rank reads skip the session like any Not ranked session. The POST reply carries `rankedDowngraded`
  for the toast.
- The mock store passes through `finalizing`, which is why that state is allowed too.

## Verification (2026-12-14)

Local disposable database `rotra_disposable_ranked` on the local Supabase Postgres (127.0.0.1:54322),
`scripts/disposable-db.sh all`: every migration applied, no drift between the database and the Prisma
schema, 242 check constraints, 1 exclusion constraint, 37 triggers, 31 partial/expression indexes,
0 tables granted to anon/authenticated; 119 integrity checks passed, 0 failed, including three in
`prisma/fixtures/checks.sql` for this change (turned off while active accepted; turned back on after
Start rejected; changed once completed rejected), which replace "record games changed after start".
The database was dropped afterwards. The services and routes were not run against a database.
