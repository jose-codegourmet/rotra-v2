-- Integrity checks for a DISPOSABLE database seeded with fictional.sql (F07.19).
-- Each `expect_rejected` statement must be refused by the database; each `expect_accepted` must pass.
-- Everything runs in one transaction that is rolled back, so the seed stays as it was.
-- Run through `scripts/disposable-db.sh check`.

BEGIN;

CREATE TEMP TABLE check_results (label text, ok boolean, detail text) ON COMMIT DROP;

CREATE FUNCTION pg_temp.expect_rejected(label text, statement text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    SET CONSTRAINTS ALL IMMEDIATE;
    EXECUTE statement;
    RAISE EXCEPTION 'ROTRA_CHECK_NOT_REJECTED';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'ROTRA_CHECK_NOT_REJECTED' THEN
      INSERT INTO check_results VALUES (label, false, 'accepted, expected a rejection');
    ELSIF SQLSTATE IN ('42703', '42P01', '42601', '22P02') OR (SQLSTATE = '23502' AND SQLERRM LIKE '%column "id"%') THEN
      -- A mistake in the check itself, not a rule doing its job.
      INSERT INTO check_results VALUES (label, false, 'check is broken: ' || SQLSTATE || ' ' || left(SQLERRM, 80));
    ELSE
      INSERT INTO check_results VALUES (label, true, SQLSTATE || ' ' || left(SQLERRM, 90));
    END IF;
  END;
END;
$$;

CREATE FUNCTION pg_temp.expect_accepted(label text, statement text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    SET CONSTRAINTS ALL IMMEDIATE;
    EXECUTE statement;
    RAISE EXCEPTION 'ROTRA_CHECK_ACCEPTED';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'ROTRA_CHECK_ACCEPTED' THEN
      INSERT INTO check_results VALUES (label, true, 'accepted (rolled back)');
    ELSE
      INSERT INTO check_results VALUES (label, false, SQLSTATE || ' ' || left(SQLERRM, 90));
    END IF;
  END;
END;
$$;

\o /dev/null

-- Cross-scope rejection -------------------------------------------------------------------------
SELECT pg_temp.expect_rejected('cross-club roster entry (club A row on club B session)', $q$
  INSERT INTO session_players (id, club_id, session_id, club_player_id, name_snapshot, present_changed_at, confirmed_at, joined_at, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000b1', 'cb000000-0000-4000-8000-0000000000a4', 'X', now(), now(), now(), now()) $q$);
SELECT pg_temp.expect_rejected('cross-club club player on a roster entry', $q$
  INSERT INTO session_players (id, club_id, session_id, club_player_id, name_snapshot, present_changed_at, confirmed_at, joined_at, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a3', 'cb000000-0000-4000-8000-0000000000b2', 'X', now(), now(), now(), now()) $q$);
SELECT pg_temp.expect_rejected('shuttle plan line using another club''s inventory item', $q$
  INSERT INTO session_shuttle_plan_lines (id, club_id, session_id, inventory_item_id, tubes, position)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1', '17000000-0000-4000-8000-0000000000b1', 1, 1) $q$);
SELECT pg_temp.expect_rejected('roster entry selecting another entry''s assessment', $q$
  UPDATE session_players SET assessment_id = 'a5000000-0000-4000-8000-0000000a1002' WHERE id = 'e1000000-0000-4000-8000-0000000a3001' $q$);
SELECT pg_temp.expect_rejected('conflict implicating an operation from another session', $q$
  INSERT INTO sync_conflicts (id, club_id, session_id, category, updated_at)
  VALUES ('5f000000-0000-4000-8000-0000000a1999', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1', 'payload_mismatch', now());
  INSERT INTO sync_conflict_operations (conflict_id, operation_id, club_id, session_id)
  VALUES ('5f000000-0000-4000-8000-0000000a1999', '0e000000-0000-4000-8000-0000000a2001', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1') $q$);
SELECT pg_temp.expect_rejected('assessment recorded by another club''s device', $q$
  INSERT INTO club_assessments (id, club_id, club_player_id, session_id, session_player_id, skill_level_id, source_operation_id, assessed_at, accepted_revision, actor_club_id, device_id)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000b', 'cb000000-0000-4000-8000-0000000000b2', '5e000000-0000-4000-8000-0000000000b1', 'e1000000-0000-4000-8000-0000000b1001',
    6, gen_random_uuid(), now(), 1, 'c1000000-0000-4000-8000-00000000000b', 'de000000-0000-4000-8000-0000000000a1') $q$);
SELECT pg_temp.expect_rejected('court hold on a court from another session', $q$
  INSERT INTO active_court_holds (court_id, club_id, session_id, match_id, held_at)
  VALUES ('c0000000-0000-4000-8000-0000000a1001', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a2', '3a000000-0000-4000-8000-0000000a2001', now()) $q$);

-- Duplicates and identity -----------------------------------------------------------------------
SELECT pg_temp.expect_rejected('duplicate club name key', $q$
  INSERT INTO clubs (id, name, name_key, founding_location_code_id, founding_address, license_pricing, source_command_id, updated_at)
  VALUES (gen_random_uuid(), 'FICTIONAL  Shuttle Club', 'fictional shuttle club', '10c00000-0000-4000-8000-000000000001', 'x', 'free', gen_random_uuid(), now()) $q$);
SELECT pg_temp.expect_rejected('duplicate club username', $q$
  UPDATE club_accounts SET username = 'fictional-shuttle' WHERE club_id = 'c1000000-0000-4000-8000-00000000000b' $q$);
SELECT pg_temp.expect_rejected('duplicate phone across players', $q$
  UPDATE player_private_contacts SET phone_e164 = '+639175550101' WHERE player_id = '91000000-0000-4000-8000-000000000003' $q$);
SELECT pg_temp.expect_rejected('second RTR ID for the same player', $q$
  INSERT INTO player_id_allocations (player_id, rtr_id, creating_club_id, location_code_id, country_code, city_code, sync_date, sequence)
  VALUES ('91000000-0000-4000-8000-000000000001', 'RTR-PH-CEB-100926-0009', 'c1000000-0000-4000-8000-00000000000a', '10c00000-0000-4000-8000-000000000001', 'PH', 'CEB', '2026-10-09', 9) $q$);
SELECT pg_temp.expect_rejected('RTR ID rewritten', $q$
  UPDATE player_id_allocations SET rtr_id = 'RTR-PH-CEB-100926-0099' WHERE player_id = '91000000-0000-4000-8000-000000000001' $q$);
SELECT pg_temp.expect_rejected('claimed account without an email', $q$
  WITH p AS (INSERT INTO players (id, full_name, updated_at) VALUES ('91000000-0000-4000-8000-0000000000e2', 'No Email', now()) RETURNING id),
       c AS (INSERT INTO player_private_contacts (player_id, phone_e164, updated_at) SELECT id, '+639175550122', now() FROM p)
  INSERT INTO player_accounts (player_id, auth_provider, auth_subject, claimed_at, contact_sync_version, updated_at)
  SELECT id, 'supabase', gen_random_uuid(), now(), 1, now() FROM p $q$);
SELECT pg_temp.expect_rejected('registered player with an unknown banner', $q$
  UPDATE players SET banner_id = 'nope' WHERE id = '91000000-0000-4000-8000-000000000001' $q$);
SELECT pg_temp.expect_rejected('banner used by a player deleted', $q$ DELETE FROM profile_banners WHERE id = 'night' $q$);
SELECT pg_temp.expect_rejected('banner id outside the key or UUID format', $q$
  INSERT INTO profile_banners (id, image, number) VALUES ('Night 2', '', 99) $q$);
SELECT pg_temp.expect_rejected('second default banner', $q$
  UPDATE profile_banners SET is_default = true WHERE id = 'night' $q$);
SELECT pg_temp.expect_accepted('default banner moved in one transaction', $q$
  UPDATE profile_banners SET is_default = false WHERE is_default;
  UPDATE profile_banners SET is_default = true WHERE id = 'night' $q$);
SELECT pg_temp.expect_rejected('duplicate club invite code', $q$
  UPDATE clubs SET invite_code = 'FICTAAAA01' WHERE id = 'c1000000-0000-4000-8000-00000000000b' $q$);
SELECT pg_temp.expect_rejected('lowercase club invite code', $q$
  UPDATE clubs SET invite_code = 'abcdefgh' WHERE id = 'c1000000-0000-4000-8000-00000000000b' $q$);
SELECT pg_temp.expect_accepted('new registration defaults to a private profile', $q$
  INSERT INTO players (id, full_name, updated_at)
  SELECT '91000000-0000-4000-8000-0000000000e3', 'Default Visibility', now()
  RETURNING 1 / (profile_visibility = 'private' AND NOT hidden_from_directory)::int $q$);
SELECT pg_temp.expect_accepted('a second club keeps its own unclaimed record for the same phone', $q$
  WITH cp AS (INSERT INTO club_players (id, club_id, player_id, display_name, added_at, updated_at)
    VALUES ('cb000000-0000-4000-8000-0000000000b9', 'c1000000-0000-4000-8000-00000000000b', NULL, 'Juan Dela Cruz', now(), now()) RETURNING id, club_id)
  INSERT INTO club_player_private_inputs (club_player_id, club_id, phone_e164, captured_at, updated_at)
  SELECT id, club_id, '+639175550102', now(), now() FROM cp $q$);
SELECT pg_temp.expect_rejected('same-name players stay distinct: duplicate roster entry for one club player', $q$
  INSERT INTO session_players (id, club_id, session_id, club_player_id, name_snapshot, present_changed_at, confirmed_at, joined_at, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1', 'cb000000-0000-4000-8000-0000000000a1', 'X', now(), now(), now(), now()) $q$);
SELECT pg_temp.expect_accepted('same-name guest added as a separate club player', $q$
  INSERT INTO club_players (id, club_id, display_name, added_at, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', 'Juan Dela Cruz', now(), now()) $q$);
SELECT pg_temp.expect_rejected('second open contact change from the app', $q$
  INSERT INTO player_contact_change_requests (id, player_id, field, source, proposed_value, original_contact_revision, requested_at, source_command_id, updated_at)
  VALUES (gen_random_uuid(), '91000000-0000-4000-8000-000000000001', 'email', 'app', 'other.fictional@example.com', 1, now(), gen_random_uuid(), now()) $q$);
SELECT pg_temp.expect_rejected('contact change marked applied without the provider stage', $q$
  UPDATE player_contact_change_requests SET status = 'applied', applied_at = now(), reviewed_by_admin_id = 'ad000000-0000-4000-8000-000000000001',
    reviewed_at = now(), approved_at = now(), provider_operation_ref = gen_random_uuid() WHERE id = 'cc000000-0000-4000-8000-000000000001' $q$);
SELECT pg_temp.expect_rejected('sync operation reused at a taken (stream, sequence)', $q$
  INSERT INTO sync_operations (id, club_id, session_id, stream_id, sequence, entity_type, entity_id, command_kind, payload_version, payload, payload_digest, occurred_at, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a2', 'd5000000-0000-4000-8000-0000000a2001', 1, 'x', gen_random_uuid(), 'x', 1, '{}', sha256('{}'::bytea), now(), now()) $q$);
SELECT pg_temp.expect_rejected('sync operation payload overwritten', $q$
  UPDATE sync_operations SET payload = '{"present": false}' WHERE id = '0e000000-0000-4000-8000-0000000a2001' $q$);
SELECT pg_temp.expect_rejected('second payment mark for one roster entry', $q$
  INSERT INTO session_payment_marks (session_id, session_player_id, club_id, amount_minor, marked_at, source_operation_id, actor_club_id)
  VALUES ('5e000000-0000-4000-8000-0000000000a1', 'e1000000-0000-4000-8000-0000000a1001', 'c1000000-0000-4000-8000-00000000000a', 70000, now(), gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a') $q$);

-- Sessions and occupancy ------------------------------------------------------------------------
SELECT pg_temp.expect_rejected('overlapping session in the same club', $q$
  INSERT INTO queue_sessions (id, club_id, title, scheduled_start_at, scheduled_end_at, players_per_court, public_slug, source_command_id, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', 'Clash', '2026-11-03T11:00:00Z', '2026-11-03T13:00:00Z', 8, 'clash-check', gen_random_uuid(), now()) $q$);
SELECT pg_temp.expect_accepted('same time slot in another club', $q$
  INSERT INTO queue_sessions (id, club_id, title, scheduled_start_at, scheduled_end_at, players_per_court, public_slug, source_command_id, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000b', 'No clash', '2026-11-03T11:00:00Z', '2026-11-03T13:00:00Z', 8, 'no-clash-check', gen_random_uuid(), now()) $q$);
SELECT pg_temp.expect_rejected('second active session in one club', $q$
  UPDATE queue_sessions SET state = 'active', started_at = now() WHERE id = '5e000000-0000-4000-8000-0000000000a3' $q$);
SELECT pg_temp.expect_rejected('level changed after lock', $q$
  UPDATE session_players SET skill_level_id = 8 WHERE id = 'e1000000-0000-4000-8000-0000000a2001' $q$);
SELECT pg_temp.expect_rejected('roster entry deleted instead of released', $q$
  DELETE FROM session_players WHERE id = 'e1000000-0000-4000-8000-0000000a3002' $q$);
SELECT pg_temp.expect_rejected('roster entry both released and a no show (#839)', $q$
  UPDATE session_players SET released_at = now(), release_reason = 'removed', no_show_at = now() WHERE id = 'e1000000-0000-4000-8000-0000000a3002' $q$);
SELECT pg_temp.expect_accepted('no show marked on a level-locked live entry (#839)', $q$
  UPDATE session_players SET no_show_at = now() WHERE id = 'e1000000-0000-4000-8000-0000000a2001' $q$);
SELECT pg_temp.expect_rejected('second hold on an occupied court', $q$
  INSERT INTO active_court_holds (court_id, club_id, session_id, match_id, held_at)
  VALUES ('c0000000-0000-4000-8000-0000000a2001', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a2', '3a000000-0000-4000-8000-0000000a2001', now()) $q$);
SELECT pg_temp.expect_rejected('hold on a match that is not active', $q$
  INSERT INTO active_court_holds (court_id, club_id, session_id, match_id, held_at)
  VALUES ('c0000000-0000-4000-8000-0000000a1001', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1', '3a000000-0000-4000-8000-0000000a1001', now()) $q$);

-- Permanent results -----------------------------------------------------------------------------
SELECT pg_temp.expect_rejected('decision updated', $q$
  UPDATE match_decisions SET winning_team = 'B' WHERE match_id = '3a000000-0000-4000-8000-0000000a1001' $q$);
SELECT pg_temp.expect_rejected('decision deleted', $q$
  DELETE FROM match_decisions WHERE match_id = '3a000000-0000-4000-8000-0000000a1001' $q$);
SELECT pg_temp.expect_rejected('decided match edited', $q$
  UPDATE matches SET format = 'singles' WHERE id = '3a000000-0000-4000-8000-0000000a1001' $q$);
SELECT pg_temp.expect_rejected('segment of a decided match edited', $q$
  UPDATE match_participations SET finished_with_match = false WHERE id = '9a000000-0000-4000-8000-0000000a1101' $q$);
SELECT pg_temp.expect_rejected('tied score decision', $q$
  INSERT INTO match_decisions (match_id, club_id, session_id, kind, winning_team, team_a_score, team_b_score, source_operation_id, confirmed_at, actor_club_id)
  VALUES ('3a000000-0000-4000-8000-0000000a2001', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a2', 'completed', 'A', 21, 21, gen_random_uuid(), now(), 'c1000000-0000-4000-8000-00000000000a') $q$);
SELECT pg_temp.expect_rejected('score that disagrees with the winner', $q$
  INSERT INTO match_decisions (match_id, club_id, session_id, kind, winning_team, team_a_score, team_b_score, source_operation_id, confirmed_at, actor_club_id)
  VALUES ('3a000000-0000-4000-8000-0000000a2001', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a2', 'completed', 'A', 15, 21, gen_random_uuid(), now(), 'c1000000-0000-4000-8000-00000000000a') $q$);
SELECT pg_temp.expect_accepted('winner-only decision with null scores', $q$
  INSERT INTO match_decisions (match_id, club_id, session_id, kind, winning_team, source_operation_id, confirmed_at, actor_club_id)
  VALUES ('3a000000-0000-4000-8000-0000000a2001', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a2', 'completed', 'B', gen_random_uuid(), now(), 'c1000000-0000-4000-8000-00000000000a') $q$);
-- Record games (Q23.8 #976; D-2026-11-20-02: an unrecorded session takes a winner like any other). S2 is active and recorded, S3 is prepared. The unrecorded checks turn S2
-- off with the lock trigger disabled for that one statement (rolled back with the check).
SELECT pg_temp.expect_accepted('record games turned off while prepared (#976)', $q$
  UPDATE queue_sessions SET record_games = false WHERE id = '5e000000-0000-4000-8000-0000000000a3' $q$);
-- D-2026-12-14-02: after Start, Record games may only turn off, and only while active or finalizing
-- (Session done short of the ranked minimum). S1 is completed.
SELECT pg_temp.expect_accepted('record games turned off at Session done while active (D-2026-12-14-02)', $q$
  UPDATE queue_sessions SET record_games = false WHERE id = '5e000000-0000-4000-8000-0000000000a2' $q$);
SELECT pg_temp.expect_rejected('record games turned back on after start (D-2026-12-14-02)', $q$
  ALTER TABLE queue_sessions DISABLE TRIGGER queue_sessions_record_games_lock;
  UPDATE queue_sessions SET record_games = false WHERE id = '5e000000-0000-4000-8000-0000000000a2';
  ALTER TABLE queue_sessions ENABLE TRIGGER queue_sessions_record_games_lock;
  UPDATE queue_sessions SET record_games = true WHERE id = '5e000000-0000-4000-8000-0000000000a2' $q$);
SELECT pg_temp.expect_rejected('record games changed once completed (#976, D-2026-12-14-02)', $q$
  UPDATE queue_sessions SET record_games = false WHERE id = '5e000000-0000-4000-8000-0000000000a1' $q$);
SELECT pg_temp.expect_rejected('no-result decision on a recorded session (#976)', $q$
  INSERT INTO match_decisions (match_id, club_id, session_id, kind, source_operation_id, confirmed_at, actor_club_id)
  VALUES ('3a000000-0000-4000-8000-0000000a2001', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a2', 'completed', gen_random_uuid(), now(), 'c1000000-0000-4000-8000-00000000000a') $q$);
SELECT pg_temp.expect_rejected('no-result decision on an unrecorded session (D-2026-11-20-02)', $q$
  ALTER TABLE queue_sessions DISABLE TRIGGER queue_sessions_record_games_lock;
  UPDATE queue_sessions SET record_games = false WHERE id = '5e000000-0000-4000-8000-0000000000a2';
  ALTER TABLE queue_sessions ENABLE TRIGGER queue_sessions_record_games_lock;
  INSERT INTO match_decisions (match_id, club_id, session_id, kind, source_operation_id, confirmed_at, actor_club_id)
  VALUES ('3a000000-0000-4000-8000-0000000a2001', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a2', 'completed', gen_random_uuid(), now(), 'c1000000-0000-4000-8000-00000000000a') $q$);
SELECT pg_temp.expect_accepted('winner on an unrecorded session (D-2026-11-20-02)', $q$
  ALTER TABLE queue_sessions DISABLE TRIGGER queue_sessions_record_games_lock;
  UPDATE queue_sessions SET record_games = false WHERE id = '5e000000-0000-4000-8000-0000000000a2';
  ALTER TABLE queue_sessions ENABLE TRIGGER queue_sessions_record_games_lock;
  INSERT INTO match_decisions (match_id, club_id, session_id, kind, winning_team, source_operation_id, confirmed_at, actor_club_id)
  VALUES ('3a000000-0000-4000-8000-0000000a2001', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a2', 'completed', 'A', gen_random_uuid(), now(), 'c1000000-0000-4000-8000-00000000000a') $q$);
SELECT pg_temp.expect_rejected('score without a winner on an unrecorded session (#976)', $q$
  ALTER TABLE queue_sessions DISABLE TRIGGER queue_sessions_record_games_lock;
  UPDATE queue_sessions SET record_games = false WHERE id = '5e000000-0000-4000-8000-0000000000a2';
  ALTER TABLE queue_sessions ENABLE TRIGGER queue_sessions_record_games_lock;
  INSERT INTO match_decisions (match_id, club_id, session_id, kind, team_a_score, team_b_score, source_operation_id, confirmed_at, actor_club_id)
  VALUES ('3a000000-0000-4000-8000-0000000a2001', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a2', 'completed', 21, 15, gen_random_uuid(), now(), 'c1000000-0000-4000-8000-00000000000a') $q$);
SELECT pg_temp.expect_rejected('fact from an invalid match', $q$
  INSERT INTO player_match_facts (id, club_id, session_id, match_id, session_player_id, club_player_id, played_at, format, team, winning_team,
    full_participation, standard_match, skill_level_snapshot_id, partner_entry_ids, opponent_entry_ids, fact_version)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1', '3a000000-0000-4000-8000-0000000a1002', 'e1000000-0000-4000-8000-0000000a1001',
    'cb000000-0000-4000-8000-0000000000a1', now(), 'singles', 'A', 'A', true, true, 4, '{}', '{}', 1) $q$);
SELECT pg_temp.expect_rejected('duplicate fact for one match participant', $q$
  INSERT INTO player_match_facts (id, club_id, session_id, match_id, session_player_id, club_player_id, played_at, format, team, winning_team,
    full_participation, standard_match, skill_level_snapshot_id, partner_entry_ids, opponent_entry_ids, fact_version)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1', '3a000000-0000-4000-8000-0000000a1001', 'e1000000-0000-4000-8000-0000000a1001',
    'cb000000-0000-4000-8000-0000000000a1', now(), 'doubles', 'A', 'A', true, true, 4, '{}', '{}', 2) $q$);
SELECT pg_temp.expect_rejected('fact rewritten by a later identity link', $q$
  UPDATE player_match_facts SET player_id_at_finalization = '91000000-0000-4000-8000-000000000003' WHERE id = 'fa000000-0000-4000-8000-0000000a1003' $q$);
SELECT pg_temp.expect_rejected('finalization for an invalid session', $q$
  INSERT INTO session_finalizations (session_id, club_id, command_id, stream_manifest, manifest_digest, accepted_session_revision, policy_version_id, started_at, updated_at)
  SELECT '5e000000-0000-4000-8000-0000000000b1', 'c1000000-0000-4000-8000-00000000000b', gen_random_uuid(), '[]', sha256('[]'::bytea), 1, id, now(), now()
  FROM ranking_policy_versions WHERE version = 1 $q$);
SELECT pg_temp.expect_rejected('committed finalization manifest changed', $q$
  UPDATE session_finalizations SET accepted_session_revision = 99 WHERE session_id = '5e000000-0000-4000-8000-0000000000a1' $q$);
SELECT pg_temp.expect_rejected('duplicate projection job for one source', $q$
  INSERT INTO projection_jobs (id, kind, kind_version, source_type, source_finalization_id, target_player_id, updated_at)
  VALUES (gen_random_uuid(), 'player_rank', 1, 'finalization', '5e000000-0000-4000-8000-0000000000a1', '91000000-0000-4000-8000-000000000001', now()) $q$);
SELECT pg_temp.expect_rejected('projection job naming two sources', $q$
  INSERT INTO projection_jobs (id, kind, kind_version, source_type, source_finalization_id, source_assessment_id, updated_at)
  VALUES (gen_random_uuid(), 'player_rank', 2, 'finalization', '5e000000-0000-4000-8000-0000000000a1', 'a5000000-0000-4000-8000-0000000a1001', now()) $q$);

-- Money: null versus zero -----------------------------------------------------------------------
SELECT pg_temp.expect_rejected('paid club without prices', $q$
  UPDATE clubs SET license_pricing = 'paid' WHERE id = 'c1000000-0000-4000-8000-00000000000b' $q$);
SELECT pg_temp.expect_rejected('yearly price without a discount', $q$
  UPDATE clubs SET license_yearly_minor = 1800000 WHERE id = 'c1000000-0000-4000-8000-00000000000a' $q$);
SELECT pg_temp.expect_rejected('free license term that records money', $q$
  INSERT INTO club_license_terms (id, club_id, plan, starts_at, ends_at, activated_by_admin_id, activated_at, source_command_id, pricing_at_activation, amount_minor, payment_reference)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000b', 'monthly', now(), now() + interval '1 month', 'ad000000-0000-4000-8000-000000000001', now(), gen_random_uuid(), 'free', 100, 'LIC-9999') $q$);
SELECT pg_temp.expect_rejected('license term amount rewritten after a price change', $q$
  UPDATE club_license_terms SET amount_minor = 200000 WHERE id = '7e000000-0000-4000-8000-0000000000a1' $q$);
SELECT pg_temp.expect_rejected('negative payment mark', $q$
  INSERT INTO session_payment_marks (session_id, session_player_id, club_id, amount_minor, marked_at, source_operation_id, actor_club_id)
  VALUES ('5e000000-0000-4000-8000-0000000000a1', 'e1000000-0000-4000-8000-0000000a1004', 'c1000000-0000-4000-8000-00000000000a', -1, now(), gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a') $q$);
SELECT pg_temp.expect_rejected('payment mark amount changed after the tick', $q$
  UPDATE session_payment_marks SET amount_minor = 1 WHERE session_player_id = 'e1000000-0000-4000-8000-0000000a1002' $q$);
SELECT pg_temp.expect_accepted('payment mark with no fee set (null amount)', $q$
  INSERT INTO session_payment_marks (session_id, session_player_id, club_id, amount_minor, marked_at, source_operation_id, actor_club_id)
  VALUES ('5e000000-0000-4000-8000-0000000000a1', 'e1000000-0000-4000-8000-0000000a1003', 'c1000000-0000-4000-8000-00000000000a', NULL, now(), gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a') $q$);
SELECT pg_temp.expect_rejected('custom payment mode without a fee', $q$
  UPDATE session_cost_estimates SET payment_mode = 'custom' WHERE session_id = '5e000000-0000-4000-8000-0000000000a1' $q$);
SELECT pg_temp.expect_rejected('ranking weights that do not total 100%', $q$
  INSERT INTO ranking_policy_versions (id, version, effective_at, assessment_weight_bp, performance_weight_bp, recent_standard_match_threshold, algorithm_version)
  VALUES (gen_random_uuid(), 2, now(), 7000, 2000, 10, 'unapproved') $q$);

-- Publication boundary and retention ------------------------------------------------------------
SELECT pg_temp.expect_rejected('Off Day in the public copy without consent', $q$
  UPDATE session_publications SET public_results = public_results || '{"offDay": {"player": "Ana Reyes"}}' WHERE id = '56000000-0000-4000-8000-0000000000a1' $q$);
SELECT pg_temp.expect_rejected('awards in the public copy when only standings were selected', $q$
  UPDATE session_publications SET public_results = public_results || '{"awards": {}}' WHERE id = '56000000-0000-4000-8000-0000000000a1' $q$);
SELECT pg_temp.expect_rejected('page deleted under a cancelled (renewed) expiry cycle', $q$
  UPDATE session_publications SET expiry_cycle_id = 'ec000000-0000-4000-8000-0000000000a1' WHERE id = '56000000-0000-4000-8000-0000000000a1';
  UPDATE session_publications SET state = 'deleted', deleted_at = now(), public_results = NULL, published_slides = '{}', published_snapshot_id = NULL, published_at = NULL
  WHERE id = '56000000-0000-4000-8000-0000000000a1' $q$);
SELECT pg_temp.expect_rejected('publication event rewritten', $q$
  UPDATE session_publication_events SET include_off_day = true WHERE id = '57000000-0000-4000-8000-0000000000a1' $q$);

-- Club record claim links (P08.9) ---------------------------------------------------------------
SELECT pg_temp.expect_accepted('registration invite for a club-only unclaimed record', $q$
  INSERT INTO club_player_claim_links (id, club_id, club_player_id, token_digest, issued_at, expires_at, updated_at)
  VALUES ('cc000000-0000-4000-8000-0000000000a1', 'c1000000-0000-4000-8000-00000000000a', 'cb000000-0000-4000-8000-0000000000a2',
    decode(repeat('ab', 32), 'hex'), now(), now() + interval '7 days', now()) $q$);
SELECT pg_temp.expect_rejected('second active invite for the same club record', $q$
  INSERT INTO club_player_claim_links (id, club_id, club_player_id, token_digest, issued_at, expires_at, updated_at)
  VALUES ('cc000000-0000-4000-8000-0000000000a1', 'c1000000-0000-4000-8000-00000000000a', 'cb000000-0000-4000-8000-0000000000a2',
    decode(repeat('ab', 32), 'hex'), now(), now() + interval '7 days', now());
  INSERT INTO club_player_claim_links (id, club_id, club_player_id, token_digest, issued_at, expires_at, updated_at)
  VALUES ('cc000000-0000-4000-8000-0000000000a2', 'c1000000-0000-4000-8000-00000000000a', 'cb000000-0000-4000-8000-0000000000a2',
    decode(repeat('cd', 32), 'hex'), now(), now() + interval '7 days', now()) $q$);
SELECT pg_temp.expect_rejected('club record invite with a short digest', $q$
  INSERT INTO club_player_claim_links (id, club_id, club_player_id, token_digest, issued_at, expires_at, updated_at)
  VALUES ('cc000000-0000-4000-8000-0000000000a3', 'c1000000-0000-4000-8000-00000000000a', 'cb000000-0000-4000-8000-0000000000a2',
    decode('ab', 'hex'), now(), now() + interval '7 days', now()) $q$);
SELECT pg_temp.expect_rejected('club record invite for another club''s record', $q$
  INSERT INTO club_player_claim_links (id, club_id, club_player_id, token_digest, issued_at, expires_at, updated_at)
  VALUES ('cc000000-0000-4000-8000-0000000000a4', 'c1000000-0000-4000-8000-00000000000b', 'cb000000-0000-4000-8000-0000000000a2',
    decode(repeat('ef', 32), 'hex'), now(), now() + interval '7 days', now()) $q$);

-- Trusted hosts (D-2026-11-22-01) --------------------------------------------------------------
SELECT pg_temp.expect_accepted('trusted host from a guest saved player', $q$
  INSERT INTO club_trusted_hosts (id, club_id, club_player_id, added_at, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', 'cb000000-0000-4000-8000-0000000000a3', now(), now()) $q$);
SELECT pg_temp.expect_rejected('second current trusted-host row for one saved player', $q$
  INSERT INTO club_trusted_hosts (id, club_id, club_player_id, added_at, updated_at) VALUES
    (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', 'cb000000-0000-4000-8000-0000000000a3', now(), now()),
    (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', 'cb000000-0000-4000-8000-0000000000a3', now(), now()) $q$);
SELECT pg_temp.expect_accepted('trusted host removed and added again (history kept)', $q$
  INSERT INTO club_trusted_hosts (id, club_id, club_player_id, added_at, removed_at, updated_at) VALUES
    (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', 'cb000000-0000-4000-8000-0000000000a3', now() - interval '2 days', now() - interval '1 day', now()),
    (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', 'cb000000-0000-4000-8000-0000000000a3', now(), NULL, now()) $q$);
SELECT pg_temp.expect_rejected('trusted host from another club''s saved player', $q$
  INSERT INTO club_trusted_hosts (id, club_id, club_player_id, added_at, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', 'cb000000-0000-4000-8000-0000000000b2', now(), now()) $q$);
SELECT pg_temp.expect_rejected('trusted host removed before it was added', $q$
  INSERT INTO club_trusted_hosts (id, club_id, club_player_id, added_at, removed_at, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', 'cb000000-0000-4000-8000-0000000000a2', now(), now() - interval '1 day', now()) $q$);

-- Session hosts (#1004, D-2026-11-22-01) -------------------------------------------------------
SELECT pg_temp.expect_accepted('session host from a guest saved player', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, name_snapshot, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a3', 'cb000000-0000-4000-8000-0000000000a3', now(), 'Juan Dela Cruz', now()) $q$);
SELECT pg_temp.expect_rejected('second current host row for one saved player in a session', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, name_snapshot, updated_at) VALUES
    (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a3', 'cb000000-0000-4000-8000-0000000000a3', now(), 'Juan Dela Cruz', now()),
    (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a3', 'cb000000-0000-4000-8000-0000000000a3', now(), 'Juan Dela Cruz', now()) $q$);
SELECT pg_temp.expect_accepted('session host removed and assigned again (history kept)', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, removed_at, name_snapshot, updated_at) VALUES
    (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a3', 'cb000000-0000-4000-8000-0000000000a3', now() - interval '2 hours', now() - interval '1 hour', 'Juan Dela Cruz', now()),
    (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a3', 'cb000000-0000-4000-8000-0000000000a3', now(), NULL, 'Juan Dela Cruz', now()) $q$);
SELECT pg_temp.expect_rejected('session host from another club''s saved player', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, name_snapshot, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a3', 'cb000000-0000-4000-8000-0000000000b2', now(), 'Juan Dela Cruz', now()) $q$);
SELECT pg_temp.expect_rejected('session host on another club''s session', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, name_snapshot, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000b1', 'cb000000-0000-4000-8000-0000000000a3', now(), 'Juan Dela Cruz', now()) $q$);
SELECT pg_temp.expect_rejected('session host removed before it was assigned', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, removed_at, name_snapshot, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a3', 'cb000000-0000-4000-8000-0000000000a2', now(), now() - interval '1 hour', 'Juan Dela Cruz', now()) $q$);

-- Session host snapshots (#1008, D-2026-11-22-01): finished sessions keep their hosts -----------
SELECT pg_temp.expect_rejected('session host without a name snapshot', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a3', 'cb000000-0000-4000-8000-0000000000a3', now(), now()) $q$);
SELECT pg_temp.expect_rejected('session host with a blank name snapshot', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, name_snapshot, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a3', 'cb000000-0000-4000-8000-0000000000a3', now(), '  ', now()) $q$);
SELECT pg_temp.expect_accepted('frozen host on a completed session, saved player deleted later', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, name_snapshot, frozen_at, updated_at)
  VALUES ('5b000000-0000-4000-8000-0000000000a1', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1', 'cb000000-0000-4000-8000-0000000000a2', '2026-10-20T09:00:00Z', 'Juan Dela Cruz', '2026-10-20T13:10:00Z', now());
  UPDATE club_players SET removed_at = now() WHERE id = 'cb000000-0000-4000-8000-0000000000a2' $q$);
SELECT pg_temp.expect_accepted('frozen host on an invalid session', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, name_snapshot, frozen_at, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000b', '5e000000-0000-4000-8000-0000000000b1', 'cb000000-0000-4000-8000-0000000000b2', '2026-10-25T09:00:00Z', 'Tester Host', '2026-10-25T12:00:00Z', now()) $q$);
SELECT pg_temp.expect_rejected('host frozen on a session that has not ended', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, name_snapshot, frozen_at, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a2', 'cb000000-0000-4000-8000-0000000000a3', now(), 'Juan Dela Cruz', now(), now()) $q$);
SELECT pg_temp.expect_rejected('host removed before the end is frozen', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, removed_at, name_snapshot, frozen_at, updated_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1', 'cb000000-0000-4000-8000-0000000000a3', '2026-10-20T09:00:00Z', '2026-10-20T11:00:00Z', 'Juan Dela Cruz', '2026-10-20T13:10:00Z', now()) $q$);
SELECT pg_temp.expect_rejected('frozen host renamed', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, name_snapshot, frozen_at, updated_at)
  VALUES ('5b000000-0000-4000-8000-0000000000a2', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1', 'cb000000-0000-4000-8000-0000000000a3', '2026-10-20T09:00:00Z', 'Juan Dela Cruz', '2026-10-20T13:10:00Z', now());
  UPDATE session_hosts SET name_snapshot = 'Someone Else' WHERE id = '5b000000-0000-4000-8000-0000000000a2' $q$);
SELECT pg_temp.expect_rejected('frozen host ended after the session', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, name_snapshot, frozen_at, updated_at)
  VALUES ('5b000000-0000-4000-8000-0000000000a3', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1', 'cb000000-0000-4000-8000-0000000000a3', '2026-10-20T09:00:00Z', 'Juan Dela Cruz', '2026-10-20T13:10:00Z', now());
  UPDATE session_hosts SET removed_at = now(), frozen_at = NULL WHERE id = '5b000000-0000-4000-8000-0000000000a3' $q$);
SELECT pg_temp.expect_rejected('frozen host deleted', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, name_snapshot, frozen_at, updated_at)
  VALUES ('5b000000-0000-4000-8000-0000000000a4', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1', 'cb000000-0000-4000-8000-0000000000a3', '2026-10-20T09:00:00Z', 'Juan Dela Cruz', '2026-10-20T13:10:00Z', now());
  DELETE FROM session_hosts WHERE id = '5b000000-0000-4000-8000-0000000000a4' $q$);
SELECT pg_temp.expect_accepted('open session host freely removed (not frozen)', $q$
  INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, name_snapshot, updated_at)
  VALUES ('5b000000-0000-4000-8000-0000000000a5', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a2', 'cb000000-0000-4000-8000-0000000000a3', now(), 'Juan Dela Cruz', now());
  UPDATE session_hosts SET removed_at = now() WHERE id = '5b000000-0000-4000-8000-0000000000a5' $q$);

-- Slot transfer accounting (#1013, D-2026-11-22-05) ---------------------------------------------
-- Setup (rolled back with everything else): Juan's ₱700 slot in S1 went to Ana; nothing was owed.
INSERT INTO session_slot_transfers (id, club_id, session_id, sender_session_player_id, sender_club_player_id, sender_player_id, recipient_player_id, recipient_club_player_id, recipient_session_player_id, recipient_was_waitlisted, status, requested_at, decided_at, amount_due_minor, amount_paid_minor, prior_waived_minor, waived_minor, currency)
  VALUES ('5f000000-0000-4000-8000-0000000a1013', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1',
    'e1000000-0000-4000-8000-0000000a1001', 'cb000000-0000-4000-8000-0000000000a1', '91000000-0000-4000-8000-000000000001',
    '91000000-0000-4000-8000-000000000003', 'cb000000-0000-4000-8000-0000000000a4', 'e1000000-0000-4000-8000-0000000a1004', false,
    'approved', now(), now(), 70000, 70000, 0, 0, 'PHP');
SELECT pg_temp.expect_rejected('payment mark frozen by an approved slot transfer removed', $q$
  DELETE FROM session_payment_marks WHERE session_player_id = 'e1000000-0000-4000-8000-0000000a1001' $q$);
SELECT pg_temp.expect_accepted('payment mark of a slot never transferred removed (untick)', $q$
  DELETE FROM session_payment_marks WHERE session_player_id = 'e1000000-0000-4000-8000-0000000a1002' $q$);
SELECT pg_temp.expect_rejected('approved slot transfer waiver rewritten', $q$
  UPDATE session_slot_transfers SET waived_minor = 0, amount_paid_minor = 0 WHERE id = '5f000000-0000-4000-8000-0000000a1013' $q$);
SELECT pg_temp.expect_rejected('slot transfer waiver that is not what the slot still owed', $q$
  INSERT INTO session_slot_transfers (id, club_id, session_id, sender_session_player_id, sender_club_player_id, sender_player_id, recipient_player_id, recipient_club_player_id, recipient_session_player_id, recipient_was_waitlisted, status, requested_at, decided_at, amount_due_minor, amount_paid_minor, prior_waived_minor, waived_minor, currency)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1',
    'e1000000-0000-4000-8000-0000000a1002', 'cb000000-0000-4000-8000-0000000000a2', '91000000-0000-4000-8000-000000000001',
    '91000000-0000-4000-8000-000000000003', 'cb000000-0000-4000-8000-0000000000a4', 'e1000000-0000-4000-8000-0000000a1004', false,
    'approved', now(), now(), 70000, 20000, 0, 10000, 'PHP') $q$);
SELECT pg_temp.expect_rejected('approved slot transfer with no payment snapshot', $q$
  INSERT INTO session_slot_transfers (id, club_id, session_id, sender_session_player_id, sender_club_player_id, sender_player_id, recipient_player_id, recipient_club_player_id, recipient_session_player_id, recipient_was_waitlisted, status, requested_at, decided_at, amount_due_minor, amount_paid_minor, prior_waived_minor, waived_minor, currency)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1',
    'e1000000-0000-4000-8000-0000000a1002', 'cb000000-0000-4000-8000-0000000000a2', '91000000-0000-4000-8000-000000000001',
    '91000000-0000-4000-8000-000000000003', 'cb000000-0000-4000-8000-0000000000a4', 'e1000000-0000-4000-8000-0000000a1004', false,
    'approved', now(), now(), NULL, NULL, NULL, NULL, NULL) $q$);
SELECT pg_temp.expect_rejected('payment snapshot on a pending slot transfer', $q$
  INSERT INTO session_slot_transfers (id, club_id, session_id, sender_session_player_id, sender_club_player_id, sender_player_id, recipient_player_id, status, requested_at, amount_paid_minor)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1',
    'e1000000-0000-4000-8000-0000000a1002', 'cb000000-0000-4000-8000-0000000000a2', '91000000-0000-4000-8000-000000000001',
    '91000000-0000-4000-8000-000000000003', 'pending', now(), 0) $q$);
SELECT pg_temp.expect_accepted('repeat transfer that waives the partial balance', $q$
  INSERT INTO session_slot_transfers (id, club_id, session_id, sender_session_player_id, sender_club_player_id, sender_player_id, recipient_player_id, recipient_club_player_id, recipient_session_player_id, recipient_was_waitlisted, status, requested_at, decided_at, amount_due_minor, amount_paid_minor, prior_waived_minor, waived_minor, currency)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1',
    'e1000000-0000-4000-8000-0000000a1004', 'cb000000-0000-4000-8000-0000000000a4', '91000000-0000-4000-8000-000000000003',
    '91000000-0000-4000-8000-000000000001', 'cb000000-0000-4000-8000-0000000000a2', 'e1000000-0000-4000-8000-0000000a1002', false,
    'approved', now(), now(), 90000, 70000, 0, 20000, 'PHP') $q$);

-- Manual full refunds (#1014, D-2026-11-22-06) -------------------------------------------------
-- Setup (rolled back with everything else): Ana's transfer of her S1 slot was rejected and refunded.
INSERT INTO session_slot_transfers (id, club_id, session_id, sender_session_player_id, sender_club_player_id, sender_player_id, recipient_player_id, status, requested_at, decided_at)
  VALUES ('5f000000-0000-4000-8000-0000000a1014', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1',
    'e1000000-0000-4000-8000-0000000a1002', 'cb000000-0000-4000-8000-0000000000a2', '91000000-0000-4000-8000-000000000001',
    '91000000-0000-4000-8000-000000000003', 'rejected', now(), now());
INSERT INTO session_payment_refunds (id, club_id, session_id, session_player_id, reason, slot_transfer_id, amount_minor, refunded_at)
  VALUES ('5d000000-0000-4000-8000-0000000a1014', 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1',
    'e1000000-0000-4000-8000-0000000a1002', 'transfer_rejected', '5f000000-0000-4000-8000-0000000a1014', 70000, now());
SELECT pg_temp.expect_rejected('payment mark of a refunded entry rewritten', $q$
  UPDATE session_payment_marks SET amount_minor = 1 WHERE session_player_id = 'e1000000-0000-4000-8000-0000000a1002' $q$);
SELECT pg_temp.expect_rejected('payment mark of a refunded entry removed', $q$
  DELETE FROM session_payment_marks WHERE session_player_id = 'e1000000-0000-4000-8000-0000000a1002' $q$);
SELECT pg_temp.expect_rejected('payment refund rewritten', $q$
  UPDATE session_payment_refunds SET amount_minor = 1 WHERE id = '5d000000-0000-4000-8000-0000000a1014' $q$);
SELECT pg_temp.expect_rejected('payment refund deleted', $q$
  DELETE FROM session_payment_refunds WHERE id = '5d000000-0000-4000-8000-0000000a1014' $q$);
SELECT pg_temp.expect_rejected('second refund for one roster entry', $q$
  INSERT INTO session_payment_refunds (id, club_id, session_id, session_player_id, reason, slot_transfer_id, amount_minor, refunded_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1',
    'e1000000-0000-4000-8000-0000000a1002', 'transfer_rejected', '5f000000-0000-4000-8000-0000000a1014', 70000, now()) $q$);
SELECT pg_temp.expect_rejected('refund of nothing', $q$
  INSERT INTO session_payment_refunds (id, club_id, session_id, session_player_id, reason, amount_minor, refunded_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1',
    'e1000000-0000-4000-8000-0000000a1004', 'session_cancelled', 0, now()) $q$);
SELECT pg_temp.expect_rejected('session refund on a session that was not cancelled', $q$
  INSERT INTO session_payment_refunds (id, club_id, session_id, session_player_id, reason, amount_minor, refunded_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1',
    'e1000000-0000-4000-8000-0000000a1004', 'session_cancelled', 70000, now()) $q$);
SELECT pg_temp.expect_rejected('transfer refund on an approved transfer', $q$
  INSERT INTO session_payment_refunds (id, club_id, session_id, session_player_id, reason, slot_transfer_id, amount_minor, refunded_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1',
    'e1000000-0000-4000-8000-0000000a1001', 'transfer_rejected', '5f000000-0000-4000-8000-0000000a1013', 70000, now()) $q$);
SELECT pg_temp.expect_rejected('transfer refund with no transfer', $q$
  INSERT INTO session_payment_refunds (id, club_id, session_id, session_player_id, reason, amount_minor, refunded_at)
  VALUES (gen_random_uuid(), 'c1000000-0000-4000-8000-00000000000a', '5e000000-0000-4000-8000-0000000000a1',
    'e1000000-0000-4000-8000-0000000a1004', 'transfer_rejected', 70000, now()) $q$);

-- Restrictive deletion --------------------------------------------------------------------------
SELECT pg_temp.expect_rejected('club deleted', $q$ DELETE FROM clubs WHERE id = 'c1000000-0000-4000-8000-00000000000a' $q$);
SELECT pg_temp.expect_rejected('player with history deleted', $q$ DELETE FROM players WHERE id = '91000000-0000-4000-8000-000000000001' $q$);
SELECT pg_temp.expect_rejected('finalized session deleted', $q$ DELETE FROM queue_sessions WHERE id = '5e000000-0000-4000-8000-0000000000a1' $q$);
SELECT pg_temp.expect_rejected('publication deleted (cascade path into history)', $q$ DELETE FROM session_publications WHERE id = '56000000-0000-4000-8000-0000000000a1' $q$);
SELECT pg_temp.expect_accepted('player account removed without touching player history', $q$
  DELETE FROM player_accounts WHERE player_id = '91000000-0000-4000-8000-000000000003' $q$);

\o

-- Report ----------------------------------------------------------------------------------------
SELECT CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result, label, detail FROM check_results ORDER BY ok, label;
SELECT count(*) FILTER (WHERE ok) AS passed, count(*) FILTER (WHERE NOT ok) AS failed FROM check_results;

ROLLBACK;
