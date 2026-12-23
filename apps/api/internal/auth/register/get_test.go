package register_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/register"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// GET /api/register/{clubId} is guestRegistrationClub behind handleVisitorRequest: 200 with the link's context and the private
// headers, or the Route Handler's error envelope (failure). Each test names the branch of guestRegistrationClub it follows.

// sessionLinks is the "sessions" scenario of the register cases: Smash's friday-night (published), quiet-night (no
// publication) and old-night (a deleted publication), and Birdie's birdie-sunday.
func sessionLinks(t *testing.T) []string {
	t.Helper()
	raw, err := os.ReadFile(testdata + "/register.cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Scenarios map[string][]string `json:"scenarios"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	if len(doc.Scenarios["sessions"]) == 0 {
		t.Fatal("no sessions scenario")
	}
	return doc.Scenarios["sessions"]
}

func getLink(e *writetest.Env, t *testing.T, query string) map[string]any {
	t.Helper()
	return getLinkFrom(e, t, smash, query, 200)
}

func getLinkFrom(e *writetest.Env, t *testing.T, club, query string, status int) map[string]any {
	t.Helper()
	w := e.Do(writetest.Request{Method: "GET", Path: "/api/register/" + club + query, App: "player"})
	if w.Code != status {
		t.Fatalf("%s%s: %d %s", club, query, w.Code, w.Body)
	}
	if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
		t.Fatalf("%s%s: cache-control %q", club, query, got)
	}
	return decode(t, w)
}

func same(t *testing.T, name string, got, want map[string]any) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		gj, _ := json.Marshal(got)
		wj, _ := json.Marshal(want)
		t.Fatalf("%s:\n got %s\nwant %s", name, gj, wj)
	}
}

// sameAnswer fails unless got is want: the status, the body byte for byte, and the headers a client reads. Neither may be a 500.
func sameAnswer(t *testing.T, name string, got, want *httptest.ResponseRecorder) {
	t.Helper()
	if got.Code == http.StatusInternalServerError || want.Code == http.StatusInternalServerError {
		t.Fatalf("%s: a 500: %s / %s", name, got.Body, want.Body)
	}
	if got.Code != want.Code || got.Body.String() != want.Body.String() {
		t.Fatalf("%s:\n got %d %s\nwant %d %s", name, got.Code, got.Body, want.Code, want.Body)
	}
	for _, h := range []string{"Content-Type", "Cache-Control", "Retry-After", "Set-Cookie"} {
		if g, w := got.Header().Values(h), want.Header().Values(h); !reflect.DeepEqual(g, w) {
			t.Fatalf("%s: %s %q, want %q", name, h, g, w)
		}
	}
}

// BL-69: session values with a NUL, alone and at the start, middle and end of a seeded slug. No slug can hold one and Postgres
// refuses NUL in text, so each answers what an unknown slug (`?session=no-such-session`) does, in every state of the club id:
// Smash (a known club), a club that does not exist and an id that is no UUID; with no code and with Smash's.
var (
	nulSessions = []string{"%00", "%00friday-night", "fri%00day-night", "friday-night%00"}
	nulClubs    = []string{smash, "c9000000-0000-4000-8000-000000000099", "smash"}
	nulCodes    = []string{"", "k=SMASHSS123&"}
)

var (
	notFound    = map[string]any{"error": map[string]any{"code": "not_found", "message": "Not found."}}
	clubGone    = map[string]any{"error": map[string]any{"code": "not_found", "message": "Not found.", "fields": map[string]any{"club": "This club link is not available."}}}
	sessionGone = map[string]any{"error": map[string]any{"code": "not_found", "message": "Not found.", "fields": map[string]any{"session": "This session link is not available."}}}
)

// No session slug: requireClubInvite, then the club's name and three nulls.
func TestGetAClubLinkAnswersTheClubName(t *testing.T) {
	e := newEnv(t)
	want := map[string]any{"clubName": "Smash Club", "sessionTitle": nil, "sessionSlug": nil, "sessionPageUrl": nil}
	same(t, "club link", getLink(e, t, "?k=SMASHSS123"), want)
	// readClubInviteCode reads the code in any case.
	same(t, "lower-case code", getLink(e, t, "?k=smashss123"), want)
	// `|| null`: an empty ?session= is no session link, so the code decides.
	same(t, "empty session", getLink(e, t, "?k=SMASHSS123&session="), want)
}

