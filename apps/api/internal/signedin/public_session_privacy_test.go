package signedin_test

import (
	"reflect"
	"testing"
)

// Whose level the access, my-night, match-history, match-request and match-request/options reads show, by profile visibility
// and viewer: pubsession.privacy.cases.json on the pubsession seed, against what the Route Handlers answer
// (testdata/tools/capture-signedin-pubsession.test.mjs).
func TestSessionPageReadsHideAlwaysPrivateLevels(t *testing.T) {
	var cases playerCases
	readJSONFile(t, "pubsession.privacy.cases.json", &cases)
	golden := map[string]goldenCase{}
	readJSONFile(t, "pubsession.privacy.golden.json", &golden)
	if len(golden) != len(cases.Cases) || len(golden) == 0 {
		t.Fatalf("%d golden cases for %d case definitions: rerun apps/api/testdata/tools/capture-signedin-pubsession.test.mjs", len(golden), len(cases.Cases))
	}
	e := newEnv(t, cases.Now)
	e.loadSeed(t, "pubsession.seed.sql")
	passwordless := map[string]bool{}
	for _, s := range cases.Passwordless {
		passwordless[s] = true
	}
	e.relinkPlayers(t, passwordless)
	for _, c := range cases.Cases {
		t.Run(c.Name, func(t *testing.T) {
			scenario, ok := cases.Scenarios[c.Scenario]
			if !ok || c.Player == nil {
				t.Fatalf("scenario %s and a player are required", c.Scenario)
			}
			e.setup(t, cases.Reset, scenario)
			e.clk.Set(cases.Now)
			want, ok := golden[c.Name]
			if !ok {
				t.Fatalf("no golden for %s", c.Name)
			}
			rec := e.do(req{path: c.Path, app: "player", origin: c.Origin, bearer: e.accessPass(t, *c.Player)})
			if rec.Code != want.Status {
				t.Errorf("status %d, want %d", rec.Code, want.Status)
			}
			if !reflect.DeepEqual(decodeJSON(t, rec.Body.Bytes()), decodeJSON(t, want.Body)) {
				t.Errorf("body\n got %s\nwant %s", rec.Body.Bytes(), want.Body)
			}
		})
	}
}
