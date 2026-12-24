package playerwrites_test

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/session"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/config"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures/picturestest"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/playerwrites"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/signedin"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// The picture save: PATCH /api/me/profile with a multipart body, as the Player app's Route Handler sends it.

const (
	bobID = "d4000000-0000-4000-8000-000000000002"
	halID = "d4000000-0000-4000-8000-000000000008"

	alicePhoto = "https://example.test/alice.png" // the seed's picture of Alice

	picUnreadable = `{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"picture":"That image could not be read."}}}`
	picRefused    = `{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"picture":"That image could not be read or exceeds 2 MiB."}}}`
	picNoPick     = `{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"picture":"Choose a character."}}}`
	picRevision   = `{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"revision":"Reload and try again."}}}`
	picStale      = `{"error":{"code":"conflict","message":"This changed since you loaded it. Refresh and try again."}}`
	picOff        = `{"error":{"code":"unavailable","message":"This is not available right now."}}`

	picEnd      = "--x--\r\n"
	picMaxPhoto = 2 * 1024 * 1024
	picMaxBody  = 4*1024*1024 + 16*1024
)

// picEnv is fresh with this picture store (nil: none). What the writes log goes to out.
func picEnv(t *testing.T, store *pictures.Store, out io.Writer) *writetest.Env {
	t.Helper()
	e := writetest.NewEnv(t, now, func(pool *pgxpool.Pool, auth *session.Authenticator, log *slog.Logger, now func() time.Time) func(*http.ServeMux) {
		routes, err := playerwrites.Routes(playerwrites.Deps{Pool: pool, Auth: auth, Logger: slog.New(slog.NewTextHandler(out, nil)), Now: now, Pictures: store})
		if err != nil {
			t.Fatal(err)
		}
		register, err := signedin.Register(signedin.Deps{Pool: pool, Auth: auth, Logger: log, Now: now, Routes: []func(*signedin.Router){routes}})
		if err != nil {
			t.Fatal(err)
		}
		return register
	})
	e.Players = true
	e.Reseed(t, writetest.ReadSeed(t, "testdata", "player.seed.sql"), nil)
	return e
}

func picPart(headers string, value []byte) string {
	return "--x\r\n" + headers + "\r\n\r\n" + string(value) + "\r\n"
}

func picField(name, value string) string {
	return picPart(`Content-Disposition: form-data; name="`+name+`"`, []byte(value))
}

// picFile is a photo field with the name and type that the sender claims.
func picFile(filename, contentType string, data []byte) string {
	return picPart(`Content-Disposition: form-data; name="photo"; filename="`+filename+`"`+"\r\nContent-Type: "+contentType, data)
}

// picForm is the start of a form: the revision and the kind.
func picForm(revision, kind string) string {
	return picField("expectedRevision", revision) + picField("kind", kind)
}

func picPhoto(revision string, data []byte) string {
	return picForm(revision, "photo") + picFile("blob", "application/octet-stream", data) + picEnd
}

func picCharacter(revision, id string) string {
	return picForm(revision, "character") + picField("id", id) + picEnd
}

func picRequest(pass, form string) writetest.Request {
	return writetest.Request{Method: "PATCH", Path: "/api/me/profile", App: "player", Bearer: pass, Body: form,
		Headers: map[string]string{"Content-Type": "multipart/form-data; boundary=x"}}
}

func picSave(t *testing.T, e *writetest.Env, who, form string) *httptest.ResponseRecorder {
	t.Helper()
	return e.Do(picRequest(e.PlayerPass(t, who), form))
}

func picExpect(t *testing.T, w *httptest.ResponseRecorder, status int, body string) {
	t.Helper()
	if w.Code != status || w.Body.String() != body {
		t.Errorf("answered %d %s\nwant     %d %s", w.Code, w.Body, status, body)
	}
}

// picRow is a player's picture, the one before, the revision and whether the clock of the test stamped the row.
func picRow(t *testing.T, e *writetest.Env, id string) string {
	t.Helper()
	return scalar(t, e, `SELECT concat_ws(' ', COALESCE(avatar_ref, 'none'), COALESCE(avatar_previous_ref, 'none'), revision, updated_at = $2) FROM players WHERE id = $1`, id, now)
}

// picOthers is every player's row but one, and every audit row and live update.
func picOthers(t *testing.T, e *writetest.Env, id string) string {
	t.Helper()
	return scalar(t, e, `SELECT (SELECT string_agg(p::text, '|' ORDER BY p.id) FROM players p WHERE p.id <> $1)
		|| ' audit ' || (SELECT count(*) FROM admin_audit_events) || ' live ' || (SELECT count(*) FROM live_update_events)`, id)
}

