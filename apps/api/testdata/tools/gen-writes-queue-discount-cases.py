#!/usr/bin/env python3
"""Writes apps/api/internal/queuewrites/testdata/discount.cases.json: one player's discount on payments (#1215, D-2026-12-15-03):
POST /api/sessions/{sessionId}/payments/discount (setPlayerDiscount in packages/db/src/queue/financials.ts, playerDiscountSchema in
packages/schema/src/player-discount.ts), and what a discount changes in the other money writes: a paid tick and Mark all paid record the
player's own amount due, a session refund and Reject and refund pay back a legacy mark at it, and Approve of a slot transfer reads the
sender's own amount due and moves the discount to the recipient. GET .../payments steps show the result as the Queue Master reads it.

Run it, then the capture with the server zone fixed, as the servers run:
  TZ=UTC ROTRA_CAPTURE_DB_URL=... node .../vitest.mjs run --config apps/api/testdata/tools/vitest.capture.config.mjs \\
    apps/api/testdata/tools/capture-writes-queue.test.mjs -t discount
Usage: python3 apps/api/testdata/tools/gen-writes-queue-discount-cases.py

The scenarios are the transfers group's (its helpers and scenarios are read from gen-writes-queue-transfers-cases.py, as the approve group
does). Session 3 (live: Hal, Ivy and Jo) has a custom ₱900 a head or the break-even of ₱994; session 6 (prepared) is the transfer night.
"""
import json
import os

HERE = os.path.dirname(__file__)
SRC = open(os.path.join(HERE, 'gen-writes-queue-transfers-cases.py')).read()
# the helpers and the scenarios of the transfers group, up to its routes (no case of it is kept)
exec(compile(SRC[:SRC.index('# ---------------------------------------------------------------- the routes')], 'transfers-scenarios', 'exec'))
OUT = os.path.join(HERE, '../../internal/queuewrites/testdata/discount.cases.json')
cases.clear()
LAPSED_CP = CP(20)


# ---------------------------------------------------------------- scenarios of this group
def disc(entry_id, kind, value):
    return [f"UPDATE session_players SET discount_type = '{kind}', discount_value = {value} WHERE id = '{entry_id}'"]


def legacy_mark(session, entry_id, op):
    return ["INSERT INTO session_payment_marks (session_id, session_player_id, club_id, amount_minor, currency, marked_at, source_operation_id, actor_club_id, device_id) VALUES "
            f"('{session}', '{entry_id}', '{CLUB1}', NULL, 'PHP', TIMESTAMPTZ '2026-11-19 01:00:00+00', '{OP(op)}', '{CLUB1}', NULL)"]


CANCEL3 = [f"UPDATE queue_sessions SET state = 'cancelled', started_at = NULL, cancelled_at = {NOW}, cancel_reason = 'Rain' WHERE id = '{S[3]}'"]
SCEN['d3_custom_hal'] = sql(EST_S3_CUSTOM, disc(HAL3, 'fixed', 10000))
SCEN['d3_custom_hal_percent'] = sql(EST_S3_CUSTOM, disc(HAL3, 'percent', 20))
SCEN['d3_even_hal_paid'] = sql(EST_S3_EVEN, mark(S[3], HAL3, 120000, 901), disc(HAL3, 'percent', 25))
SCEN['d3_custom_three'] = sql(EST_S3_CUSTOM, disc(HAL3, 'fixed', 10000), disc(IVY3, 'percent', 33), disc(JO3, 'fixed', 90000))
SCEN['d3_no_fee_hal'] = sql(disc(HAL3, 'fixed', 10000))
SCEN['d3_even_hal_free'] = sql(EST_S3_EVEN, ["UPDATE session_players SET is_free = true WHERE id = '%s'" % HAL3])
SCEN['d3_lower_fee_hal'] = sql(estimate(S[3], 35000, 6000, 'custom', 5000), disc(HAL3, 'fixed', 10000))
SCEN['d3_cancelled_legacy_hal'] = sql(EST_S3_CUSTOM, legacy_mark(S[3], HAL3, 903), disc(HAL3, 'percent', 50), CANCEL3)
SCEN['d3_cancelled_paid_hal'] = sql(EST_S3_CUSTOM, mark(S[3], HAL3, 90000, 901), disc(HAL3, 'fixed', 30000), CANCEL3)
SCEN['d3_completed'] = SCEN['s3_even_completed']
SCEN['d6_ann_discounted_pending'] = sql(BASE6, disc(ANN6, 'fixed', 40000), transfer(1, S[6], ANN6, ANN, PL(1), PL(5)))
# to Gil Gomez (registered, not saved by the club), as the approve group does
SCEN['d6_ann_discounted_to_gil'] = sql(BASE6, disc(ANN6, 'fixed', 40000), transfer(1, S[6], ANN6, ANN, PL(1), PL(6)))
SCEN['d6_ann_percent_to_gil'] = sql(BASE6, disc(ANN6, 'percent', 50), transfer(1, S[6], ANN6, ANN, PL(1), PL(6)))
SCEN['d6_cy_discounted_to_gil'] = sql(BASE6, disc(CY6, 'percent', 10), transfer(3, S[6], CY6, CY, PL(3), PL(6)))
SCEN['d6_ann_legacy_pending'] = sql(EST6, ROSTER6, WAIT6, mark(S[6], BEN6, 90000, 912), legacy_mark(S[6], ANN6, 911), disc(ANN6, 'percent', 50),
                                    transfer(1, S[6], ANN6, ANN, PL(1), PL(5)))
