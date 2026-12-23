package google_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func claimBody(over obj) obj {
	b := obj{"fullName": "Gary Guest", "nickname": "G", "playingStyle": "", "experienceYears": nil, "experienceMonths": nil, "socialLinks": obj{"facebook": "", "instagram": "", "youtube": "", "linkedin": ""}, "phone": "0917 555 0302"}
	for k, v := range over {
		b[k] = v
	}
	return b
}

// holdGoogle runs a registration-link trip so the browser holds the Google account for the claim form.
func holdGoogle(t *testing.T, b *browser, email string) {
	t.Helper()
	b.trip(t, "claim", "claim", "/claim/x", claims{"email": email, "name": "Gary G"})
	wantOutcome(t, readOutcome(t, b), obj{"outcome": "new-account"})
}

func TestAGuestsLinkIsClaimedWithGoogleAndNeverNeedsAPassword(t *testing.T) {
	e := newEnv(t)
	e.flag(t, true)
	club := e.club(t, "Lahug Smash Club")
	token, rec := e.recordLink(t, club, recordOpts{})
	b := e.browser()
	holdGoogle(t, b, "gary@example.test")

	w := b.do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(nil)})
	if w.Code != http.StatusOK {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	got := decode(t, w)
	if got["outcome"] != "claimed" || got["firstName"] != "G" || !strings.HasPrefix(got["rtrId"].(string), "RTR-PH-CEB-") {
		t.Fatalf("%s", w.Body.String())
	}
	playerID := got["playerId"].(string)
	if got["session"].(obj)["account"].(obj)["id"] != playerID {
		t.Fatalf("%s", w.Body.String())
	}
	if !b.has(accessCookie()) {
		t.Fatal("the player is signed in")
	}
	// The Google email is the confirmed ROTRA email and the connected Google; the login has no password.
	var google, rotra, loginKey, hash string
	if err := e.pool.QueryRow(e.ctx, `SELECT a.google_email, c.email, i.login_key, i.password_hash FROM player_accounts a
	  JOIN player_private_contacts c ON c.player_id = a.player_id JOIN auth_identities i ON i.id = a.auth_subject WHERE a.player_id = $1`, playerID).Scan(&google, &rotra, &loginKey, &hash); err != nil {
		t.Fatal(err)
	}
	if google != "gary@example.test" || rotra != "gary@example.test" || loginKey != "gary@example.test" || hash != "" {
		t.Fatalf("google %q rotra %q login %q hash %q", google, rotra, loginKey, hash)
	}
	if e.count(t, `SELECT count(*) FROM club_players WHERE id = $1 AND player_id = $2`, rec, playerID) != 1 {
		t.Fatal("the club's record became the player's")
	}
	if e.count(t, `SELECT count(*) FROM club_player_claim_links WHERE state = 'consumed'`) != 1 {
		t.Fatal("the link is used")
	}
	if b.has("rotra-player-google-held") {
		t.Fatal("the held Google account is gone once it is used")
	}
	// The same player signs in with Google from now on, and the password route refuses the login.
	again := e.browser()
	again.trip(t, "login", "login", "/me", claims{"email": "gary@example.test"})
	if !again.has(accessCookie()) {
		t.Fatal("the Google that claimed the profile signs it in")
	}
	pw := e.browser().do(t, req{method: "POST", path: "/api/auth/sign-in", body: obj{"identifier": "gary@example.test", "password": "correct horse battery"}})
	if pw.Code != http.StatusUnauthorized {
		t.Fatalf("a login made with Google has no password: %d", pw.Code)
	}
}