// picSaved checks a 200: the answer is the profile as the read answers it now, and the next revision.
func picSaved(t *testing.T, e *writetest.Env, who, revision string, w *httptest.ResponseRecorder) {
	t.Helper()
	read := send(e, t, who, "GET", "/api/me/profile", "")
	want := strings.TrimSuffix(strings.TrimSpace(read.Body.String()), "}") + `,"revision":"` + revision + `"}`
	if read.Code != 200 || w.Code != 200 || strings.TrimSpace(w.Body.String()) != want {
		t.Errorf("answered %d %s\nwant     200 %s", w.Code, w.Body, want)
	}
	if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
		t.Errorf("Cache-Control %q", got)
	}
}

func waitFor(t *testing.T, ready func() bool) {
	t.Helper()
	for range 200 {
		if ready() {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatal("timed out waiting")
}

func TestPictureOfAPhoto(t *testing.T) {
	b := picturestest.Start(t)
	var log bytes.Buffer
	e := picEnv(t, b.Store, &log)
	shape := regexp.MustCompile(`^players/` + aliceID + `/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|gif|webp)$`)
	revision := 3
	// upload saves Alice's photo and checks everything the save leaves; it returns the key of the new file.
	upload := func(t *testing.T, form func(revision string) string, want picturestest.Sample) string {
		t.Helper()
		before, others := b.Keys(t), picOthers(t, e, aliceID)
		w := picSave(t, e, alice, form(strconv.Itoa(revision)))
		revision++
		picSaved(t, e, alice, strconv.Itoa(revision), w)
		ref := scalar(t, e, `SELECT COALESCE(avatar_ref, 'none') FROM players WHERE id = $1`, aliceID)
		key, ok := b.Store.Key(ref)
		if !ok || !shape.MatchString(key) || !strings.HasSuffix(key, "."+want.Extension) || slices.Contains(before, key) {
			t.Fatalf("picture %q names no new file of the player", ref)
		}
		var answer struct{ Profile struct{ Picture *string } }
		if err := json.Unmarshal(w.Body.Bytes(), &answer); err != nil || answer.Profile.Picture == nil || *answer.Profile.Picture != ref {
			t.Errorf("the answer's picture is not %s: %s", ref, w.Body)
		}
		if got, wantRow := picRow(t, e, aliceID), ref+" none "+strconv.Itoa(revision)+" t"; got != wantRow {
			t.Errorf("row %q, want %q", got, wantRow)
		}
		stored := picturestest.Object{Data: string(want.Data), ContentType: want.ContentType, CacheControl: "max-age=31536000"}
		if got, ok := b.Get(t, key); !ok || got != stored {
			t.Errorf("stored %v, %s, %s, %d bytes", ok, got.ContentType, got.CacheControl, len(got.Data))
		}
		if after := b.Keys(t); len(after) != len(before)+1 {
			t.Errorf("the bucket has %v, want the files of before and the new one", after)
		}
		if after := picOthers(t, e, aliceID); after != others {
			t.Errorf("another player, the audit or the live updates changed: %s\nbefore: %s", after, others)
		}
		return key
	}
	plain := func(data []byte) func(string) string {
		return func(revision string) string { return picPhoto(revision, data) }
	}

	samples := append([]picturestest.Sample{picturestest.Photo(t, "jpg", 512, 512), picturestest.Photo(t, "png", 512, 512), picturestest.Photo(t, "gif", 512, 512)}, picturestest.SharpSamples...)
	for _, s := range samples {
		t.Run(s.Name, func(t *testing.T) { upload(t, plain(s.Data), s) })
	}
	png := picturestest.Photo(t, "png", 9, 9)
	t.Run("the sender's name and type are not used", func(t *testing.T) {
		upload(t, func(revision string) string {
			return picForm(revision, "photo") + picFile("../../evil.html", "text/html", png.Data) + picEnd
		}, png)
	})
	t.Run("the form names no other player", func(t *testing.T) {
		upload(t, func(revision string) string {
			return picField("playerId", bobID) + picField("id", bobID) + picPhoto(revision, png.Data)
		}, png)
	})
	t.Run("exactly 2 MiB", func(t *testing.T) {
		largest := png
		largest.Data = append(slices.Clone(png.Data), make([]byte, picMaxPhoto)...)[:picMaxPhoto]
		upload(t, plain(largest.Data), largest)
	})
	t.Run("the revision stays exact", func(t *testing.T) {
		picSaved(t, e, bob, "9007199254740994", picSave(t, e, bob, picPhoto(bobRev, png.Data)))
	})
	t.Run("the file of the picture before stays", func(t *testing.T) {
		before := b.Keys(t)
		revision++
		picSaved(t, e, alice, strconv.Itoa(revision), picSave(t, e, alice, picForm(strconv.Itoa(revision-1), "initials")+picEnd))
		if after := b.Keys(t); !slices.Equal(after, before) {
			t.Errorf("the bucket has %v, want %v", after, before)
		}
	})
	if log.Len() != 0 {
		t.Errorf("the uploads logged %s", &log)
	}
}

// A player with no RTR ID has no profile to answer with: the picture is saved and the answer is not_found, as in the TypeScript.
func TestPictureOfAPlayerWithNoRTRID(t *testing.T) {
	b := picturestest.Start(t)
	e := picEnv(t, b.Store, io.Discard)
	const eve, eveID = "f4000000-0000-4000-8000-000000000005", "d4000000-0000-4000-8000-000000000005"
	const notFound = `{"error":{"code":"not_found","message":"Not found."}}`
	picExpect(t, picSave(t, e, eve, picCharacter("2", "b")), 404, notFound)
	if got := picRow(t, e, eveID); got != "character:b none 3 t" {
		t.Errorf("row %q", got)
	}
	picExpect(t, picSave(t, e, eve, picPhoto("3", picturestest.Photo(t, "png", 9, 9).Data)), 404, notFound)
	if keys := b.Keys(t); len(keys) != 1 || picRow(t, e, eveID) != b.Store.Address(keys[0])+" none 4 t" {
		t.Errorf("row %q, files %v", picRow(t, e, eveID), keys)
	}
}

// Initials and a character need no store.
func TestPictureWithoutAPhoto(t *testing.T) {
	var unset *pictures.Store // as main passes a store that is off
	e := picEnv(t, unset, io.Discard)
	const uploaded = "11111111-2222-4333-8444-555555555555"
	e.Exec(t, `INSERT INTO profile_characters (id, image, shown, uploaded_at, number) SELECT $1, image, true, uploaded_at, 9001 FROM profile_characters WHERE id = 'a'`, uploaded)
	e.Exec(t, `UPDATE players SET avatar_previous_ref = 'https://example.test/before.png' WHERE id = $1`, aliceID)
	others := picOthers(t, e, aliceID)
	for i, c := range []struct{ name, form, ref string }{
		{"a character", picCharacter("3", "b"), "character:b"},
		{"an uploaded character, and a leading zero", picCharacter("04", uploaded), "character:" + uploaded},
		{"the first character has an empty id", picCharacter("5", ""), "character:"},
		{"initials", picForm("6", "initials") + picEnd, "none"},
		{"initials ignore a photo", picForm("7", "initials") + picFile("p", "image/png", []byte("no picture")) + picEnd, "none"},
		{"the first field of a name counts", picForm("8", "character") + picField("id", "c") + picForm("1", "photo") + picField("id", "d") + picEnd, "character:c"},
	} {
		t.Run(c.name, func(t *testing.T) {
			next := strconv.Itoa(4 + i)
			picSaved(t, e, alice, next, picSave(t, e, alice, c.form))
			if got, want := picRow(t, e, aliceID), c.ref+" https://example.test/before.png "+next+" t"; got != want {
				t.Errorf("row %q, want %q", got, want)
			}
		})
	}
	if after := picOthers(t, e, aliceID); after != others {
		t.Errorf("another player, the audit or the live updates changed: %s\nbefore: %s", after, others)
	}
}

// What is refused, in the TypeScript's order: the form, the revision's text, the character or the photo, the revision, the store. Nothing
// is stored or written.
func TestPictureRefusals(t *testing.T) {
	b := picturestest.Start(t)
	e := picEnv(t, b.Store, io.Discard)
	e.Exec(t, `UPDATE profile_characters SET shown = false WHERE id = 'e'`)
	e.Exec(t, `UPDATE profile_characters SET deleted_at = now(), shown = false WHERE id = 'f'`)
	png := picturestest.Photo(t, "png", 9, 9).Data
	photo := func(data []byte) string { return picPhoto("3", data) }
	type refusal struct {
		name, form string
		status     int
		body       string
	}
	cases := []refusal{
		{"an empty body", "", 422, picUnreadable},
		{"no revision", picField("kind", "initials") + picEnd, 422, picUnreadable},
		{"a file as the revision", picPart(`Content-Disposition: form-data; name="expectedRevision"; filename="a"`, []byte("3")) + picField("kind", "initials") + picEnd, 422, picUnreadable},
		{"no kind", picField("expectedRevision", "3") + picEnd, 422, picUnreadable},
		{"an unknown kind", picForm("3", "previous") + picEnd, 422, picUnreadable},
		{"a character with no id", picForm("3", "character") + picEnd, 422, picUnreadable},
		{"no photo", picForm("3", "photo") + picEnd, 422, picUnreadable},
		{"a photo that is text", picForm("3", "photo") + picField("photo", string(png)) + picEnd, 422, picUnreadable},
		{"a body that stops early", picForm("3", "initials"), 422, picUnreadable},
		{"a body that stops after a boundary", picForm("3", "initials") + "--x\r\n", 422, picUnreadable},
		{"a body over the limit", picForm("3", "initials") + picField("more", strings.Repeat("x", picMaxBody)) + picEnd, 422, picUnreadable},
		{"the form comes before the revision", picForm("x", "photo") + picEnd, 422, picUnreadable},

		{"no number", picCharacter("x", "zz"), 422, picRevision},
		{"an empty revision", picCharacter("", "b"), 422, picRevision},
		{"a sign", picCharacter("+3", "b"), 422, picRevision},
		{"hexadecimal", picCharacter("0x3", "b"), 422, picRevision},
		{"white space", picCharacter("3 ", "b"), 422, picRevision},
		{"a line break", picCharacter("3\n", "b"), 422, picRevision},
		{"other digits", picCharacter("٣", "b"), 422, picRevision},
		{"the largest bigint", picCharacter("9223372036854775807", "b"), 422, picRevision},
		{"over the largest bigint", picCharacter("9999999999999999999", "b"), 422, picRevision},
		{"20 digits", picCharacter("00000000000000000003", "b"), 422, picRevision},
		{"the revision's text comes before the photo", picPhoto("x", []byte("no picture")), 422, picRevision},

		{"an unknown character", picCharacter("3", "zz"), 422, picNoPick},
		{"a hidden character", picCharacter("3", "e"), 422, picNoPick},
		{"a deleted character", picCharacter("3", "f"), 422, picNoPick},
		{"the character comes before the revision", picCharacter("2", "e"), 422, picNoPick},

		{"one byte over 2 MiB", photo(append(slices.Clone(png), make([]byte, picMaxPhoto)...)[:picMaxPhoto+1]), 422, picRefused},
		{"513 wide", photo(picturestest.Photo(t, "png", 513, 1).Data), 422, picRefused},
		{"513 tall", photo(picturestest.Photo(t, "jpg", 1, 513).Data), 422, picRefused},
		{"a WebP frame larger than its canvas", photo([]byte("RIFF\x28\x00\x00\x00WEBPVP8X\x0a\x00\x00\x00\x00\x00\x00\x00\x08\x00\x00\x08\x00\x00VP8 \x0a\x00\x00\x00\x00\x00\x00\x9d\x01\x2a\x01\x02\x01\x02")), 422, picRefused},
		{"HTML called a PNG", picForm("3", "photo") + picFile("p.png", "image/png", []byte("<!doctype html><script>1</script>")) + picEnd, 422, picRefused},
		{"SVG", photo([]byte(`<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>`)), 422, picRefused},
		{"HEIC", photo([]byte("\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic")), 422, picRefused},
		{"an empty file", photo(nil), 422, picRefused},
		{"a second photo does not help", picForm("3", "photo") + picFile("p", "image/png", nil) + picFile("p", "image/png", png) + picEnd, 422, picRefused},
		{"the photo comes before the revision", picPhoto("2", []byte("no picture")), 422, picRefused},

		{"a stale photo", picPhoto("2", png), 409, picStale},
		{"a stale character", picCharacter("2", "b"), 409, picStale},
		{"stale initials", picForm("4", "initials") + picEnd, 409, picStale},
	}
	check := func(t *testing.T, e *writetest.Env, cases []refusal) {
		t.Helper()
		row, others := picRow(t, e, aliceID), picOthers(t, e, aliceID)
		for _, c := range cases {
			t.Run(c.name, func(t *testing.T) { picExpect(t, picSave(t, e, alice, c.form), c.status, c.body) })
		}
		if got := picRow(t, e, aliceID); got != row || !strings.HasPrefix(got, alicePhoto+" none 3 ") {
			t.Errorf("row %q, want %q", got, row)
		}
		if got := picOthers(t, e, aliceID); got != others {
			t.Errorf("a refused save changed another player, the audit or the live updates")
		}
		if keys := b.Keys(t); len(keys) != 0 {
			t.Errorf("refused saves left %v", keys)
		}
	}
	check(t, e, cases)

	good := refusal{"a good photo", photo(png), 503, picOff}
	t.Run("no store: only a photo that is otherwise fine is unavailable", func(t *testing.T) {
		e := picEnv(t, nil, io.Discard)
		check(t, e, []refusal{good, {"stale", picPhoto("2", png), 409, picStale}, {"unreadable", photo(nil), 422, picRefused}})
	})
	t.Run("a store that refuses the file", func(t *testing.T) {
		wrong := b.Settings
		wrong.SecretAccessKey = "not-the-secret"
		store, err := pictures.New(wrong)
		if err != nil {
			t.Fatal(err)
		}
		var log bytes.Buffer
		check(t, picEnv(t, store, &log), []refusal{good})
		if got := log.String(); strings.Count(got, "storing a picture failed") != 1 || strings.Contains(got, wrong.SecretAccessKey) {
			t.Errorf("logged %q", got)
		}
	})
}

// The Route Handler sends an empty multipart form first and goes on to the photo only when that is answered 422.
func TestPictureFormIsReadOnlyForASignedInPlayer(t *testing.T) {
	e := picEnv(t, nil, io.Discard)
	probe := func(pass string) *httptest.ResponseRecorder {
		r := picRequest(pass, "")
		r.Headers = map[string]string{"Content-Type": "multipart/form-data"}
		return e.Do(r)
	}
	picExpect(t, probe(e.PlayerPass(t, alice)), 422, picUnreadable)
	if w := probe(""); w.Code != 401 {
		t.Errorf("signed out: %d %s", w.Code, w.Body)
	}
	if w := probe("not-a-pass"); w.Code != 401 {
		t.Errorf("a bad pass: %d %s", w.Code, w.Body)
	}
	e.RelinkAdmins(t)
	if w := probe(e.AdminPass(t, "ad100000-0000-4000-8000-000000000001")); w.Code != 403 || code(t, w) != "wrong_account" {
		t.Errorf("an Admin's pass: %d %s", w.Code, w.Body)
	}
	pass := e.PlayerPass(t, dan)
	e.Exec(t, `UPDATE player_accounts SET disabled_at = $2 WHERE player_id = $1`, danID, now)
	if w := probe(pass); w.Code != 401 && w.Code != 403 {
		t.Errorf("a disabled account: %d %s", w.Code, w.Body)
	}
	// After the deadline a player with no Google account is refused.
	e.Exec(t, `UPDATE feature_flags SET value = true WHERE key = 'player_google_sign_in'`)
	e.Clock.Set(time.Date(2027, 1, 2, 4, 0, 0, 0, time.UTC))
	if w := probe(e.PlayerPass(t, bob)); w.Code != 403 || code(t, w) != "forbidden" {
		t.Errorf("no Google account: %d %s", w.Code, w.Body)
	}
}

// A body with no declared length is held to the same limit, also behind the closing boundary.
func TestPictureFormOfUnknownLength(t *testing.T) {
	e := picEnv(t, nil, io.Discard)
	r := httptest.NewRequest("PATCH", "/api/me/profile", io.MultiReader(strings.NewReader(picForm("3", "initials")+picEnd), strings.NewReader(strings.Repeat("x", picMaxBody))))
	r.Host = "localhost:9001"
	for name, value := range map[string]string{"X-Rotra-Proxy-Secret": writetest.ProxySecret, "X-Rotra-App": "player", "Authorization": "Bearer " + e.PlayerPass(t, alice), "Content-Type": "multipart/form-data; boundary=x"} {
		r.Header.Set(name, value)
	}
	w := httptest.NewRecorder()
	e.Handler.ServeHTTP(w, r)
	picExpect(t, w, 422, picUnreadable)
}

// The profile of the answer is read before the commit: when that takes too long nothing is saved.
func TestPictureWhoseAnswerTakesTooLong(t *testing.T) {
	b := picturestest.Start(t)
	e := picEnv(t, b.Store, io.Discard)
	request := picRequest(e.PlayerPass(t, alice), picPhoto("3", picturestest.Photo(t, "png", 9, 9).Data))
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(e.Ctx) }()
	if _, err := tx.Exec(e.Ctx, `LOCK TABLE player_social_links IN ACCESS EXCLUSIVE MODE`); err != nil {
		t.Fatal(err)
	}
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- e.Do(request) }()
	var w *httptest.ResponseRecorder
	select {
	case w = <-done:
	case <-time.After(10 * time.Second):
		t.Error("no answer within 10 seconds")
	}
	if err := tx.Rollback(e.Ctx); err != nil {
		t.Fatal(err)
	}
	if w == nil {
		w = <-done
	}
	picExpect(t, w, 503, picOff)
	if got := picRow(t, e, aliceID); !strings.HasPrefix(got, alicePhoto+" none 3 ") {
		t.Errorf("row %q", got)
	}
	waitFor(t, func() bool { return len(b.Keys(t)) == 0 })
}

