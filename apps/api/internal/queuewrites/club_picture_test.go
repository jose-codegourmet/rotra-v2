package queuewrites_test

import (
	"bufio"
	"bytes"
	"context"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/session"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/config"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures/picturestest"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/queuewrites"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/signedin"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// The picture of a saved player (packages/db/src/queue/club-player-picture.ts). The expected bodies and rows are read off the
// TypeScript by hand; what a form is comes from running the same bodies through Request.formData() in Node 24.

const (
	picPhotoA = "https://old.test/storage/v1/object/public/player-avatars/clubs/a.webp"
	picPhotoB = "http://old.test/b.webp"
	picDee    = "d4000000-0000-4000-8000-000000000004" // an unclaimed player
	picLarry  = "c6000000-0000-4000-8000-000000000020" // a saved player of Lapsed Club
	picRex    = "c6000000-0000-4000-8000-000000000006" // removed
	picAnn    = "c6000000-0000-4000-8000-000000000003" // registered
	picUpload = "11111111-2222-4333-8444-555555555555" // a character with an uploaded id

	picUnreadable = `{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"picture":"That image could not be read."}}}`
	picNoPick     = `{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"picture":"Choose a character."}}}`
	picNotFound   = `{"error":{"code":"not_found","message":"Not found."}}`
	picClaimed    = `{"error":{"code":"forbidden","message":"You do not have access to this.","fields":{"picture":"This player registered, so they keep their own details."}}}`
	picStale      = `{"error":{"code":"conflict","message":"This changed since you loaded it. Refresh and try again.","fields":{"picture":"Reload and try again."}}}`
	picNoPrevious = `{"error":{"code":"conflict","message":"This changed since you loaded it. Refresh and try again.","fields":{"picture":"No previous picture to restore."}}}`
	picOff        = `{"error":{"code":"unavailable","message":"This is not available right now."}}`
	picNoLicense  = `{"error":{"code":"entitlement_required","message":"This club does not have an active license."}}`
	picSignedOut  = `{"error":{"code":"unauthenticated","message":"Sign in to continue."}}`

	picMaxBody = 4*1024*1024 + 16*1024
)

// picEnv is the club night's seed behind the picture routes with this store (nil: none). What the routes log goes to out.
func picEnv(t *testing.T, store *pictures.Store, out io.Writer) *writetest.Env {
	t.Helper()
	e := writetest.NewEnv(t, clock, func(pool *pgxpool.Pool, auth *session.Authenticator, _ *slog.Logger, now func() time.Time) func(*http.ServeMux) {
		routes, err := queuewrites.Routes(queuewrites.Deps{Pool: pool, Auth: auth, Logger: slog.New(slog.NewTextHandler(out, nil)), Now: now, Pictures: store})
		if err != nil {
			t.Fatal(err)
		}
		rt := signedin.NewRouter()
		routes(rt)
		return rt.Mount
	})
	e.Clubs = true
	e.Reseed(t, writetest.ReadSeed(t, "testdata", "queue.seed.sql"), nil)
	return e
}

func picPath(player string) string { return "/api/club/players/" + player + "/picture" }

// picPart is one part of a multipart form with the boundary x.
func picPart(headers, value string) string { return "--x\r\n" + headers + "\r\n\r\n" + value + "\r\n" }

func picField(name, value string) string {
	return picPart(`Content-Disposition: form-data; name="`+name+`"`, value)
}

func picCharacter(id string) string {
	return picField("kind", "character") + picField("id", id) + "--x--\r\n"
}

func picRequest(e *writetest.Env, t *testing.T, subject, method, player, body string) writetest.Request {
	t.Helper()
	r := writetest.Request{Method: method, Path: picPath(player), App: "club", Body: body}
	if subject != "" {
		r.Bearer = e.ClubPass(t, subject)
	}
	if body != "" {
		r.Headers = map[string]string{"Content-Type": "multipart/form-data; boundary=x"}
	}
	return r
}

// picRow is what the write may change of a saved player.
type picRow struct {
	ref, previous string // "NULL" for none
	revision      int
	touched       bool // updated_at is the clock's instant
}

func picRowOf(t *testing.T, e *writetest.Env, player string) picRow {
	t.Helper()
	var r picRow
	if err := e.Pool.QueryRow(e.Ctx, `SELECT COALESCE(avatar_ref, 'NULL'), COALESCE(avatar_previous_ref, 'NULL'), revision::int, updated_at = $2 FROM club_players WHERE id = $1`,
		player, clock).Scan(&r.ref, &r.previous, &r.revision, &r.touched); err != nil {
		t.Fatal(err)
	}
	return r
}

// picSet puts a saved player at revision 7 with these pictures ("" for none), untouched since October.
func picSet(t *testing.T, e *writetest.Env, player, ref, previous string) {
	t.Helper()
	e.Exec(t, `UPDATE club_players SET avatar_ref = NULLIF($2, ''), avatar_previous_ref = NULLIF($3, ''), revision = 7, updated_at = '2026-10-01 00:00:00+00' WHERE id = $1`,
		player, ref, previous)
}

func picExpect(t *testing.T, w *httptest.ResponseRecorder, status int, body string) {
	t.Helper()
	if w.Code != status || w.Body.String() != body {
		t.Errorf("answered %d %s\nwant     %d %s", w.Code, w.Body, status, body)
	}
}

func picOrNull(s string) string {
	if s == "" {
		return "NULL"
	}
	return s
}

// The three actions, with no store: the row changes, the answer is the TypeScript's, one players event is added. The store is passed as
// main passes an unset one, a nil *pictures.Store.
func TestClubPictureActions(t *testing.T) {
	var unset *pictures.Store
	var log bytes.Buffer
	e := picEnv(t, unset, &log)
	e.Exec(t, `INSERT INTO profile_characters (id, image, shown, uploaded_at, number) SELECT $1, image, true, uploaded_at, 9001 FROM profile_characters WHERE id = 'a'`, picUpload)
	e.Exec(t, `UPDATE club_players SET player_id = $2 WHERE id = $1`, gail, picDee)
	answer := func(player, message, picture string) string {
		return `{"clubPlayerId":"` + player + `","message":"` + message + `","picture":` + picture + `}`
	}
	for _, c := range []struct {
		name, method, player  string
		body                  string
		ref, previous         string
		want                  string
		wantRef, wantPrevious string
	}{
		{"character over initials", "PATCH", gus, picCharacter("a"), "", "",
			answer(gus, "Picture updated · Gus Guest", `{"kind":"character","reference":"character:a","characterId":"a","previousSrc":null}`), "character:a", ""},
		{"character over a photo", "PATCH", gus, picCharacter("a"), picPhotoA, picPhotoB,
			answer(gus, "Picture updated · Gus Guest", `{"kind":"character","reference":"character:a","characterId":"a","previousSrc":"`+picPhotoA+`"}`), "character:a", picPhotoA},
		{"character over a character keeps the previous photo", "PATCH", gus, picCharacter("b"), "character:a", picPhotoB,
			answer(gus, "Picture updated · Gus Guest", `{"kind":"character","reference":"character:b","characterId":"b","previousSrc":"`+picPhotoB+`"}`), "character:b", picPhotoB},
		{"the first character has an empty id", "PATCH", gus, picCharacter(""), "", "",
			answer(gus, "Picture updated · Gus Guest", `{"kind":"character","reference":"character:","characterId":"","previousSrc":null}`), "character:", ""},
		{"an uploaded character, on an unclaimed player", "PATCH", gail, picCharacter(picUpload), "", "",
			answer(gail, "Picture updated · Gail Guest", `{"kind":"character","reference":"character:`+picUpload+`","characterId":"`+picUpload+`","previousSrc":null}`), "character:" + picUpload, ""},
		{"a previous reference that is no photo stays and is not shown", "PATCH", gus, picCharacter("a"), "HTTPS://old.test/a", "avatars/old.webp",
			answer(gus, "Picture updated · Gus Guest", `{"kind":"character","reference":"character:a","characterId":"a","previousSrc":null}`), "character:a", "avatars/old.webp"},
		{"remove a photo", "DELETE", gus, "", picPhotoA, picPhotoB,
			answer(gus, "Using initials · Gus Guest", `{"kind":"initials","reference":null,"characterId":null,"previousSrc":"`+picPhotoA+`"}`), "", picPhotoA},
		{"remove a character", "DELETE", gus, "", "character:a", picPhotoB,
			answer(gus, "Using initials · Gus Guest", `{"kind":"initials","reference":null,"characterId":null,"previousSrc":"`+picPhotoB+`"}`), "", picPhotoB},
		{"remove nothing", "DELETE", gus, "", "", "",
			answer(gus, "Using initials · Gus Guest", `{"kind":"initials","reference":null,"characterId":null,"previousSrc":null}`), "", ""},
		{"previous swaps two photos", "POST", gus, "", picPhotoA, picPhotoB,
			answer(gus, "Previous picture restored · Gus Guest", `{"kind":"photo","reference":"`+picPhotoB+`","characterId":null,"previousSrc":"`+picPhotoA+`"}`), picPhotoB, picPhotoA},
		{"previous over a character", "POST", gus, "", "character:a", picPhotoB,
			answer(gus, "Previous picture restored · Gus Guest", `{"kind":"photo","reference":"`+picPhotoB+`","characterId":null,"previousSrc":null}`), picPhotoB, ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			picSet(t, e, c.player, c.ref, c.previous)
			e.Exec(t, `DELETE FROM live_update_events`)
			picExpect(t, e.Do(picRequest(e, t, smash, c.method, c.player, c.body)), 200, c.want)
			if got, want := picRowOf(t, e, c.player), (picRow{picOrNull(c.wantRef), picOrNull(c.wantPrevious), 8, true}); got != want {
				t.Errorf("row %+v, want %+v", got, want)
			}
			if ev := events(t, e, `true`); len(ev) != 1 || ev[0].Kind != "players" || ev[0].Session != nil {
				t.Errorf("events %+v, want one players event of the club", ev)
			}
		})
	}
	if log.Len() != 0 {
		t.Errorf("with no store the routes logged %s", &log)
	}
}