func TestAClaimWithGoogleNeedsTheHeldAccountAndTheLinkKeepsItsOwnRules(t *testing.T) {
	e := newEnv(t)
	e.flag(t, true)
	club := e.club(t, "Lahug Smash Club")
	token, _ := e.recordLink(t, club, recordOpts{})

	// Nothing held: the same failure as any lost trip, and nothing is created.
	if w := e.browser().do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(nil)}); w.Code != http.StatusUnprocessableEntity || !strings.Contains(w.Body.String(), "Couldn't finish with Google") {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	// A guest has no phone on file: the person types their own, and a bad one is refused before anything is written.
	b := e.browser()
	holdGoogle(t, b, "gary@example.test")
	for name, body := range map[string]any{
		"bad phone":      claimBody(obj{"phone": "12345"}),
		"no phone":       claimBody(obj{"phone": ""}),
		"not an object":  `[]`,
		"no name":        claimBody(obj{"fullName": ""}),
		"bad experience": claimBody(obj{"experienceYears": "x"}),
	} {
		w := b.do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: body})
		if w.Code != http.StatusUnprocessableEntity {
			t.Errorf("%s: %d %s", name, w.Code, w.Body.String())
		}
		if e.count(t, `SELECT count(*) FROM player_accounts`) != 0 || !b.has("rotra-player-google-held") {
			t.Fatalf("%s: a refused claim must create nothing and keep the held account for the retry", name)
		}
	}
	// An unknown, used or expired link is the claim's own refusal.
	if w := b.do(t, req{method: "POST", path: "/api/claim/nope/google", body: claimBody(nil)}); w.Code != http.StatusForbidden {
		t.Fatalf("unknown link: %d %s", w.Code, w.Body.String())
	}
}

func TestAClaimWithAGoogleThatAnAccountAlreadyHasIsTaken(t *testing.T) {
	e := newEnv(t)
	e.flag(t, true)
	club := e.club(t, "Lahug Smash Club")
	token, _ := e.recordLink(t, club, recordOpts{})
	b := e.browser()
	holdGoogle(t, b, "gary@example.test")
	e.player(t, playerOpts{email: "other@example.test", google: "gary@example.test"}) // won meanwhile
	w := b.do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(nil)})
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"outcome":"taken"`) || !strings.Contains(w.Body.String(), "gary@example.test") {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if b.has("rotra-player-google-held") || b.has(accessCookie()) || e.count(t, `SELECT count(*) FROM club_player_claim_links WHERE state = 'consumed'`) != 0 {
		t.Fatal("taken drops the held account, signs nobody in and uses no link")
	}
	// The trip itself found the Google on an account (claim intent): the form is told the same, with nothing held.
	c := e.browser()
	c.trip(t, "claim", "claim", "/claim/x", claims{"email": "gary@example.test"})
	if w := c.do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(nil)}); !strings.Contains(w.Body.String(), `"outcome":"taken"`) {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
}

func TestAReplayAfterTheClaimWorkedSignsNobodyInAndMakesNothing(t *testing.T) {
	e := newEnv(t)
	e.flag(t, true)
	club := e.club(t, "Lahug Smash Club")
	token, _ := e.recordLink(t, club, recordOpts{})
	b := e.browser()
	holdGoogle(t, b, "gary@example.test")
	held := b.cookies["rotra-player-google-held"].Value
	if w := b.do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(nil)}); w.Code != http.StatusOK {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	// A second tab that still carries the held cookie: that Google is on an account now (claimWithGoogle answers taken).
	b2 := e.browser()
	b2.cookies["rotra-player-google-held"] = &http.Cookie{Name: "rotra-player-google-held", Value: held}
	w := b2.do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(nil)})
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"outcome":"taken"`) || b2.has(accessCookie()) {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if e.count(t, `SELECT count(*) FROM player_accounts`) != 1 {
		t.Fatal("a replay must not make another account")
	}
}

func TestAnotherGoogleOnAUsedLinkIsAPlainFailureNotAPasswordMismatch(t *testing.T) {
	e := newEnv(t)
	e.flag(t, true)
	club := e.club(t, "Lahug Smash Club")
	token, _ := e.recordLink(t, club, recordOpts{})
	first := e.browser()
	holdGoogle(t, first, "gary@example.test")
	if w := first.do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(nil)}); w.Code != http.StatusOK {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	second := e.browser()
	holdGoogle(t, second, "someone.else@example.test")
	w := second.do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(nil)})
	if w.Code != http.StatusUnprocessableEntity || !strings.Contains(w.Body.String(), "Couldn't finish with Google") || strings.Contains(w.Body.String(), "password") {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if second.has(accessCookie()) || e.count(t, `SELECT count(*) FROM player_accounts`) != 1 {
		t.Fatal("the second Google got nothing from a used link")
	}
}

