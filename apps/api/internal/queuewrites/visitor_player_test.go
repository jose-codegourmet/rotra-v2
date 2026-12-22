package queuewrites_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// The public session page now lives in the Player app, which sends X-Rotra-App: player. Its Route Handlers
// (apps/player/src/app/api/public-sessions/[slug]/{join-request,my-request}/route.ts and receipt-cookie.ts) are the
// Queue's copies byte for byte, so the Player app gets the same answers as the Queue app. These are plain Go tests:
// there is no capture of the Player Route Handlers; every case of visitor.cases.json (whose Queue answers are the
// TypeScript's, pinned by TestVisitorGolden) is run for both apps and must answer the same.

type visitorStep struct {
	Method  string          `json:"method"`
	Path    string          `json:"path"`
	Body    json.RawMessage `json:"body"`
	RawBody *string         `json:"rawBody"`
	Cookie  string          `json:"cookie"`
}

type visitorCase struct {
	Name     string        `json:"name"`
	Scenario string        `json:"scenario"`
	Steps    []visitorStep `json:"steps"`
}

func visitorCases(t *testing.T, file string) (scenarios map[string][]string, cases []visitorCase) {
	t.Helper()
	var cf struct {
		Scenarios map[string][]string `json:"scenarios"`
		Cases     []visitorCase       `json:"cases"`
	}
	writetest.ReadJSON(t, "testdata", file, &cf)
	return cf.Scenarios, cf.Cases
}

func visitorRequest(app string, s visitorStep) writetest.Request {
	r := writetest.Request{Method: s.Method, Path: s.Path, App: app}
	switch {
	case s.RawBody != nil:
		r.Body = *s.RawBody
	case len(s.Body) > 0 && string(s.Body) != "null":
		r.Body = string(s.Body)
	}
	if s.Cookie != "" {
		r.Headers = map[string]string{"Cookie": s.Cookie}
	}
	return r
}

func newVisitorEnv(t *testing.T, secret string) *writetest.Env {
	t.Helper()
	e := writetest.NewEnv(t, clock, buildVisitor(secret))
	e.Clubs = true
	return e
}

// Every visitor case answers the Player app as it answers the Queue app: status, body and receipt cookie.
func TestVisitorRoutesAnswerThePlayerAppAsTheQueueApp(t *testing.T) {
	for _, tc := range []struct{ file, secret string }{
		{"visitor.cases.json", "capture-visitor-receipt-secret"},
		{"visitor-nosecret.cases.json", ""},
	} {
		t.Run(tc.file, func(t *testing.T) {
			scenarios, cases := visitorCases(t, tc.file)
			seed := writetest.ReadSeed(t, "testdata", "queue.seed.sql")
			queue, player := newVisitorEnv(t, tc.secret), newVisitorEnv(t, tc.secret)
			for _, c := range cases {
				t.Run(c.Name, func(t *testing.T) {
					queue.Reseed(t, seed, scenarios[c.Scenario])
					player.Reseed(t, seed, scenarios[c.Scenario])
					for i, s := range c.Steps {
						q := queue.Do(visitorRequest("club", s))
						p := player.Do(visitorRequest("player", s))
						if q.Code != p.Code || q.Body.String() != p.Body.String() {
							t.Errorf("step %d %s %s: queue %d %s, player %d %s", i, s.Method, s.Path, q.Code, q.Body, p.Code, p.Body)
						}
						if qc, pc := q.Header().Get("Set-Cookie"), p.Header().Get("Set-Cookie"); qc != pc {
							t.Errorf("step %d Set-Cookie: queue %q, player %q", i, qc, pc)
						}
						if qc, pc := q.Header().Get("Cache-Control"), p.Header().Get("Cache-Control"); qc != pc {
							t.Errorf("step %d Cache-Control: queue %q, player %q", i, qc, pc)
						}
					}
				})
			}
		})
	}
}

const (
	playerVisitorRequest = "a3400000-0000-4000-8000-000000000101"
	playerVisitorJoin    = "/api/public-sessions/prep-open/join-request"
	playerVisitorMine    = "/api/public-sessions/prep-open/my-request"
)