// What is refused, in the TypeScript's order; nothing is written.
func TestClubPictureRefusals(t *testing.T) {
	e := picEnv(t, nil, io.Discard)
	const linked = "c6000000-0000-4000-8000-000000000007"
	e.Setup(t, []string{
		// The table keeps a linked record removed too; without that rule the link alone is a 404.
		`ALTER TABLE club_players DROP CONSTRAINT club_players_linked_to_check`,
		`UPDATE club_players SET linked_to_club_player_id = '` + gus + `' WHERE id = '` + linked + `'`,
		`UPDATE profile_characters SET shown = false WHERE id = 'c'`,
		`UPDATE profile_characters SET deleted_at = now() WHERE id = 'd'`,
	})
	const lapsed, unknown = "c7000000-0000-4000-8000-000000000002", "c6000000-0000-4000-8000-00000000ffff"
	photo := picField("kind", "photo") + picPart(`Content-Disposition: form-data; name="photo"; filename="p.png"`+"\r\nContent-Type: image/png", "\x89PNG") + "--x--\r\n"
	any := func(name, subject, player string, status int, body string) (out []picRefusal) {
		for method, form := range map[string]string{"PATCH": picCharacter("a"), "DELETE": "", "POST": ""} {
			out = append(out, picRefusal{method + " " + name, subject, method, player, form, status, body})
		}
		return out
	}
	var cases []picRefusal
	cases = append(cases, any("signed out", "", gus, 401, picSignedOut)...)
	cases = append(cases, any("no license", lapsed, picLarry, 403, picNoLicense)...)
	cases = append(cases, any("no license, before the player is looked up", lapsed, "nobody", 403, picNoLicense)...)
	cases = append(cases, any("unknown", smash, unknown, 404, picNotFound)...)
	cases = append(cases, any("malformed id", smash, "nobody", 404, picNotFound)...)
	cases = append(cases, any("another club's", smash, picLarry, 404, picNotFound)...)
	cases = append(cases, any("removed", smash, picRex, 404, picNotFound)...)
	cases = append(cases, any("linked", smash, linked, 404, picNotFound)...)
	cases = append(cases, any("registered", smash, picAnn, 403, picClaimed)...)
	cases = append(cases,
		picRefusal{"no previous picture", smash, "POST", gail, "", 409, picNoPrevious},
		picRefusal{"hidden character", smash, "PATCH", gail, picCharacter("c"), 422, picNoPick},
		picRefusal{"deleted character", smash, "PATCH", gail, picCharacter("d"), 422, picNoPick},
		picRefusal{"unknown character", smash, "PATCH", gail, picCharacter(picUpload), 422, picNoPick},
		picRefusal{"malformed character", smash, "PATCH", gail, picCharacter("A"), 422, picNoPick},
		picRefusal{"character with a newline", smash, "PATCH", gail, picCharacter("a\n"), 422, picNoPick},
		picRefusal{"character far too long", smash, "PATCH", gail, picCharacter(strings.Repeat("a", 5000)), 422, picNoPick},
		picRefusal{"the player comes before the character", smash, "PATCH", picAnn, picCharacter("A"), 403, picClaimed},
		picRefusal{"the form comes before the player", smash, "PATCH", unknown, picField("kind", "video") + "--x--\r\n", 422, picUnreadable},
		picRefusal{"the form comes before the license", lapsed, "PATCH", picLarry, picField("kind", "video") + "--x--\r\n", 422, picUnreadable},
		picRefusal{"no body", smash, "PATCH", gail, "", 422, picUnreadable},
		picRefusal{"no body, before the license", lapsed, "PATCH", picLarry, "", 422, picUnreadable},
		picRefusal{"no body, before the player is looked up", smash, "PATCH", unknown, "", 422, picUnreadable},
		picRefusal{"a photo that is no picture", smash, "PATCH", gail, photo, 422, picUnreadable},
		picRefusal{"a photo that is no picture, before the player is looked up", smash, "PATCH", unknown, photo, 422, picUnreadable},
	)
	for _, id := range []string{gus, gail, picLarry, picRex, picAnn, linked} {
		picSet(t, e, id, "character:b", "")
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			picExpect(t, e.Do(picRequest(e, t, c.subject, c.method, c.player, c.form)), c.status, c.body)
		})
	}
	for _, id := range []string{gus, gail, picLarry, picRex, picAnn, linked} {
		if got, want := picRowOf(t, e, id), (picRow{"character:b", "NULL", 7, false}); got != want {
			t.Errorf("%s: row %+v, want %+v", id, got, want)
		}
	}
	if ev := events(t, e, `true`); len(ev) != 0 {
		t.Errorf("refused changes added events %+v", ev)
	}
}