func TestAClaimOfARecordWithAPhoneOnFileKeepsThatPhone(t *testing.T) {
	e := newEnv(t)
	e.flag(t, true)
	club := e.club(t, "Lahug Smash Club")
	token, _ := e.recordLink(t, club, recordOpts{name: "Rita Record", phone: "+639175550401"})
	b := e.browser()
	holdGoogle(t, b, "rita@example.test")
	w := b.do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(obj{"phone": "", "fullName": "Rita Record"})})
	if w.Code != http.StatusOK {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if e.count(t, `SELECT count(*) FROM player_private_contacts WHERE phone_e164 = '+639175550401' AND email = 'rita@example.test'`) != 1 {
		t.Fatal("the phone on file is kept and the Google email is the ROTRA email")
	}
}

func TestAClaimLimitsThePerAddressAttempts(t *testing.T) {
	e := newEnv(t)
	e.flag(t, true)
	b := e.browser()
	var last int
	for i := 0; i < 40 && last != http.StatusTooManyRequests; i++ {
		last = b.do(t, req{method: "POST", path: "/api/claim/" + uuid.NewString() + "/google", body: claimBody(nil)}).Code
	}
	if last != http.StatusTooManyRequests {
		t.Fatalf("no limit after 40 attempts from one address (last %d)", last)
	}
}

// A later trip that decides something else must not leave the earlier held Google account usable: the claim would otherwise be made
// with an account the player did not just pick.
func TestAStaleHeldGoogleAccountDoesNotSurviveALaterTrip(t *testing.T) {
	e := newEnv(t)
	e.flag(t, true)
	e.player(t, playerOpts{email: "taken@example.test", google: "taken@example.test"})
	club := e.club(t, "Lahug Smash Club")
	token, _ := e.recordLink(t, club, recordOpts{})
	b := e.browser()
	holdGoogle(t, b, "first@example.test")
	if !b.has("rotra-player-google-held") {
		t.Fatal("the first trip holds its Google account")
	}
	b.trip(t, "claim", "claim", "/claim/x", claims{"email": "taken@example.test"})
	if b.has("rotra-player-google-held") {
		t.Fatal("a trip that decided taken leaves nothing held")
	}
	// The result of that trip says taken; it is not a held account to claim with.
	w := b.do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(nil)})
	if got := decode(t, w); got["outcome"] != "taken" || got["email"] != "taken@example.test" {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if e.count(t, `SELECT count(*) FROM club_player_claim_links WHERE state = 'consumed'`) != 0 {
		t.Fatal("nothing was claimed")
	}
	// Same for a login trip that found no account: no held account is left behind either.
	b2 := e.browser()
	holdGoogle(t, b2, "second@example.test")
	b2.trip(t, "login", "login", "/login", claims{"email": "nobody@example.test"})
	if b2.has("rotra-player-google-held") {
		t.Fatal("a not-connected trip leaves nothing held")
	}
	w = b2.do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(nil)})
	if w.Code != http.StatusUnprocessableEntity || !strings.Contains(w.Body.String(), "Couldn't finish with Google") {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
}

// A second trip that starts and never comes back still drops the held account, as startGoogleFlow's dropPendingGoogle does in
// google-oauth.ts: the claim is then the plain failure, never made with the account the first trip held.
func TestAnUnfinishedLaterTripDropsTheHeldGoogleAccount(t *testing.T) {
	e := newEnv(t)
	e.flag(t, true)
	club := e.club(t, "Lahug Smash Club")
	token, rec := e.recordLink(t, club, recordOpts{})
	b := e.browser()
	holdGoogle(t, b, "gary@example.test")
	b.startFlow(t, "claim", "claim", "/claim/x") // never finished: no callback
	if b.has("rotra-player-google-held") {
		t.Fatal("the start drops the held account")
	}
	want := e.browser().do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(nil)})
	w := b.do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(nil)})
	if w.Code != http.StatusUnprocessableEntity || w.Body.String() != want.Body.String() {
		t.Fatalf("%d %s, want %s", w.Code, w.Body.String(), want.Body.String())
	}
	got := decode(t, w)["error"].(obj)
	if got["code"] != "invalid" || got["fields"].(obj)["google"] != "Couldn't finish with Google. Try again." {
		t.Fatalf("%s", w.Body.String())
	}
	if b.has(accessCookie()) || e.count(t, `SELECT count(*) FROM player_accounts`) != 0 ||
		e.count(t, `SELECT count(*) FROM player_accounts WHERE google_email = 'gary@example.test'`) != 0 ||
		e.count(t, `SELECT count(*) FROM club_players WHERE id = $1 AND player_id IS NOT NULL`, rec) != 0 ||
		e.count(t, `SELECT count(*) FROM club_player_claim_links WHERE state = 'consumed'`) != 0 {
		t.Fatal("nothing is claimed and no Google is linked")
	}
}