// The Google gate takes 4 seconds here and the row stays locked: the time of both counts, so the answer still comes within the app's wait.
func TestPictureTimeStartsBeforeThePassCheck(t *testing.T) {
	e := picEnv(t, nil, io.Discard)
	e.Clock.Set(time.Date(2027, 1, 2, 4, 0, 0, 0, time.UTC)) // after the deadline the gate reads feature_flags
	request := picRequest(e.PlayerPass(t, hal), picForm("1", "initials")+picEnd)
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(e.Ctx) }()
	if _, err := tx.Exec(e.Ctx, `LOCK TABLE feature_flags IN ACCESS EXCLUSIVE MODE`); err != nil {
		t.Fatal(err)
	}
	row, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = row.Rollback(e.Ctx) }()
	if _, err := row.Exec(e.Ctx, `SELECT 1 FROM players WHERE id = $1 FOR UPDATE`, halID); err != nil {
		t.Fatal(err)
	}
	began := time.Now()
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- e.Do(request) }()
	time.Sleep(4 * time.Second)
	if err := tx.Rollback(e.Ctx); err != nil {
		t.Fatal(err)
	}
	w := <-done
	picExpect(t, w, 503, picOff)
	if took := time.Since(began); took < 4*time.Second || took >= 10*time.Second {
		t.Errorf("answered after %s", took)
	}
}

