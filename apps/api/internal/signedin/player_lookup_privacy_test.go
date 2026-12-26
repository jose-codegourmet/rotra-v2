package signedin_test

import (
	"net/url"
	"reflect"
	"strings"
	"testing"
)

// Player lookup and a player's profile visibility (D-2026-12-26-02): an Always private player is found only by exactly their RTR ID
// or exactly their email, and with the same answer as anyone else. Hide me from Player Information still hides them from every search.

func TestPlayerLookupFindsAnAlwaysPrivatePlayerOnlyByExactRtrIDOrEmail(t *testing.T) {
	var cases queueCases
	readJSONFile(t, "queue.cases.json", &cases)
	e := newEnv(t, cases.Now)
	e.loadSeed(t, "queue.seed.sql")
	e.relinkClubs(t)

	// Club 3 has not saved Alice; every search below finds nobody but her. The seed's nickname, Ace, has no part that is only hers.
	const alice = "d4000000-0000-4000-8000-000000000001"
	e.exec(t, `UPDATE players SET nickname = 'Acey' WHERE id = $1`, alice)
	bearer := e.clubPass(t, "c7000000-0000-4000-8000-000000000003")
	set := func(visibility string, hideMe bool) {
		t.Helper()
		e.exec(t, `UPDATE players SET profile_visibility = $2::text::profile_visibility, hidden_from_directory = $3 WHERE id = $1`, alice, visibility, hideMe)
	}
	// lookup is the decoded answer and its text, lowercased.
	lookup := func(typed string) (map[string]any, string) {
		t.Helper()
		rec := e.do(req{path: "/api/players?q=" + url.QueryEscape(typed), app: "club", bearer: bearer})
		if rec.Code != 200 {
			t.Fatalf("%q = %d: %s", typed, rec.Code, rec.Body.String())
		}
		return decodeJSON(t, rec.Body.Bytes()).(map[string]any), strings.ToLower(rec.Body.String())
	}
	expectOnlyAlice := func(typed, when string) {
		t.Helper()
		body, text := lookup(typed)
		players := body["players"].([]any)
		if len(players) != 1 || players[0].(map[string]any)["id"] != alice {
			t.Errorf("%s, %q: want only Alice, got %s", when, typed, text)
		}
	}
	expectNobody := func(typed, when string) {
		t.Helper()
		body, text := lookup(typed)
		matches, listed := body["matches"].([]any) // there and empty, as for a key nobody has
		if len(body["players"].([]any)) != 0 || !listed || len(matches) != 0 || body["player"] != nil || body["savedName"] != nil {
			t.Errorf("%s, %q: want nobody, got %s", when, typed, text)
			return
		}
		for _, hers := range []string{alice, "alice", "reyes", "acey", "rtr-ph-ceb-102926-0001"} {
			if strings.Contains(text, hers) {
				t.Errorf("%s, %q: the answer carries %s: %s", when, typed, hers, text)
			}
		}
	}

	byName := []string{"Alice Reyes", "lic", "reyes", "Acey", "cey", "102926-0001"}
	byKey := []string{"RTR-PH-CEB-102926-0001", "rtr-ph-ceb-102926-0001", "alice@example.test", "ALICE@Example.TEST"}

	set("public", false)
	whilePublic := map[string]map[string]any{}
	for _, typed := range byKey {
		whilePublic[typed], _ = lookup(typed)
	}
	for _, visibility := range []string{"public", "private", "always_private"} {
		set(visibility, false)
		for _, typed := range byName {
			if visibility == "always_private" {
				expectNobody(typed, visibility)
			} else {
				expectOnlyAlice(typed, visibility)
			}
		}
		for _, typed := range byKey {
			expectOnlyAlice(typed, visibility)
			if body, text := lookup(typed); !reflect.DeepEqual(body, whilePublic[typed]) {
				t.Errorf("%s, %q: not the answer of while Public: %s", visibility, typed, text)
			}
		}

		set(visibility, true)
		for _, typed := range append(append([]string{}, byName...), byKey...) {
			expectNobody(typed, visibility+" with Hide me on")
		}
	}
}

// With Hide me on, an exact email or RTR ID answers what it answers when it belongs to nobody, byte for byte: any difference tells the
// club that the account exists. A club that saved the player still gets its saved name.
func TestPlayerLookupOfAHiddenPlayersExactKeyAnswersAsNobody(t *testing.T) {
	var cases queueCases
	readJSONFile(t, "queue.cases.json", &cases)
	e := newEnv(t, cases.Now)
	e.loadSeed(t, "queue.seed.sql")
	e.relinkClubs(t)

	const (
		alice       = "d4000000-0000-4000-8000-000000000001"
		aliceEmail  = "alice@example.test"
		aliceRtrID  = "RTR-PH-CEB-102926-0001"
		nobodyEmail = "nobody.has.this@example.test"
		nobodyRtrID = "RTR-ZZ-ZZZ-000000-0000"
	)
	saver := e.clubPass(t, "c7000000-0000-4000-8000-000000000001")
	finder := e.clubPass(t, "c7000000-0000-4000-8000-000000000003")
	set := func(visibility string, hideMe bool) {
		t.Helper()
		e.exec(t, `UPDATE players SET profile_visibility = $2::text::profile_visibility, hidden_from_directory = $3 WHERE id = $1`, alice, visibility, hideMe)
	}
	// ask is the status and the body as sent.
	ask := func(bearer, typed string) (int, string) {
		t.Helper()
		rec := e.do(req{path: "/api/players?q=" + url.QueryEscape(typed), app: "club", bearer: bearer})
		return rec.Code, rec.Body.String()
	}

	keys := []struct{ name, hers, nobodys string }{
		{"email", aliceEmail, nobodyEmail},
		{"RTR ID", aliceRtrID, nobodyRtrID},
	}
	for _, visibility := range []string{"public", "private", "always_private"} {
		for _, key := range keys {
			set(visibility, false)
			if code, body := ask(finder, key.hers); code != 200 || !strings.Contains(body, alice) {
				t.Errorf("%s, exact %s, Hide me off: want Alice, got %d %s", visibility, key.name, code, body)
			}
			nobodyCode, nobodyBody := ask(finder, key.nobodys)
			if nobodyCode != 200 {
				t.Errorf("%s, nobody's %s: want 200, got %d %s", visibility, key.name, nobodyCode, nobodyBody)
			}

			set(visibility, true)
			code, body := ask(finder, key.hers)
			t.Logf("%s, exact %s\n  hidden: %d %s\n  nobody: %d %s", visibility, key.name, code, body, nobodyCode, nobodyBody)
			if code != nobodyCode || body != nobodyBody {
				t.Errorf("%s, exact %s: the hidden player's answer is not nobody's", visibility, key.name)
			}

			code, body = ask(saver, key.hers)
			saved, _ := decodeJSON(t, []byte(body)).(map[string]any)
			if code != 200 || saved["savedName"] != "Alice Reyes" || saved["player"] != nil {
				t.Errorf("%s, exact %s, a club that saved her: want the saved name, got %d %s", visibility, key.name, code, body)
			}
		}
	}
}
