-- Fictional players and one finished session for the Compare characterization (GET /api/players/{playerId}/compare): Alice and Ben are
-- the two compared players, and the people in the other places are one of each kind. Applied on top of the Prisma migrations. Hand-written;
-- rerun apps/api/testdata/tools/capture-compare.test.mjs after any change. Foreign key checks and triggers are off for this load.
-- Accounts are linked with auth_provider 'supabase' (the TypeScript side); the Go test relinks them.
--
--   Cara  Always private, registered before the game          Lena  Always private, registered after it (only her saved record is linked)
--   Dan   Private                                              Luke  Public, registered after it
--   Eve   Public                                               Nia   Public, with no RTR ID
--   Gus   a guest                                              Hana  Always private, registered after it, her history confirmed too
--   Hank  a guest whose history is confirmed as Hana's; the record is still not linked to her
--   Owen  Public, the entry was made for him, and the record's history is confirmed as Hana's
--
-- Every name on the roster (name_snapshot) differs from the player's full name and nickname, so an answer shows where a name came from.
BEGIN;
SET LOCAL session_replication_role = replica;

INSERT INTO clubs (id, name, name_key, logo_ref, founding_location_code_id, founding_address, license_pricing, source_command_id, updated_at) VALUES
  ('c1000000-0000-4000-8000-000000000001', 'Smash Club', 'smash-club-compare', NULL, (SELECT id FROM location_codes WHERE country_code = 'PH' AND city_code = 'CEB'), 'Somewhere', 'free', 'c2000000-0000-4000-8000-000000000001', now());