type picRefusal struct {
	name, subject, method, player, form string
	status                              int
	body                                string
}

// What counts as a form, and which field is which.
func TestClubPictureForm(t *testing.T) {
	e := picEnv(t, nil, io.Discard)
	const multi, encoded = "multipart/form-data; boundary=x", "application/x-www-form-urlencoded"
	kind, id := picField("kind", "character"), picField("id", "a")
	fileOf := func(name, value, file string) string {
		return picPart(`Content-Disposition: form-data; name="`+name+`"; filename="`+file+`"`, value)
	}
	const end = "--x--\r\n"
	for _, c := range []struct {
		name, contentType, body string
		status                  int // 200: read as the character a
	}{
		{"plain", multi, kind + id + end, 200},
		{"no line end after the closing boundary", multi, kind + id + "--x--", 200},
		{"text after the closing boundary", multi, kind + id + end + "more", 200},
		{"text before the first boundary", multi, "text\r\n" + kind + id + end, 200},
		{"quoted boundary", `multipart/form-data; boundary="x"`, kind + id + end, 200},
		{"media type in another case", "Multipart/Form-Data; Boundary=x", kind + id + end, 200},
		{"other fields and files are ignored", multi, picField("crop", "{}") + fileOf("photo", strings.Repeat("y", 100_000), "p") + kind + id + end, 200},
		{"unquoted name", multi, picPart("content-disposition: Form-Data; name=kind", "character") + id + end, 200},
		{"a header of its own", multi, picPart("X-A: "+strings.Repeat("b", 20_000)+"\r\nContent-Disposition: form-data; name=\"kind\"", "character") + id + end, 200},
		{"the first kind counts", multi, kind + picField("kind", "video") + id + end, 200},
		{"the first id counts", multi, kind + id + picField("id", "zz") + end, 200},
		{"the first kind counts when it is wrong", multi, picField("kind", "video") + kind + id + end, 422},
		{"the first kind counts when it is a file", multi, fileOf("kind", "character", "f") + kind + id + end, 422},
		{"kind in quoted-printable is not decoded", multi, picPart("Content-Disposition: form-data; name=\"kind\"\r\nContent-Transfer-Encoding: quoted-printable", "char=61cter") + id + end, 422},
		{"kind as a file with no name", multi, fileOf("kind", "character", "") + id + end, 422},
		{"id as a file", multi, kind + fileOf("id", "a", "f") + end, 422},
		{"id as a file with no name", multi, kind + fileOf("id", "a", "") + end, 422},
		{"no id", multi, kind + end, 422},
		{"no kind", multi, id + end, 422},
		{"kind in another case", multi, picField("kind", "Character") + id + end, 422},
		{"kind and more", multi, picField("kind", "character ") + id + end, 422},
		{"no field", multi, end, 422},
		{"no closing boundary", multi, kind + id, 422},
		{"stops in the last value", multi, kind + strings.TrimSuffix(id, "\r\n"), 422},
		{"stops after a boundary", multi, kind + id + "--x", 422},
		{"stops after a boundary line", multi, kind + id + "--x\r\n", 422},
		{"stops in the closing boundary", multi, kind + id + "--x-", 422},
		{"stops in a header", multi, kind + id + "--x\r\nContent-Disp", 422},
		{"stops after a header", multi, kind + id + "--x\r\nContent-Disposition: form-data; name=\"z\"\r\n\r\n", 422},
		{"a later part with no name", multi, kind + id + picPart("Content-Disposition: form-data", "v") + end, 422},
		{"a later part with no disposition", multi, kind + id + picPart("Content-Type: text/plain", "v") + end, 422},
		{"a later part with no header", multi, kind + id + "--x\r\n\r\nv\r\n" + end, 422},
		{"a later part that is an attachment", multi, kind + id + picPart(`Content-Disposition: attachment; name="z"`, "v") + end, 422},
		{"headers over 64 KiB (Node takes them)", multi, kind + id + "--x\r\nX-A: " + strings.Repeat("b", 200_000) + "\r\n\r\nv\r\n" + end, 422},
		{"no boundary given", "multipart/form-data", kind + id + end, 422},
		{"empty boundary", "multipart/form-data; boundary=", kind + id + end, 422},
		{"another multipart type", "multipart/mixed; boundary=x", kind + id + end, 422},
		{"JSON", "application/json", `{"kind":"character","id":"a"}`, 422},
		{"no content type", "", kind + id + end, 422},
		{"URL-encoded", encoded, "kind=character&id=a", 200},
		{"URL-encoded with a charset", "Application/X-WWW-Form-Urlencoded; charset=UTF-8", "kind=character&id=a", 200},
		{"URL-encoded with escapes", encoded, "&x=" + strings.Repeat("y", 10_000) + "&%6bind=%63haracter&&id=%61", 200},
		{"URL-encoded, the first counts", encoded, "kind=character&kind=video&id=a&id=zz", 200},
		{"URL-encoded, the first counts when it is wrong", encoded, "kind&kind=character&id=a", 422},
		{"URL-encoded with no id", encoded, "kind=character", 422},
		{"URL-encoded with semicolons", encoded, "kind=character;id=a", 422},
		{"URL-encoded photo has no file", encoded, "kind=photo", 422},
	} {
		t.Run(c.name, func(t *testing.T) {
			picSet(t, e, gus, "", "")
			r := picRequest(e, t, smash, "PATCH", gus, c.body)
			r.Headers = map[string]string{"Content-Type": c.contentType}
			w := e.Do(r)
			wantRow := picRow{"NULL", "NULL", 7, false}
			switch c.status {
			case 200:
				wantRow = picRow{"character:a", "NULL", 8, true}
				picExpect(t, w, 200, `{"clubPlayerId":"`+gus+`","message":"Picture updated · Gus Guest","picture":{"kind":"character","reference":"character:a","characterId":"a","previousSrc":null}}`)
			default:
				picExpect(t, w, 422, picUnreadable)
			}
			if got := picRowOf(t, e, gus); got != wantRow {
				t.Errorf("row %+v, want %+v", got, wantRow)
			}
		})
	}
	// An escaped id that is too long is a character that does not exist, not an unreadable form.
	r := picRequest(e, t, smash, "PATCH", gus, "kind=character&id="+strings.Repeat("%61", 1000))
	r.Headers = map[string]string{"Content-Type": encoded}
	picExpect(t, e.Do(r), 422, picNoPick)
}