// The spellings of the path that the app forwards without its Route Handler name no route here.
func TestPictureUnderAnotherSpelling(t *testing.T) {
	e := picEnv(t, nil, io.Discard)
	pass := e.PlayerPass(t, alice)
	for _, path := range []string{"/api/me/%2570rofile", "/api/%256De/profile", "/api/me/Profile", "/api/ME/profile", "/api/me%2Fprofile", "/api/me/profile/x", "/api//me/profile"} {
		r := picRequest(pass, picForm("3", "initials")+picEnd)
		r.Path = path
		// Two slashes are sent on to the plain path, which the app gives to its Route Handler.
		if w := e.Do(r); w.Code != 404 && (path != "/api//me/profile" || w.Code != 307 || w.Header().Get("Location") != "/api/me/profile") {
			t.Errorf("%s: %d %s %s", path, w.Code, w.Header().Get("Location"), w.Body)
		}
	}
	// A type written another way is no picture in the app and none here: the body is read as JSON.
	r := picRequest(pass, picForm("3", "initials")+picEnd)
	r.Headers = map[string]string{"Content-Type": "Multipart/Form-Data; boundary=x"}
	if w := e.Do(r); w.Code != 422 {
		t.Errorf("another case of the type: %d %s", w.Code, w.Body)
	}
	if got := picRow(t, e, aliceID); !strings.HasPrefix(got, alicePhoto+" none 3 ") {
		t.Errorf("row %q", got)
	}
}

