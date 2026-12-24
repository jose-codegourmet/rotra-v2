package queuewrites_test

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/session"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/config"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures/picturestest"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/queuewrites"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// The club logo of PATCH /api/club (packages/db/src/admin/club-logo.ts). The expected bodies are read off the TypeScript by hand.

const (
	logoLapsed     = "c7000000-0000-4000-8000-000000000002" // the account of Lapsed Club
	logoLapsedClub = "c9000000-0000-4000-8000-000000000002"
	logoOther      = "c7000000-0000-4000-8000-000000000003" // the account of Other Club
	logoOtherClub  = "c9000000-0000-4000-8000-000000000003"

	logoOld      = "https://old.test/storage/v1/object/public/club-logos/old.png"
	logoUnread   = `{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"logoUrl":"That image could not be read"}}}`
	logoRevision = `{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"revision":"Expected a whole-number revision."}}}`
	logoStale    = `{"error":{"code":"conflict","message":"This changed since you loaded it. Refresh and try again."}}`
)

// logoReset puts every club at revision 7 with an old logo and settings of its own, untouched since October, and forgets the events.
func logoReset(t *testing.T, e *writetest.Env) {
	t.Helper()
	e.Exec(t, `UPDATE clubs SET logo_ref = $1, default_players_per_court = 6, default_entrance_fee_minor = 5000, description = 'About us', court_rules = 'Be kind',
		post_template = 'Tonight', self_check_in_enabled = false, revision = 7, updated_at = '2026-10-01 00:00:00+00'`, logoOld)
	e.Exec(t, `DELETE FROM live_update_events`)
}

func logoRequest(e *writetest.Env, t *testing.T, subject string, revision, value any) writetest.Request {
	t.Helper()
	r := jsonRequest(e, t, "PATCH", "/api/club", map[string]any{"expectedRevision": revision, "logoUrl": value, "template": 5, "description": "ignored"})
	r.Bearer = e.ClubPass(t, subject)
	return r
}

// logoClub is the whole row of a club.
func logoClub(t *testing.T, e *writetest.Env, club string) (row string) {
	t.Helper()
	if err := e.Pool.QueryRow(e.Ctx, `SELECT c::text FROM clubs c WHERE id = $1`, club).Scan(&row); err != nil {
		t.Fatal(err)
	}
	return row
}

// logoWith is the row a save must leave: the one before with another logo, one revision up, at the clock's time.
func logoWith(t *testing.T, e *writetest.Env, club, ref string) (row string) {
	t.Helper()
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(e.Ctx) }()
	if err := tx.QueryRow(e.Ctx, `UPDATE clubs c SET logo_ref = NULLIF($2, ''), revision = 8, updated_at = $3 WHERE id = $1 RETURNING c::text`, club, ref, clock).Scan(&row); err != nil {
		t.Fatal(err)
	}
	return row
}

func logoAnswer(ref, revision string) string {
	if ref != "null" {
		ref = `"` + ref + `"`
	}
	return `{"club":{"id":"` + smashClub + `","name":"Smash Club","logoRef":` + ref + `,"defaultPlayersPerCourt":6,"defaultEntranceFee":{"amountMinor":5000,"currency":"PHP"},` +
		`"description":"About us","courtRules":"Be kind","postTemplate":"Tonight","selfCheckInEnabled":false,"revision":"` + revision + `"}}`
}