SCEN['d6_approved_gil_discounted'] = sql(SCEN['t6_approved'], disc(GIL6, 'fixed', 10000))


# ---------------------------------------------------------------- the routes
def discount(session, op, player, value, who=SMASH, **kw):
    body = {}
    if op is not None:
        body['operationId'] = op
    if player is not None:
        body['clubPlayerId'] = player
    if value != '__omit__':
        body['discount'] = value
    return req('POST', f'/api/sessions/{session}/payments/discount', body, who=who, **kw)


def raw_discount(session, raw, who=SMASH, **kw):
    return req('POST', f'/api/sessions/{session}/payments/discount', rawBody=raw, who=who, **kw)


def fixed(value):
    return {'type': 'fixed', 'value': value}


def percent(value):
    return {'type': 'percent', 'value': value}


def payments(session, who=SMASH, **kw):
    return req('GET', f'/api/sessions/{session}/payments', who=who, **kw)


def batch(session, op, marks, who=SMASH, **kw):
    return req('POST', f'/api/sessions/{session}/payments', {'operationId': op, 'marks': marks}, who=who, **kw)


def tick(player, paid=True):
    return {'clubPlayerId': player, 'paid': paid}


def free(session, op, player, value, who=SMASH, **kw):
    return req('POST', f'/api/sessions/{session}/payments/free', {'operationId': op, 'clubPlayerId': player, 'free': value}, who=who, **kw)


def amount(session, op, player, minor, who=SMASH, **kw):
    return req('POST', f'/api/sessions/{session}/payments/amount', {'operationId': op, 'clubPlayerId': player, 'amountMinor': minor}, who=who, **kw)


def mark_all(session, op, who=SMASH, **kw):
    return req('POST', f'/api/sessions/{session}/payments/mark-all', {'operationId': op}, who=who, **kw)


def refund(session, player, expected, who=SMASH, **kw):
    return req('POST', f'/api/sessions/{session}/payments/refunds', {'sessionPlayerId': player, 'expectedAmountMinor': expected}, who=who, **kw)


def approve(session, transfer_id, waiver='__omit__', who=SMASH, **kw):
    body = {'level': 'intermediate_low'}
    if waiver != '__omit__':
        body['expectedWaiverMinor'] = waiver
    return req('POST', f'/api/sessions/{session}/requests/transfers/{transfer_id}/approve', body, who=who, **kw)


def refund_transfer(session, transfer_id, expected, who=SMASH, **kw):
    return req('POST', f'/api/sessions/{session}/requests/transfers/{transfer_id}/refund', {'expectedRefundMinor': expected}, who=who, **kw)