// requireClubInvite: a club id that is no UUID, no code, an empty code, a wrong code or a club with no code is clubLinkUnavailable.
func TestGetAClubLinkWithoutItsCodeIsUnavailable(t *testing.T) {
	e := newEnv(t, sessionLinks(t)...)
	for name, c := range map[string]struct{ club, query string }{
		"no code":                   {smash, ""},
		"empty code":                {smash, "?k="},
		"wrong code":                {smash, "?k=WRONGCODE9"},
		"another club's code":       {smash, "?k=BIRDIE2026"},
		"club id not a uuid":        {"smash", "?k=SMASHSS123"},
		"unknown club":              {"c9000000-0000-4000-8000-000000000099", "?k=SMASHSS123"},
		"club with no code":         {"c9000000-0000-4000-8000-000000000003", "?k=SMASHSS123"},
		"empty session, wrong code": {smash, "?k=WRONGCODE9&session="},
	} {
		same(t, name, getLinkFrom(e, t, c.club, c.query, 404), clubGone)
	}
}

// With a session slug: the club's name and the session's title, slug and page (`/s/` + encodeURIComponent(publicSlug)). A
// session link needs no code, and a wrong one is ignored; a session with no publication is not deleted, so it answers.
func TestGetASessionLinkAnswersTheSession(t *testing.T) {
	e := newEnv(t, sessionLinks(t)...)
	friday := map[string]any{"clubName": "Smash Club", "sessionTitle": "Friday Night", "sessionSlug": "friday-night", "sessionPageUrl": "/s/friday-night"}
	same(t, "session link", getLink(e, t, "?session=friday-night"), friday)
	same(t, "wrong code ignored", getLink(e, t, "?session=friday-night&k=WRONGCODE9"), friday)
	same(t, "no publication", getLink(e, t, "?session=quiet-night"),
		map[string]any{"clubName": "Smash Club", "sessionTitle": "Quiet Night", "sessionSlug": "quiet-night", "sessionPageUrl": "/s/quiet-night"})
	same(t, "another club", getLinkFrom(e, t, birdie, "?session=birdie-sunday", 200),
		map[string]any{"clubName": "Birdie Club", "sessionTitle": "Birdie Sunday", "sessionSlug": "birdie-sunday", "sessionPageUrl": "/s/birdie-sunday"})
}

// With a session slug, a club id that is no UUID and a club that does not exist are a plain not_found, with no fields.
func TestGetASessionLinkOfNoClubIsNotFound(t *testing.T) {
	e := newEnv(t, sessionLinks(t)...)
	same(t, "club id not a uuid", getLinkFrom(e, t, "smash", "?session=friday-night", 404), notFound)
	same(t, "unknown club", getLinkFrom(e, t, "c9000000-0000-4000-8000-000000000099", "?session=friday-night", 404), notFound)
}

// A session that does not exist, belongs to another club (the ids compared as text, so a club id in capitals too) or whose
// publication is deleted is not_found with the session field.
func TestGetASessionLinkThatIsNotThisClubsIsUnavailable(t *testing.T) {
	e := newEnv(t, sessionLinks(t)...)
	for name, c := range map[string]struct{ club, query string }{
		"unknown session":     {smash, "?session=no-such-night"},
		"slug in capitals":    {smash, "?session=FRIDAY-NIGHT"},
		"another club's":      {birdie, "?session=friday-night"},
		"club id in capitals": {"C9000000-0000-4000-8000-000000000001", "?session=friday-night"},
		"deleted publication": {smash, "?session=old-night"},
	} {
		same(t, name, getLinkFrom(e, t, c.club, c.query, 404), sessionGone)
	}
}

// The read answers only the Player app, and only behind the proxy, like the POST.
func TestGetAnswersOnlyThePlayerApp(t *testing.T) {
	e := newEnv(t)
	for _, app := range []string{"", "club", "admin", "other"} {
		w := e.Do(writetest.Request{Method: "GET", Path: "/api/register/" + smash + "?k=SMASHSS123", App: app})
		if w.Code != 404 {
			t.Fatalf("app %q: %d %s", app, w.Code, w.Body)
		}
		same(t, "app "+app, decode(t, w), notFound)
	}
	w := e.Do(writetest.Request{Method: "GET", Path: "/api/register/" + smash + "?k=SMASHSS123", App: "player", NoSecret: true})
	if w.Code != 404 {
		t.Fatalf("no proxy secret: %d", w.Code)
	}
}

// BL-67: the read shares the public-read budget (B-43, 300 a minute per address), a Go-only protection the TypeScript route
// lacks. Another app's request is refused before it is counted, the refusal is GET /api/claim/{token}'s, and the reads do not
// spend the POST's own (claim) limit.
func TestGetSharesThePublicReadBudget(t *testing.T) {
	e := newEnv(t)
	read := writetest.Request{Method: "GET", Path: "/api/register/" + smash + "?k=SMASHSS123", App: "player"}
	for _, app := range []string{"", "club", "admin"} {
		if w := e.Do(writetest.Request{Method: "GET", Path: read.Path, App: app}); w.Code != 404 {
			t.Fatalf("app %q: %d %s", app, w.Code, w.Body)
		}
	}
	for i := 1; i <= httpapi.PublicReadsPerMinute; i++ {
		if w := e.Do(read); w.Code != 200 {
			t.Fatalf("read %d: %d %s", i, w.Code, w.Body)
		}
	}
	w := e.Do(read)
	if w.Code != http.StatusTooManyRequests || w.Header().Get("Retry-After") == "" {
		t.Fatalf("read %d: %d %v", httpapi.PublicReadsPerMinute+1, w.Code, w.Header())
	}
	if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
		t.Fatalf("cache-control %q", got)
	}
	same(t, "over the budget", decode(t, w), map[string]any{"error": map[string]any{"code": "rate_limited", "message": "Too many requests. Try again in a minute."}})
	bad := writetest.Request{Method: "POST", Path: read.Path, App: "player", Body: "not json"}
	if w := e.Do(bad); w.Code != 422 {
		t.Fatalf("the POST after the reads: %d %s", w.Code, w.Body)
	}
}