func TestClubLogo(t *testing.T) {
	b := picturestest.Start(t)
	var log bytes.Buffer
	e := picEnv(t, b.Store, &log)
	shape := regexp.MustCompile(`^logos/` + smashClub + `/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.png$`)
	oneEvent := func(t *testing.T) {
		t.Helper()
		if ev := events(t, e, `true`); len(ev) != 1 || ev[0].Kind != "club" || ev[0].Session != nil {
			t.Errorf("events %+v, want one club event", ev)
		}
	}
	good := queuewrites.GoodLogos()
	for _, s := range good {
		t.Run(s.Name, func(t *testing.T) {
			logoReset(t, e)
			before := b.Keys(t)
			w := e.Do(logoRequest(e, t, smash, "7", s.Value))
			added := slices.DeleteFunc(b.Keys(t), func(key string) bool { return slices.Contains(before, key) })
			if len(added) != 1 || !shape.MatchString(added[0]) {
				t.Fatalf("answered %d %s and added the files %v", w.Code, w.Body, added)
			}
			address := b.Store.Address(added[0])
			picExpect(t, w, 200, logoAnswer(address, "8"))
			if got, want := logoClub(t, e, smashClub), logoWith(t, e, smashClub, address); got != want {
				t.Errorf("row %s\nwant %s", got, want)
			}
			want := picturestest.Object{Data: string(s.PNG), ContentType: "image/png", CacheControl: "max-age=31536000"}
			if got, ok := b.Get(t, added[0]); !ok || got != want {
				t.Errorf("stored %v, %s, %s, %d bytes, want %d", ok, got.ContentType, got.CacheControl, len(got.Data), len(s.PNG))
			}
			oneEvent(t)
		})
	}
	t.Run("a replaced and a removed logo stay in the bucket", func(t *testing.T) {
		logoReset(t, e)
		before := len(b.Keys(t))
		for _, step := range []struct {
			revision string
			value    any
			files    int
		}{{"7", good[0].Value, 1}, {"8", good[1].Value, 2}, {"9", nil, 2}} {
			if w := e.Do(logoRequest(e, t, smash, step.revision, step.value)); w.Code != 200 {
				t.Fatalf("answered %d %s", w.Code, w.Body)
			}
			if n := len(b.Keys(t)) - before; n != step.files {
				t.Errorf("%d files after revision %s, want %d", n, step.revision, step.files)
			}
		}
		if n := count(t, e, `SELECT count(*)::int FROM clubs WHERE id = $1 AND logo_ref IS NULL AND revision = 10`, smashClub); n != 1 {
			t.Error("the logo is not removed at revision 10")
		}
	})
	// A trigger is no refusal: the commit could as well have gone through, so the file stays.
	t.Run("an unknown failure keeps the file", func(t *testing.T) {
		logoReset(t, e)
		row, before := logoClub(t, e, smashClub), len(b.Keys(t))
		e.Exec(t, `CREATE FUNCTION logo_fails() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'broken'; END $$`)
		e.Exec(t, `CREATE TRIGGER logo_fails BEFORE UPDATE ON clubs FOR EACH ROW EXECUTE FUNCTION logo_fails()`)
		defer e.Exec(t, `DROP FUNCTION logo_fails() CASCADE`)
		log.Reset()
		if w := e.Do(logoRequest(e, t, smash, "7", good[0].Value)); w.Code != 500 || !strings.Contains(log.String(), "broken") {
			t.Errorf("answered %d %s, logged %s", w.Code, w.Body, &log)
		}
		log.Reset()
		if n := len(b.Keys(t)) - before; n != 1 || logoClub(t, e, smashClub) != row {
			t.Errorf("%d files added, row %s", n, logoClub(t, e, smashClub))
		}
	})
	if log.Len() != 0 {
		t.Errorf("the uploads logged %s", &log)
	}
}

