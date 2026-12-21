# Transaction boundaries and replay behavior

> **November 8, 2026:** The owner decisions in [Offline operation and recovery](../../business_logic/product/queue/modules/offline/README.md) supersede conflicting earlier offline, device, finalization, payment and conflict rules below. Late-record recovery and implementation details remain open.


**Last verified:** 2026-12-19 for the match step's shared entry hold; 2026-11-06 for the proposed On court step; 2026-10-28 for profile sync timing and confirmed guest-history linkage.

**Status:** Proposed command-level contracts, not implemented endpoints.

Use short transactions for canonical changes. Lock a session/club and related player/court keys in a consistent order; do not hold database locks while waiting for network calls or operator conflict review. Preserve retry identifiers across attempts.

## 1. Create/download and reserve a session

Create the session and initial scoped roster/courts online, together with its optional cost estimate and shuttle plan lines in the same transaction. Validate that plan lines reference the club's own shuttlecock items. A downloadable snapshot is tied to a server revision and enrolled device stream; it excludes estimates and inventory.

While the session is prepared and `minimum_is_calculated` is true, roster and setup changes recompute `minimum_games` in the same transaction; start freezes it.

Before granting permission to start offline, proposal: lock the club and acquire its unique session reservation, verify the license, and record the authorization evidence. A retry for the same session is safe; a different reserved session conflicts. Device 2 can enroll for the same session without creating another club-active-session entitlement.

No unique index alone coordinates two devices that never connected. Reservation timing/release and offline clock handling must be reviewed before implementation.

## 2. Save roster assessment / start session

Before start, insert a new immutable assessment revision, update the roster's selected level, increment revision, and enqueue a rank refresh once. Use a unique source operation key. Assessment and performance flows remain separate.

