package signedin_test

import (
	"encoding/json"
	"testing"
)

// The share card is an image anyone may see, so another player's name on it is the one a visitor gets, whoever shares
// it: Private and Always private players and guests masked, Public and unclaimed players in full. Whether they
// registered before or after the game makes no difference. The picture is the player's own, or the club's for a guest.
func TestShareCardNamesPlayersAsAVisitorSeesThem(t *testing.T) {
	const own, club = "https://example.test/p4.png", "https://example.test/vik-club.png"
	var cases playerCases
	readJSONFile(t, "sessions.cases.json", &cases)
	e := newEnv(t, cases.Now)
	e.loadSeed(t, "sessions.seed.sql")
	e.relinkPlayers(t, nil)
	for _, c := range []struct{ scenario, name, picture string }{
		{"share_late_private", "V*** R***", own},
		{"share_late_always_private", "V*** R***", own},
		{"share_late_public", "Vik Rao", own},
		{"share_not_registered", "V*** R***", club},
		{"share_private_at_entry", "V*** R***", own},
		{"share_unclaimed_private", "Vik Rao", own},
	} {
		t.Run(c.scenario, func(t *testing.T) {
			e.setup(t, cases.Reset, cases.Scenarios[c.scenario])
			rec := e.do(req{path: "/api/me/sessions/b4000000-0000-4000-8000-000000000021/share", app: "player",
				bearer: e.accessPass(t, cases.Subjects["sam"])})
			var body struct {
				Games map[string]struct {
					Opponents []struct{ Name, Picture string }
				}
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			// Sam's singles match against Vik.
			got := body.Games["b6000000-0000-4000-8000-000000000002"].Opponents
			if len(got) != 1 || got[0].Name != c.name || got[0].Picture != c.picture {
				t.Errorf("got %+v, want %s with %s", got, c.name, c.picture)
			}
		})
	}
}