// The player changes between the read and the write, which waits for that change; the new file goes again.
func TestPictureLostToAnotherChange(t *testing.T) {
	b := picturestest.Start(t)
	e := picEnv(t, b.Store, io.Discard)
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(e.Ctx) }()
	var pid int
	if err := tx.QueryRow(e.Ctx, `UPDATE players SET revision = revision + 1 WHERE id = $1 RETURNING pg_backend_pid()`, aliceID).Scan(&pid); err != nil {
		t.Fatal(err)
	}
	request := picRequest(e.PlayerPass(t, alice), picPhoto("3", picturestest.Photo(t, "png", 9, 9).Data))
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- e.Do(request) }()
	waitFor(t, func() bool {
		return scalar(t, e, `SELECT count(*)::text FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`, pid) == "1"
	})
	if keys := b.Keys(t); len(keys) != 1 {
		t.Errorf("the bucket has %v while the write waits, want the new file", keys)
	}
	if err := tx.Commit(e.Ctx); err != nil {
		t.Fatal(err)
	}
	picExpect(t, <-done, 409, picStale)
	if got := picRow(t, e, aliceID); !strings.HasPrefix(got, alicePhoto+" none 4 ") {
		t.Errorf("row %q", got)
	}
	if keys := b.Keys(t); len(keys) != 0 {
		t.Errorf("the lost save left %v", keys)
	}
}

