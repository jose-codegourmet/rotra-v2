# Admin merge records (proposed)

**Status:** proposed November 30, 2026 for [D-2026-11-30-01](../../../../mvp/decisions/2026-11-30.md#d-2026-11-30-01). Not built; nothing here is in a migration yet. The one-off merge of [D-2026-11-29-01](../../../../mvp/decisions/2026-11-29.md#d-2026-11-29-01) is the worked example: it ran these steps as one SQL transaction on the shared database.

## Shape

One Admin command merges one or two source records (a guest's `club_players` row, or an unclaimed person's shared entry with all its `club_players` rows) into a registered `players.id` or, since the same-day amendment, into an unclaimed person's shared entry, in **one transaction**. For each source `club_players` row:

| Case | Target record | What happens to the source row |
|---|---|---|
| The registered player has a current record in that club | that record | `removed_at` + `linked_to_club_player_id` (as the Same person move) |
| No current record in that club | the source row itself | registered target: `player_id` set (as a claim), `shared_entry_id` kept; unclaimed target: `shared_entry_id` set to the target's entry (unique per club holds, since the target has no row there) |

Then, for every source row that is removed:

| Table | Change |
|---|---|
| `session_players` | `club_player_id` → target; `player_id_at_entry` set where empty. Slot ids don't change, so participations, payment marks, refunds, match requests, drop-out notices, partner and opponent arrays follow untouched |
| `session_waitlist`, `session_join_requests`, live `session_hosts` | `club_player_id` → target |
| `player_match_facts` | `club_player_id` → target; `player_id_at_finalization` set where empty |
| `club_assessments` | `club_player_id` → target in one statement (the `supersedes_id` FK cascades on `club_player_id`); `player_id_at_assessment` set where empty |
| `club_session_player_summaries` | `club_player_id` → target; `player_id_snapshot` set where empty (one row per slot, so no recount) |
| `session_result_snapshots` | the source `clubPlayerId` string replaced by the target's in `standings`, `awards`, `off_day` |
| `club_player_claim_links` | active links revoked |
| `shared_player_entries` | retired (`retired_at`, email and social key cleared); RTR ID kept, counters untouched |
| `player_rank_current` | registered target: recomputed (the `recomputeRank` rules); unclaimed target: none (no `players` row yet) |
| target `shared_entry_id` email (unclaimed target) | set to the email Admin picked; the source entry's email is cleared when it is retired. Both emails are unique while open, so the source entry is retired before the target takes its email |
| `admin_audit_events` | one event: target, every source id and kind, per-table counts, reason |

For a source row that becomes the registered player's (other club), the facts, assessments, summaries and slots stay on it; only the player-id snapshot columns are set where empty (registered target; nothing to set for an unclaimed target).

## Refusals (nothing changes)

Target neither registered nor an open unclaimed entry; target is itself a source; a source already removed or registered; more than two sources; a session holding slots for both a source and the target (unique `session_id, club_player_id` and `session_id, player_id_at_entry`); frozen host rows, slot transfers, trusted-host rows or history attributions on a source (until decided otherwise).

## Append-only exception — to decide before building

`player_match_facts_guard`, `club_assessments_append_only` and `session_result_snapshots_append_only` reject updates. The one-off fix turned them off inside its transaction (`ALTER TABLE … DISABLE TRIGGER`), which needs table-owner rights and an exclusive lock: fine once by hand, not for an app command. Proposal: the guard functions allow an UPDATE that changes only `club_player_id` and the player-id snapshot columns (and the snapshot JSON ids) when the transaction has set a local flag (`SET LOCAL rotra.admin_merge = '<operation id>'`) that only the Admin merge service sets. This is a migration and changes the append-only guarantee, so it is confirmed with the owner when the ticket is picked up.