// What is refused, in order: the license, the revision's form, the image, a stale revision, then a missing store. Nothing is stored or written.
func TestClubLogoRefusals(t *testing.T) {
	b := picturestest.Start(t)
	good := queuewrites.GoodLogos()[0].Value
	const bad = "no image"
	type refusal struct {
		name, subject   string
		revision, value any
		status          int
		body            string
	}
	cases := []refusal{
		{"the license comes first", logoLapsed, "x", bad, 403, picNoLicense},
		{"the license, to remove", logoLapsed, "7", nil, 403, picNoLicense},
		{"the revision's form comes before the image", smash, "x", bad, 422, logoRevision},
		{"a revision that is a number", smash, 7, good, 422, logoRevision},
		{"no revision", smash, nil, good, 422, logoRevision},
		{"an empty revision", smash, "", good, 422, logoRevision},
		{"a revision with a space", smash, " 7", good, 422, logoRevision},
		{"a revision with a line end", smash, "7\n", good, 422, logoRevision},
		{"a revision with a sign", smash, "+7", nil, 422, logoRevision},
		{"the image comes before a stale revision", smash, "6", bad, 422, logoUnread},
		{"a stale revision comes before the store", smash, "6", good, 409, logoStale},
		{"a stale revision, to remove", smash, "6", nil, 409, logoStale},
		{"a revision beyond a bigint", smash, "99999999999999999999", good, 409, logoStale},
	}
	check := func(t *testing.T, e *writetest.Env, cases []refusal) {
		t.Helper()
		logoReset(t, e)
		clubs := []string{smashClub, logoLapsedClub}
		before := []string{logoClub(t, e, clubs[0]), logoClub(t, e, clubs[1])}
		for _, c := range cases {
			t.Run(c.name, func(t *testing.T) {
				picExpect(t, e.Do(logoRequest(e, t, c.subject, c.revision, c.value)), c.status, c.body)
				for i, club := range clubs {
					if got := logoClub(t, e, club); got != before[i] {
						t.Errorf("row %s\nwant %s", got, before[i])
					}
				}
				if keys := b.Keys(t); len(keys) != 0 {
					t.Errorf("the bucket has %v", keys)
				}
			})
		}
		if ev := events(t, e, `true`); len(ev) != 0 {
			t.Errorf("refused logos added events %+v", ev)
		}
	}
	e := picEnv(t, b.Store, io.Discard)
	check(t, e, cases)
	t.Run("images", func(t *testing.T) {
		var images []refusal
		for _, s := range queuewrites.BadLogos() {
			images = append(images, refusal{s.Name, smash, "7", s.Value, 422, logoUnread})
		}
		check(t, e, images)
	})
	t.Run("no store", func(t *testing.T) {
		off := picEnv(t, nil, io.Discard)
		check(t, off, append(slices.Clone(cases), refusal{"a good logo", smash, "7", good, 503, picOff}))
		picExpect(t, off.Do(logoRequest(off, t, smash, "7", nil)), 200, logoAnswer("null", "8"))
		if got, want := logoClub(t, off, smashClub), logoWith(t, off, smashClub, ""); got != want {
			t.Errorf("row %s\nwant %s", got, want)
		}
	})
	t.Run("a store that refuses the file", func(t *testing.T) {
		wrong := b.Settings
		wrong.SecretAccessKey = "not-the-secret"
		store, err := pictures.New(wrong)
		if err != nil {
			t.Fatal(err)
		}
		var log bytes.Buffer
		check(t, picEnv(t, store, &log), []refusal{{"a good logo", smash, "7", good, 503, picOff}})
		if got := log.String(); strings.Count(got, "storing a picture failed") != 1 || !strings.Contains(got, "level=WARN") || !strings.Contains(got, "request_id=") ||
			strings.Contains(got, wrong.SecretAccessKey) {
			t.Errorf("logged %q", got)
		}
	})
}

// logoService is a picture store in memory. What happens in an upload, how long it and a delete take and what the upload answers go by the
// club in the key.
type logoService struct {
	during      map[string]func()
	put, remove map[string]time.Duration
	status      map[string]int

	mu      sync.Mutex
	files   map[string]string // by path, the club
	deleted map[string]int
}

func (s *logoService) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	club := strings.Split(r.URL.Path, "/")[3] // /bucket/logos/<club>/<file>
	_, _ = io.Copy(io.Discard, r.Body)
	if r.Method == http.MethodDelete {
		time.Sleep(s.remove[club])
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.files, r.URL.Path)
		s.deleted[club]++
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if during := s.during[club]; during != nil {
		during()
	}
	time.Sleep(s.put[club]) // the file lands at the end, also when nobody waits any more
	s.mu.Lock()
	defer s.mu.Unlock()
	s.files[r.URL.Path] = club
	if status := s.status[club]; status != 0 {
		w.WriteHeader(status)
		return
	}
	w.Header().Set("ETag", `"x"`)
}

// of counts the files kept for a club and the deletes they had.
func (s *logoService) of(club string) (files, deleted int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, owner := range s.files {
		if owner == club {
			files++
		}
	}
	return files, s.deleted[club]
}

// logoServiceEnv is the routes on a logoService; the caller fills in what it does.
func logoServiceEnv(t *testing.T) (*writetest.Env, *logoService) {
	t.Helper()
	s := &logoService{during: map[string]func(){}, put: map[string]time.Duration{}, remove: map[string]time.Duration{}, status: map[string]int{}, files: map[string]string{}, deleted: map[string]int{}}
	server := httptest.NewServer(s)
	t.Cleanup(server.Close)
	store, err := pictures.New(config.Pictures{Endpoint: server.URL, Region: "test-region-1", Bucket: "test-pictures", AccessKeyID: "testkeyid", SecretAccessKey: "topsecretvalue", PublicBase: "https://pictures.test"})
	if err != nil {
		t.Fatal(err)
	}
	e := picEnv(t, store, io.Discard)
	logoReset(t, e)
	return e, s
}

