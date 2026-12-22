package queuewrites_test

import (
	"encoding/json"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Session defaults on PATCH /api/club (apps/queue/src/app/api/club/route.ts, packages/db/src/admin/clubs.ts updateClubSettings). The
// expected answers are read from the TypeScript:
//   - route, in order: expectedRevision not text → revision "Reload and try again."; template; selfCheckInEnabled; defaultPlayersPerCourt
//     present and not a number (null included) → playersPerCourt "Enter a number."; defaultEntranceFeeMinor present, not null and not a
//     number → entranceFee "Enter an amount."; then description and courtRules (text() runs while the argument object is built).
//   - updateClubSettings: the entitlement; then defaultPlayersPerCourt not an integer or outside 2..20 → playersPerCourt "Players per court
//     must be between 2 and 20."; defaultEntranceFeeMinor not null and (not a safe integer or below 0) → entranceFee "Enter an amount of
//     zero or more."; then the lock, the revision and the write. Omitted leaves a column alone; a null fee writes NULL.
//   - a fee that passes the checks but does not fit the Int column is refused by Prisma at the write (a 500, after the revision check), as
//     venue_fee_beyond_an_int_column_crashes_at_the_write captured for the venues.

type clubDefaults struct {
	players int
	fee     *int64
	rev     int64
}

func readClubDefaults(t *testing.T, e *writetest.Env, club string) clubDefaults {
	t.Helper()
	var d clubDefaults
	if err := e.Pool.QueryRow(e.Ctx, `SELECT default_players_per_court, default_entrance_fee_minor, revision FROM clubs WHERE id = $1`, club).
		Scan(&d.players, &d.fee, &d.rev); err != nil {
		t.Fatal(err)
	}
	return d
}

func invalidBody(field, message string) string {
	return `{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"` + field + `":"` + message + `"}}}`
}

func TestParityHostsClubSessionDefaults(t *testing.T) {
	const (
		lapsedClub = "c9000000-0000-4000-8000-000000000002"
		perCourt   = "Players per court must be between 2 and 20."
		zeroOrMore = "Enter an amount of zero or more."
	)
	fee := func(n int64) *int64 { return &n }
	type want struct {
		status   int
		body     string // exact JSON body when set
		players  int    // the club's columns after the request
		fee      *int64
		feeJSON  string // the answered defaultEntranceFee, on a 200
		revision int64
	}
	unchanged := func(status int, body string) want {
		return want{status: status, body: body, players: 8, fee: fee(5000), revision: 1}
	}
	cases := []struct {
		name, body string
		lapsed     bool
		want       want
	}{
		{"both written", `{"expectedRevision":"1","defaultPlayersPerCourt":6,"defaultEntranceFeeMinor":7500}`, false,
			want{status: 200, players: 6, fee: fee(7500), feeJSON: `{"amountMinor":7500,"currency":"PHP"}`, revision: 2}},
		{"a null fee clears it", `{"expectedRevision":"1","defaultEntranceFeeMinor":null}`, false,
			want{status: 200, players: 8, feeJSON: `null`, revision: 2}},
		{"omitted leaves both alone", `{"expectedRevision":"1"}`, false,
			want{status: 200, players: 8, fee: fee(5000), feeJSON: `{"amountMinor":5000,"currency":"PHP"}`, revision: 2}},
		{"a fee of zero", `{"expectedRevision":"1","defaultEntranceFeeMinor":0}`, false,
			want{status: 200, players: 8, fee: fee(0), feeJSON: `{"amountMinor":0,"currency":"PHP"}`, revision: 2}},
		{"whole numbers written as decimals or exponents", `{"expectedRevision":"1","defaultPlayersPerCourt":2.0,"defaultEntranceFeeMinor":1e2}`, false,
			want{status: 200, players: 2, fee: fee(100), feeJSON: `{"amountMinor":100,"currency":"PHP"}`, revision: 2}},
		{"players per court 20", `{"expectedRevision":"1","defaultPlayersPerCourt":20}`, false,
			want{status: 200, players: 20, fee: fee(5000), feeJSON: `{"amountMinor":5000,"currency":"PHP"}`, revision: 2}},
		{"players per court as text", `{"expectedRevision":"1","defaultPlayersPerCourt":"6"}`, false, unchanged(422, invalidBody("playersPerCourt", "Enter a number."))},
		{"players per court null", `{"expectedRevision":"1","defaultPlayersPerCourt":null}`, false, unchanged(422, invalidBody("playersPerCourt", "Enter a number."))},
		{"players per court 1", `{"expectedRevision":"1","defaultPlayersPerCourt":1}`, false, unchanged(422, invalidBody("playersPerCourt", perCourt))},
		{"players per court 21", `{"expectedRevision":"1","defaultPlayersPerCourt":21}`, false, unchanged(422, invalidBody("playersPerCourt", perCourt))},
		{"players per court a fraction", `{"expectedRevision":"1","defaultPlayersPerCourt":2.5}`, false, unchanged(422, invalidBody("playersPerCourt", perCourt))},
		{"a fee as text", `{"expectedRevision":"1","defaultEntranceFeeMinor":"75"}`, false, unchanged(422, invalidBody("entranceFee", "Enter an amount."))},
		{"a fee as a boolean", `{"expectedRevision":"1","defaultEntranceFeeMinor":true}`, false, unchanged(422, invalidBody("entranceFee", "Enter an amount."))},
		{"a negative fee", `{"expectedRevision":"1","defaultEntranceFeeMinor":-1}`, false, unchanged(422, invalidBody("entranceFee", zeroOrMore))},
		{"a fraction fee", `{"expectedRevision":"1","defaultEntranceFeeMinor":1.5}`, false, unchanged(422, invalidBody("entranceFee", zeroOrMore))},
		{"a fee beyond a safe integer", `{"expectedRevision":"1","defaultEntranceFeeMinor":9007199254740992}`, false, unchanged(422, invalidBody("entranceFee", zeroOrMore))},
		{"a fee beyond an int column crashes at the write", `{"expectedRevision":"1","defaultEntranceFeeMinor":3000000000}`, false,
			unchanged(500, `{"error":{"code":"internal","message":"Something went wrong."}}`)},
		{"a stale revision beats a fee beyond an int column", `{"expectedRevision":"9","defaultEntranceFeeMinor":3000000000}`, false,
			unchanged(409, `{"error":{"code":"conflict","message":"This changed since you loaded it. Refresh and try again."}}`)},
		{"the range is checked before the revision", `{"expectedRevision":"9","defaultPlayersPerCourt":1}`, false, unchanged(422, invalidBody("playersPerCourt", perCourt))},
		{"the players check comes before the fee check", `{"expectedRevision":"1","defaultPlayersPerCourt":1,"defaultEntranceFeeMinor":-1}`, false, unchanged(422, invalidBody("playersPerCourt", perCourt))},
		{"the type checks come before the text checks", `{"expectedRevision":"1","defaultEntranceFeeMinor":"x","description":5}`, false, unchanged(422, invalidBody("entranceFee", "Enter an amount."))},
		{"the players type comes before the fee type", `{"expectedRevision":"1","defaultPlayersPerCourt":"x","defaultEntranceFeeMinor":"x"}`, false, unchanged(422, invalidBody("playersPerCourt", "Enter a number."))},
		{"the switch comes before the type checks", `{"expectedRevision":"1","selfCheckInEnabled":1,"defaultPlayersPerCourt":"x"}`, false, unchanged(422, invalidBody("selfCheckInEnabled", "Choose on or off."))},
		{"the text checks come before the range checks", `{"expectedRevision":"1","defaultPlayersPerCourt":1,"courtRules":5}`, false, unchanged(422, invalidBody("courtRules", "Enter text."))},
		{"the revision comes first", `{"defaultPlayersPerCourt":"x"}`, false, unchanged(422, invalidBody("revision", "Reload and try again."))},
		{"the entitlement comes before the range checks", `{"expectedRevision":"1","defaultPlayersPerCourt":1}`, true,
			unchanged(403, `{"error":{"code":"entitlement_required","message":"This club does not have an active license."}}`)},
		{"the type checks come before the entitlement", `{"expectedRevision":"1","defaultPlayersPerCourt":"x"}`, true, unchanged(422, invalidBody("playersPerCourt", "Enter a number."))},
	}
	e := raceEnv(t)
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			// Each case starts from the same two clubs: 8 players per court, a 5000 entrance fee, revision 1.
			e.Exec(t, `UPDATE clubs SET default_players_per_court = 8, default_entrance_fee_minor = 5000, revision = 1 WHERE id = ANY($1::uuid[])`,
				[]string{smashClub, lapsedClub})
			who, club := smash, smashClub
			if c.lapsed {
				who, club = "c7000000-0000-4000-8000-000000000002", lapsedClub
			}
			w := e.Do(writetest.Request{Method: "PATCH", Path: "/api/club", App: "club", Bearer: e.ClubPass(t, who), Body: c.body})
			if w.Code != c.want.status {
				t.Fatalf("answered %d: %s, want %d", w.Code, w.Body, c.want.status)
			}
			if c.want.body != "" && w.Body.String() != c.want.body {
				t.Errorf("body %s, want %s", w.Body, c.want.body)
			}
			if c.want.status == 200 {
				var got struct {
					Club struct {
						DefaultPlayersPerCourt int             `json:"defaultPlayersPerCourt"`
						DefaultEntranceFee     json.RawMessage `json:"defaultEntranceFee"`
						Revision               string          `json:"revision"`
					} `json:"club"`
				}
				if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
					t.Fatal(err)
				}
				if got.Club.DefaultPlayersPerCourt != c.want.players || string(got.Club.DefaultEntranceFee) != c.want.feeJSON || got.Club.Revision != "2" {
					t.Errorf("answered %s, want players %d, fee %s, revision 2", w.Body, c.want.players, c.want.feeJSON)
				}
			}
			d := readClubDefaults(t, e, club)
			if d.players != c.want.players || d.rev != c.want.revision || (d.fee == nil) != (c.want.fee == nil) || (d.fee != nil && *d.fee != *c.want.fee) {
				t.Errorf("club row %+v (fee %v), want players %d, fee %v, revision %d", d, d.fee, c.want.players, c.want.fee, c.want.revision)
			}
		})
	}
}
