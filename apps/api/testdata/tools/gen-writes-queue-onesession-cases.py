#!/usr/bin/env python3
"""One session at a time (D-2026-11-29-02, #1222, #1223): the cases of the Go port.

Appends scenarios and cases named `os_*` to five committed case files of apps/api/internal/queuewrites/testdata (rosterops, roster,
requests, match, pubjoin) and writes the new group othersession.cases.json (POST /api/sessions/{id}/roster/other-session). The
generators of requests, match and pubjoin have drifted from their committed files, so this one never regenerates the old cases: it
loads each committed file, drops what an earlier run of this script appended (every `os_` scenario and case), and appends again. Run
it after any other generator that rewrites one of those five files.

Then capture each group (capture-writes-queue.test.mjs -t rosterops, roster, requests, match, pubjoin, othersession), which writes the
golden files from the real TypeScript.

The holds are real rows of the seed's three clubs: Smash Club's S1 (Prep Open), Lapsed Club's S7 and S8 and Other Club's S9 (Other
Prepared) share planned times on Nov 20 (S1, S7, S9) or Nov 19 (S3, S8). Ben, Ann and Gil are registered players; Una and Eve are
unclaimed (shared entries). A hold in another of the club's own sessions (own_club) has no case: one club's sessions in a holding state
can't overlap (the queue_sessions_no_overlap exclusion constraint).
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
TESTDATA = os.path.join(HERE, '../../internal/queuewrites/testdata')

SMASH = 'c9000000-0000-4000-8000-000000000001'
LAPSED = 'c9000000-0000-4000-8000-000000000002'
OTHER = 'c9000000-0000-4000-8000-000000000003'
QM = 'c7000000-0000-4000-8000-000000000001'
LAPSED_QM = 'c7000000-0000-4000-8000-000000000002'
GIL = 'f4000000-0000-4000-8000-000000000006'
BEN_SUBJECT = 'f4000000-0000-4000-8000-000000000002'
ORIGIN = {'Origin': 'http://localhost:9000'}


def sess(n):
    return 'a3000000-0000-4000-8000-%012d' % n


S1, S2, S3, S5, S7, S8, S9 = sess(1), sess(2), sess(3), sess(5), sess(7), sess(8), sess(9)
BEN, ANN, GIL_PLAYER = 'd4000000-0000-4000-8000-000000000002', 'd4000000-0000-4000-8000-000000000001', 'd4000000-0000-4000-8000-000000000006'
BEN_CP, ANN_CP, HAL_CP = 'c6000000-0000-4000-8000-000000000004', 'c6000000-0000-4000-8000-000000000003', 'c6000000-0000-4000-8000-000000000007'
UNA_ENTRY, EVE_ENTRY = 'a6000000-0000-4000-8000-000000000007', 'a6000000-0000-4000-8000-000000000009'
ANN_REQUEST_S1 = 'a3400000-0000-4000-8000-000000000002'  # pending, slot, asked 2026-11-19 02:05
ANN_FROM_WAITLIST_S2 = 'a3400000-0000-4000-8000-000000000006'
COURT_S3_1, COURT_S3_2 = 'a2c00000-0000-4000-8000-000000000003', 'a2c00000-0000-4000-8000-000000000004'


def t(at):
    return "TIMESTAMPTZ '%s+00'" % at


def q(v):
    return 'NULL' if v is None else "'%s'" % v


def os_id(prefix, n):
    return '%s-0000-4000-8000-0000000009%02d' % (prefix, n)


def club_player(n, club, name, player=None, entry=None):
    return ('INSERT INTO club_players (id, club_id, player_id, display_name, shared_entry_id, added_at, revision, created_at, updated_at) '
            'VALUES (%s, %s, %s, %s, %s, %s, 1, %s, %s)' % (q(os_id('c6000000', n)), q(club), q(player), q(name), q(entry),
                                                           t('2026-11-01 00:00:00'), t('2026-11-01 00:00:00'), t('2026-11-01 00:00:00')))


def roster(n, club, session, cp, player, name, confirmed='2026-11-18 00:00:00', released=None, no_show=None, present=False):
    return ('INSERT INTO session_players (id, club_id, session_id, club_player_id, player_id_at_entry, name_snapshot, present, present_changed_at, '
            'skill_level_id, confirmed_at, joined_at, released_at, release_reason, no_show_at, created_at, updated_at, revision) VALUES '
            '(%s, %s, %s, %s, %s, %s, %s, %s, 3, %s, %s, %s, %s, %s, %s, %s, 1)' % (
                q(os_id('a7000000', n)), q(club), q(session), q(cp), q(player), q(name), 'true' if present else 'false', t(confirmed),
                t(confirmed), t(confirmed), t(released) if released else 'NULL', "'removed'" if released else 'NULL',
                t(no_show) if no_show else 'NULL', t(confirmed), t(confirmed)))


def waitlist(n, club, session, cp, added='2026-11-18 00:00:00'):
    return ('INSERT INTO session_waitlist (id, club_id, session_id, club_player_id, skill_level_id, added_at, created_at, updated_at) VALUES '
            '(%s, %s, %s, %s, 3, %s, %s, %s)' % (q(os_id('a3300000', n)), q(club), q(session), q(cp), t(added), t(added), t(added)))


def request(n, club, session, name, player, asked='2026-11-18 10:00:00'):
    return ('INSERT INTO session_join_requests (id, club_id, session_id, name, nickname, phone_e164, stated_band, placement, status, requested_at, '
            'decided_at, club_player_id, player_id, created_at, updated_at, revision) VALUES '
            "(%s, %s, %s, %s, NULL, NULL, 'unsure', 'slot', 'pending', %s, NULL, NULL, %s, %s, %s, 1)" % (
                q(os_id('a3400000', n)), q(club), q(session), q(name), t(asked), q(player), t(asked), t(asked)))


def times(session, start, end):
    return 'UPDATE queue_sessions SET scheduled_start_at = %s, scheduled_end_at = %s WHERE id = %s' % (t(start), t(end), q(session))


def state(session, to):
    # A cancelled session never started (queue_sessions_cancelled_check); a completed one did, and was finalized.
    sets = {
        'cancelled': "cancelled_at = %s" % t('2026-11-19 02:00:00'),
        'completed': "started_at = %s, finalized_at = %s" % (t('2026-11-19 01:00:00'), t('2026-11-19 02:00:00')),
    }[to]
    return "UPDATE queue_sessions SET state = '%s', %s WHERE id = %s" % (to, sets, q(session))


# ---- the holds -----------------------------------------------------------------------------------------------------------------------

BEN_ON_S9 = [club_player(1, OTHER, 'Ben Santos', player=BEN), roster(1, OTHER, S9, os_id('c6000000', 1), BEN, 'Ben Santos')]
UNA_ON_S9 = [club_player(3, OTHER, 'Una Alonzo', entry=UNA_ENTRY), roster(3, OTHER, S9, os_id('c6000000', 3), None, 'Una Alonzo')]
EVE_ON_S9 = [club_player(4, OTHER, 'Eve', entry=EVE_ENTRY), roster(4, OTHER, S9, os_id('c6000000', 4), None, 'Eve')]
GIL_IN_OTHER_CLUB = [club_player(10, OTHER, 'Gil Gomez', player=GIL_PLAYER)]


def ann_on_s9(confirmed):
    return [club_player(5, OTHER, 'Ann Reyes', player=ANN), roster(5, OTHER, S9, os_id('c6000000', 5), ANN, 'Ann Reyes', confirmed=confirmed)]


# Ben's live match at Lapsed Club (S8, the same time as Smash Club's live S3): his entry, Larry, the match on court 1, its court hold and
# the two player holds. Ben's player hold has his account, so no other match can hold him.
def ben_playing_at(club, session, court, cp_n, larry_cp):
    match = os_id('a4000000', cp_n)
    ben_entry, other_entry = os_id('a7000000', cp_n), os_id('a7000000', cp_n + 1)
    rows = []
    if club != SMASH:
        rows.append(club_player(cp_n, club, 'Ben Santos', player=BEN))
        ben_cp = os_id('c6000000', cp_n)
    else:
        ben_cp = BEN_CP
    rows += [
        roster(cp_n, club, session, ben_cp, BEN, 'Ben Santos', confirmed='2026-11-19 01:00:00', present=True),
        roster(cp_n + 1, club, session, larry_cp, None, 'Larry', confirmed='2026-11-19 01:00:00', present=True),
        'INSERT INTO matches (id, club_id, session_id, match_no, state, format, queue_position, origin, manual_protected, source_operation_id, '
        "placed_at, started_at, ended_at, created_at, updated_at, revision) VALUES (%s, %s, %s, 1, 'active', 'singles', NULL, 'manual', false, %s, "
        '%s, %s, NULL, %s, %s, 1)' % (q(match), q(club), q(session), q(os_id('a4100000', cp_n)), t('2026-11-19 03:30:00'),
                                       t('2026-11-19 03:31:00'), t('2026-11-19 03:30:00'), t('2026-11-19 03:31:00')),
    ]
    for i, (entry, team) in enumerate([(ben_entry, 'A'), (other_entry, 'B')]):
        rows.append(
            'INSERT INTO match_participations (id, club_id, session_id, match_id, session_player_id, team, segment_no, joined_operation_id, '
            "joined_at, started_with_match, finished_with_match, created_at, updated_at) VALUES (%s, %s, %s, %s, %s, '%s', 1, %s, %s, true, false, %s, %s)" % (
                q(os_id('a4200000', cp_n + i)), q(club), q(session), q(match), q(entry), team, q(os_id('a4300000', cp_n)),
                t('2026-11-19 03:30:00'), t('2026-11-19 03:30:00'), t('2026-11-19 03:30:00')))
    rows += [
        'INSERT INTO match_court_usage (id, club_id, session_id, match_id, court_id, acquired_at, acquire_operation_id, released_at, release_operation_id) '
        'VALUES (%s, %s, %s, %s, %s, %s, %s, NULL, NULL)' % (q(os_id('a4400000', cp_n)), q(club), q(session), q(match), q(court),
                                                             t('2026-11-19 03:30:00'), q(os_id('a4300000', cp_n))),
        'INSERT INTO active_court_holds (court_id, club_id, session_id, match_id, held_at) VALUES (%s, %s, %s, %s, %s)' % (
            q(court), q(club), q(session), q(match), t('2026-11-19 03:30:00')),
        'INSERT INTO active_player_holds (session_player_id, club_id, session_id, match_id, player_id, held_at) VALUES (%s, %s, %s, %s, %s, %s)' % (
            q(ben_entry), q(club), q(session), q(match), q(BEN), t('2026-11-19 03:30:00')),
        'INSERT INTO active_player_holds (session_player_id, club_id, session_id, match_id, player_id, held_at) VALUES (%s, %s, %s, %s, NULL, %s)' % (
            q(other_entry), q(club), q(session), q(match), t('2026-11-19 03:30:00')),
    ]
    return rows


LARRY_CP = 'c6000000-0000-4000-8000-000000000020'
# Ben's S3 entry (a7..23 in the match scenarios) carries his account, as an entry of a registered player does.
BEN_S3_ACCOUNT = ["UPDATE session_players SET player_id_at_entry = %s WHERE id = 'a7000000-0000-4000-8000-000000000023'" % q(BEN)]
BEN_PLAYING_AT_LAPSED = ben_playing_at(LAPSED, S8, 'a2c00000-0000-4000-8000-000000000008', 20, LARRY_CP)

# Scenarios every group may use. A group gets only the ones its cases name.
COMMON = {
    'os_ben_on_s9': BEN_ON_S9,
    'os_ben_released_on_s9': [BEN_ON_S9[0], roster(1, OTHER, S9, os_id('c6000000', 1), BEN, 'Ben Santos', released='2026-11-19 01:00:00')],
    'os_ben_no_show_on_s9': [BEN_ON_S9[0], roster(1, OTHER, S9, os_id('c6000000', 1), BEN, 'Ben Santos', no_show='2026-11-19 01:00:00')],
    'os_ben_on_s9_cancelled': BEN_ON_S9 + [state(S9, 'cancelled')],
    'os_ben_on_s9_completed': BEN_ON_S9 + [state(S9, 'completed')],
    # S9 starts as S1 ends: touching ends don't overlap.
    'os_ben_on_s9_touching': BEN_ON_S9 + [times(S9, '2026-11-20 05:00:00', '2026-11-20 09:00:00')],
    # S9 overlaps the live S3 (Nov 19 01:00-05:00) but its planned end is before now (04:00), or after it.
    'os_ben_on_s9_ended_before_now': BEN_ON_S9 + [times(S9, '2026-11-19 00:00:00', '2026-11-19 03:00:00')],
    'os_ben_on_s9_until_after_now': BEN_ON_S9 + [times(S9, '2026-11-19 03:00:00', '2026-11-19 06:00:00')],
    'os_ben_waitlisted_on_s9': [BEN_ON_S9[0], waitlist(1, OTHER, S9, os_id('c6000000', 1))],
    'os_ben_asked_s9': [request(1, OTHER, S9, 'Ben Santos', BEN)],
    # Ben on S1 itself: the target never counts against itself.
    'os_ben_on_s1': [roster(6, SMASH, S1, BEN_CP, BEN, 'Ben Santos')],
    'os_una_on_s9': UNA_ON_S9,
    'os_eve_on_s9': EVE_ON_S9,
    'os_ann_on_s9_before_her_request': ann_on_s9('2026-11-18 00:00:00'),
    'os_ann_on_s9_after_her_request': ann_on_s9('2026-11-19 03:00:00'),
    'os_ben_waitlisted_on_s1_and_on_s9': BEN_ON_S9 + [waitlist(2, SMASH, S1, BEN_CP)],
    'os_una_has_a_link_and_is_on_s9': ["UPDATE shared_player_entries SET social_key = 'facebook.com/una' WHERE id = %s" % q(UNA_ENTRY)] + UNA_ON_S9,
}


def step(method, path, body=None, who=QM, **extra):
    s = {'method': method, 'path': path, 'who': who}
    if body is not None:
        s['body'] = body
    s.update(extra)
    return s


def case(name, scenario, *steps, redact=None):
    c = {'name': name, 'scenario': scenario, 'steps': list(steps)}
    if redact:
        c['redact'] = redact
    return c


def op(n):
    return 'b9000000-0000-4000-8000-0000000009%02d' % n


# ---- rosterops: the single adds and Give slot ---------------------------------------------------------------------------------------

def add_saved(session, n, cp=BEN_CP, level='intermediate_low', **flags):
    return step('POST', '/api/sessions/%s/roster' % session, dict({'source': 'saved', 'operationId': op(n), 'clubPlayerId': cp, 'level': level}, **flags))


ROSTEROPS = [
    case('os_add_saved_held_by_another_clubs_session', 'os_ben_on_s9', add_saved(S1, 1)),
    case('os_add_saved_held_by_another_clubs_session_add_anyway', 'os_ben_on_s9', add_saved(S1, 2, allowOtherSession=True)),
    case('os_add_saved_held_add_anyway_only_true_counts', 'os_ben_on_s9', add_saved(S1, 3, allowOtherSession='true')),
    case('os_add_saved_held_by_a_waitlist_place', 'os_ben_waitlisted_on_s9', add_saved(S1, 5)),
    case('os_add_saved_held_by_a_pending_request', 'os_ben_asked_s9', add_saved(S1, 6)),
    case('os_add_saved_to_the_waitlist_held', 'os_ben_on_s9', add_saved(S1, 7, toWaitlist=True)),
    case('os_add_saved_released_place_does_not_hold', 'os_ben_released_on_s9', add_saved(S1, 8)),
    case('os_add_saved_no_show_does_not_hold', 'os_ben_no_show_on_s9', add_saved(S1, 9)),
    case('os_add_saved_cancelled_session_does_not_hold', 'os_ben_on_s9_cancelled', add_saved(S1, 10)),
    case('os_add_saved_completed_session_does_not_hold', 'os_ben_on_s9_completed', add_saved(S1, 11)),
    case('os_add_saved_touching_times_do_not_hold', 'os_ben_on_s9_touching', add_saved(S1, 12)),
    case('os_add_saved_live_session_ended_before_now_does_not_hold', 'os_ben_on_s9_ended_before_now', add_saved(S3, 13)),
    case('os_add_saved_live_session_held_until_after_now', 'os_ben_on_s9_until_after_now', add_saved(S3, 14)),
    case('os_add_saved_held_and_outside_the_level_restriction', 'os_ben_on_s9_s1_beginners', add_saved(S1, 15, level='advanced_low')),
    case('os_add_saved_unclaimed_held_through_the_shared_entry', 'os_una_on_s9',
         add_saved(S1, 16, cp='c6000000-0000-4000-8000-000000000005')),
    case('os_add_directory_held', 'os_ben_on_s9',
         step('POST', '/api/sessions/%s/roster' % S1, {'source': 'directory', 'operationId': op(17), 'playerId': BEN, 'level': 'intermediate_low'})),
    case('os_add_directory_held_add_anyway', 'os_ben_on_s9',
         step('POST', '/api/sessions/%s/roster' % S1,
              {'source': 'directory', 'operationId': op(18), 'playerId': BEN, 'level': 'intermediate_low', 'allowOtherSession': True})),
    case('os_add_new_with_the_email_of_a_held_unclaimed_player', 'os_eve_on_s9',
         step('POST', '/api/sessions/%s/roster' % S1, {'operationId': op(19), 'name': 'Eve Santos', 'level': 'intermediate_low', 'email': 'eve@example.test'})),
    case('os_add_new_with_the_email_of_a_held_unclaimed_player_add_anyway', 'os_eve_on_s9',
         step('POST', '/api/sessions/%s/roster' % S1,
              {'operationId': op(20), 'name': 'Eve Santos', 'level': 'intermediate_low', 'email': 'eve@example.test', 'allowOtherSession': True})),
    case('os_add_saved_retry_after_add_anyway_is_not_checked_again', 'os_ben_on_s9',
         add_saved(S1, 21, allowOtherSession=True), add_saved(S1, 21)),
    # Give slot has no one-session check in the TypeScript (giveSlot promotes the waiter without place): it passes.
    case('os_give_slot_to_a_player_held_elsewhere', 'os_ben_waitlisted_on_s1_and_on_s9',
         step('POST', '/api/sessions/%s/waitlist/%s/slot' % (S1, os_id('a3300000', 2)), {'operationId': op(22)})),
]

# ---- roster: the burst batch -------------------------------------------------------------------------------------------------------

def batch(*ops):
    return step('POST', '/api/sessions/%s/roster/batch' % S1, {'operations': list(ops)})


def accept(n, **flags):
    return dict({'op': 'acceptRequest', 'operationId': op(n), 'requestId': ANN_REQUEST_S1, 'level': 'intermediate_low'}, **flags)


def batch_add(n, **flags):
    return dict({'op': 'add', 'source': 'saved', 'operationId': op(n), 'clubPlayerId': BEN_CP, 'level': 'intermediate_low'}, **flags)


ROSTER = [
    case('os_batch_add_saved_held_refuses_the_whole_batch', 'os_ben_on_s9',
         batch({'op': 'add', 'source': 'saved', 'operationId': op(40), 'clubPlayerId': 'c6000000-0000-4000-8000-000000000001', 'level': 'intermediate_low'},
               batch_add(41))),
    case('os_batch_add_saved_held_add_anyway', 'os_ben_on_s9', batch(batch_add(42, allowOtherSession=True))),
    case('os_batch_add_directory_held', 'os_ben_on_s9',
         batch({'op': 'add', 'source': 'directory', 'operationId': op(43), 'playerId': BEN, 'level': 'intermediate_low'})),
    case('os_batch_add_new_held_add_anyway', 'os_eve_on_s9',
         batch({'op': 'add', 'operationId': op(44), 'name': 'Eve Santos', 'level': 'intermediate_low', 'email': 'eve@example.test', 'allowOtherSession': True})),
    case('os_batch_accept_request_held_since_before_it', 'os_ann_on_s9_before_her_request', batch(accept(45))),
    case('os_batch_accept_request_held_since_before_it_add_anyway', 'os_ann_on_s9_before_her_request', batch(accept(46, allowOtherSession=True))),
    case('os_batch_accept_request_held_only_since_after_it', 'os_ann_on_s9_after_her_request', batch(accept(47))),
]

# ---- requests: confirm a join request, and the Auto Queue court fill -------------------------------------------------------------------

def confirm(n, **flags):
    return step('POST', '/api/join-requests/%s/confirm' % ANN_REQUEST_S1, dict({'operationId': op(n), 'level': 'intermediate_low'}, **flags))


FILL_REDACT = {'match_court_usage': ['id', 'acquire_operation_id']}

REQUESTS = [
    case('os_confirm_request_held_since_before_it', 'os_ann_on_s9_before_her_request', confirm(60)),
    case('os_confirm_request_held_since_before_it_add_anyway', 'os_ann_on_s9_before_her_request', confirm(61, allowOtherSession=True)),
    case('os_confirm_request_held_only_since_after_it', 'os_ann_on_s9_after_her_request', confirm(62)),
    case('os_fill_courts_leaves_a_match_with_a_player_playing_elsewhere_waiting', 'os_s3_waiting_matches_auto_ben_playing_at_lapsed',
         step('POST', '/api/sessions/%s/court-fill' % S3, {'courtIds': [COURT_S3_1, COURT_S3_2]}), redact=FILL_REDACT),
    case('os_fill_mode_auto_leaves_a_match_with_a_player_playing_elsewhere_waiting', 'os_s3_waiting_matches_ben_playing_at_lapsed',
         step('PATCH', '/api/sessions/%s/court-fill' % S3, {'mode': 'auto'}), redact=FILL_REDACT),
]

# ---- match: put on court, start and substitute with a player on court at another club ---------------------------------------------

MATCH_2 = 'a4000000-0000-4000-8000-000000000002'  # Ann (a7..22) v Ben (a7..23), waiting
MATCH_1 = 'a4000000-0000-4000-8000-000000000001'

MATCH = [
    case('os_place_refused_with_a_player_playing_at_another_club', 'os_s3_waiting_matches_ben_playing_at_lapsed',
         step('POST', '/api/sessions/%s/matches/%s/place' % (S3, MATCH_2), {'operationId': op(80), 'courtIds': [COURT_S3_1]})),
    case('os_start_refused_with_a_player_playing_at_another_club', 'os_s3_waiting_matches_ben_playing_at_lapsed',
         step('POST', '/api/sessions/%s/matches/%s/start' % (S3, MATCH_2), {'operationId': op(81), 'courtIds': [COURT_S3_1]})),
    case('os_place_another_match_while_a_player_plays_elsewhere', 'os_s3_waiting_matches_ben_playing_at_lapsed',
         step('POST', '/api/sessions/%s/matches/%s/place' % (S3, MATCH_1), {'operationId': op(83), 'courtIds': [COURT_S3_1]})),
    case('os_substitute_in_a_player_playing_at_another_club', 'os_play_ben_playing_at_lapsed',
         step('POST', '/api/sessions/%s/matches/%s/substitution' % (S3, MATCH_1),
              {'operationId': op(84), 'outId': 'a7000000-0000-4000-8000-000000000021', 'inId': 'a7000000-0000-4000-8000-000000000023'})),
]

# ---- pubjoin: the Player's own join --------------------------------------------------------------------------------------------------

def join(slug='prep-open', who=GIL, body=None):
    return step('POST', '/api/public-sessions/%s/join' % slug, body or {}, who=who, headers=ORIGIN)


JOIN_REDACT = {'session_join_requests': ['id'], 'session_players': ['id', 'assessment_operation_id'], 'session_waitlist': ['id'],
               'club_assessments': ['source_operation_id', 'supersedes_operation_id', 'session_player_id'], 'player_notifications': ['source_id']}

PUBJOIN = [
    case('os_join_declined_while_in_another_clubs_session', 'os_gil_on_s9', join()),
    case('os_join_declined_while_waitlisted_in_another_clubs_session', 'os_gil_waitlisted_on_s9', join()),
    case('os_join_declined_while_asking_another_clubs_session', 'os_gil_asked_s9', join()),
    case('os_join_declined_without_a_link_when_that_page_was_removed', 'os_gil_on_s9_page_removed', join()),
    case('os_join_declined_names_the_earliest_hold', 'os_gil_asked_s9_and_s7', join()),
    case('os_join_be_waitlisted_declined_too', 'os_gil_on_s9', join(body={'placement': 'waitlist'})),
    case('os_join_allowed_when_nothing_overlaps', 'os_gil_on_s9_touching', dict(join(), redact=['requestId']), redact=JOIN_REDACT),
    case('os_join_allowed_when_the_other_session_is_cancelled', 'os_gil_on_s9_cancelled', dict(join(), redact=['requestId']), redact=JOIN_REDACT),
    case('os_join_as_a_member_declined_while_in_another_clubs_session', 'os_ben_member_on_s9', join(who=BEN_SUBJECT)),
    # Two joins by one Player at the same instant to two clubs' sessions at overlapping times (Smash Club's S1 and Other Club's S9): the
    # Player's join lock lets exactly one through, and the other is declined by the request the first made. Which one wins is not
    # decided, so the declined answer's text and slug (they name the winner's club and session) and the session of the request are hidden.
    case('os_join_two_overlapping_sessions_at_once', 'base',
         {'parallel': [join(), join('other-prepared')], 'redact': ['requestId', 'error.fields.heldJoin', 'error.fields.heldJoinSlug'],
          'redactOptional': True},
         redact={'session_join_requests': ['id', 'session_id']}),
]

GIL_ON_S9 = GIL_IN_OTHER_CLUB + [roster(10, OTHER, S9, os_id('c6000000', 10), GIL_PLAYER, 'Gil Gomez')]
PUBJOIN_SCENARIOS = {
    'os_gil_on_s9': GIL_ON_S9,
    'os_gil_waitlisted_on_s9': GIL_IN_OTHER_CLUB + [waitlist(10, OTHER, S9, os_id('c6000000', 10))],
    'os_gil_asked_s9': [request(10, OTHER, S9, 'Gil Gomez', GIL_PLAYER)],
    'os_gil_on_s9_page_removed': GIL_ON_S9 + [
        'INSERT INTO session_publications (id, club_id, session_id, public_key, state, details_projection, participants_projection, deleted_at, '
        "last_synced_at, created_at, updated_at) VALUES ('a3900000-0000-4000-8000-000000000909', %s, %s, 'goneGoneGoneGone09', 'deleted', '{}', '[]', "
        '%s, %s, %s, %s)' % (q(OTHER), q(S9), t('2026-11-19 02:00:00'), t('2026-11-19 02:00:00'), t('2026-11-19 02:00:00'), t('2026-11-19 02:00:00'))],
    # Asked Lapsed Club's S7 earlier than Other Club's S9: the earlier request words the decline.
    'os_gil_asked_s9_and_s7': [request(10, OTHER, S9, 'Gil Gomez', GIL_PLAYER, asked='2026-11-18 12:00:00'),
                               request(11, LAPSED, S7, 'Gil Gomez', GIL_PLAYER, asked='2026-11-18 11:00:00')],
    'os_gil_on_s9_touching': GIL_ON_S9 + [times(S9, '2026-11-20 05:00:00', '2026-11-20 09:00:00')],
    'os_gil_on_s9_cancelled': GIL_ON_S9 + [state(S9, 'cancelled')],
}


# ---- othersession: the warning asked before an add or a confirm ---------------------------------------------------------------------

def ask(body, session=S1, who=QM, **extra):
    return step('POST', '/api/sessions/%s/roster/other-session' % session, body, who=who, **extra)


OTHERSESSION = [
    case('os_saved_player_held_by_another_club', 'os_ben_on_s9', ask({'clubPlayerId': BEN_CP})),
    case('os_saved_player_not_held', 'base', ask({'clubPlayerId': BEN_CP})),
    case('os_saved_player_on_this_session_only', 'os_ben_on_s1', ask({'clubPlayerId': BEN_CP})),
    case('os_saved_player_waitlisted_elsewhere', 'os_ben_waitlisted_on_s9', ask({'clubPlayerId': BEN_CP})),
    case('os_saved_player_asked_elsewhere', 'os_ben_asked_s9', ask({'clubPlayerId': BEN_CP})),
    case('os_saved_player_released_elsewhere', 'os_ben_released_on_s9', ask({'clubPlayerId': BEN_CP})),
    case('os_saved_player_no_show_elsewhere', 'os_ben_no_show_on_s9', ask({'clubPlayerId': BEN_CP})),
    case('os_saved_player_elsewhere_cancelled', 'os_ben_on_s9_cancelled', ask({'clubPlayerId': BEN_CP})),
    case('os_saved_player_elsewhere_completed', 'os_ben_on_s9_completed', ask({'clubPlayerId': BEN_CP})),
    case('os_saved_player_elsewhere_touching_times', 'os_ben_on_s9_touching', ask({'clubPlayerId': BEN_CP})),
    case('os_live_session_other_ended_before_now', 'os_ben_on_s9_ended_before_now', ask({'clubPlayerId': BEN_CP}, session=S3)),
    case('os_live_session_other_until_after_now', 'os_ben_on_s9_until_after_now', ask({'clubPlayerId': BEN_CP}, session=S3)),
    case('os_guest_is_never_held', 'os_ben_on_s9', ask({'clubPlayerId': HAL_CP})),
    case('os_unknown_saved_player', 'os_ben_on_s9', ask({'clubPlayerId': 'c6000000-0000-4000-8000-0000000000ff'})),
    case('os_another_clubs_saved_player', 'os_ben_on_s9', ask({'clubPlayerId': os_id('c6000000', 1)})),
    case('os_unclaimed_saved_player_held_through_the_shared_entry', 'os_una_on_s9', ask({'clubPlayerId': 'c6000000-0000-4000-8000-000000000005'})),
    case('os_directory_registered_player', 'os_ben_on_s9', ask({'playerId': BEN})),
    case('os_directory_shared_entry', 'os_una_on_s9', ask({'playerId': UNA_ENTRY})),
    case('os_email_of_a_registered_player', 'os_ben_on_s9', ask({'email': '  Ben@Example.test '})),
    case('os_email_of_an_unclaimed_player', 'os_eve_on_s9', ask({'email': 'eve@example.test'})),
    case('os_email_nobody_has', 'os_ben_on_s9', ask({'email': 'nobody@example.test'})),
    case('os_email_malformed', 'os_ben_on_s9', ask({'email': 'not an email'})),
    case('os_social_link_of_an_unclaimed_player', 'os_una_has_a_link_and_is_on_s9', ask({'socialLink': 'facebook.com/una'})),
    case('os_social_link_wins_over_the_email', 'os_ben_on_s9', ask({'socialLink': 'facebook.com/nobody', 'email': 'ben@example.test'})),
    case('os_social_link_not_a_link_falls_back_to_the_email', 'os_ben_on_s9', ask({'socialLink': '???', 'email': 'ben@example.test'})),
    case('os_request_held_since_before_it', 'os_ann_on_s9_before_her_request', ask({'requestId': ANN_REQUEST_S1})),
    case('os_request_held_only_since_after_it', 'os_ann_on_s9_after_her_request', ask({'requestId': ANN_REQUEST_S1})),
    case('os_request_from_the_waitlist', 'os_ann_on_s9_before_her_request', ask({'requestId': ANN_FROM_WAITLIST_S2}, session=S2)),
    case('os_request_of_another_session', 'os_ann_on_s9_before_her_request', ask({'requestId': ANN_REQUEST_S1}, session=S3)),
    case('os_request_unknown', 'base', ask({'requestId': 'a3400000-0000-4000-8000-0000000000ff'})),
    case('os_request_wins_over_the_saved_player', 'os_ann_on_s9_after_her_request', ask({'requestId': ANN_REQUEST_S1, 'clubPlayerId': ANN_CP})),
    case('os_saved_player_wins_over_the_email', 'os_ben_on_s9', ask({'clubPlayerId': HAL_CP, 'email': 'ben@example.test'})),
    case('os_nobody_named', 'os_ben_on_s9', ask({})),
    case('os_values_that_are_not_text_are_none', 'os_ben_on_s9', ask({'clubPlayerId': 5, 'email': ['ben@example.test']})),
    case('os_body_not_json', 'base', ask(None, rawBody='nope')),
    case('os_unknown_session', 'base', ask({'clubPlayerId': BEN_CP}, session='a3000000-0000-4000-8000-0000000000ff')),
    case('os_another_clubs_session', 'os_ben_on_s9', ask({'clubPlayerId': BEN_CP}, session=S9)),
    case('os_lapsed_club_without_access', 'base', ask({'clubPlayerId': LARRY_CP}, session=S7, who=LAPSED_QM)),
    case('os_lapsed_club_live_session_started_under_a_term', 'base', ask({'clubPlayerId': LARRY_CP}, session=S8, who=LAPSED_QM)),
    case('os_signed_out', 'base', ask({'clubPlayerId': BEN_CP}, who=None)),
]

OTHERSESSION_SNAPSHOT = [
    {'name': 'queue_sessions', 'sql': 'SELECT id, state, revision::text AS revision, queue_revision::text AS queue_revision, updated_at FROM queue_sessions ORDER BY id'},
    {'name': 'session_players', 'sql': 'SELECT id, session_id, club_player_id, released_at, revision::text AS revision, updated_at FROM session_players ORDER BY id'},
    {'name': 'session_waitlist', 'sql': 'SELECT id, session_id, club_player_id, revision::text AS revision, updated_at FROM session_waitlist ORDER BY id'},
    {'name': 'session_join_requests', 'sql': 'SELECT id, session_id, status, revision::text AS revision, updated_at FROM session_join_requests ORDER BY id'},
    {'name': 'club_players', 'sql': 'SELECT id, club_id, player_id, revision::text AS revision, updated_at FROM club_players ORDER BY id'},
    {'name': 'shared_player_entries', 'sql': 'SELECT rtr_id, social_key, revision::text AS revision, updated_at FROM shared_player_entries ORDER BY rtr_id'},
]


def scenarios_for(cases, extra, base_doc):
    names = {c['scenario'] for c in cases}
    out = {}
    for name in sorted(names):
        if name in base_doc['scenarios'] and not name.startswith('os_'):
            continue
        if name in extra:
            out[name] = extra[name]
        elif name in COMMON:
            out[name] = COMMON[name]
        else:
            raise SystemExit('no scenario ' + name)
    return out


def write(path, doc):
    with open(path, 'w') as f:
        json.dump(doc, f, indent=1)
        f.write('\n')


def append(group, cases, extra=None):
    path = os.path.join(TESTDATA, group + '.cases.json')
    with open(path) as f:
        doc = json.load(f)
    doc['scenarios'] = {k: v for k, v in doc['scenarios'].items() if not k.startswith('os_')}
    doc['cases'] = [c for c in doc['cases'] if not c['name'].startswith('os_')]
    doc['scenarios'].update(scenarios_for(cases, extra or {}, doc))
    doc['cases'] += cases
    write(path, doc)
    return doc


with open(os.path.join(TESTDATA, 'rosterops.cases.json')) as f:
    ros = json.load(f)
append('rosterops', ROSTEROPS, {
    # Both warnings at once: S1 restricted to beginners (the rosterops scenario s1_beginners) and Ben held by S9.
    'os_ben_on_s9_s1_beginners': ros['scenarios']['s1_beginners'] + BEN_ON_S9,
})

append('roster', ROSTER)

with open(os.path.join(TESTDATA, 'requests.cases.json')) as f:
    req = json.load(f)
append('requests', REQUESTS, {
    'os_s3_waiting_matches_auto_ben_playing_at_lapsed': req['scenarios']['s3_waiting_matches_auto'] + BEN_S3_ACCOUNT + BEN_PLAYING_AT_LAPSED,
    'os_s3_waiting_matches_ben_playing_at_lapsed': req['scenarios']['s3_waiting_matches'] + BEN_S3_ACCOUNT + BEN_PLAYING_AT_LAPSED,
})

with open(os.path.join(TESTDATA, 'match.cases.json')) as f:
    mat = json.load(f)
append('match', MATCH, {
    'os_s3_waiting_matches_ben_playing_at_lapsed': mat['scenarios']['s3_waiting_matches'] + BEN_S3_ACCOUNT + BEN_PLAYING_AT_LAPSED,
    'os_play_ben_playing_at_lapsed': mat['scenarios']['play'] + BEN_S3_ACCOUNT + BEN_PLAYING_AT_LAPSED,
})

with open(os.path.join(TESTDATA, 'pubjoin.cases.json')) as f:
    pub = json.load(f)
PUBJOIN_SCENARIOS['os_ben_member_on_s9'] = pub['scenarios']['ben_is_a_member'] + BEN_ON_S9
append('pubjoin', PUBJOIN, PUBJOIN_SCENARIOS)

# The new group: same seed, clock and app as the other Queue groups.
other_doc = {
    'now': ros['now'],
    'app': 'club',
    'seed': 'queue.seed.sql',
    'scenarios': {'base': []},
    'snapshot': OTHERSESSION_SNAPSHOT,
    'snapshotDiff': True,
    'cases': [],
}
other_doc['scenarios'].update(scenarios_for(OTHERSESSION, {}, {'scenarios': {'base': []}}))
other_doc['cases'] = OTHERSESSION
write(os.path.join(TESTDATA, 'othersession.cases.json'), other_doc)