-- One row per person: n is the end of every ID of theirs.
CREATE TEMP TABLE person ON COMMIT DROP AS
SELECT v.*, format('d1000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid AS player_id,
       format('e1000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid AS record_id,
       format('b1000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid AS entry_id
FROM (VALUES
  -- n, full name, nickname, visibility, RTR ID, name on the roster, level, entry made for them, record linked to them
  (1,  'Alice Reyes', 'Ace',   'public',         true,  'Alice Old',      4, true,  true),
  (2,  'Ben Cruz',    'Benny', 'public',         true,  'Ben Old',        3, true,  true),
  (3,  'Cara Dizon',  'CD',    'always_private', true,  'Cara Old Name',  5, true,  true),
  (4,  'Dan Evans',   'Danny', 'private',        true,  'Dan Old',        2, true,  true),
  (5,  'Eve Fox',     'Evie',  'public',         true,  'Eve Old',        6, true,  true),
  (6,  'Lena Go',     'Lens',  'always_private', true,  'Lena Old',       7, false, true),
  (7,  'Luke Ha',     'Lucky', 'public',         true,  'Luke Old',       1, false, true),
  (8,  'Nia Ko',      'Nini',  'public',         false, 'Nia Old',        0, true,  true),
  (9,  'Hana Lim',    'Hanny', 'always_private', true,  'Hana Old',       8, false, true),
  (10, NULL,          NULL,    NULL,             false, 'Gus Guest',      4, false, false),
  (11, NULL,          NULL,    NULL,             false, 'Hank Guest',     3, false, false),
  (12, 'Owen Ong',    'Ow',    'public',         true,  'Owen Old',       5, true,  true)
) AS v(n, full_name, nickname, visibility, has_rtr, roster_name, level, at_entry, linked);

INSERT INTO players (id, full_name, nickname, avatar_ref, profile_visibility, profile_state, updated_at)
SELECT player_id, full_name, nickname, format('https://example.test/p%s.png', n), visibility::profile_visibility, 'claimed', now()
FROM person WHERE full_name IS NOT NULL;

INSERT INTO player_private_contacts (player_id, phone_e164, email, updated_at)
SELECT player_id, format('+6391755500%s', lpad(n::text, 2, '0')), format('p%s@example.test', n), now()
FROM person WHERE full_name IS NOT NULL;

INSERT INTO player_accounts (player_id, auth_provider, auth_subject, claimed_at, contact_sync_version, updated_at)
SELECT player_id, 'supabase', format('f1000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid, TIMESTAMPTZ '2026-10-01 00:00:00+00', 1, now()
FROM person WHERE full_name IS NOT NULL;

INSERT INTO player_id_allocations (player_id, rtr_id, creating_club_id, location_code_id, country_code, city_code, sync_date, sequence)
SELECT player_id, format('RTR-PH-CEB-102926-%s', lpad(n::text, 4, '0')), 'c1000000-0000-4000-8000-000000000001',
       (SELECT id FROM location_codes WHERE country_code = 'PH' AND city_code = 'CEB'), 'PH', 'CEB', DATE '2026-10-29', n
FROM person WHERE has_rtr;

INSERT INTO club_players (id, club_id, player_id, display_name, added_at, updated_at)
SELECT record_id, 'c1000000-0000-4000-8000-000000000001', CASE WHEN linked THEN player_id END, roster_name, TIMESTAMPTZ '2026-01-01 00:00:00+00', now()
FROM person;

INSERT INTO player_history_attributions (id, club_id, club_player_id, player_id, confirmed_at, confirmation_evidence, source_command_id)
SELECT format('b3000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid, 'c1000000-0000-4000-8000-000000000001', record_id,
       'd1000000-0000-4000-8000-000000000009', TIMESTAMPTZ '2026-11-18 20:00:00+00', '{}'::jsonb,
       format('c7000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid
FROM person WHERE n IN (9, 11, 12);

INSERT INTO queue_sessions (id, club_id, title, state, started_at, finalized_at, scheduled_start_at, scheduled_end_at, players_per_court, public_slug, source_command_id, record_games, updated_at) VALUES
  ('a1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'Shared Night', 'completed', TIMESTAMPTZ '2026-11-18 10:00:00+00', TIMESTAMPTZ '2026-11-18 16:00:00+00', TIMESTAMPTZ '2026-11-18 10:00:00+00', TIMESTAMPTZ '2026-11-18 16:00:00+00', 8, 'shared-night', 'a2000000-0000-4000-8000-000000000001', true, now());

INSERT INTO session_finalizations (session_id, club_id, command_id, state, stream_manifest, manifest_digest, accepted_session_revision, policy_version_id, started_at, committed_at, facts_digest, updated_at) VALUES
  ('a1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000001', 'committed', '[]'::jsonb, decode(repeat('00', 32), 'hex'), 1, 'c5000000-0000-4000-8000-000000000001', TIMESTAMPTZ '2026-11-18 15:59:00+00', TIMESTAMPTZ '2026-11-18 16:00:00+00', decode(repeat('01', 32), 'hex'), now());

INSERT INTO session_players (id, club_id, session_id, club_player_id, player_id_at_entry, name_snapshot, skill_level_id, present_changed_at, confirmed_at, joined_at, updated_at)
SELECT entry_id, 'c1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', record_id, CASE WHEN at_entry THEN player_id END,
       roster_name, level, now(), now(), now(), now()
FROM person;

-- One row per game: the people of each side by n, and who won. Alice (1) and Ben (2) are in all of them.
CREATE TEMP TABLE game ON COMMIT DROP AS
SELECT v.*, format('a3000000-0000-4000-8000-%s', lpad(no::text, 12, '0'))::uuid AS match_id,
       TIMESTAMPTZ '2026-11-18 10:00:00+00' + no * INTERVAL '30 minutes' AS ended_at
FROM (VALUES
  (1, 'singles', ARRAY[1],     ARRAY[2],     'A', 21,   18),
  (2, 'doubles', ARRAY[1, 9],  ARRAY[2, 12], 'B', NULL, NULL),
  (3, 'doubles', ARRAY[4, 11], ARRAY[1, 2],  'B', 15,   21),
  (4, 'doubles', ARRAY[1, 10], ARRAY[2, 8],  'A', 21,   10),
  (5, 'doubles', ARRAY[1, 2],  ARRAY[6, 7],  'B', 19,   21),
  (6, 'doubles', ARRAY[1, 3],  ARRAY[2, 5],  'A', 22,   20)
) AS v(no, format, a, b, winner, a_score, b_score);

INSERT INTO matches (id, club_id, session_id, match_no, state, format, origin, source_operation_id, placed_at, started_at, ended_at, updated_at)
SELECT match_id, 'c1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', no, 'completed', format::match_format, 'manual',
       format('c6000000-0000-4000-8000-%s', lpad(no::text, 12, '0'))::uuid, ended_at - INTERVAL '21 minutes', ended_at - INTERVAL '20 minutes', ended_at, now()
FROM game;

INSERT INTO match_decisions (match_id, club_id, session_id, kind, winning_team, team_a_score, team_b_score, source_operation_id, confirmed_at, actor_club_id)
SELECT match_id, 'c1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'completed', winner::team_side, a_score, b_score,
       format('c6000000-0000-4000-8000-%s', lpad((100 + no)::text, 12, '0'))::uuid, ended_at, 'c1000000-0000-4000-8000-000000000001'
FROM game;

-- What Session done saved: a person with no player of their own at the game has none on the fact either. Owen's is left empty, so that
-- only the confirmed history names a player there.
INSERT INTO player_match_facts (id, club_id, session_id, match_id, session_player_id, club_player_id, player_id_at_finalization, played_at, format, team, winning_team, full_participation, standard_match, skill_level_snapshot_id, partner_entry_ids, opponent_entry_ids, team_a_score, team_b_score, fact_version)
SELECT format('b7000000-0000-4000-8000-%s', lpad((g.no * 100 + p.n)::text, 12, '0'))::uuid, 'c1000000-0000-4000-8000-000000000001',
       'a1000000-0000-4000-8000-000000000001', g.match_id, p.entry_id, p.record_id, CASE WHEN p.at_entry AND p.n <> 12 THEN p.player_id END,
       g.ended_at, g.format::match_format, s.team::team_side, g.winner::team_side, true, true, p.level,
       ARRAY(SELECT o.entry_id FROM person o WHERE o.n = ANY (s.own) AND o.n <> p.n ORDER BY o.n),
       ARRAY(SELECT o.entry_id FROM person o WHERE o.n = ANY (s.opposite) ORDER BY o.n), g.a_score, g.b_score, 1
FROM game g
CROSS JOIN LATERAL (VALUES ('A', g.a, g.b), ('B', g.b, g.a)) AS s(team, own, opposite)
JOIN person p ON p.n = ANY (s.own);

INSERT INTO club_session_player_summaries (id, club_id, session_id, club_player_id, session_player_id, full_games, standard_games, fun_games, wins, losses, summary_version, projected_at)
SELECT format('b8000000-0000-4000-8000-%s', lpad(p.n::text, 12, '0'))::uuid, 'c1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001',
       p.record_id, p.entry_id, count(*), count(*), 0, count(*) FILTER (WHERE f.team = f.winning_team), count(*) FILTER (WHERE f.team <> f.winning_team),
       1, TIMESTAMPTZ '2026-11-18 16:00:00+00'
FROM person p JOIN player_match_facts f ON f.session_player_id = p.entry_id
GROUP BY p.n, p.record_id, p.entry_id;

COMMIT;