# ================================================================ the discount route: who and what is asked
case('disc_signed_out', discount(S[3], OP(1), HAL, fixed(10000), who=None), 's3_custom')
case('disc_body_not_json', raw_discount(S[3], 'nope'), 's3_custom')
case('disc_operation_missing', discount(S[3], None, HAL, fixed(10000)), 's3_custom')
case('disc_operation_not_a_uuid', discount(S[3], 'nope', HAL, fixed(10000)), 's3_custom')
case('disc_operation_is_checked_before_the_player', discount(S[3], 'nope', 'nope', 'x'), 's3_custom')
case('disc_operation_is_checked_before_the_session', discount(UNKNOWN, 'nope', HAL, fixed(10000)), 's3_custom')
case('disc_player_missing', discount(S[3], OP(1), None, fixed(10000)), 's3_custom')
case('disc_player_not_a_uuid', discount(S[3], OP(1), 'nope', fixed(10000)), 's3_custom')
case('disc_player_is_checked_before_the_session', discount(UNKNOWN, OP(1), 'nope', fixed(10000)), 's3_custom')
case('disc_unknown_session', discount(UNKNOWN, OP(1), HAL, fixed(10000)), 's3_custom')
case('disc_the_session_is_checked_before_the_discount', discount(UNKNOWN, OP(1), HAL, 'x'), 's3_custom')
case('disc_the_lapsed_club_live_session', discount(S[8], OP(1), LAPSED_CP, None, who=LAPSED), 'base')
case('disc_the_lapsed_club_prepared_session', discount(S[7], OP(1), LAPSED_CP, None, who=LAPSED), 'base')
case('disc_unknown_player', discount(S[3], OP(1), CP(99), fixed(10000)), 's3_custom')
case('disc_a_saved_player_not_in_the_session', discount(S[3], OP(1), ANN, fixed(10000)), 's3_custom')
case('disc_a_released_player', discount(S[3], OP(1), HAL, fixed(10000)), 's3_even_hal_released')
case('disc_a_no_show', discount(S[3], OP(1), HAL, fixed(10000)), 's3_even_hal_no_show')
case('disc_the_player_is_checked_before_the_discount', discount(S[3], OP(1), HAL, 'x'), 's3_even_hal_released')
for state in ('cancelled', 'invalid', 'finalizing'):
    case(f'disc_a_{state}_session', discount(S[3], OP(1), HAL, fixed(10000)), f's3_even_{state}')
case('disc_a_completed_session', [discount(S[3], OP(1), HAL, fixed(10000)), payments(S[3])], 'd3_completed')