// encodeURIComponent: a stored slug is [a-z0-9-] and passes through, but the encoder is JavaScript's for any text.
func TestTheSessionPagePathIsEncodedLikeJavaScript(t *testing.T) {
	for in, want := range map[string]string{
		"friday-night":       "friday-night",
		"AZaz09-_.!~*'()":    "AZaz09-_.!~*'()",
		"a b/c?d#e&f=g+h%i":  "a%20b%2Fc%3Fd%23e%26f%3Dg%2Bh%25i",
		"[]@:$,;\"<>\\^`{|}": "%5B%5D%40%3A%24%2C%3B%22%3C%3E%5C%5E%60%7B%7C%7D",
		"ñ€😀":                "%C3%B1%E2%82%AC%F0%9F%98%80",
		"":                   "",
	} {
		if got := register.EncodeURIComponent(in); got != want {
			t.Fatalf("%q: got %q, want %q", in, got, want)
		}
	}
}

// `new URL(request.url).searchParams` splits only on `&`, keeps a `%` without two hex digits and turns bytes that are not
// UTF-8 into U+FFFD: each of these is a session link (whatever the code), and one that is not available.
func TestGetReadsTheQueryLikeURLSearchParams(t *testing.T) {
	e := newEnv(t, sessionLinks(t)...)
	for name, query := range map[string]string{
		"semicolon in the slug, valid code": "?k=SMASHSS123&session=friday-night;x",
		"bad escape, valid code":            "?k=SMASHSS123&session=bad%zz",
		"semicolon, no code":                "?session=a;b",
		"bad escape, no code":               "?session=bad%zz",
		"not UTF-8":                         "?session=%FF",
	} {
		same(t, name, getLinkFrom(e, t, smash, query, 404), sessionGone)
	}
	// `+` is a space and a percent escape is decoded, as URLSearchParams does.
	same(t, "escaped slug", getLink(e, t, "?session=friday%2Dnight"), getLink(e, t, "?session=friday-night"))
}

func TestTheQueryIsReadLikeURLSearchParams(t *testing.T) {
	for raw, want := range map[string]map[string][]string{
		"session=friday-night;x": {"session": {"friday-night;x"}},
		"session=bad%zz&k=A":     {"session": {"bad%zz"}, "k": {"A"}},
		"session=%FF":            {"session": {"\uFFFD"}},
		"session=a+b%20c%2":      {"session": {"a b c%2"}},
		"&&session&k=":           {"session": {""}, "k": {""}},
		"k=A=B&k=C":              {"k": {"A=B", "C"}},
		"session=%C3%B1":         {"session": {"ñ"}},
		"":                       {},
	} {
		got := map[string][]string(register.SearchParams(raw))
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("%q: got %q, want %q", raw, got, want)
		}
	}
}

// BL-69: a session value with a NUL answers what an unknown one does, and the app header is still checked first.
func TestGetASessionValueWithANulIsAnUnknownSession(t *testing.T) {
	e := newEnv(t, sessionLinks(t)...)
	get := func(club, query, app string) *httptest.ResponseRecorder {
		return e.Do(writetest.Request{Method: "GET", Path: "/api/register/" + club + query, App: app})
	}
	for _, club := range nulClubs {
		for _, code := range nulCodes {
			want := get(club, "?"+code+"session=no-such-session", "player")
			if club == smash {
				same(t, "unknown session", decode(t, want), sessionGone)
			} else {
				same(t, "unknown session of no club", decode(t, want), notFound)
			}
			for _, s := range nulSessions {
				query := "?" + code + "session=" + s
				sameAnswer(t, club+query, get(club, query, "player"), want)
			}
		}
	}
	for _, app := range []string{"", "club"} {
		w := get(smash, "?session=%00", app)
		sameAnswer(t, "app "+app, w, get(smash, "?session=no-such-session", app))
		same(t, "app "+app, decode(t, w), notFound)
	}
	// The 404 means the value never reached a query: Postgres refuses it.
	if _, err := e.Pool.Exec(e.Ctx, `SELECT $1::text`, "friday-night\x00"); err == nil {
		t.Fatal("Postgres took text with a NUL")
	}
}