// logoSend is e.Do with a context and a body of the caller's.
func logoSend(ctx context.Context, e *writetest.Env, req writetest.Request, body io.Reader) *httptest.ResponseRecorder {
	r := httptest.NewRequest(req.Method, req.Path, body).WithContext(ctx)
	r.Header.Set(httpapi.ProxySecretHeader, writetest.ProxySecret)
	r.Header.Set(session.AppHeader, "club")
	r.Header.Set("Authorization", "Bearer "+req.Bearer)
	w := httptest.NewRecorder()
	e.Handler.ServeHTTP(w, r)
	return w
}

// Something happens while the logo uploads.
func TestClubLogoChangedDuringUpload(t *testing.T) {
	e, service := logoServiceEnv(t)
	value := queuewrites.GoodLogos()[0].Value
	upload := func(t *testing.T, ctx context.Context) *httptest.ResponseRecorder {
		t.Helper()
		req := logoRequest(e, t, smash, "7", value)
		return logoSend(ctx, e, req, strings.NewReader(req.Body))
	}
	// run is on another goroutine than the test's, so it may not stop the test.
	run := func(sql string) func() {
		return func() {
			if _, err := e.Pool.Exec(e.Ctx, sql); err != nil {
				t.Error(err)
			}
		}
	}
	unsaved := func(t *testing.T, revision, deletes int) {
		t.Helper()
		if files, deleted := service.of(smashClub); files != 0 || deleted != deletes {
			t.Errorf("%d files and %d deletes, want 0 and %d", files, deleted, deletes)
		}
		if n := count(t, e, `SELECT count(*)::int FROM clubs WHERE id = $1 AND logo_ref = $2 AND revision = $3 AND updated_at < '2026-10-02'`, smashClub, logoOld, revision); n != 1 {
			t.Errorf("row %s", logoClub(t, e, smashClub))
		}
		if ev := events(t, e, `true`); len(ev) != 0 {
			t.Errorf("events %+v", ev)
		}
	}
	t.Run("the club changed: the file goes again", func(t *testing.T) {
		service.during[smashClub] = run(`UPDATE clubs SET revision = 8 WHERE id = '` + smashClub + `'`)
		picExpect(t, upload(t, e.Ctx), 409, logoStale)
		unsaved(t, 8, 1)
	})
	t.Run("the license ended: the file goes again", func(t *testing.T) {
		logoReset(t, e)
		service.during[smashClub] = run(`UPDATE club_entitlements SET effective_access_ends_at = '2026-11-01' WHERE club_id = '` + smashClub + `'`)
		picExpect(t, upload(t, e.Ctx), 403, picNoLicense)
		unsaved(t, 7, 2)
		e.Exec(t, `UPDATE club_entitlements SET effective_access_ends_at = '2027-10-01' WHERE club_id = $1`, smashClub)
	})
	t.Run("the client left: the logo is saved", func(t *testing.T) {
		logoReset(t, e)
		ctx, leave := context.WithCancel(e.Ctx)
		defer leave()
		service.during[smashClub] = leave
		if w := upload(t, ctx); w.Code != 200 {
			t.Errorf("answered %d %s", w.Code, w.Body)
		}
		if files, deleted := service.of(smashClub); files != 1 || deleted != 2 {
			t.Errorf("%d files and %d deletes, want 1 and 2", files, deleted)
		}
	})
}

// A failed upload may have left its file, which is deleted; a file that was there before is not this upload's.
func TestClubLogoFailedUpload(t *testing.T) {
	e, service := logoServiceEnv(t)
	service.status[smashClub], service.status[logoOtherClub] = http.StatusInternalServerError, http.StatusPreconditionFailed
	value := queuewrites.GoodLogos()[0].Value
	for _, c := range []struct {
		subject, club  string
		files, deletes int
	}{{smash, smashClub, 0, 1}, {logoOther, logoOtherClub, 1, 0}} {
		row := logoClub(t, e, c.club)
		picExpect(t, e.Do(logoRequest(e, t, c.subject, "7", value)), 503, picOff)
		if files, deleted := service.of(c.club); files != c.files || deleted != c.deletes || logoClub(t, e, c.club) != row {
			t.Errorf("%d files and %d deletes, want %d and %d; row %s", files, deleted, c.files, c.deletes, logoClub(t, e, c.club))
		}
	}
}