// The start clears the held cookie with the callback's attributes only when one was sent, and a refused start leaves it alone.
func TestStartDropsAHeldGoogleAccountOnlyWhenTheTripCanStart(t *testing.T) {
	e := newEnv(t)
	e.flag(t, true)
	start := func(b *browser, h http.Handler, body obj) *httptest.ResponseRecorder {
		return b.doWith(t, h, req{method: "POST", path: "/api/auth/google/start", body: body})
	}
	held := func(b *browser) {
		holdGoogle(t, b, "gary@example.test")
		if !b.has("rotra-player-google-held") {
			t.Fatal("the trip holds its Google account")
		}
	}

	b := e.browser()
	held(b)
	w := start(b, e.handler, obj{"intent": "login", "key": "login"})
	c := cookieNamed(w, "rotra-player-google-held")
	if w.Code != http.StatusOK || c == nil || c.Value != "" || c.MaxAge >= 0 || c.Path != "/" || !c.HttpOnly || c.SameSite != http.SameSiteLaxMode || !c.Secure {
		t.Fatalf("%d held %+v", w.Code, c)
	}

	// Presence is enough, as in dropPendingGoogle: a held cookie that would not open is cleared too.
	junk := e.browser()
	junk.cookies["rotra-player-google-held"] = &http.Cookie{Name: "rotra-player-google-held", Value: "not-a-sealed-value"}
	if w := start(junk, e.handler, obj{"intent": "login", "key": "login"}); w.Code != http.StatusOK || cookieNamed(w, "rotra-player-google-held") == nil || junk.has("rotra-player-google-held") {
		t.Fatalf("an unopenable held cookie: %d %+v", w.Code, cookieNamed(w, "rotra-player-google-held"))
	}

	if w := start(e.browser(), e.handler, obj{"intent": "login", "key": "login"}); w.Code != http.StatusOK || cookieNamed(w, "rotra-player-google-held") != nil {
		t.Fatalf("nothing held, nothing to clear: %d %+v", w.Code, cookieNamed(w, "rotra-player-google-held"))
	}

	for name, run := range map[string]func(*browser) *httptest.ResponseRecorder{
		"invalid intent": func(b *browser) *httptest.ResponseRecorder {
			return start(b, e.handler, obj{"intent": "admin", "key": "login"})
		},
		"connect without a player": func(b *browser) *httptest.ResponseRecorder {
			return start(b, e.handler, obj{"intent": "connect", "key": "connect"})
		},
		"unconfigured": func(b *browser) *httptest.ResponseRecorder {
			return start(b, e.withoutClient(t), obj{"intent": "login", "key": "login"})
		},
	} {
		b := e.browser()
		held(b)
		w := run(b)
		if w.Code == http.StatusOK || cookieNamed(w, "rotra-player-google-held") != nil || !b.has("rotra-player-google-held") {
			t.Fatalf("%s: %d, a refused start keeps the held account: %+v", name, w.Code, cookieNamed(w, "rotra-player-google-held"))
		}
	}
}