// picCounting counts what the handler reads of a body.
type picCounting struct {
	r    io.Reader
	read int64
}

func (c *picCounting) Read(p []byte) (int, error) {
	n, err := c.r.Read(p)
	c.read += int64(n)
	return n, err
}

func TestClubPictureBodyLimit(t *testing.T) {
	e := picEnv(t, nil, io.Discard)
	fits := picField("kind", "character") + picField("id", "a") + "--x--\r\n"
	open := picField("kind", "character") + picField("id", "a") + strings.TrimSuffix(picPart(`Content-Disposition: form-data; name="photo"; filename="p"`, ""), "\r\n")
	pad := func(head, tail string, size int) string {
		return head + strings.Repeat("y", size-len(head)-len(tail)) + tail
	}
	const encoded = "application/x-www-form-urlencoded"
	for _, c := range []struct {
		name, contentType, body string
		declared                bool
		ok                      bool
		maxRead                 int64
	}{
		{"a file up to the limit", "", pad(open, "\r\n--x--\r\n", picMaxBody), false, true, picMaxBody},
		{"a file up to the declared limit", "", pad(open, "\r\n--x--\r\n", picMaxBody), true, true, picMaxBody},
		{"a file one byte over", "", pad(open, "\r\n--x--\r\n", picMaxBody+1), false, false, picMaxBody + 1},
		{"a file far over", "", pad(open, "\r\n--x--\r\n", 3*picMaxBody), false, false, picMaxBody + 1},
		{"a declared length one over is not read at all", "", pad(open, "\r\n--x--\r\n", picMaxBody+1), true, false, 0},
		{"what follows the closing boundary, up to the limit", "", pad(fits, "", picMaxBody), false, true, picMaxBody},
		{"what follows the closing boundary, one over", "", pad(fits, "", picMaxBody+1), false, false, picMaxBody + 1},
		{"URL-encoded up to the limit", encoded, pad("kind=character&id=a&x=", "", picMaxBody), false, true, picMaxBody},
		{"URL-encoded one over", encoded, pad("kind=character&id=a&x=", "", picMaxBody+1), false, false, picMaxBody + 1},
		{"headers without end stop early", "", pad(fits[:len(fits)-len("--x--\r\n")]+"--x\r\nX-A: ", "", picMaxBody), false, false, 100_000},
	} {
		t.Run(c.name, func(t *testing.T) {
			picSet(t, e, gus, "", "")
			body := &picCounting{r: strings.NewReader(c.body)}
			r := httptest.NewRequest("PATCH", picPath(gus), io.NopCloser(body))
			r.ContentLength = -1
			if c.declared {
				r.ContentLength = int64(len(c.body))
			}
			r.Header.Set("X-Rotra-Proxy-Secret", writetest.ProxySecret)
			r.Header.Set("X-Rotra-App", "club")
			r.Header.Set("Authorization", "Bearer "+e.ClubPass(t, smash))
			r.Header.Set("Content-Type", "multipart/form-data; boundary=x")
			if c.contentType != "" {
				r.Header.Set("Content-Type", c.contentType)
			}
			w := httptest.NewRecorder()
			e.Handler.ServeHTTP(w, r)
			want := picRow{"NULL", "NULL", 7, false}
			if c.ok {
				want = picRow{"character:a", "NULL", 8, true}
				if w.Code != 200 {
					t.Errorf("answered %d %s", w.Code, w.Body)
				}
			} else {
				picExpect(t, w, 422, picUnreadable)
			}
			if got := picRowOf(t, e, gus); got != want {
				t.Errorf("row %+v, want %+v", got, want)
			}
			if body.read > c.maxRead || (c.ok && body.read != c.maxRead) {
				t.Errorf("read %d of %d bytes, want at most %d", body.read, len(c.body), c.maxRead)
			}
		})
	}

	// Over a connection: the answer to a declared length over the limit comes before any of the body is sent.
	t.Run("on a connection", func(t *testing.T) {
		srv := httptest.NewServer(e.Handler)
		defer srv.Close()
		conn, err := net.Dial("tcp", srv.Listener.Addr().String())
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = conn.Close() }()
		_ = conn.SetDeadline(time.Now().Add(10 * time.Second))
		_, _ = fmt.Fprintf(conn, "PATCH %s HTTP/1.1\r\nHost: localhost:9000\r\nX-Rotra-Proxy-Secret: %s\r\nX-Rotra-App: club\r\nAuthorization: Bearer %s\r\nContent-Type: multipart/form-data; boundary=x\r\nContent-Length: %d\r\n\r\n",
			picPath(gus), writetest.ProxySecret, e.ClubPass(t, smash), picMaxBody+1)
		res, err := http.ReadResponse(bufio.NewReader(conn), nil)
		if err != nil {
			t.Fatal(err)
		}
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != 422 || string(raw) != picUnreadable {
			t.Errorf("answered %d %s", res.StatusCode, raw)
		}
	})
}