// The Player app's Request to join saves the request, sets the receipt cookie, adds a requests event, and My request reads it back
// with that cookie (null without it).
func TestPlayerAppVisitorJoinAndMyRequest(t *testing.T) {
	e := newVisitorEnv(t, "capture-visitor-receipt-secret")
	e.Reseed(t, writetest.ReadSeed(t, "testdata", "queue.seed.sql"), nil)
	before := len(events(t, e, `kind = 'requests'`))

	w := e.Do(writetest.Request{Method: "POST", Path: playerVisitorJoin, App: "player",
		Body: `{"requestId":"` + playerVisitorRequest + `","name":"Vic","statedBand":"beginner"}`})
	if w.Code != http.StatusOK {
		t.Fatalf("join-request: %d %s", w.Code, w.Body)
	}
	want := `{"requestId":"` + playerVisitorRequest + `","name":"Vic","status":"pending","waitlistPosition":null,"placement":"slot"}`
	if got := strings.TrimSpace(w.Body.String()); got != want {
		t.Errorf("join-request body %s, want %s", got, want)
	}
	cookie := w.Header().Get("Set-Cookie")
	if !strings.HasPrefix(cookie, "rotra_join_request="+playerVisitorRequest+".") || !strings.Contains(cookie, "; Path=/api/public-sessions/prep-open; HttpOnly; SameSite=lax") {
		t.Errorf("Set-Cookie %q", cookie)
	}
	if n := count(t, e, `SELECT count(*)::int FROM session_join_requests WHERE id = $1 AND status = 'pending' AND name = 'Vic'`, playerVisitorRequest); n != 1 {
		t.Errorf("%d saved requests", n)
	}
	if after := len(events(t, e, `kind = 'requests'`)); after != before+1 {
		t.Errorf("requests events %d, want %d", after, before+1)
	}

	value, _, _ := strings.Cut(cookie, ";")
	mine := e.Do(writetest.Request{Method: "GET", Path: playerVisitorMine, App: "player", Headers: map[string]string{"Cookie": value}})
	if mine.Code != http.StatusOK || strings.TrimSpace(mine.Body.String()) != want {
		t.Errorf("my-request with the receipt: %d %s, want 200 %s", mine.Code, mine.Body, want)
	}
	none := e.Do(writetest.Request{Method: "GET", Path: playerVisitorMine, App: "player"})
	if none.Code != http.StatusOK || strings.TrimSpace(none.Body.String()) != "null" {
		t.Errorf("my-request without a receipt: %d %s, want 200 null", none.Code, none.Body)
	}
}

// With no receipt secret the Player app's Request to join is unavailable, as the Queue app's is.
func TestPlayerAppVisitorJoinWithNoSecretIsUnavailable(t *testing.T) {
	e := newVisitorEnv(t, "")
	e.Reseed(t, writetest.ReadSeed(t, "testdata", "queue.seed.sql"), nil)
	w := e.Do(writetest.Request{Method: "POST", Path: playerVisitorJoin, App: "player",
		Body: `{"requestId":"` + playerVisitorRequest + `","name":"Vic","statedBand":"beginner"}`})
	if w.Code != http.StatusServiceUnavailable {
		t.Errorf("join-request with no secret: %d %s, want 503", w.Code, w.Body)
	}
	if n := count(t, e, `SELECT count(*)::int FROM session_join_requests WHERE id = $1`, playerVisitorRequest); n != 0 {
		t.Errorf("%d saved requests", n)
	}
}

// The Admin app has neither route.
func TestAdminAppHasNoVisitorRoutes(t *testing.T) {
	e := newVisitorEnv(t, "capture-visitor-receipt-secret")
	for _, r := range []writetest.Request{
		{Method: "POST", Path: playerVisitorJoin, App: "admin", Body: `{"requestId":"` + playerVisitorRequest + `","name":"Vic","statedBand":"beginner"}`},
		{Method: "GET", Path: playerVisitorMine, App: "admin"},
	} {
		if w := e.Do(r); w.Code != http.StatusNotFound {
			t.Errorf("%s %s as admin: %d %s", r.Method, r.Path, w.Code, w.Body)
		}
	}
}