# ================================================================ the discount route: the value
case('disc_missing', discount(S[3], OP(1), HAL, '__omit__'), 's3_custom')
case('disc_text', discount(S[3], OP(1), HAL, 'ten'), 's3_custom')
case('disc_a_number', discount(S[3], OP(1), HAL, 10000), 's3_custom')
case('disc_a_boolean', discount(S[3], OP(1), HAL, True), 's3_custom')
case('disc_a_list', discount(S[3], OP(1), HAL, [fixed(10000)]), 's3_custom')
case('disc_an_empty_object', discount(S[3], OP(1), HAL, {}), 's3_custom')
case('disc_type_unknown', discount(S[3], OP(1), HAL, {'type': 'amount', 'value': 10000}), 's3_custom')
case('disc_type_upper_case', discount(S[3], OP(1), HAL, {'type': 'FIXED', 'value': 10000}), 's3_custom')
case('disc_type_is_checked_before_the_value', discount(S[3], OP(1), HAL, {'type': 'amount', 'value': 'x'}), 's3_custom')
case('disc_value_missing', discount(S[3], OP(1), HAL, {'type': 'fixed'}), 's3_custom')
case('disc_value_text', discount(S[3], OP(1), HAL, {'type': 'fixed', 'value': '10000'}), 's3_custom')
case('disc_value_null', discount(S[3], OP(1), HAL, {'type': 'percent', 'value': None}), 's3_custom')
case('disc_value_beyond_a_double', raw_discount(S[3], json.dumps({'operationId': OP(1), 'clubPlayerId': HAL})[:-1] + ', "discount": {"type": "fixed", "value": 1e400}}'), 's3_custom')
case('disc_percent_beyond_a_double', raw_discount(S[3], json.dumps({'operationId': OP(1), 'clubPlayerId': HAL})[:-1] + ', "discount": {"type": "percent", "value": 1e400}}'), 's3_custom')
case('disc_percent_over_100', discount(S[3], OP(1), HAL, percent(101)), 's3_custom')
case('disc_percent_below_0', discount(S[3], OP(1), HAL, percent(-1)), 's3_custom')
case('disc_percent_a_fraction', discount(S[3], OP(1), HAL, percent(12.5)), 's3_custom')
case('disc_percent_100', [discount(S[3], OP(1), HAL, percent(100), snapshot=True), payments(S[3])], 's3_custom')
case('disc_percent_written_as_a_float', discount(S[3], OP(1), HAL, percent(20.0)), 's3_custom')
case('disc_fixed_not_whole_pesos', discount(S[3], OP(1), HAL, fixed(10050)), 's3_custom')
case('disc_fixed_zero', discount(S[3], OP(1), HAL, fixed(0)), 's3_custom')
case('disc_fixed_below_zero', discount(S[3], OP(1), HAL, fixed(-10000)), 's3_custom')
case('disc_fixed_a_fraction', discount(S[3], OP(1), HAL, fixed(100.5)), 's3_custom')
case('disc_fixed_over_the_fee', discount(S[3], OP(1), HAL, fixed(90100)), 's3_custom')
case('disc_fixed_beyond_a_safe_integer', discount(S[3], OP(1), HAL, fixed(9007199254740993)), 's3_custom')
case('disc_fixed_the_whole_fee', [discount(S[3], OP(1), HAL, fixed(90000), snapshot=True), payments(S[3])], 's3_custom')
case('disc_fixed_over_a_break_even_fee', discount(S[3], OP(1), HAL, fixed(99500)), 's3_even')
case('disc_extra_fields_are_dropped', discount(S[3], OP(1), HAL, {'type': 'fixed', 'value': 10000, 'note': 'friend'}), 's3_custom')
case('disc_no_fee_set', discount(S[3], OP(1), HAL, fixed(10000)), 's3_no_fee')
case('disc_no_fee_set_percent', discount(S[3], OP(1), HAL, percent(20)), 's3_no_fee')
case('disc_no_fee_set_the_percent_is_checked_first', discount(S[3], OP(1), HAL, percent(101)), 's3_no_fee')
case('disc_no_fee_set_zero_percent_is_no_discount', discount(S[3], OP(1), HAL, percent(0)), 's3_no_fee')
case('disc_no_fee_set_removing_one_that_is_there', [discount(S[3], OP(1), HAL, None, snapshot=True), payments(S[3])], 'd3_no_fee_hal')

# ================================================================ the discount route: set, change and clear
case('disc_set_fixed', [discount(S[3], OP(1), HAL, fixed(10000), snapshot=True), payments(S[3])], 's3_custom')
case('disc_set_percent', [discount(S[3], OP(1), HAL, percent(20), snapshot=True), payments(S[3])], 's3_custom')
case('disc_set_percent_rounds_up_to_a_peso', [discount(S[3], OP(1), HAL, percent(25), snapshot=True), payments(S[3])], 's3_even')
case('disc_set_on_a_paid_player_keeps_the_amount_received', [discount(S[3], OP(1), HAL, fixed(30000), snapshot=True), payments(S[3])], 's3_even_hal_paid')
case('disc_change_fixed_to_percent', [discount(S[3], OP(1), HAL, percent(20), snapshot=True), payments(S[3])], 'd3_custom_hal')
case('disc_change_the_value', discount(S[3], OP(1), HAL, fixed(20000)), 'd3_custom_hal')
case('disc_clear', [discount(S[3], OP(1), HAL, None, snapshot=True), payments(S[3])], 'd3_custom_hal')
case('disc_zero_percent_clears', discount(S[3], OP(1), HAL, percent(0)), 'd3_custom_hal')
case('disc_the_same_value_changes_nothing', discount(S[3], OP(1), HAL, fixed(10000)), 'd3_custom_hal')
case('disc_the_same_percent_changes_nothing', discount(S[3], OP(1), HAL, percent(20)), 'd3_custom_hal_percent')
case('disc_clear_with_none_set_changes_nothing', discount(S[3], OP(1), HAL, None), 's3_custom')
case('disc_set_twice', [discount(S[3], OP(1), HAL, fixed(10000), snapshot=True), discount(S[3], OP(1), HAL, fixed(10000))], 's3_custom')
case('disc_set_then_clear', [discount(S[3], OP(1), HAL, fixed(10000), snapshot=True), discount(S[3], OP(2), HAL, None)], 's3_custom')
case('disc_three_players', [discount(S[3], OP(1), HAL, fixed(10000)), discount(S[3], OP(2), IVY, percent(33)), discount(S[3], OP(3), JO, fixed(90000), snapshot=True),
                            payments(S[3])], 's3_even')