// The saved player changes between the read and the write: another transaction holds the row at the next revision, the request reads the
// old one and waits at its UPDATE, and the other commits.
func TestClubPictureChangedUnderTheRequest(t *testing.T) {
	e := picEnv(t, nil, io.Discard)
	for method, body := range map[string]string{"PATCH": picCharacter("a"), "DELETE": "", "POST": ""} {
		t.Run(method, func(t *testing.T) {
			picSet(t, e, gus, picPhotoA, picPhotoB)
			w := raced(t, e, []string{`UPDATE club_players SET nickname = 'Gussy', revision = revision + 1 WHERE id = '` + gus + `'`}, picRequest(e, t, smash, method, gus, body))
			picExpect(t, w, 409, picStale)
			if got, want := picRowOf(t, e, gus), (picRow{picPhotoA, picPhotoB, 8, false}); got != want {
				t.Errorf("row %+v, want %+v", got, want)
			}
			if ev := events(t, e, `true`); len(ev) != 0 {
				t.Errorf("events %+v, want none", ev)
			}
		})
	}
}

// What happens to the file of a photo that is no longer the current nor the previous one, on a real bucket.
func TestClubPictureFiles(t *testing.T) {
	b := picturestest.Start(t)
	var log bytes.Buffer
	e := picEnv(t, b.Store, &log)
	const annPlayer = "d4000000-0000-4000-8000-000000000001"
	n := 0
	key := func() string { n++; return fmt.Sprintf("clubs/%s/%s/%d.webp", smashClub, gus, n) }
	has := func(t *testing.T, key string, want bool) {
		t.Helper()
		if _, ok := b.Get(t, key); ok != want {
			t.Errorf("file %s there: %v, want %v", key, ok, want)
		}
	}
	change := func(t *testing.T, method, body string, want picRow) {
		t.Helper()
		if w := e.Do(picRequest(e, t, smash, method, gus, body)); w.Code != 200 {
			t.Fatalf("%s answered %d %s", method, w.Code, w.Body)
		}
		if got := picRowOf(t, e, gus); got != want {
			t.Errorf("row %+v, want %+v", got, want)
		}
	}

	t.Run("the photo that drops out is deleted", func(t *testing.T) {
		for method, body := range map[string]string{"PATCH": picCharacter("a"), "DELETE": ""} {
			current, previous := key(), key()
			address := b.Put(t, current)
			picSet(t, e, gus, address, b.Put(t, previous))
			ref := map[string]string{"PATCH": "character:a", "DELETE": "NULL"}[method]
			change(t, method, body, picRow{ref, address, 8, true})
			has(t, current, true)
			has(t, previous, false)
		}
	})
	t.Run("a swap deletes nothing", func(t *testing.T) {
		current, previous := key(), key()
		a, p := b.Put(t, current), b.Put(t, previous)
		picSet(t, e, gus, a, p)
		change(t, "POST", "", picRow{p, a, 8, true})
		has(t, current, true)
		has(t, previous, true)
	})
	t.Run("the same photo twice is not deleted", func(t *testing.T) {
		k := key()
		a := b.Put(t, k)
		picSet(t, e, gus, a, a)
		change(t, "DELETE", "", picRow{"NULL", a, 8, true})
		has(t, k, true)
	})
	for _, c := range []struct{ name, table, column, id string }{
		{"a saved player of another club, current", "club_players", "avatar_ref", picLarry},
		{"a saved player of another club, previous", "club_players", "avatar_previous_ref", picLarry},
		{"a player, current", "players", "avatar_ref", annPlayer},
		{"a player, previous", "players", "avatar_previous_ref", annPlayer},
	} {
		t.Run("kept while used by "+c.name, func(t *testing.T) {
			current, previous := key(), key()
			a, p := b.Put(t, current), b.Put(t, previous)
			picSet(t, e, gus, a, p)
			e.Exec(t, `UPDATE `+c.table+` SET `+c.column+` = $2 WHERE id = $1`, c.id, p)
			change(t, "DELETE", "", picRow{"NULL", a, 8, true})
			has(t, previous, true)
			// Once the other record lets go, the same change deletes it.
			e.Exec(t, `UPDATE `+c.table+` SET `+c.column+` = NULL WHERE id = $1`, c.id)
			picSet(t, e, gus, a, p)
			change(t, "DELETE", "", picRow{"NULL", a, 8, true})
			has(t, previous, false)
		})
	}
	t.Run("not the club's file", func(t *testing.T) {
		mine := "clubs/kept/" + fmt.Sprint(n) + ".webp"
		b.Put(t, mine)
		players := "players/" + annPlayer + "/1.webp"
		for _, address := range []string{
			b.Put(t, players), // in the store, not under clubs/
			b.Settings.PublicBase + "/players/../" + mine,                      // a traversal into clubs/
			b.Settings.PublicBase + "/" + mine + "?v=1",                        // not the address the store writes
			b.Settings.PublicBase + "-old/" + mine,                             // another base with the same start
			b.Settings.PublicBase + "/clubs/%zz",                               // does not decode
			"https://old.test/storage/v1/object/public/player-avatars/" + mine, // Supabase
		} {
			picSet(t, e, gus, picPhotoA, address)
			change(t, "DELETE", "", picRow{"NULL", picPhotoA, 8, true})
			has(t, mine, true)
			has(t, players, true)
		}
	})
	t.Run("a refused photo upload changes nothing", func(t *testing.T) {
		current, previous := key(), key()
		a, p := b.Put(t, current), b.Put(t, previous)
		picSet(t, e, gus, a, p)
		photo := picField("kind", "photo") + picPart(`Content-Disposition: form-data; name="photo"; filename="p.png"`, "\x89PNG") + "--x--\r\n"
		picExpect(t, e.Do(picRequest(e, t, smash, "PATCH", gus, photo)), 422, picUnreadable)
		if got, want := picRowOf(t, e, gus), (picRow{a, p, 7, false}); got != want {
			t.Errorf("row %+v, want %+v", got, want)
		}
		has(t, current, true)
		has(t, previous, true)
	})
	t.Run("a refused write deletes nothing", func(t *testing.T) {
		current, previous := key(), key()
		picSet(t, e, gus, b.Put(t, current), b.Put(t, previous))
		w := raced(t, e, []string{`UPDATE club_players SET revision = revision + 1 WHERE id = '` + gus + `'`}, picRequest(e, t, smash, "DELETE", gus, ""))
		picExpect(t, w, 409, picStale)
		has(t, current, true)
		has(t, previous, true)
	})
	if log.Len() != 0 {
		t.Errorf("the cases above logged %s", &log)
	}
	t.Run("the in-use read fails: nothing is deleted and the change stands", func(t *testing.T) {
		log.Reset()
		current, previous := key(), key()
		a := b.Put(t, current)
		picSet(t, e, gus, a, b.Put(t, previous))
		// Only the in-use read names this column.
		e.Exec(t, `ALTER TABLE players RENAME COLUMN avatar_previous_ref TO avatar_previous_ref_gone`)
		defer e.Exec(t, `ALTER TABLE players RENAME COLUMN avatar_previous_ref_gone TO avatar_previous_ref`)
		change(t, "DELETE", "", picRow{"NULL", a, 8, true})
		has(t, previous, true)
		if !strings.Contains(log.String(), "deleting unused pictures failed") {
			t.Errorf("logged %q", log.String())
		}
	})
	t.Run("a client that left does not stop the delete", func(t *testing.T) {
		current, previous := key(), key()
		a := b.Put(t, current)
		picSet(t, e, gus, a, b.Put(t, previous))
		tx, err := e.Pool.Begin(e.Ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = tx.Rollback(e.Ctx) }()
		var pid int
		if err := tx.QueryRow(e.Ctx, `SELECT pg_backend_pid() FROM club_players WHERE id = $1 FOR UPDATE`, gus).Scan(&pid); err != nil {
			t.Fatal(err)
		}
		ctx, leave := context.WithCancel(e.Ctx)
		defer leave()
		r := httptest.NewRequest("DELETE", picPath(gus), nil).WithContext(ctx)
		r.Header.Set("X-Rotra-Proxy-Secret", writetest.ProxySecret)
		r.Header.Set("X-Rotra-App", "club")
		r.Header.Set("Authorization", "Bearer "+e.ClubPass(t, smash))
		done := make(chan int, 1)
		go func() {
			w := httptest.NewRecorder()
			e.Handler.ServeHTTP(w, r)
			done <- w.Code
		}()
		waitFor(t, e, func() bool {
			return count(t, e, `SELECT count(*)::int FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`, pid) > 0
		})
		leave()
		if err := tx.Commit(e.Ctx); err != nil {
			t.Fatal(err)
		}
		if code := <-done; code != 200 {
			t.Errorf("answered %d", code)
		}
		if got, want := picRowOf(t, e, gus), (picRow{"NULL", a, 8, true}); got != want {
			t.Errorf("row %+v, want %+v", got, want)
		}
		has(t, previous, false)
	})
}