// A second trip that starts and never comes back also clears the first trip's result, as startGoogleFlow's clearGoogleResult does
// in google-oauth.ts: a claim trip that decided taken (only peeked at) is then neither the claim's answer nor the outcome's.
func TestAnUnfinishedLaterTripClearsTheEarlierResult(t *testing.T) {
	e := newEnv(t)
	e.flag(t, true)
	e.player(t, playerOpts{email: "taken@example.test", google: "taken@example.test"})
	club := e.club(t, "Lahug Smash Club")
	token, rec := e.recordLink(t, club, recordOpts{})
	b := e.browser()
	b.trip(t, "claim", "claim", "/claim/x", claims{"email": "taken@example.test"})
	if p := b.do(t, req{method: "GET", path: "/api/auth/google/outcome"}); !strings.Contains(p.Body.String(), `"key":"claim"`) {
		t.Fatalf("the first trip's result is waiting: %s", p.Body.String())
	}
	w := b.doWith(t, e.handler, req{method: "POST", path: "/api/auth/google/start", body: obj{"intent": "claim", "key": "claim", "returnTo": "/claim/x"}})
	if w.Code != http.StatusOK {
		t.Fatalf("start: %d %s", w.Code, w.Body.String())
	}
	for name, httpOnly := range map[string]bool{"rotra-player-google-result": true, "rotra-player-google-return": false} {
		c := cookieNamed(w, name)
		if c == nil || c.Value != "" || c.MaxAge >= 0 || c.Path != "/" || c.HttpOnly != httpOnly || c.SameSite != http.SameSiteLaxMode || !c.Secure || b.has(name) {
			t.Fatalf("%s must be cleared: %+v", name, c)
		}
	}
	if p := b.do(t, req{method: "GET", path: "/api/auth/google/outcome"}); p.Code != http.StatusOK || strings.TrimSpace(p.Body.String()) != `{"waiting":null}` {
		t.Fatalf("nothing is waiting after the new start: %d %s", p.Code, p.Body.String())
	}
	want := e.browser().do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(nil)})
	w = b.do(t, req{method: "POST", path: "/api/claim/" + token + "/google", body: claimBody(nil)})
	if w.Code != http.StatusUnprocessableEntity || w.Body.String() != want.Body.String() {
		t.Fatalf("%d %s, want %s", w.Code, w.Body.String(), want.Body.String())
	}
	got := decode(t, w)["error"].(obj)
	if got["code"] != "invalid" || got["fields"].(obj)["google"] != "Couldn't finish with Google. Try again." {
		t.Fatalf("%s", w.Body.String())
	}
	if b.has(accessCookie()) || e.count(t, `SELECT count(*) FROM player_accounts WHERE google_email <> 'taken@example.test'`) != 0 ||
		e.count(t, `SELECT count(*) FROM club_players WHERE id = $1 AND player_id IS NOT NULL`, rec) != 0 ||
		e.count(t, `SELECT count(*) FROM club_player_claim_links WHERE state = 'consumed'`) != 0 {
		t.Fatal("nothing is claimed and no Google is linked")
	}
}

// A refused start clears no result: the earlier trip's answer is still there to read.
func TestARefusedStartLeavesTheEarlierResult(t *testing.T) {
	e := newEnv(t)
	e.flag(t, true)
	e.player(t, playerOpts{email: "taken@example.test", google: "taken@example.test"})
	for name, run := range map[string]func(*browser) *httptest.ResponseRecorder{
		"invalid intent": func(b *browser) *httptest.ResponseRecorder {
			return b.do(t, req{method: "POST", path: "/api/auth/google/start", body: obj{"intent": "admin", "key": "login"}})
		},
		"connect without a player": func(b *browser) *httptest.ResponseRecorder {
			return b.do(t, req{method: "POST", path: "/api/auth/google/start", body: obj{"intent": "connect", "key": "connect"}})
		},
		"unconfigured": func(b *browser) *httptest.ResponseRecorder {
			return b.doWith(t, e.withoutClient(t), req{method: "POST", path: "/api/auth/google/start", body: obj{"intent": "login", "key": "login"}})
		},
	} {
		b := e.browser()
		b.trip(t, "claim", "claim", "/claim/x", claims{"email": "taken@example.test"})
		w := run(b)
		if w.Code == http.StatusOK || cookieNamed(w, "rotra-player-google-result") != nil || cookieNamed(w, "rotra-player-google-return") != nil ||
			!b.has("rotra-player-google-result") || !b.has("rotra-player-google-return") {
			t.Fatalf("%s: %d, a refused start keeps the result", name, w.Code)
		}
		if p := b.do(t, req{method: "GET", path: "/api/auth/google/outcome"}); !strings.Contains(p.Body.String(), `"key":"claim"`) || !strings.Contains(p.Body.String(), "taken@example.test") {
			t.Fatalf("%s: the earlier result is still waiting: %s", name, p.Body.String())
		}
	}
}