case('disc_a_free_player_keeps_it', [discount(S[3], OP(1), HAL, fixed(10000), snapshot=True), payments(S[3])], 'd3_even_hal_free')
case('disc_a_fee_lowered_under_the_discount_owes_nothing', payments(S[3]), 'd3_lower_fee_hal')
case('disc_a_fee_lowered_under_the_discount_refuses_the_same_value', discount(S[3], OP(1), HAL, fixed(10000)), 'd3_lower_fee_hal')
case('disc_the_same_value_twice_at_once', {'parallel': [discount(S[3], OP(1), HAL, fixed(10000)), discount(S[3], OP(2), HAL, fixed(10000))], 'snapshot': True}, 's3_custom')

# ================================================================ the discount route: a slot with a payment history
case('disc_a_slot_that_came_by_transfer', discount(S[6], OP(1), CP(40), fixed(10000)), 't6_approved')
case('disc_a_slot_that_came_by_transfer_the_same_value', discount(S[6], OP(1), CP(40), fixed(10000)), 'd6_approved_gil_discounted')
case('disc_a_slot_that_came_by_transfer_cleared', discount(S[6], OP(1), CP(40), None), 'd6_approved_gil_discounted')
case('disc_a_refunded_player', discount(S[6], OP(1), ANN, fixed(10000)), 't6_refunded_live')
case('disc_a_sender_with_a_pending_transfer', [discount(S[6], OP(1), ANN, fixed(10000), snapshot=True), payments(S[6])], 't6_pending_one')

# ================================================================ the other money writes with a discount
case('tick_records_the_players_own_amount', [batch(S[3], OP(2), [tick(HAL), tick(IVY)], snapshot=True), payments(S[3])], 'd3_custom_hal')
case('tick_a_percent_discount', batch(S[3], OP(2), [tick(HAL)]), 'd3_custom_hal_percent')
case('tick_a_player_who_owes_nothing_records_zero', [batch(S[3], OP(2), [tick(JO)], snapshot=True), payments(S[3])], 'd3_custom_three')
case('tick_a_discount_over_a_lowered_fee_records_zero', batch(S[3], OP(2), [tick(HAL)]), 'd3_lower_fee_hal')
case('tick_with_no_fee_set_is_still_refused', batch(S[3], OP(2), [tick(HAL)]), 'd3_no_fee_hal')
case('free_a_discounted_player_keeps_the_discount', [free(S[3], OP(2), HAL, True, snapshot=True), payments(S[3])], 'd3_custom_hal')
case('free_a_discounted_paid_player_deletes_the_mark', [free(S[3], OP(2), HAL, True, snapshot=True), payments(S[3])], 'd3_even_hal_paid')
case('unfree_a_discounted_player_owes_their_own_amount', [free(S[3], OP(2), HAL, True), free(S[3], OP(3), HAL, False, snapshot=True), payments(S[3])], 'd3_custom_hal')
case('amount_below_the_players_own_amount_is_partial', [amount(S[3], OP(2), HAL, 50000, snapshot=True), payments(S[3])], 'd3_custom_hal')
case('amount_of_the_players_own_amount_is_paid', [amount(S[3], OP(2), HAL, 80000, snapshot=True), payments(S[3])], 'd3_custom_hal')
case('amount_above_the_players_own_amount_is_paid_with_cash_over', [amount(S[3], OP(2), HAL, 90000, snapshot=True), payments(S[3])], 'd3_custom_hal')
case('mark_all_records_each_players_own_amount', [mark_all(S[3], OP(2), snapshot=True), payments(S[3])], 'd3_custom_three')
case('set_then_tick', [discount(S[3], OP(1), HAL, percent(33)), batch(S[3], OP(2), [tick(HAL)], snapshot=True), payments(S[3])], 's3_even')
case('refund_a_legacy_mark_at_the_players_own_amount', [refund(S[3], HAL3, 45000, snapshot=True), payments(S[3])], 'd3_cancelled_legacy_hal')
case('refund_a_legacy_mark_at_the_session_fee_is_refused', refund(S[3], HAL3, 90000), 'd3_cancelled_legacy_hal')
case('refund_cash_paid_is_refunded_whole', refund(S[3], HAL3, 90000), 'd3_cancelled_paid_hal')
case('disc_on_a_cancelled_session_is_refused', discount(S[3], OP(1), HAL, None), 'd3_cancelled_paid_hal')