// A commit that fails tells the API nothing about the row, so the file goes only when no record has its address.
func TestPictureWhoseCommitFails(t *testing.T) {
	b := picturestest.Start(t)
	e := picEnv(t, b.Store, io.Discard)
	e.Exec(t, `CREATE FUNCTION test_refuse_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(2); RAISE EXCEPTION 'refused at commit'; END $$`)
	e.Exec(t, `CREATE CONSTRAINT TRIGGER test_refuse_commit AFTER UPDATE ON players DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.id = '`+aliceID+`') EXECUTE FUNCTION test_refuse_commit()`)
	form := picPhoto("3", picturestest.Photo(t, "png", 9, 9).Data)

	if w := picSave(t, e, alice, form); w.Code != 500 {
		t.Errorf("answered %d %s", w.Code, w.Body)
	}
	if keys := b.Keys(t); len(keys) != 0 {
		t.Errorf("the failed save left %v", keys)
	}

	// While the commit runs, the address turns up on a record.
	request := picRequest(e.PlayerPass(t, alice), form)
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- e.Do(request) }()
	waitFor(t, func() bool { return len(b.Keys(t)) == 1 })
	keys := b.Keys(t)
	e.Exec(t, `UPDATE players SET avatar_ref = $2 WHERE id = $1`, halID, b.Store.Address(keys[0]))
	if w := <-done; w.Code != 500 {
		t.Errorf("answered %d %s", w.Code, w.Body)
	}
	if after := b.Keys(t); !slices.Equal(after, keys) {
		t.Errorf("the bucket has %v, want the file in use %v", after, keys)
	}
	if got := picRow(t, e, aliceID); !strings.HasPrefix(got, alicePhoto+" none 3 ") {
		t.Errorf("row %q", got)
	}
}

