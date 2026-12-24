package adminwrites_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/adminwrites"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/config"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures/picturestest"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/signedin"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// The three Admin uploads. The expected answers, rows and events are read off the TypeScript by hand: addProfileBanner and
// addProfileCharacter (packages/db/src/admin) and uploadAdminPlayerPicture and removeSupersededAdminPicture (player-edit-picture.ts).

const (
	newID      = "e1000000-0000-4000-8000-00000000000a"
	upBadImage = `{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"image":"That image couldn't be read."}}}`
	upBadPhoto = `{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"picture":"That image could not be read."}}}`
	upBadID    = `{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"id":"Expected a lowercase UUID."}}}`
	upInvalid  = `{"error":{"code":"invalid","message":"Check the details and try again."}}`
	upOff      = `{"error":{"code":"unavailable","message":"This is not available right now."}}`
	upStale    = `{"error":{"code":"conflict","message":"This changed since you loaded it. Refresh and try again."}}`
	appWait    = 10 * time.Second // GO_FORWARD_TIMEOUT_MS
)

// useStore serves the routes of e with this store (nil: none) and logs warnings and errors to out.
func useStore(t *testing.T, e *writetest.Env, store *pictures.Store, out io.Writer) {
	t.Helper()
	log := slog.New(slog.NewTextHandler(out, &slog.HandlerOptions{Level: slog.LevelWarn}))
	auth := e.Service.Authenticator()
	routes, err := adminwrites.Routes(adminwrites.Deps{Pool: e.Pool, Auth: auth, Hasher: testHasher(), Logger: log, Now: e.Clock.Now, Pictures: store})
	if err != nil {
		t.Fatal(err)
	}
	register, err := signedin.Register(signedin.Deps{Pool: e.Pool, Auth: auth, Logger: log, Now: e.Clock.Now, Routes: []func(*signedin.Router){routes}})
	if err != nil {
		t.Fatal(err)
	}
	e.Handler = httpapi.NewHandler(httpapi.Deps{Logger: log, Pinger: e.Pool, Readiness: httpapi.NewReadiness(), ProxySecret: writetest.ProxySecret}, register)
}

// testStore is the store on a service of the test's own.
func testStore(t *testing.T, h http.Handler) *pictures.Store {
	t.Helper()
	service := httptest.NewServer(h)
	t.Cleanup(service.Close)
	store, err := pictures.New(config.Pictures{Endpoint: service.URL, Region: "test-region-1", Bucket: "test-pictures", AccessKeyID: "testkeyid", SecretAccessKey: "topsecretvalue", PublicBase: "https://pictures.test"})
	if err != nil {
		t.Fatal(err)
	}
	return store
}

func dataURL(contentType string, data []byte) string {
	return "data:" + contentType + ";base64," + base64.StdEncoding.EncodeToString(data)
}

// pngHeader is the first 24 bytes of a PNG, all that is looked at, filled up to size bytes.
func pngHeader(width, height uint32, size int) []byte {
	b := append([]byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"), make([]byte, size-16)...)
	binary.BigEndian.PutUint32(b[16:], width)
	binary.BigEndian.PutUint32(b[20:], height)
	return b
}

func uploadBody(id, image string) string {
	b, _ := json.Marshal(map[string]string{"id": id, "image": image})
	return string(b)
}

func expect(t *testing.T, w *httptest.ResponseRecorder, status int, body string) {
	t.Helper()
	if got := strings.TrimSpace(w.Body.String()); w.Code != status || got != body {
		t.Errorf("answered %d %.400s\nwant     %d %s", w.Code, got, status, body)
	}
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for deadline := time.Now().Add(20 * time.Second); !ok(); time.Sleep(20 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("never happened: %s", what)
		}
	}
}

// library is one of the two libraries as the tests see it.
type library struct {
	name, path, table, folder, action, target, missing string
	width, height                                      uint32 // a PNG that is taken
	maxImage, maxBody                                  int
}

var libraries = []library{
	{"banners", "/api/profile-banners", "profile_banners", "banners", "profile_banner.added", "profile_banner",
		`{"error":{"code":"conflict","message":"This changed since you loaded it. Refresh and try again.","fields":{"banner":"This banner is no longer in the library. Reload the list."}}}`, 1500, 600, 2 << 20, 2_900_000},
	{"characters", "/api/profile-characters", "profile_characters", "characters", "profile_character.added", "profile_character",
		`{"error":{"code":"conflict","message":"This changed since you loaded it. Refresh and try again.","fields":{"character":"This image is no longer in the library. Reload the list."}}}`, 512, 512, 1 << 20, 1_500_000},
}

func (l library) png(size int) string {
	return dataURL("image/png", pngHeader(l.width, l.height, size))
}

func (l library) post(t *testing.T, e *writetest.Env, body string) *httptest.ResponseRecorder {
	t.Helper()
	return e.Do(writetest.Request{Method: "POST", Path: l.path, App: "admin", Bearer: e.AdminPass(t, owner), Body: body})
}

// answer is the body of an upload.
func (l library) answer(id, image, uploadedAt string, number int) string {
	if l.name == "banners" {
		return fmt.Sprintf(`{"banner":{"id":%q,"image":%q,"shown":true,"uploadedAt":%q,"number":%d,"isDefault":false}}`, id, image, uploadedAt, number)
	}
	return fmt.Sprintf(`{"character":{"id":%q,"image":%q,"shown":true,"uploadedAt":%q,"number":%d}}`, id, image, uploadedAt, number)
}

// state is everything an upload may change in the database, to compare before and after.
func (l library) state(t *testing.T, e *writetest.Env) string {
	return text(t, e, `SELECT concat((SELECT json_agg(x ORDER BY x.id) FROM `+l.table+` x), (SELECT json_agg(a ORDER BY a.id) FROM admin_audit_events a), (SELECT count(*) FROM live_update_events))`)
}

