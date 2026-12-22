package signedin_test

import (
	"reflect"
	"testing"
	"time"
)

// Plain tests of reads where Go must answer as the TypeScript does; the expected values are read from the
// TypeScript (packages/db/src/player/compare.ts, invite-landing.ts, my-sessions.ts).

// sessionsEnv is the sessions fixture after the capture's reset statements, with the Google sign-in flag on.
func sessionsEnv(t *testing.T) *env {
	t.Helper()
	var cases playerCases
	readJSONFile(t, "sessions.cases.json", &cases)
	e := newEnv(t, cases.Now)
	e.loadSeed(t, "sessions.seed.sql")
	e.relinkPlayers(t, nil)
	e.setup(t, cases.Reset, cases.Scenarios["flag_on"])
	return e
}

func getJSON(t *testing.T, e *env, path, subject string) map[string]any {
	t.Helper()
	r := req{path: path, app: "player"}
	if subject != "" {
		r.bearer = e.accessPass(t, subject)
	}
	rec := e.do(r)
	if rec.Code != 200 {
		t.Fatalf("%s = %d: %s", path, rec.Code, rec.Body.String())
	}
	return decodeJSON(t, rec.Body.Bytes()).(map[string]any)
}

// ---- C2: Compare leaves out the games of not-ranked sessions (D-2026-11-20-02) ----

func TestCompareLeavesOutGamesOfSessionsWithRecordGamesOff(t *testing.T) {
	var cases playerCases
	readJSONFile(t, "pubsession.cases.json", &cases)
	e := newEnv(t, cases.Now)
	e.loadSeed(t, "pubsession.seed.sql")
	e.relinkPlayers(t, nil)
	e.setup(t, cases.Reset)
	const alice, aliceID, benID = "f1000000-0000-4000-8000-000000000001", "d1000000-0000-4000-8000-000000000001", "d1000000-0000-4000-8000-000000000002"
	path := "/api/players/" + benID + "/compare"
	counts := func(body map[string]any) map[string]any { return body["counts"].(map[string]any) }
	compare := func() map[string]any {
		t.Helper()
		return getJSON(t, e, path, alice)["compare"].(map[string]any)
	}

	before := compare()
	all := counts(before)["all"].(float64)
	if all == 0 {
		t.Fatal("the fixture has no shared games of Alice and Ben")
	}
	var session string
	var n int
	if err := e.pool.QueryRow(e.ctx, `SELECT session_id::text, count(*)::int FROM public.rotra_player_compare($1::uuid, $2::uuid)
		WHERE session_id IN (SELECT id FROM queue_sessions WHERE record_games) GROUP BY session_id ORDER BY count(*) DESC, session_id LIMIT 1`,
		aliceID, benID).Scan(&session, &n); err != nil {
		t.Fatal(err)
	}
	e.setup(t, []string{`UPDATE queue_sessions SET record_games = false WHERE id = '` + session + `'`})
	after := compare()
	if got := counts(after)["all"].(float64); got != all-float64(n) {
		t.Fatalf("counts.all = %v after %s (%d shared games) went not ranked, want %v", got, session, n, all-float64(n))
	}
	if after["total"].(float64) != all-float64(n) {
		t.Errorf("total = %v, want %v", after["total"], all-float64(n))
	}
	for _, g := range after["games"].([]any) {
		if s, _ := g.(map[string]any)["sessionId"].(string); s == session {
			t.Errorf("a game of the not-ranked session %s is listed: %v", session, g)
		}
	}

	e.setup(t, []string{`UPDATE queue_sessions SET record_games = false`})
	none := compare()
	if !reflect.DeepEqual(counts(none), map[string]any{"all": 0.0, "h2h": 0.0, "together": 0.0}) {
		t.Errorf("counts = %v with no ranked session, want zeros", counts(none))
	}
	if g := none["games"].([]any); len(g) != 0 || none["total"] != 0.0 {
		t.Errorf("games %v total %v with no ranked session, want none", g, none["total"])
	}
	if st := none["stats"].(map[string]any)["all"].(map[string]any); st["games"] != 0.0 || st["myWinRate"] != nil {
		t.Errorf("stats.all = %v with no ranked session, want no games and a null win rate", st)
	}
}

// ---- C3: the invite card names the inviter of a Session invite code ----

const (
	samSubject  = "b0000000-0000-4000-8000-000000000001"
	tessSubject = "b0000000-0000-4000-8000-000000000002"
	samID       = "b2000000-0000-4000-8000-000000000001"
	tessID      = "b2000000-0000-4000-8000-000000000002"
)