// picSlowStore keeps files in memory. How long an upload or a delete takes, and whether an upload that was kept is answered with an error,
// goes by the player in its key.
type picSlowStore struct {
	put, remove map[string]time.Duration
	failed      map[string]bool

	mu      sync.Mutex
	started map[string]bool // the uploads that came in, when the test wants to know
	files   map[string]bool
	deleted map[string]int
}

func (s *picSlowStore) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	player := strings.Split(r.URL.Path, "/")[3] // /bucket/players/<player>/<file>
	_, _ = io.Copy(io.Discard, r.Body)
	if r.Method == http.MethodDelete {
		time.Sleep(s.remove[player])
	} else {
		s.mu.Lock()
		if s.started != nil {
			s.started[player] = true
		}
		s.mu.Unlock()
		time.Sleep(s.put[player]) // the file lands at the end, also when nobody waits any more
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if r.Method == http.MethodDelete {
		delete(s.files, r.URL.Path)
		s.deleted[player]++
		w.WriteHeader(http.StatusNoContent)
		return
	}
	s.files[r.URL.Path] = true
	if s.failed[player] {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	w.Header().Set("ETag", `"x"`)
}

// gone says that a player's one file was deleted and none is left.
func (s *picSlowStore) gone(player string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for path := range s.files {
		if strings.Contains(path, "/"+player+"/") {
			return false
		}
	}
	return s.deleted[player] == 1
}

// The app stops waiting after 10 seconds and says that nothing was saved, so by then Go has answered and saves nothing any more, and a file
// that no record got is deleted. The three cases wait at the same time.
func TestPictureOfASlowOrFailingStore(t *testing.T) {
	const appWait = 10 * time.Second // GO_FORWARD_TIMEOUT_MS
	slow := &picSlowStore{put: map[string]time.Duration{aliceID: 11 * time.Second}, failed: map[string]bool{danID: true}, files: map[string]bool{}, deleted: map[string]int{}}
	service := httptest.NewServer(slow)
	defer service.Close()
	store, err := pictures.New(config.Pictures{Endpoint: service.URL, Region: "test-region-1", Bucket: "test-pictures", AccessKeyID: "testkeyid", SecretAccessKey: "topsecretvalue", PublicBase: "https://pictures.test"})
	if err != nil {
		t.Fatal(err)
	}
	e := picEnv(t, store, io.Discard)
	// Another change holds Hal's row for longer than the app waits.
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(e.Ctx) }()
	if _, err := tx.Exec(e.Ctx, `SELECT 1 FROM players WHERE id = $1 FOR UPDATE`, halID); err != nil {
		t.Fatal(err)
	}
	png := picturestest.Photo(t, "png", 9, 9).Data
	players := []struct{ name, who, id, revision string }{
		{"the upload takes too long", alice, aliceID, "3"}, {"the store keeps the file and answers an error", dan, danID, "1"}, {"the row stays locked", hal, halID, "1"},
	}
	rows := map[string]string{}
	var all sync.WaitGroup
	began := time.Now()
	for _, p := range players {
		rows[p.id] = picRow(t, e, p.id)
		request := picRequest(e.PlayerPass(t, p.who), picPhoto(p.revision, png))
		all.Go(func() {
			w := e.Do(request)
			if took := time.Since(began); took >= appWait {
				t.Errorf("%s: answered after %s", p.name, took)
			}
			picExpect(t, w, 503, picOff)
		})
	}
	all.Wait()
	if err := tx.Commit(e.Ctx); err != nil {
		t.Fatal(err)
	}
	for _, p := range players {
		waitFor(t, func() bool { return slow.gone(p.id) })
		if got := picRow(t, e, p.id); got != rows[p.id] {
			t.Errorf("%s: row %q, want %q", p.name, got, rows[p.id])
		}
	}
}