func TestLibraryUpload(t *testing.T) {
	b := picturestest.Start(t)
	e, reset := profilesEnv(t)
	var log bytes.Buffer
	useStore(t, e, b.Store, &log)
	jpeg := picturestest.Photo(t, "jpg", 30, 20)
	webp := picturestest.SharpSamples[0]
	for _, l := range libraries {
		last := map[string]int{"banners": 9, "characters": 20}[l.name] // the seed's, and it is a deleted row
		png := pngHeader(l.width, l.height, 99)
		for _, f := range []struct {
			contentType, extension string
			data                   []byte
		}{{"image/png", "png", png}, {"image/jpeg", "jpg", jpeg.Data}, {"image/webp", "webp", webp.Data}, {"image/png", "png", pngHeader(l.width, l.height, l.maxImage)}} {
			t.Run(fmt.Sprint(l.name, " ", f.extension, " of ", len(f.data)), func(t *testing.T) {
				reset("base")
				key := l.folder + "/" + newID + "." + f.extension
				defer func() { _ = b.Store.Delete(e.Ctx, key) }()
				now := httpapi.ToIso(e.Clock.Now())
				want := l.answer(newID, "https://pictures.test/files/"+key, now, last+1)
				expect(t, l.post(t, e, uploadBody(newID, dataURL(f.contentType, f.data))), 201, want)
				got, ok := b.Get(t, key)
				if !ok || got != (picturestest.Object{Data: string(f.data), ContentType: f.contentType, CacheControl: "max-age=31536000"}) {
					t.Errorf("stored %v %s %s, %d bytes", ok, got.ContentType, got.CacheControl, len(got.Data))
				}
				row := text(t, e, `SELECT concat_ws('|', image, shown, uploaded_at = $2, number, deleted_at IS NULL) FROM `+l.table+` WHERE id = $1`, newID, e.Clock.Now())
				if row != fmt.Sprintf("https://pictures.test/files/%s|t|t|%d|t", key, last+1) {
					t.Errorf("row %s", row)
				}
				audit := text(t, e, `SELECT concat_ws('|', count(*), max(actor_admin_id::text), max(action), max(target_type), max(target_id), max(metadata::text), bool_and(occurred_at = $1)) FROM admin_audit_events`, e.Clock.Now())
				if audit != fmt.Sprintf(`1|ad000000-0000-4000-8000-000000000001|%s|%s|%s|{"number": %d}|t`, l.action, l.target, newID, last+1) {
					t.Errorf("audit %s", audit)
				}
				if n := count(t, e, `SELECT count(*) FROM live_update_events`); n != 0 {
					t.Errorf("%d live-update events, the TypeScript adds none", n)
				}
				// A retry is the saved row and changes nothing.
				before := l.state(t, e)
				expect(t, l.post(t, e, uploadBody(newID, l.png(24))), 201, want)
				if after := l.state(t, e); after != before {
					t.Error("a retry changed the rows")
				}
				if again, _ := b.Get(t, key); again != got {
					t.Error("a retry changed the file")
				}
			})
		}
		t.Run(l.name+" after a later row", func(t *testing.T) {
			reset("base")
			e.Exec(t, `UPDATE `+l.table+` SET uploaded_at = $1::timestamptz + interval '1 hour 700 microseconds' WHERE number = $2`, e.Clock.Now(), last)
			key := l.folder + "/" + newID + ".png"
			defer func() { _ = b.Store.Delete(e.Ctx, key) }()
			expect(t, l.post(t, e, uploadBody(newID, l.png(24))), 201,
				l.answer(newID, b.Store.Address(key), httpapi.ToIso(e.Clock.Now().Add(time.Hour+time.Millisecond)), last+1))
		})
		t.Run(l.name+" over the file of a try that saved no row", func(t *testing.T) {
			reset("base")
			key := l.folder + "/" + newID + ".png"
			defer func() { _ = b.Store.Delete(e.Ctx, key) }()
			b.Put(t, key)
			if w := l.post(t, e, uploadBody(newID, l.png(77))); w.Code != 201 {
				t.Fatalf("%d %s", w.Code, w.Body)
			}
			if got, _ := b.Get(t, key); got.ContentType != "image/png" || len(got.Data) != 77 || got.CacheControl != "max-age=31536000" {
				t.Errorf("stored %s, %d bytes", got.ContentType, len(got.Data))
			}
		})
		t.Run(l.name+" at the same moment", func(t *testing.T) {
			reset("base")
			key := l.folder + "/" + newID + ".png"
			defer func() { _ = b.Store.Delete(e.Ctx, key) }()
			// Three tries of one upload and five other uploads: one row each, numbered one after the other.
			ids := []string{newID, newID, newID}
			for i := range 5 {
				ids = append(ids, fmt.Sprintf("e2000000-0000-4000-8000-00000000000%d", i))
			}
			reqs := make([]writetest.Request, len(ids))
			for i, id := range ids {
				reqs[i] = writetest.Request{Method: "POST", Path: l.path, App: "admin", Bearer: e.AdminPass(t, owner), Body: uploadBody(id, l.png(24))}
			}
			for i, w := range e.DoAll(reqs) {
				if w.Code != 201 {
					t.Errorf("%d %s", w.Code, w.Body)
				}
				if i > 2 {
					_ = b.Store.Delete(e.Ctx, l.folder+"/"+ids[i]+".png")
				}
			}
			if n := count(t, e, `SELECT count(*) FROM admin_audit_events`); n != 6 {
				t.Errorf("%d audit events, want 6", n)
			}
			if got := text(t, e, `SELECT concat(count(*), '|', max(number), '|', count(DISTINCT uploaded_at)) FROM `+l.table+` WHERE number > $1`, last); got != fmt.Sprintf("6|%d|6", last+6) {
				t.Errorf("new rows, last number, upload times: %s", got)
			}
			if _, ok := b.Get(t, key); !ok {
				t.Error("the file is gone")
			}
		})
	}
	if log.Len() != 0 {
		t.Errorf("logged %s", &log)
	}
}