# ================================================================ Approve and Reject and refund of a discounted sender's slot
case('approve_a_discounted_sender_paid_in_full', [approve(S[6], TR(1), 0, snapshot=True), payments(S[6])], 'd6_ann_discounted_to_gil')
case('approve_a_discounted_sender_with_the_waiver_of_the_full_fee', approve(S[6], TR(1), 40000), 'd6_ann_discounted_to_gil')
case('approve_a_percent_discounted_sender_who_paid_more', [approve(S[6], TR(1), snapshot=True), payments(S[6])], 'd6_ann_percent_to_gil')
case('approve_an_unpaid_discounted_sender_waives_their_own_amount', [approve(S[6], TR(3), 81000, snapshot=True), payments(S[6])], 'd6_cy_discounted_to_gil')
case('approve_an_unpaid_discounted_sender_with_the_waiver_of_the_full_fee', approve(S[6], TR(3), 90000), 'd6_cy_discounted_to_gil')
case('reject_and_refund_a_discounted_legacy_mark', [refund_transfer(S[6], TR(1), 45000, snapshot=True), payments(S[6])], 'd6_ann_legacy_pending')
case('reject_and_refund_a_discounted_legacy_mark_at_the_session_fee_is_refused', refund_transfer(S[6], TR(1), 90000), 'd6_ann_legacy_pending')
case('reject_and_refund_a_discounted_sender_who_paid_cash', refund_transfer(S[6], TR(1), 50000), 'd6_ann_discounted_pending')

# ---------------------------------------------------------------- write the file
def spec(name):
    return next(x for x in PREP['snapshot'] if x['name'] == name)


SNAPSHOT = [
    spec('session_players'),
    {'name': 'session_payment_marks', 'sql': "SELECT session_id, session_player_id, club_id, amount_minor, currency, marked_at, source_operation_id, actor_club_id, device_id "
     "FROM session_payment_marks ORDER BY session_id, session_player_id"},
    {'name': 'session_payment_refunds', 'sql': "SELECT id, club_id, session_id, session_player_id, reason::text AS reason, slot_transfer_id, amount_minor, currency, refunded_at, "
     "CASE WHEN created_at > TIMESTAMPTZ '2026-11-19 12:00:00+00' THEN 'database now()' ELSE created_at::text END AS created_at FROM session_payment_refunds ORDER BY id"},
    {'name': 'session_slot_transfers', 'sql': "SELECT id, club_id, session_id, sender_session_player_id, sender_club_player_id, sender_player_id, recipient_player_id, "
     "recipient_club_player_id, recipient_session_player_id, recipient_was_waitlisted, status::text AS status, requested_at, decided_at, amount_due_minor, amount_paid_minor, "
     "prior_waived_minor, waived_minor, currency FROM session_slot_transfers ORDER BY id"},
    {'name': 'session_players_discount', 'sql': "SELECT id, discount_type::text AS discount_type, discount_value, updated_at, revision::text AS revision "
     "FROM session_players ORDER BY id"},
]
doc = {'now': PREP['now'], 'app': 'club', 'snapshotDiff': True, 'seed': 'queue.seed.sql', 'scenarios': SCEN, 'snapshot': SNAPSHOT, 'cases': cases}


def tidy(step_):
    for k in [k for k, v in step_.items() if v is None and k != 'who']:
        del step_[k]
    for p in step_.get('parallel', []):
        tidy(p)
    return step_


for c in cases:
    for s in c['steps']:
        tidy(s)
names = [c['name'] for c in cases]
assert len(set(names)) == len(names), [n for n in names if names.count(n) > 1]
# the scenarios of this group only
used = {c['scenario'] for c in cases}
assert used <= set(SCEN), used - set(SCEN)
doc['scenarios'] = {k: v for k, v in SCEN.items() if k in used or k == 'base'}
with open(OUT, 'w') as f:
    json.dump(doc, f, indent=1)
    f.write('\n')
print(len(cases), 'cases')