// A file that no record got is deleted before the answer, but a slow delete does not hold the answer past the app's wait: it goes on after
// it. Both ways to such a file run at the same time, each with an upload that ends in time and a delete that would end after 11 seconds.
func TestPictureOfAStoreThatDeletesSlowly(t *testing.T) {
	const appWait = 10 * time.Second // GO_FORWARD_TIMEOUT_MS
	upload, remove := 6500*time.Millisecond, 4500*time.Millisecond
	slow := &picSlowStore{
		put: map[string]time.Duration{aliceID: upload, danID: upload}, remove: map[string]time.Duration{aliceID: remove, danID: remove},
		failed: map[string]bool{danID: true}, started: map[string]bool{}, files: map[string]bool{}, deleted: map[string]int{},
	}
	service := httptest.NewServer(slow)
	defer service.Close()
	store, err := pictures.New(config.Pictures{Endpoint: service.URL, Region: "test-region-1", Bucket: "test-pictures", AccessKeyID: "testkeyid", SecretAccessKey: "topsecretvalue", PublicBase: "https://pictures.test"})
	if err != nil {
		t.Fatal(err)
	}
	e := picEnv(t, store, io.Discard)
	png := picturestest.Photo(t, "png", 9, 9).Data
	var all sync.WaitGroup
	for _, p := range []struct {
		name, who, id, revision string
		status                  int
		body                    string
	}{
		{"a refused save", alice, aliceID, "3", 409, picStale},
		{"a failed upload", dan, danID, "1", 503, picOff},
	} {
		request := picRequest(e.PlayerPass(t, p.who), picPhoto(p.revision, png))
		all.Go(func() {
			began := time.Now()
			w := e.Do(request)
			took := time.Since(began)
			t.Logf("%s: answered after %s", p.name, took)
			if took >= appWait {
				t.Errorf("%s: answered after %s, want it within %s", p.name, took, appWait)
			}
			picExpect(t, w, p.status, p.body)
		})
	}
	// Alice changes once her upload runs, so after the first look at her revision: the save is refused.
	waitFor(t, func() bool {
		slow.mu.Lock()
		defer slow.mu.Unlock()
		return slow.started[aliceID]
	})
	e.Exec(t, `UPDATE players SET revision = revision + 1 WHERE id = $1`, aliceID)
	all.Wait()
	for _, id := range []string{aliceID, danID} {
		waitFor(t, func() bool { return slow.gone(id) })
	}
	if got := picRow(t, e, aliceID); !strings.HasPrefix(got, alicePhoto+" none 4 ") {
		t.Errorf("row %q", got)
	}
}