// What is refused and in which order: the body, the id, the image, the row that is there, then the store. Nothing is stored or written.
func TestLibraryUploadRefusals(t *testing.T) {
	b := picturestest.Start(t)
	e, reset := profilesEnv(t)
	big := func(l library) string { return l.png(l.maxImage + 1) }
	for _, l := range libraries {
		reset("base")
		live, deleted := l.target[len("profile_"):][:1]+"1000000-0000-4000-8000-000000000001", l.target[len("profile_"):][:1]+"1000000-0000-4000-8000-000000000003"
		good := l.png(24)
		flat := strings.TrimPrefix(good, "data:image/png;base64,")
		otherShape := dataURL("image/png", pngHeader(l.width, l.height+1, 24))
		cases := []struct {
			name, body string
			status     int
			want       string
		}{
			{"no JSON", "{", 422, upInvalid},
			{"an array", "[]", 422, upInvalid},
			{"text after the object", uploadBody(newID, good) + "x", 422, upInvalid},
			{"no id", `{"image":"` + good + `"}`, 422, upBadID},
			{"a number for an id", `{"id":5,"image":"` + good + `"}`, 422, upBadID},
			{"an upper case id", uploadBody(strings.ToUpper(newID), good), 422, upBadID},
			{"an id with a line break", uploadBody(newID+"\n", good), 422, upBadID},
			{"a path for an id", uploadBody("../"+newID, good), 422, upBadID},
			{"a seeded id", uploadBody("a", good), 422, upBadID},
			{"the id comes before the image", uploadBody("a", "x"), 422, upBadID},
			{"no image", `{"id":"` + newID + `"}`, 422, upBadImage},
			{"an image that is no text", `{"id":"` + newID + `","image":[]}`, 422, upBadImage},
			{"the image comes before a deleted row", uploadBody(deleted, "x"), 422, upBadImage},
			{"the image comes before a live row", uploadBody(live, "x"), 422, upBadImage},
			{"a deleted row", uploadBody(deleted, good), 409, l.missing},
			{"no data URL", uploadBody(newID, flat), 422, upBadImage},
			{"a GIF", uploadBody(newID, dataURL("image/gif", picturestest.Photo(t, "gif", 5, 2).Data)), 422, upBadImage},
			{"an SVG", uploadBody(newID, dataURL("image/svg+xml", []byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`))), 422, upBadImage},
			{"image/jpg", uploadBody(newID, dataURL("image/jpg", picturestest.Photo(t, "jpg", 5, 5).Data)), 422, upBadImage},
			{"an upper case type", uploadBody(newID, "data:image/PNG;base64,"+flat), 422, upBadImage},
			{"a parameter", uploadBody(newID, "data:image/png;charset=x;base64,"+flat), 422, upBadImage},
			{"text before it", uploadBody(newID, " "+good), 422, upBadImage},
			{"a line break after it", uploadBody(newID, good+"\n"), 422, upBadImage},
			{"a line break in it", uploadBody(newID, "data:image/png;base64,"+flat[:8]+"\n"+flat[8:]), 422, upBadImage},
			{"no base64", uploadBody(newID, "data:image/png;base64,"), 422, upBadImage},
			{"base64 with no padding", uploadBody(newID, "data:image/webp;base64,"+base64.RawStdEncoding.EncodeToString([]byte("RIFF....WEBPVP8 ........."))), 422, upBadImage},
			{"base64 with stray bits", uploadBody(newID, "data:image/webp;base64,"+strings.TrimSuffix(base64.StdEncoding.EncodeToString([]byte("RIFF....WEBPVP8 .........")), "Lg==")+"Lh=="), 422, upBadImage},
			{"base64url", uploadBody(newID, "data:image/jpeg;base64,_9j_"+strings.Repeat("AAAA", 9)), 422, upBadImage},
			{"23 bytes", uploadBody(newID, dataURL("image/jpeg", append([]byte("\xff\xd8\xff"), make([]byte, 20)...))), 422, upBadImage},
			{"one byte too many", uploadBody(newID, big(l)), 422, upBadImage},
			{"another shape", uploadBody(newID, otherShape), 422, upBadImage},
			{"a wide shape that wraps in 32 bits", uploadBody(newID, dataURL("image/png", pngHeader(1<<31, map[string]uint32{"banners": 0, "characters": 1}[l.name], 24))), 422, upBadImage},
			{"no IHDR", uploadBody(newID, strings.Replace(good, "SUhEUg", "SUhEUw", 1)), 422, upBadImage},
			{"a JPEG called a PNG", uploadBody(newID, dataURL("image/png", picturestest.Photo(t, "jpg", 5, 2).Data)), 422, upBadImage},
			{"a PNG called a JPEG", uploadBody(newID, strings.Replace(good, "image/png", "image/jpeg", 1)), 422, upBadImage},
			{"a PNG called a WebP", uploadBody(newID, strings.Replace(good, "image/png", "image/webp", 1)), 422, upBadImage},
			{"a PNG but for its signature", uploadBody(newID, dataURL("image/png", append([]byte("\x88"), pngHeader(l.width, l.height, 24)[1:]...))), 422, upBadImage},
			{"a WebP but for its RIFF", uploadBody(newID, dataURL("image/webp", []byte("RIFX....WEBPVP8 .........."))), 422, upBadImage},
			{"a RIFF that is no WebP", uploadBody(newID, dataURL("image/webp", []byte("RIFF....WAVEfmt .........."))), 422, upBadImage},
			{"a body over the limit", uploadBody(newID, good) + strings.Repeat(" ", l.maxBody), 422, upInvalid},
		}
		for _, store := range []*pictures.Store{b.Store, nil} {
			useStore(t, e, store, io.Discard)
			before := l.state(t, e)
			for _, c := range cases {
				t.Run(fmt.Sprintf("%s store %v %s", l.name, store != nil, c.name), func(t *testing.T) { expect(t, l.post(t, e, c.body), c.status, c.want) })
			}
			// A row that is there is the answer, with a store or without one.
			if w := l.post(t, e, uploadBody(live, good)); w.Code != 201 || !strings.Contains(w.Body.String(), "https://cdn.example.test/") {
				t.Errorf("%s: a live row: %d %s", l.name, w.Code, w.Body)
			}
			if store == nil {
				expect(t, l.post(t, e, uploadBody(newID, good)), 503, upOff)
			}
			if after := l.state(t, e); after != before {
				t.Errorf("%s: a refused upload changed the rows", l.name)
			}
		}
	}
	if keys := b.Keys(t); len(keys) != 0 {
		t.Errorf("refused uploads left %v", keys)
	}
}

// Only an Admin: a Player's or a club's pass gets what the other Admin routes give it, and so do another app and nobody.
func TestUploadsAreOnlyForAnAdmin(t *testing.T) {
	b := picturestest.Start(t)
	e, reset := playersEnv(t)
	e.Players, e.Clubs = true, true
	reset()
	useStore(t, e, b.Store, io.Discard)
	club := text(t, e, `SELECT auth_subject::text FROM club_accounts WHERE auth_subject IS NOT NULL ORDER BY club_id LIMIT 1`)
	former := "ad100000-0000-4000-8000-000000000003"
	photo := editBody(t, "4", hanaForm(map[string]any{"picture": dataURL("image/png", pngHeader(192, 192, 24))}))
	passes := map[string]string{"player": e.PlayerPass(t, hanaSub), "club": e.ClubPass(t, club), "nobody": ""}
	if count(t, e, `SELECT count(*) FROM admin_accounts WHERE auth_subject = $1`, former) == 1 {
		passes["former admin"] = e.AdminPass(t, former)
	}
	for who, bearer := range passes {
		if bearer == "" && who != "nobody" {
			t.Fatalf("no pass for %s", who)
		}
		other := e.Do(writetest.Request{Method: "PATCH", Path: "/api/profile-banners/night", App: "admin", Bearer: bearer, Body: `{"shown":true}`})
		if other.Code != 401 && other.Code != 403 {
			t.Fatalf("%s: another Admin route answers %d", who, other.Code)
		}
		for _, r := range []writetest.Request{
			{Method: "POST", Path: libraries[0].path, Body: uploadBody(newID, libraries[0].png(24))},
			{Method: "POST", Path: libraries[1].path, Body: uploadBody(newID, libraries[1].png(24))},
			{Method: "PATCH", Path: "/api/players/" + hana, Body: photo},
		} {
			r.App, r.Bearer = "admin", bearer
			w := e.Do(r)
			expect(t, w, other.Code, strings.TrimSpace(other.Body.String()))
			if r.Method == "POST" {
				r.App = "player"
				if w := e.Do(r); w.Code != 404 {
					t.Errorf("%s %s of the Player app: %d", who, r.Path, w.Code)
				}
			}
		}
	}
	if keys := b.Keys(t); len(keys) != 0 {
		t.Errorf("stored %v", keys)
	}
}

// counting counts what is read of an endless body.
type counting struct{ read int }

func (c *counting) Read(p []byte) (int, error) {
	for i := range p {
		p[i] = ' '
	}
	c.read += len(p)
	return len(p), nil
}

// A body that says it is too long is not read; one that does not say so is read up to the limit.
func TestAnUploadBodyIsNotReadPastItsLimit(t *testing.T) {
	e, _ := playersEnv(t)
	const editLimit = 1398104 + 1<<20
	for _, c := range []struct {
		method, path string
		limit        int
	}{{"POST", libraries[0].path, 2_900_000}, {"POST", libraries[1].path, 1_500_000}, {"PATCH", "/api/players/" + hana, editLimit}} {
		for _, declared := range []int64{-1, int64(c.limit) + 1} {
			body := &counting{}
			r := httptest.NewRequest(c.method, c.path, body)
			r.ContentLength = declared
			r.Host = "localhost:9002"
			r.Header.Set(httpapi.ProxySecretHeader, writetest.ProxySecret)
			r.Header.Set("X-Rotra-App", "admin")
			r.Header.Set("Authorization", "Bearer "+e.AdminPass(t, owner))
			w := httptest.NewRecorder()
			e.Handler.ServeHTTP(w, r)
			expect(t, w, 422, upInvalid)
			if want := map[bool]int{true: 0, false: c.limit + 1}[declared > 0]; body.read != want {
				t.Errorf("%s declaring %d: read %d bytes, want %d", c.path, declared, body.read, want)
			}
		}
	}
}

// A good upload whose body ends at the limit is taken as far as the store (there is none here); one byte more is refused, also when the
// body does not declare its length.
func TestAnUploadBodyEndsAtItsLimit(t *testing.T) {
	e, _ := playersEnv(t)
	bearer := e.AdminPass(t, owner)
	photo := editBody(t, "4", hanaForm(map[string]any{"picture": dataURL("image/png", pngHeader(192, 192, 24))}))
	for _, c := range []struct {
		method, path, body string
		limit              int
	}{
		{"POST", libraries[0].path, uploadBody(newID, libraries[0].png(24)), 2_900_000},
		{"POST", libraries[1].path, uploadBody(newID, libraries[1].png(24)), 1_500_000},
		{"PATCH", "/api/players/" + hana, photo, 1398104 + 1<<20},
	} {
		for over, want := range []struct {
			status int
			body   string
		}{{503, upOff}, {422, upInvalid}} {
			r := httptest.NewRequest(c.method, c.path, strings.NewReader(c.body+strings.Repeat(" ", c.limit+over-len(c.body))))
			r.ContentLength = -1
			r.Host = "localhost:9002"
			r.Header.Set(httpapi.ProxySecretHeader, writetest.ProxySecret)
			r.Header.Set("X-Rotra-App", "admin")
			r.Header.Set("Authorization", "Bearer "+bearer)
			w := httptest.NewRecorder()
			e.Handler.ServeHTTP(w, r)
			expect(t, w, want.status, want.body)
		}
	}
}

// ---- the photo of Edit player

// photoRow is what a photo changes of a player: the pictures ("NULL" for none) and the revision.
func photoRow(t *testing.T, e *writetest.Env, player string) string {
	return text(t, e, `SELECT concat_ws('|', COALESCE(avatar_ref, 'NULL'), COALESCE(avatar_previous_ref, 'NULL'), revision) FROM players WHERE id = $1`, player)
}

func setPhotos(t *testing.T, e *writetest.Env, current, previous string) {
	t.Helper()
	e.Exec(t, `UPDATE players SET avatar_ref = NULLIF($2, ''), avatar_previous_ref = NULLIF($3, ''), revision = 4 WHERE id = $1`, hana, current, previous)
}

func savePicture(t *testing.T, e *writetest.Env, picture any, more map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	form := hanaForm(more)
	form["picture"] = picture
	return patchPlayer(t, e, hana, editBody(t, "4", form))
}

func TestPlayerPhoto(t *testing.T) {
	b := picturestest.Start(t)
	e, reset := playersEnv(t)
	var log bytes.Buffer
	useStore(t, e, b.Store, &log)
	jpeg := picturestest.Photo(t, "jpg", 40, 30) // only a PNG must be 192 by 192
	shape := regexp.MustCompile(`^players/` + hana + `/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(png|jpg)$`)
	largest := append(bytes.Clone(jpeg.Data), make([]byte, 1<<20)...)[:1<<20]
	for _, f := range []struct {
		contentType, extension string
		data                   []byte
	}{{"image/png", "png", picturestest.Photo(t, "png", 192, 192).Data}, {"image/jpeg", "jpg", jpeg.Data}, {"image/jpeg", "jpg", largest}} {
		t.Run(fmt.Sprint(f.extension, " of ", len(f.data)), func(t *testing.T) {
			reset()
			setPhotos(t, e, "https://old.test/now.png", "")
			events := count(t, e, `SELECT count(*) FROM admin_audit_events`)
			w := savePicture(t, e, dataURL(f.contentType, f.data), map[string]any{"nickname": "Han"})
			var got struct {
				Player   map[string]any
				Changed  []string
				Message  string
				Warnings []string
			}
			if err := json.Unmarshal(w.Body.Bytes(), &got); w.Code != 200 || err != nil {
				t.Fatalf("%d %s", w.Code, w.Body)
			}
			address, rest, _ := strings.Cut(photoRow(t, e, hana), "|")
			key, ok := b.Store.Key(address)
			if !ok || !shape.MatchString(key) || !strings.HasSuffix(key, "."+f.extension) || rest != "https://old.test/now.png|5" {
				t.Fatalf("row %s|%s", address, rest)
			}
			if !slices.Equal(got.Changed, []string{"profile picture", "nickname"}) || len(got.Warnings) != 0 || !strings.Contains(w.Body.String(), `"`+address+`"`) {
				t.Errorf("answered %s", w.Body)
			}
			if file, ok := b.Get(t, key); !ok || file != (picturestest.Object{Data: string(f.data), ContentType: f.contentType, CacheControl: "max-age=31536000"}) {
				t.Errorf("stored %v %s %s, %d bytes", ok, file.ContentType, file.CacheControl, len(file.Data))
			}
			if n := count(t, e, `SELECT count(*) FROM admin_audit_events`) - events; n != 1 {
				t.Errorf("%d audit events, want 1", n)
			}
			audit := text(t, e, `SELECT (metadata - 'operationId')::text FROM admin_audit_events WHERE action = 'player.profile_updated' AND target_id = $1`, hana)
			if audit != `{"after": {"name": "Hana Ocampo", "nickname": "Han"}, "before": {"name": "Hana Ocampo", "nickname": null}, "reason": "Corrected on request", "changed": ["profile picture", "nickname"]}` {
				t.Errorf("audit %s", audit)
			}
			if n := count(t, e, `SELECT count(*) FROM live_update_events`); n != 0 {
				t.Errorf("%d live-update events, the TypeScript adds none", n)
			}
		})
	}
	if log.Len() != 0 {
		t.Errorf("logged %s", &log)
	}
}

// The photo is checked after the rest of the form and before the store; a refusal after the upload deletes the file.
func TestPlayerPhotoRefusals(t *testing.T) {
	b := picturestest.Start(t)
	e, reset := playersEnv(t)
	reset()
	setPhotos(t, e, "https://old.test/now.png", "https://old.test/before.png")
	png := pngHeader(192, 192, 24)
	good := dataURL("image/png", png)
	row := photoRow(t, e, hana)
	audits := count(t, e, `SELECT count(*) FROM admin_audit_events`)
	for _, store := range []*pictures.Store{b.Store, nil} {
		useStore(t, e, store, io.Discard)
		for name, picture := range map[string]string{
			"a WebP":            dataURL("image/webp", picturestest.SharpSamples[0].Data),
			"a GIF":             dataURL("image/gif", picturestest.Photo(t, "gif", 192, 192).Data),
			"191 wide":          dataURL("image/png", pngHeader(191, 192, 24)),
			"193 tall":          dataURL("image/png", pngHeader(192, 193, 24)),
			"one byte too many": dataURL("image/jpeg", append([]byte("\xff\xd8\xff"), make([]byte, 1<<20-2)...)),
			"no signature":      dataURL("image/png", append([]byte("\x88"), png[1:]...)),
			"no IHDR":           dataURL("image/png", append(append(bytes.Clone(png[:12]), "IHDS"...), png[16:]...)),
			"a PNG as a JPEG":   dataURL("image/jpeg", png),
			"a JPEG as a PNG":   dataURL("image/png", picturestest.Photo(t, "jpg", 192, 192).Data),
			"a line break":      good + "\n",
			"no padding":        "data:image/jpeg;base64," + base64.RawStdEncoding.EncodeToString(append([]byte("\xff\xd8\xff"), make([]byte, 22)...)),
			"stray bits":        "data:image/jpeg;base64,/9j/" + strings.Repeat("AAAA", 7) + "AB==",
			"23 bytes":          dataURL("image/jpeg", append([]byte("\xff\xd8\xff"), make([]byte, 20)...)),
		} {
			t.Run(name, func(t *testing.T) { expect(t, savePicture(t, e, picture, nil), 422, upBadPhoto) })
		}
		// The rest of the form, the reason and the revision come before the photo.
		for field, more := range map[string]map[string]any{"name": {"name": ""}, "reason": {"reason": " "}} {
			if w := savePicture(t, e, "data:image/png;base64,x", more); w.Code != 422 || !strings.Contains(w.Body.String(), `"fields":{"`+field+`":`) {
				t.Errorf("%s: %d %s", field, w.Code, w.Body)
			}
		}
		expect(t, patchPlayer(t, e, hana, editBody(t, "3", hanaForm(map[string]any{"picture": "data:image/png;base64,x"}))), 409, upStale)
	}
	expect(t, savePicture(t, e, good, nil), 503, upOff)
	// Refused in the transaction, after the upload: a phone of another player, and a link the table does not take.
	var seen atomic.Int32
	counted := testStore(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen.Add(1)
		w.Header().Set("ETag", `"x"`)
	}))
	for name, more := range map[string]map[string]any{"phone": {"phone": "0917 555 0009"}, "facebook": {"facebook": "HTTPS://facebook.com/hana"}} {
		useStore(t, e, b.Store, io.Discard)
		if w := savePicture(t, e, good, more); w.Code != 422 || !strings.Contains(w.Body.String(), `"`+name+`":`) {
			t.Errorf("%s: %d %s", name, w.Code, w.Body)
		}
		useStore(t, e, counted, io.Discard)
		seen.Store(0)
		if savePicture(t, e, good, more); seen.Load() != 2 {
			t.Errorf("%s: %d calls of the store, want the upload and its delete", name, seen.Load())
		}
	}
	if got := photoRow(t, e, hana); got != row {
		t.Errorf("row %s, want %s", got, row)
	}
	if n := count(t, e, `SELECT count(*) FROM admin_audit_events`); n != audits {
		t.Errorf("%d new audit events", n-audits)
	}
	if keys := b.Keys(t); len(keys) != 0 {
		t.Errorf("refused photos left %v", keys)
	}
}

// Two photos on one revision: one is saved, and the other's file goes.
func TestRaceOfTwoPlayerPhotos(t *testing.T) {
	b := picturestest.Start(t)
	e, reset := playersEnv(t)
	useStore(t, e, b.Store, io.Discard)
	body := editBody(t, "4", hanaForm(map[string]any{"picture": dataURL("image/png", pngHeader(192, 192, 24))}))
	for range 5 {
		reset()
		before := len(b.Keys(t))
		ok, conflict := codes(sendAllTo(t, e, "PATCH", "/api/players/"+hana, body, body))
		if ok != 1 || conflict != 1 {
			t.Errorf("%d saved and %d conflicts, want 1 and 1", ok, conflict)
		}
		keys := b.Keys(t)
		if len(keys) != before+1 || !slices.Contains(keys, strings.TrimPrefix(text(t, e, `SELECT avatar_ref FROM players WHERE id = $1`, hana), b.Settings.PublicBase+"/")) {
			t.Errorf("%d new files, want the saved one", len(keys)-before)
		}
	}
}

// A failure that is no refusal may have come after the commit, so the file stays, for each of the three.
func TestAnUnknownFailureLeavesTheFile(t *testing.T) {
	b := picturestest.Start(t)
	e, reset := playersEnv(t)
	reset()
	e.Exec(t, `CREATE FUNCTION no_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'no'; END $$`)
	e.Exec(t, `CREATE TRIGGER no_audit BEFORE INSERT ON admin_audit_events FOR EACH ROW EXECUTE FUNCTION no_audit()`)
	useStore(t, e, b.Store, io.Discard)
	for i, w := range []*httptest.ResponseRecorder{
		libraries[0].post(t, e, uploadBody(newID, libraries[0].png(24))),
		libraries[1].post(t, e, uploadBody(newID, libraries[1].png(24))),
		savePicture(t, e, dataURL("image/png", pngHeader(192, 192, 24)), nil),
	} {
		if w.Code != 500 {
			t.Errorf("%d %s", w.Code, w.Body)
		}
		if n := len(b.Keys(t)); i == 2 && n != 3 {
			t.Errorf("%d files, want 3", n)
		}
	}
	if n := count(t, e, `SELECT (SELECT count(*) FROM profile_banners WHERE id = $1) + (SELECT count(*) FROM profile_characters WHERE id = $1)`, newID); n != 0 || photoRow(t, e, hana) != "NULL|NULL|4" {
		t.Errorf("%d rows, player %s", n, photoRow(t, e, hana))
	}
}

// The photo that drops out of the current and the previous picture is deleted, when it is this player's file in this store and nobody has
// it any more. Any picture change does it, and nothing else ever goes.
func TestSupersededPlayerPhoto(t *testing.T) {
	b := picturestest.Start(t)
	e, reset := playersEnv(t)
	var log bytes.Buffer
	useStore(t, e, b.Store, &log)
	const name = "11111111-2222-4333-8444-555555555555"
	mine, other := "players/"+hana+"/", "players/"+june+"/"
	files := []string{mine + name + ".png", mine + name + ".webp", mine + "deep/" + name + ".png", mine + "notes.png", mine + name + ".svg", other + name + ".png",
		"players/" + strings.ToUpper(hana) + "/" + name + ".png", "clubs/x/" + name + ".png", "banners/" + name + ".png", name + ".png", mine + "..%2F" + name + ".png"}
	keep := map[string]string{}
	for _, f := range files {
		keep[f] = b.Put(t, f)
	}
	current := b.Put(t, mine+"aaaaaaaa-2222-4333-8444-555555555555.png")
	base := b.Settings.PublicBase + "/"
	photo := dataURL("image/png", pngHeader(192, 192, 24))
	character := "character:" + text(t, e, `SELECT id FROM profile_characters WHERE shown AND deleted_at IS NULL AND id <> '' ORDER BY id LIMIT 1`)

	// change saves picture over these two and says which files went.
	change := func(t *testing.T, picture any, now, previous string, want ...string) {
		t.Helper()
		setPhotos(t, e, now, previous)
		before := b.Keys(t)
		if w := savePicture(t, e, picture, nil); w.Code != 200 || !strings.Contains(w.Body.String(), `"warnings":[]`) {
			t.Fatalf("%d %s", w.Code, w.Body)
		}
		after, gone := b.Keys(t), []string{}
		for _, k := range before {
			if !slices.Contains(after, k) {
				gone = append(gone, k)
			}
		}
		if !slices.Equal(gone, want) {
			t.Errorf("deleted %v, want %v", gone, want)
		}
	}
	target := mine + name + ".png"
	for how, picture := range map[string]any{"a photo": photo, "a character": character, "initials": nil} {
		t.Run(how, func(t *testing.T) {
			reset()
			if _, ok := b.Get(t, target); !ok {
				b.Put(t, target)
			}
			change(t, picture, current, base+target, target)
		})
	}
	b.Put(t, target)
	for how, c := range map[string][3]any{
		"restored":                   {base + target, current, base + target},
		"the current one twice":      {photo, base + target, base + target},
		"a player has it":            {photo, current, base + target},
		"another player's":           {photo, current, keep[other+name+".png"]},
		"an upper case id":           {photo, current, keep["players/"+strings.ToUpper(hana)+"/"+name+".png"]},
		"a deeper folder":            {photo, current, keep[mine+"deep/"+name+".png"]},
		"a name that is no upload's": {photo, current, keep[mine+"notes.png"]},
		"an SVG":                     {photo, current, keep[mine+name+".svg"]},
		"a club's":                   {photo, current, keep["clubs/x/"+name+".png"]},
		"a banner":                   {photo, current, keep["banners/"+name+".png"]},
		"the root":                   {photo, current, keep[name+".png"]},
		"an escaped slash as a file": {photo, current, keep[mine+"..%2F"+name+".png"]},
		"a traversal":                {photo, current, base + mine + "../" + june + "/" + name + ".png"},
		"an encoded traversal":       {photo, current, base + mine + "%2e%2e/" + june + "/" + name + ".png"},
		"an encoded slash":           {photo, current, base + mine + "..%2F" + june + "%2F" + name + ".png"},
		"an encoded letter":          {photo, current, base + mine + "%31" + name[1:] + ".png"},
		"a query":                    {photo, current, base + target + "?x=1"},
		"a fragment":                 {photo, current, base + target + "#x"},
		"an empty segment":           {photo, current, base + mine + "/" + name + ".png"},
		"the old Supabase storage":   {photo, current, "https://old.supabase.co/storage/v1/object/public/player-avatars/" + hana + "/" + name + ".png"},
		"another host":               {photo, current, "https://pictures.test.evil.test/files/" + target},
		"a sibling of the base":      {photo, current, "https://pictures.test/files-old/" + target},
		"a character":                {photo, current, "character:a"},
	} {
		t.Run(how, func(t *testing.T) {
			reset()
			if how == "a player has it" {
				e.Exec(t, `UPDATE players SET avatar_previous_ref = $2 WHERE id = $1`, june, base+target)
			}
			change(t, c[0], c[1].(string), c[2].(string))
		})
	}
	t.Run("a club's saved player has it", func(t *testing.T) {
		reset()
		e.Exec(t, `UPDATE club_players SET avatar_ref = $1 WHERE id = 'c6000000-0000-4000-8000-000000000033'`, base+target)
		change(t, photo, current, base+target)
	})
	t.Run("a change of something else", func(t *testing.T) {
		reset()
		setPhotos(t, e, current, base+target)
		if w := savePicture(t, e, current, map[string]any{"nickname": "Han"}); w.Code != 200 {
			t.Fatalf("%d %s", w.Code, w.Body)
		}
		if _, ok := b.Get(t, target); !ok || photoRow(t, e, hana) != current+"|"+base+target+"|5" {
			t.Errorf("file there: %v, row %s", ok, photoRow(t, e, hana))
		}
	})
	if log.Len() != 0 {
		t.Errorf("logged %s", &log)
	}
	t.Run("no store", func(t *testing.T) {
		reset()
		useStore(t, e, nil, io.Discard)
		change(t, nil, current, base+target)
	})
}

// The app gives up during the upload: the whole save still finishes, the password too.
func TestAPhotoSaveFinishesForAnAppThatGaveUp(t *testing.T) {
	e, reset := playersEnv(t)
	reset()
	ctx, giveUp := context.WithCancel(context.Background())
	defer giveUp()
	useStore(t, e, testStore(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		giveUp()
		w.Header().Set("ETag", `"x"`)
	})), io.Discard)
	body := editBody(t, "4", hanaForm(map[string]any{"picture": dataURL("image/png", pngHeader(192, 192, 24)), "password": "a new password 1"}))
	r := httptest.NewRequestWithContext(ctx, "PATCH", "/api/players/"+hana, strings.NewReader(body))
	r.Host = "localhost:9002"
	r.Header.Set(httpapi.ProxySecretHeader, writetest.ProxySecret)
	r.Header.Set("X-Rotra-App", "admin")
	r.Header.Set("Authorization", "Bearer "+e.AdminPass(t, owner))
	w := httptest.NewRecorder()
	e.Handler.ServeHTTP(w, r)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"passwordSet":true`) || !strings.Contains(w.Body.String(), `"warnings":[]`) {
		t.Errorf("%d %s", w.Code, w.Body)
	}
}

// slowStore keeps files in memory. How long a call takes and whether a kept upload is answered with an error goes by the request's path.
type slowStore struct {
	put, remove func(path string) time.Duration
	failed      func(path string) bool

	mu      sync.Mutex
	files   map[string]bool
	deleted []string
}

func (s *slowStore) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	_, _ = io.Copy(io.Discard, r.Body)
	if r.Method == http.MethodDelete {
		time.Sleep(s.remove(r.URL.Path))
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.files, r.URL.Path)
		s.deleted = append(s.deleted, r.URL.Path)
		w.WriteHeader(http.StatusNoContent)
		return
	}
	time.Sleep(s.put(r.URL.Path))
	s.mu.Lock()
	defer s.mu.Unlock()
	s.files[r.URL.Path] = true
	if s.failed(r.URL.Path) {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	w.Header().Set("ETag", `"x"`)
}

func (s *slowStore) of(part string) (files, deleted int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for path := range s.files {
		if strings.Contains(path, part) {
			files++
		}
	}
	for _, path := range s.deleted {
		if strings.Contains(path, part) {
			deleted++
		}
	}
	return files, deleted
}

func none(string) time.Duration { return 0 }

// uploadsAt sends the three uploads at the same moment and returns the answers, each within the app's wait.
func uploadsAt(t *testing.T, e *writetest.Env) []*httptest.ResponseRecorder {
	t.Helper()
	bearer := e.AdminPass(t, owner)
	began := time.Now()
	got := e.DoAll([]writetest.Request{
		{Method: "POST", Path: libraries[0].path, App: "admin", Bearer: bearer, Body: uploadBody(newID, libraries[0].png(24))},
		{Method: "POST", Path: libraries[1].path, App: "admin", Bearer: bearer, Body: uploadBody(newID, libraries[1].png(24))},
		{Method: "PATCH", Path: "/api/players/" + hana, App: "admin", Bearer: bearer, Body: editBody(t, "4", hanaForm(map[string]any{"picture": dataURL("image/png", pngHeader(192, 192, 24))}))},
	})
	if took := time.Since(began); took >= appWait {
		t.Errorf("answered after %s", took)
	}
	return got
}

// nothingSaved checks that the uploads of uploadsAt left no row.
func nothingSaved(t *testing.T, e *writetest.Env) {
	t.Helper()
	n := count(t, e, `SELECT (SELECT count(*) FROM profile_banners WHERE id = $1) + (SELECT count(*) FROM profile_characters WHERE id = $1)`, newID)
	if row := photoRow(t, e, hana); n != 0 || row != "NULL|NULL|4" {
		t.Errorf("%d library rows, player %s", n, row)
	}
}

// A store that refuses, one that keeps the file and answers an error, one that is too slow, and rows that stay locked too long: each is
// `unavailable` within the app's wait and changes no row. A player's photo is deleted again; a library file stays under its id.
func TestUploadsWithAFailingStore(t *testing.T) {
	// The cases wait beside each other. Their environments are made one by one, because each sets the harness's audit hook.
	run := func(name string, fn func(t *testing.T, e *writetest.Env)) {
		e, reset := playersEnv(t)
		reset()
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			fn(t, e)
		})
	}
	run("the store refuses the key", func(t *testing.T, e *writetest.Env) {
		b := picturestest.Start(t)
		wrong := b.Settings
		wrong.SecretAccessKey = "not-the-secret"
		store, err := pictures.New(wrong)
		if err != nil {
			t.Fatal(err)
		}
		var log bytes.Buffer
		useStore(t, e, store, &log)
		for _, w := range uploadsAt(t, e) {
			expect(t, w, 503, upOff)
		}
		nothingSaved(t, e)
		if got := log.String(); strings.Count(got, "storing a picture failed") != 3 || !strings.Contains(got, "request_id=") || strings.Contains(got, wrong.SecretAccessKey) {
			t.Errorf("logged %s", got)
		}
	})
	run("the store keeps the file and answers an error", func(t *testing.T, e *writetest.Env) {
		slow := &slowStore{put: none, remove: none, failed: func(string) bool { return true }, files: map[string]bool{}}
		useStore(t, e, testStore(t, slow), io.Discard)
		for _, w := range uploadsAt(t, e) {
			expect(t, w, 503, upOff)
		}
		nothingSaved(t, e)
		if files, deleted := slow.of("/players/"); files != 0 || deleted != 1 {
			t.Errorf("%d photos left, %d deletes", files, deleted)
		}
	})
	run("the upload takes too long", func(t *testing.T, e *writetest.Env) {
		slow := &slowStore{put: func(string) time.Duration { return 10500 * time.Millisecond }, remove: none, failed: func(string) bool { return false }, files: map[string]bool{}}
		useStore(t, e, testStore(t, slow), io.Discard)
		for _, w := range uploadsAt(t, e) {
			expect(t, w, 503, upOff)
		}
		eventually(t, "the late photo is deleted", func() bool { files, deleted := slow.of("/players/"); return files == 0 && deleted == 1 })
		nothingSaved(t, e)
	})
	run("the rows stay locked", func(t *testing.T, e *writetest.Env) {
		slow := &slowStore{put: none, remove: func(string) time.Duration { return 4 * time.Second }, failed: func(string) bool { return false }, files: map[string]bool{}}
		useStore(t, e, testStore(t, slow), io.Discard)
		tx, err := e.Pool.Begin(e.Ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = tx.Rollback(e.Ctx) }()
		if _, err := tx.Exec(e.Ctx, `SELECT pg_advisory_xact_lock(hashtext('profile_banners')), pg_advisory_xact_lock(hashtext('profile_characters')), id FROM players WHERE id = '`+hana+`' FOR UPDATE`); err != nil {
			t.Fatal(err)
		}
		for _, w := range uploadsAt(t, e) {
			expect(t, w, 503, upOff)
		}
		if err := tx.Commit(e.Ctx); err != nil {
			t.Fatal(err)
		}
		eventually(t, "the photo is deleted", func() bool { files, deleted := slow.of("/players/"); return files == 0 && deleted == 1 })
		nothingSaved(t, e)
	})
	run("a slow upload and a slow delete", func(t *testing.T, e *writetest.Env) {
		slow := &slowStore{put: func(string) time.Duration { return 6 * time.Second }, remove: func(string) time.Duration { return 4 * time.Second }, failed: func(string) bool { return false }, files: map[string]bool{}}
		store := testStore(t, slow)
		useStore(t, e, store, io.Discard)
		setPhotos(t, e, "https://old.test/now.png", store.Address("players/"+hana+"/aaaa.png"))
		for i, w := range uploadsAt(t, e) {
			if want := []int{201, 201, 200}[i]; w.Code != want {
				t.Errorf("%d %s, want %d", w.Code, w.Body, want)
			}
		}
		eventually(t, "the superseded photo is deleted", func() bool { _, deleted := slow.of("/aaaa.png"); return deleted == 1 })
	})
}