// A store that never answers holds the request only for the cleanup's time limit.
func TestClubPictureHangingStore(t *testing.T) {
	release := make(chan struct{})
	service := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { <-release }))
	defer service.Close()
	defer close(release)
	p := config.Pictures{Endpoint: service.URL, Bucket: "test-pictures", AccessKeyID: "testkeyid", SecretAccessKey: "topsecretvalue", PublicBase: "https://pictures.test"}
	store, err := pictures.New(p)
	if err != nil {
		t.Fatal(err)
	}
	var log bytes.Buffer
	e := picEnv(t, store, &log)
	picSet(t, e, gus, picPhotoA, p.PublicBase+"/clubs/x.webp")
	started := time.Now()
	w := e.Do(picRequest(e, t, smash, "DELETE", gus, ""))
	if took := time.Since(started); w.Code != 200 || took > 10*time.Second {
		t.Errorf("answered %d after %s", w.Code, took)
	}
	if got, want := picRowOf(t, e, gus), (picRow{"NULL", picPhotoA, 8, true}); got != want {
		t.Errorf("row %+v, want %+v", got, want)
	}
	if !strings.Contains(log.String(), "deleting unused pictures failed") {
		t.Errorf("logged %q", log.String())
	}
}

// A store that fails: the change is saved and answered all the same, and the log says so without the secret.
func TestClubPictureFailingStore(t *testing.T) {
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusInternalServerError) }))
	defer service.Close()
	p := config.Pictures{Endpoint: service.URL, Bucket: "test-pictures", AccessKeyID: "testkeyid", SecretAccessKey: "topsecretvalue", PublicBase: "https://pictures.test"}
	store, err := pictures.New(p)
	if err != nil {
		t.Fatal(err)
	}
	var log bytes.Buffer
	e := picEnv(t, store, &log)
	for method, body := range map[string]string{"PATCH": picCharacter("a"), "DELETE": ""} {
		log.Reset()
		picSet(t, e, gus, picPhotoA, p.PublicBase+"/clubs/x.webp")
		if w := e.Do(picRequest(e, t, smash, method, gus, body)); w.Code != 200 {
			t.Errorf("%s answered %d %s", method, w.Code, w.Body)
		}
		ref := map[string]string{"PATCH": "character:a", "DELETE": "NULL"}[method]
		if got, want := picRowOf(t, e, gus), (picRow{ref, picPhotoA, 8, true}); got != want {
			t.Errorf("%s: row %+v, want %+v", method, got, want)
		}
		if got := log.String(); strings.Count(got, "deleting unused pictures failed") != 1 || !strings.Contains(got, "clubs/x.webp") ||
			strings.Contains(got, p.SecretAccessKey) || strings.Contains(got, p.AccessKeyID) {
			t.Errorf("%s logged %q", method, got)
		}
	}
}