Starting the session checks reservation/authorization, refuses if any roster entry lacks a level, and sets `level_locked_at` on every roster entry. Late entrants require a level and are locked on entry. A level change on a locked (active) entry goes through `setRosterLevel` only: it appends a new assessment and repoints the entry ([D-2026-12-14-01](../../mvp/decisions/2026-12-14.md#d-2026-12-14-01)); matches already queued or on court keep their teams. Generic profile writes cannot bypass this boundary.

Start does not touch `matches`: prepared matches are already the session's waiting rows, so a repeated or concurrent Start finds the session active and adds nothing ([D-2026-12-15-04](../../mvp/decisions/2026-12-15.md#d-2026-12-15-04), #1218).

**Adding a player ([D-2026-11-29-02](../../mvp/decisions/2026-11-29.md#d-2026-11-29-02), #1222).** Inside the add or confirm transaction, after the session lock, one query finds the player's live roster places, waiting waitlist places and pending join requests in other sessions, across clubs; the shared rule (`@rotra/data/session-roster/oneSession.rules`) keeps those that overlap. A hold refuses the add unless `allowOtherSession`, and the whole transaction rolls back. The add step adds no table, constraint or index and locks no other club's row. Before the session lock, the add or confirm takes the join lock of each player it may place: a registered player's is their join lock (`player-join:<player id>`, below); an unclaimed player's is their shared entry's (`shared-entry-join:<entry id>`, one RTR ID across clubs, a key no Player's can be). A roster batch names several, registered and unclaimed together: all its keys are taken once each, in ascending order of the key's text, so two clubs adding the same person at the same moment are serialized (one adds, the other gets the warning) and two batches naming the same people in opposite orders never deadlock. A player found only under the session lock (their record changed after the first read) sends the command round again with that lock; a shared entry the add itself creates needs none, since no one else can find it before the commit. A guest takes no lock and is never checked. The match step has its own unique holds (below), for registered and unclaimed players.

**A player's own join ([D-2026-11-29-02](../../mvp/decisions/2026-11-29.md#d-2026-11-29-02), #1223).** `joinSessionAsPlayer` runs the same holds query inside its transaction and refuses before any write, with no override. Two joins sent together to two sessions must not both pass, so it first takes a transaction advisory lock on the player (`player-join:<player id>`), then the session row. A Queue Master's add or confirm of the player takes the same lock, and every command that takes it takes it first (several in ascending id order), so whoever waits for it holds no session lock and cannot be part of a deadlock. An add and the player's own join to another club at the same instant never both succeed.

## 3. Start, substitute, or finish a match

Start: lock session queue revision, verify the selected match is waiting and its participants are eligible, validate team sizes, acquire all player/court holds, record court usage, and mark active atomically. A conflicting hold rolls back the whole start.

**Proposed (November 6, 2026; [log](../../mockup-changes/2026-11-06-queue-on-court-and-sub-credit.md)):** split this into two transactions. *Place on court* does everything above except set `started_at`, and marks the match `on_court` with `placed_at` (by hand, or under `court_fill_mode = auto`). Placed by hand, a conflicting hold rolls back the whole command; a player held by another club's match is refused as `playingElsewhere`. Under Auto Queue each placement runs under its own savepoint: when another club takes one of the match's players at the same instant (the hold insert loses the race, [D-2026-11-29-02](../../mvp/decisions/2026-11-29.md#d-2026-11-29-02)), only that placement is undone, the match stays in the queue, the next ready match goes on, and the command that triggered the fill succeeds. Any other conflict still rolls back the whole command. A hold insert waits on another transaction's uncommitted insert or delete of the same player's hold, so two clubs placing matches that share two players in crossed order could each hold one and wait on the other (a deadlock, which Postgres breaks by aborting one with a server error). An Auto Queue fill that places several matches in one transaction would meet this even with each placement's holds sorted. A hold keeps the person's account (`player_id`: in the Go API the roster entry's account at entry, else the account its club record is linked to now, so an entry added unlinked and linked later is that account; an entry with an account at entry keeps it even when its record is now linked to someone else; the TypeScript writers store only the account at entry) and, in the Go API, their shared entry (`shared_entry_id`: when the roster entry has an account, at entry or on the club record now, only the entry that account claimed; when it has none, the still unlinked club record's), so a hold is always one person's own keys, each unique across all holds, so an unclaimed player (one shared entry across clubs, no account) is held once like a registered one, and someone who claims their entry while On court is still held against a club that knows them by their new account (migration `20261219000100_active_player_hold_shared_entry`). Guests and club-only records have neither and are never held across clubs. One club can list one person twice (its record of their shared entry, left unjoined at the claim because the club already listed the account); both records share the one shared entry hold, so putting the second On court in the same session is the general conflict by hand, and Auto Queue skips that match. So in the Go API every write of a hold (insert or delete) first takes the hold lock of each key the hold has, transaction advisory locks of their own: the player's (`player-hold:<id>`) and the shared entry's (`shared-entry-hold:<id>`; a registered player with a claimed entry takes both), all in one ascending order of the key's text; an insert locks the keys of who the entry is now, a delete the keys stored on the row. A transaction holding them is the only one with an uncommitted change to a hold that can conflict with its own, so a hold insert never waits on another Go command (the TypeScript writers in `packages/db` do not take these locks or fill `shared_entry_id`). Known gap, and not a race (recorded by the tests in `apps/api/internal/queuewrites/race_claim_placement_test.go`, December 21, 2026): a person can be On court at one club as an unclaimed shared entry and at another club under their account, or under a club-only record, because until the entry is joined to the account the data does not say they are one person. When a registration then joins the entry to the account, both holds stay until those matches end. The same result comes with nothing concurrent (the other club places, then the entry is joined), so a hold lock in the claim would not close it. Only a registration (`joinRecords`) can join an entry to an account another club already lists; a claim link creates its account in the same transaction, so no other club can list that account before it commits. What a registration should do in that state has no decision yet. A command waits for a hold lock only when it sorts above every hold lock it already holds, and otherwise tries it without waiting, so no two commands can wait on each other. Outside Auto Queue, a lock it cannot get is `playingElsewhere` for a placement and a general conflict for a release. An Auto Queue fill instead gets the busy lock by waiting, rather than skip the match: the whole fill runs under a savepoint of its own, and when it meets a busy lock below one an earlier placement of the fill took, it undoes all its placements (which releases their hold locks), takes the locks of every player it needs first, in order and waiting, and places again. When the busy lock sorts below one the command took before the fill (*Send back to queue*, *Team wins* or *Invalid* release the finished match's holds first), the whole command rolls back and runs again with those locks taken right after the session row. So a match is skipped and stays in the queue when its player's hold turns out to be committed elsewhere, with one exception: if the command's last run (the fifth) still meets a busy lock below one it took before the fill, that match is skipped although its player's lock was only busy. *Start match* locks the `on_court` match, rechecks presence and holds, and marks it active with `started_at`. *Send back to queue*, *Move to another court* and *Swap with the queue* release or swap the holds atomically. Lineup changes while `on_court` swap holds without a substitution record.

Substitute: record outgoing/incoming participation boundaries, release/acquire the corresponding hold, and update the active lineup in one transaction. Preserve both partial histories; do not replace one participant ID with another. Proposed: record the credit choice (`credit_to`) in the same transaction; it freezes with the terminal decision.

Finish/invalid: validate the confirmed command, insert the unique immutable decision, close participation/court evidence, release holds, and update canonical state atomically. A repeated identical operation returns the accepted decision; a different terminal command becomes a conflict, never an overwrite.

A local offline command requires the equivalent atomic working-copy + outbox update. Its server acceptance occurs on sync; conflicting disconnected actions cannot be declared globally valid before reconciliation.

## 4. Regenerate the waiting queue

Lock/check `queue_revision`. Snapshot presence, current session levels, counters, and manual protection. Replace eligible generated drafts and manual drafts marked Needs attention, preserving healthy manual entries and all active matches. Commit a coherent queue and revision at once.

If a lineup or presence revision changes during generation, recompute or report stale input. Do not commit an expensive generation result against a different roster without validation. Heavy computation may happen outside the lock, followed by revision validation.

## 5. Resolve identity and allocate RTR ID

Run identity resolution/allocation as soon as the entry successfully syncs, without waiting for Session done (owner decision, October 28, 2026). Existing profiles keep their IDs. Match-performance contribution still requires valid session finalization.

Use normalized phone uniqueness plus atomic city/day counter allocation in a transaction. Concurrent creators either insert one identity or retry and link to the winner. The counter/allocation belongs to the successful creation, not a device-local guess.

If a link would duplicate an existing club player, do not silently rewrite historical rows. Retain a pending link conflict for an explicit identity-resolution policy. ID/QR is an identifier, not an account credential.

After confirmed historical guest linkage, include earlier valid games in personal history and ranking through auditable, repeat-safe attribution and projection work. Preserve source facts, original played dates, and club history. Commit the accepted linkage and its required projection work coherently so a retry cannot double-count games or leave an accepted link with silently omitted history. Exact linkage storage and confirmation evidence require design approval.

## 6. Finalize a complete session

1. Verify online authorization, including any expiry exception.
2. Lock the session and validate current revision, known stream receipts and contiguous accepted/resolved operations, the Queue Master’s confirmation and any explicit missing-data acknowledgement, and absence of unresolved terminal conflicts.
3. Refuse finalization while any match is active (Playing) (v1 behavior until a closure policy is decided). Unused waiting drafts and `on_court` matches never started produce no facts and release their holds. Do not silently manufacture winners or invalidate active games.
4. Insert one `session_finalizations` record and all authoritative finalized participation facts in the same canonical commit; use unique session/command and match/participant keys.
5. Transition the session to completed and enqueue projection work atomically. Invalid sessions instead produce no official facts or result jobs.
6. Worker projects rank eligibility, local summaries, and slides idempotently from that finalization. Each job has exactly one concrete source FK (assessment or finalization), a projection version, and a uniqueness key.

Rank calculations and image generation need not hold the finalization transaction open. The UI must distinguish accepted finalization from projections still processing; no stale/new leaderboard mixture should be presented as a fully refreshed result. Exact projection-visibility handling is a design choice still to settle.

If a retry follows a lost response, return the original finalization rather than applying wins again. Once finalized, refuse new unsanctioned operations beyond the sealed stream boundary.

## 7. Publish results

Confirm the caller owns the club and has the required access. Select a generated private result snapshot and explicit included slides; Off Day must be supplied explicitly on every command and defaults to excluded. Re-publishing replaces the selection and appends a publication event. Update publication/export authorization without altering match facts or rankings.

## 7a. Courts and time during a session

Add court: insert with `open_until` null (follows session end) or a validated time. Remove court: lock the court, verify no active hold and that another non-removed court remains, then soft-remove. Extend time: update `scheduled_end_at` under the session revision. All three work offline as ordinary sync operations.

Publication and player-rank updates are independent. Asset generation can retry using a stable export key; failed rendering does not un-finalize a session.

## 8. Renew versus delete public pages

Renewal: lock the club, append the approved term, refresh entitlement, and cancel the current expiry cycle atomically.

Deletion: lock/recheck the club and exact uncancelled cycle, verify continuing expiry past its six-month deadline, then remove only publication projections/assets. Jobs from an earlier cycle must exit after renewal. External asset deletion uses retryable work associated with that cycle; recheck authorization before making content unavailable.

## 9. Approve contacts across auth and app storage

Keep approval, provider application, and final application states distinct. An auth provider request cannot share the same PostgreSQL transaction. Use idempotent staged commands, uniqueness reservations as needed, and reconciliation for partial failure. Never acknowledge applied while login identifiers and the app's private contacts disagree.

No transaction described here adds a password column, new realtime channel, or a normal route for editing confirmed results.