// The apps stop waiting after 10 seconds and say that nothing was saved: by then Go has answered, or it saves nothing. The three clubs
// wait at the same time.
func TestClubLogoSlow(t *testing.T) {
	e, service := logoServiceEnv(t)
	e.Exec(t, `UPDATE club_entitlements SET effective_access_ends_at = '2027-10-01' WHERE club_id = $1`, logoLapsedClub)
	// Smash Club's upload takes too long. Lapsed Club's is slow, then refused, and so is its delete. Other Club waits for its own row.
	service.put[smashClub] = 8 * time.Second
	service.put[logoLapsedClub], service.remove[logoLapsedClub] = 6*time.Second, 4*time.Second
	service.during[logoLapsedClub] = func() {
		if _, err := e.Pool.Exec(e.Ctx, `UPDATE clubs SET revision = 8 WHERE id = $1`, logoLapsedClub); err != nil {
			t.Error(err)
		}
	}
	rows := map[string]string{smashClub: logoClub(t, e, smashClub), logoOtherClub: logoClub(t, e, logoOtherClub)}
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(e.Ctx) }()
	if _, err := tx.Exec(e.Ctx, `SELECT 1 FROM clubs WHERE id = $1 FOR UPDATE`, logoOtherClub); err != nil {
		t.Fatal(err)
	}

	type answer struct {
		w    *httptest.ResponseRecorder
		took time.Duration
	}
	value := queuewrites.GoodLogos()[0].Value
	began := time.Now()
	answers := map[string]chan answer{}
	for _, subject := range []string{smash, logoLapsed, logoOther} {
		request, done := logoRequest(e, t, subject, "7", value), make(chan answer, 1)
		answers[subject] = done
		go func() { w := e.Do(request); done <- answer{w, time.Since(began)} }()
	}
	for _, c := range []struct {
		subject string
		after   time.Duration
		status  int
		body    string
	}{{smash, 7 * time.Second, 503, picOff}, {logoOther, 8 * time.Second, 503, picOff}, {logoLapsed, 9 * time.Second, 409, logoStale}} {
		a := <-answers[c.subject]
		picExpect(t, a.w, c.status, c.body)
		if a.took < c.after || a.took >= 10*time.Second {
			t.Errorf("%s was answered after %s, want %s", c.subject, a.took, c.after)
		}
	}
	// Only now is the row free again.
	if files, deleted := service.of(logoOtherClub); files != 0 || deleted != 1 {
		t.Errorf("the club that waited has %d files and %d deletes, want 0 and 1", files, deleted)
	}
	if err := tx.Commit(e.Ctx); err != nil {
		t.Fatal(err)
	}
	for _, club := range []string{smashClub, logoLapsedClub} {
		waitFor(t, e, func() bool { files, deleted := service.of(club); return files == 0 && deleted == 1 })
	}
	for club, row := range rows {
		if got := logoClub(t, e, club); got != row {
			t.Errorf("row %s\nwant %s", got, row)
		}
	}
	if ev := events(t, e, `true`); len(ev) != 0 {
		t.Errorf("events %+v", ev)
	}
}

// logoSlowBody is a body that starts to arrive after a while.
type logoSlowBody struct {
	io.Reader
	wait time.Duration
}

func (b *logoSlowBody) Read(p []byte) (int, error) {
	time.Sleep(b.wait)
	b.wait = 0
	return b.Reader.Read(p)
}

// The apps' 10 seconds run while the body arrives. The upload alone is within its limit; with the body before it, it is not.
func TestClubLogoSlowBody(t *testing.T) {
	e, service := logoServiceEnv(t)
	service.put[smashClub] = 5 * time.Second
	row := logoClub(t, e, smashClub)
	req := logoRequest(e, t, smash, "7", queuewrites.GoodLogos()[0].Value)
	began := time.Now()
	w := logoSend(e.Ctx, e, req, &logoSlowBody{strings.NewReader(req.Body), 4 * time.Second})
	if took := time.Since(began); took < 7*time.Second || took >= 8*time.Second {
		t.Errorf("answered after %s, want 7 seconds", took)
	}
	picExpect(t, w, 503, picOff)
	waitFor(t, e, func() bool { files, deleted := service.of(smashClub); return files == 0 && deleted == 1 })
	if got := logoClub(t, e, smashClub); got != row {
		t.Errorf("row %s\nwant %s", got, row)
	}
}