func TestTheInviteCardNamesTheInviterOfThisSessionsCode(t *testing.T) {
	e := sessionsEnv(t)
	e.setup(t, []string{
		// waitlist-night (club 2): Sam's code; Tess is second on its waitlist, Sam first.
		`INSERT INTO session_invite_codes (id, club_id, session_id, player_id, code, created_at) VALUES
		  ('b8800000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000002', 'b4000000-0000-4000-8000-000000000004', '` + samID + `', 'samcode1', now()),
		  ('b8800000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000002', 'b4000000-0000-4000-8000-000000000004', '` + tessID + `', 'tess0001', now()),
		  ('b8800000-0000-4000-8000-000000000003', 'b1000000-0000-4000-8000-000000000001', 'b4000000-0000-4000-8000-000000000001', '` + samID + `', 'friday01', now())`,
	})
	const base = "/api/invites/b1000000-0000-4000-8000-000000000002?session=waitlist-night&invite="
	samInviter := map[string]any{"playerId": samID, "name": "Sam Cruz", "shortName": "Sammy"}
	card := func(body map[string]any) map[string]any { return body["card"].(map[string]any) }

	for _, c := range []struct {
		name, code, subject string
		inviter             any
		viewer              map[string]any
	}{
		{"visitor with a valid code", "samcode1", "", samInviter, map[string]any{"status": "visitor"}},
		{"padded upper-case code", "%20%20SAMCODE1%20", "", samInviter, map[string]any{"status": "visitor"}},
		// The inviter themself: own-invite before any standing (Sam is first on this waitlist), so no position.
		{"the inviter", "samcode1", samSubject, samInviter, map[string]any{"status": "own-invite", "playerId": samID, "name": "Sam Cruz"}},
		{"another player", "samcode1", tessSubject, samInviter, map[string]any{"status": "on-waitlist", "playerId": tessID, "name": "Tess Lopez", "position": 2.0}},
		// No nickname: the first word of the full name.
		{"short name from the full name", "tess0001", "", map[string]any{"playerId": tessID, "name": "Tess Lopez", "shortName": "Tess"}, map[string]any{"status": "visitor"}},
		{"unknown code", "zzzzzz99", samSubject, nil, map[string]any{"status": "on-waitlist", "playerId": samID, "name": "Sam Cruz", "position": 1.0}},
		{"malformed code", "sam-code%21", "", nil, map[string]any{"status": "visitor"}},
		{"too short", "samco", "", nil, map[string]any{"status": "visitor"}},
		{"too long", "samcode1samcode12", "", nil, map[string]any{"status": "visitor"}},
		{"another session's code", "friday01", samSubject, nil, map[string]any{"status": "on-waitlist", "playerId": samID, "name": "Sam Cruz", "position": 1.0}},
		{"empty", "", "", nil, map[string]any{"status": "visitor"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			body := getJSON(t, e, base+c.code, c.subject)
			got, present := card(body)["inviter"]
			if !present {
				t.Fatalf("a session card always carries inviter: %v", body)
			}
			if !reflect.DeepEqual(got, c.inviter) {
				t.Errorf("inviter = %v, want %v", got, c.inviter)
			}
			if !reflect.DeepEqual(body["viewer"], c.viewer) {
				t.Errorf("viewer = %v, want %v", body["viewer"], c.viewer)
			}
		})
	}

	// A club link carries no inviter, whatever invite says.
	body := getJSON(t, e, "/api/invites/b1000000-0000-4000-8000-000000000001?k=SMASH2026ABC&invite=friday01", samSubject)
	if _, present := card(body)["inviter"]; present || card(body)["kind"] != "club" {
		t.Errorf("club card = %v, want a club card with no inviter", card(body))
	}
	// An unavailable session card carries no inviter either.
	body = getJSON(t, e, "/api/invites/b1000000-0000-4000-8000-000000000001?session=live-now&invite=friday01", samSubject)
	if _, present := card(body)["inviter"]; present || card(body)["kind"] != "unavailable" {
		t.Errorf("card = %v, want unavailable with no inviter", card(body))
	}
}

// A failed Session invite code lookup is no inviter, never an error, and the signed-in viewer's standing still
// reads (invite-landing.ts: the lookup's .catch(() => null), outside any transaction). The table is renamed away so
// the lookup fails with the connection healthy, as a statement or lock timeout would.
func TestAFailedInviterLookupShowsNoInviterAndTheViewersStanding(t *testing.T) {
	e := sessionsEnv(t)
	e.setup(t, []string{`ALTER TABLE session_invite_codes RENAME TO session_invite_codes_gone`})
	body := getJSON(t, e, "/api/invites/b1000000-0000-4000-8000-000000000002?session=waitlist-night&invite=samcode1", tessSubject)
	card := body["card"].(map[string]any)
	if got, present := card["inviter"]; !present || got != nil {
		t.Errorf("inviter = %v (present %v), want null", got, present)
	}
	want := map[string]any{"status": "on-waitlist", "playerId": tessID, "name": "Tess Lopez", "position": 2.0}
	if !reflect.DeepEqual(body["viewer"], want) {
		t.Errorf("viewer = %v, want %v", body["viewer"], want)
	}
}

// ---- C5: a guest face on the share card shows the club-set picture ----

func TestTheShareCardShowsTheClubSetPictureOfAGuest(t *testing.T) {
	e := sessionsEnv(t)
	const pic = "https://example.test/wes-club.png"
	e.setup(t, []string{
		`UPDATE club_players SET avatar_ref = '` + pic + `' WHERE id = 'b3000000-0000-4000-8000-000000000007'`,
		// Wes Guest (no player profile) partners Sam in match 2 of session 21.
		`UPDATE player_match_facts SET partner_entry_ids = ARRAY['b5000000-0000-4000-8000-000000002105']::uuid[]
		 WHERE match_id = 'b6000000-0000-4000-8000-000000000002' AND club_player_id = 'b3000000-0000-4000-8000-000000000001'`,
	})
	e.clk.Set(time.Date(2026, 11, 19, 4, 0, 0, 0, time.UTC))
	body := getJSON(t, e, "/api/me/sessions/b4000000-0000-4000-8000-000000000021/share", samSubject)
	game := body["games"].(map[string]any)["b6000000-0000-4000-8000-000000000002"].(map[string]any)
	partners := game["partners"].([]any)
	if len(partners) != 1 {
		t.Fatalf("partners = %v, want Wes Guest", partners)
	}
	if p := partners[0].(map[string]any); p["picture"] != pic || p["name"] == "" {
		t.Errorf("guest face = %v, want the masked name and picture %s", p, pic)
	}
}
