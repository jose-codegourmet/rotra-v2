package queuewrites_test

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/config"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures/picturestest"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Upload photo: what the Queue app's Route Handler sends once it has cropped, turned and shrunk the photo.

const (
	picTooLarge = `{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"picture":"The finished picture exceeds 2 MiB. Choose a smaller photo or shorter animation."}}}`
	picMaxPhoto = 2 * 1024 * 1024
)

// picFile is a photo field with the name and type that the client claims.
func picFile(filename, contentType string, data []byte) string {
	return picPart(`Content-Disposition: form-data; name="photo"; filename="`+filename+`"`+"\r\nContent-Type: "+contentType, string(data))
}

func picUploadForm(data []byte) string {
	return picField("kind", "photo") + picFile("photo", "application/octet-stream", data) + "--x--\r\n"
}

// picSquares are 512 by 512, the largest that is taken, one of each type.
func picSquares(t *testing.T) []picturestest.Sample {
	return []picturestest.Sample{picturestest.Photo(t, "jpg", 512, 512), picturestest.Photo(t, "png", 512, 512), picturestest.Photo(t, "gif", 512, 512), picturestest.SharpSamples[0]}
}

// picPadded is a PNG of exactly this many bytes.
func picPadded(t *testing.T, size int) []byte {
	return append(picturestest.Photo(t, "png", 9, 9).Data, make([]byte, size)...)[:size]
}

func picUploaded(address, previous string) string {
	if previous != "null" {
		previous = `"` + previous + `"`
	}
	return `{"clubPlayerId":"` + gus + `","message":"Picture updated · Gus Guest","picture":{"kind":"photo","reference":"` + address + `","characterId":null,"previousSrc":` + previous + `}}`
}

func TestClubPicturePhoto(t *testing.T) {
	b := picturestest.Start(t)
	var log bytes.Buffer
	e := picEnv(t, b.Store, &log)
	shape := regexp.MustCompile(`^clubs/` + smashClub + `/` + gus + `/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|gif|webp)$`)

	// upload sends the form and returns the key of the one file it added.
	upload := func(t *testing.T, form, previous string) string {
		t.Helper()
		before := b.Keys(t)
		w := e.Do(picRequest(e, t, smash, "PATCH", gus, form))
		if w.Code != 200 {
			t.Fatalf("answered %d %s", w.Code, w.Body)
		}
		key, ok := b.Store.Key(picRowOf(t, e, gus).ref)
		if !ok || slices.Contains(before, key) || !slices.Contains(b.Keys(t), key) {
			t.Fatalf("row %+v names no new file", picRowOf(t, e, gus))
		}
		if !shape.MatchString(key) {
			t.Errorf("key %s", key)
		}
		picExpect(t, w, 200, picUploaded(b.Store.Address(key), previous))
		return key
	}
	stored := func(t *testing.T, key string, s picturestest.Sample) {
		t.Helper()
		want := picturestest.Object{Data: string(s.Data), ContentType: s.ContentType, CacheControl: "max-age=31536000"}
		if got, ok := b.Get(t, key); !ok || got != want {
			t.Errorf("%s: stored %v, %s, %s, %d bytes, want %s and %d bytes", key, ok, got.ContentType, got.CacheControl, len(got.Data), s.ContentType, len(s.Data))
		}
		if !strings.HasSuffix(key, "."+s.Extension) {
			t.Errorf("key %s, want it to end in %s", key, s.Extension)
		}
	}

	for _, s := range picSquares(t) {
		t.Run(s.Extension, func(t *testing.T) {
			picSet(t, e, gus, "", "")
			e.Exec(t, `DELETE FROM live_update_events`)
			key := upload(t, picUploadForm(s.Data), "null")
			stored(t, key, s)
			if got, want := picRowOf(t, e, gus), (picRow{b.Store.Address(key), "NULL", 8, true}); got != want {
				t.Errorf("row %+v, want %+v", got, want)
			}
			if ev := events(t, e, `true`); len(ev) != 1 || ev[0].Kind != "players" || ev[0].Session != nil {
				t.Errorf("events %+v, want one players event of the club", ev)
			}
		})
	}
	png := picturestest.Photo(t, "png", 9, 9)
	t.Run("the photo before becomes the previous one, and the one before it is deleted", func(t *testing.T) {
		picSet(t, e, gus, "", "")
		first := upload(t, picUploadForm(png.Data), "null")
		second := upload(t, picUploadForm(png.Data), b.Store.Address(first))
		if !slices.Contains(b.Keys(t), first) {
			t.Error("the previous photo is gone")
		}
		third := upload(t, picUploadForm(png.Data), b.Store.Address(second))
		if got, want := picRowOf(t, e, gus), (picRow{b.Store.Address(third), b.Store.Address(second), 10, true}); got != want {
			t.Errorf("row %+v, want %+v", got, want)
		}
		if keys := b.Keys(t); slices.Contains(keys, first) || !slices.Contains(keys, second) {
			t.Errorf("the bucket has %v, want %s but not %s", keys, second, first)
		}
	})
	t.Run("over a character the previous photo stays", func(t *testing.T) {
		picSet(t, e, gus, "character:a", picPhotoB)
		upload(t, picUploadForm(png.Data), picPhotoB)
	})
	t.Run("the client's name and type are not used", func(t *testing.T) {
		picSet(t, e, gus, "", "")
		stored(t, upload(t, picField("kind", "photo")+picFile("../../evil.html", "text/html", png.Data)+"--x--\r\n", "null"), png)
	})
	t.Run("the first photo counts, also before kind", func(t *testing.T) {
		picSet(t, e, gus, "", "")
		form := picFile("a", "image/png", png.Data) + picFile("b", "image/gif", []byte("no picture")) + picField("kind", "photo") + "--x--\r\n"
		stored(t, upload(t, form, "null"), png)
	})
	t.Run("exactly 2 MiB", func(t *testing.T) {
		picSet(t, e, gus, "", "")
		largest := png
		largest.Data = picPadded(t, picMaxPhoto)
		stored(t, upload(t, picUploadForm(largest.Data), "null"), largest)
	})

	// The saved player changes between the read and the write, as in raced; the bucket is looked at while the write waits.
	t.Run("the saved player changed under the upload: the new file goes again", func(t *testing.T) {
		picSet(t, e, gus, picPhotoA, picPhotoB)
		before := b.Keys(t)
		tx, err := e.Pool.Begin(e.Ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = tx.Rollback(e.Ctx) }()
		var pid int
		if err := tx.QueryRow(e.Ctx, `UPDATE club_players SET revision = revision + 1 WHERE id = $1 RETURNING pg_backend_pid()`, gus).Scan(&pid); err != nil {
			t.Fatal(err)
		}
		request := picRequest(e, t, smash, "PATCH", gus, picUploadForm(png.Data))
		done := make(chan *httptest.ResponseRecorder, 1)
		go func() { done <- e.Do(request) }()
		waitFor(t, e, func() bool {
			return count(t, e, `SELECT count(*)::int FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`, pid) > 0
		})
		if during := b.Keys(t); len(during) != len(before)+1 {
			t.Errorf("%d files while the write waits, want %d", len(during), len(before)+1)
		}
		if err := tx.Commit(e.Ctx); err != nil {
			t.Fatal(err)
		}
		picExpect(t, <-done, 409, picStale)
		if got, want := picRowOf(t, e, gus), (picRow{picPhotoA, picPhotoB, 8, false}); got != want {
			t.Errorf("row %+v, want %+v", got, want)
		}
		if after := b.Keys(t); !slices.Equal(after, before) {
			t.Errorf("the bucket has %v, want %v", after, before)
		}
	})
	if log.Len() != 0 {
		t.Errorf("the uploads logged %s", &log)
	}
}

// What is refused, in order: the file, the license, the player, then the store. Nothing is stored or written.
func TestClubPicturePhotoRefusals(t *testing.T) {
	b := picturestest.Start(t)
	e := picEnv(t, b.Store, io.Discard)
	const lapsed, unknown = "c7000000-0000-4000-8000-000000000002", "c6000000-0000-4000-8000-00000000ffff"
	const end = "--x--\r\n"
	kind := picField("kind", "photo")
	png := picturestest.Photo(t, "png", 9, 9).Data
	good, bad, large := picUploadForm(png), picUploadForm([]byte("no picture")), picUploadForm(picPadded(t, picMaxPhoto+1))
	refused := func(name, form, body string) picRefusal {
		return picRefusal{name, smash, "PATCH", gail, form, 422, body}
	}
	cases := []picRefusal{
		refused("one byte over 2 MiB", large, picTooLarge),
		refused("over 2 MiB and no picture", picUploadForm(make([]byte, picMaxPhoto+1)), picTooLarge),
		refused("513 wide", picUploadForm(picturestest.Photo(t, "png", 513, 1).Data), picUnreadable),
		refused("513 tall", picUploadForm(picturestest.Photo(t, "jpg", 1, 513).Data), picUnreadable),
		refused("a WebP frame larger than its canvas", picUploadForm([]byte("RIFF\x28\x00\x00\x00WEBPVP8X\x0a\x00\x00\x00\x00\x00\x00\x00\x08\x00\x00\x08\x00\x00VP8 \x0a\x00\x00\x00\x00\x00\x00\x9d\x01\x2a\x01\x02\x01\x02")), picUnreadable),
		refused("HTML called a PNG", kind+picFile("p.png", "image/png", []byte("<!doctype html><script>1</script>"))+end, picUnreadable),
		refused("SVG", kind+picFile("p.svg", "image/svg+xml", []byte(`<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>`))+end, picUnreadable),
		refused("HEIC", kind+picFile("p.heic", "image/heic", []byte("\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic"))+end, picUnreadable),
		refused("an empty file", picUploadForm(nil), picUnreadable),
		refused("no photo", kind+end, picUnreadable),
		refused("a text field", kind+picField("photo", string(png))+end, picUnreadable),
		refused("a text field before the file", kind+picField("photo", "x")+picFile("p", "image/png", png)+end, picUnreadable),
		refused("a second photo does not help", kind+picFile("p", "image/png", nil)+picFile("p", "image/png", png)+end, picUnreadable),
		{"the file comes before the license", lapsed, "PATCH", picLarry, bad, 422, picUnreadable},
		{"the file comes before the player", smash, "PATCH", unknown, bad, 422, picUnreadable},
		{"the size comes before the player", smash, "PATCH", unknown, large, 422, picTooLarge},
		{"signed out", "", "PATCH", gus, good, 401, picSignedOut},
		{"no license", lapsed, "PATCH", picLarry, good, 403, picNoLicense},
		{"unknown", smash, "PATCH", unknown, good, 404, picNotFound},
		{"another club's", smash, "PATCH", picLarry, good, 404, picNotFound},
		{"removed", smash, "PATCH", picRex, good, 404, picNotFound},
		{"registered", smash, "PATCH", picAnn, good, 403, picClaimed},
	}
	players := []string{gus, gail, picLarry, picRex, picAnn}
	check := func(t *testing.T, e *writetest.Env, cases []picRefusal) {
		t.Helper()
		for _, id := range players {
			picSet(t, e, id, "character:b", "")
		}
		for _, c := range cases {
			t.Run(c.name, func(t *testing.T) {
				picExpect(t, e.Do(picRequest(e, t, c.subject, c.method, c.player, c.form)), c.status, c.body)
			})
		}
		for _, id := range players {
			if got, want := picRowOf(t, e, id), (picRow{"character:b", "NULL", 7, false}); got != want {
				t.Errorf("%s: row %+v, want %+v", id, got, want)
			}
		}
		if ev := events(t, e, `true`); len(ev) != 0 {
			t.Errorf("refused uploads added events %+v", ev)
		}
		if keys := b.Keys(t); len(keys) != 0 {
			t.Errorf("refused uploads left %v", keys)
		}
	}
	check(t, e, cases)

	// With no store, everything above is still refused first.
	t.Run("no store", func(t *testing.T) {
		check(t, picEnv(t, nil, io.Discard), append(slices.Clone(cases), picRefusal{"a good photo", smash, "PATCH", gus, good, 503, picOff}))
	})
	t.Run("a store that refuses the file", func(t *testing.T) {
		wrong := b.Settings
		wrong.SecretAccessKey = "not-the-secret"
		store, err := pictures.New(wrong)
		if err != nil {
			t.Fatal(err)
		}
		var log bytes.Buffer
		check(t, picEnv(t, store, &log), []picRefusal{{"a good photo", smash, "PATCH", gus, good, 503, picOff}})
		if got := log.String(); strings.Count(got, "storing a picture failed") != 1 || !strings.Contains(got, "level=WARN") || !strings.Contains(got, "request_id=") ||
			strings.Contains(got, wrong.SecretAccessKey) {
			t.Errorf("logged %q", got)
		}
	})
}

// A file that could not be deleted after a lost change is logged, and the answer is still the change's.
func TestClubPicturePhotoLeftBehind(t *testing.T) {
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodDelete {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		_, _ = io.Copy(io.Discard, r.Body)
		w.Header().Set("ETag", `"x"`)
	}))
	defer service.Close()
	p := config.Pictures{Endpoint: service.URL, Region: "test-region-1", Bucket: "test-pictures", AccessKeyID: "testkeyid", SecretAccessKey: "topsecretvalue", PublicBase: "https://pictures.test"}
	store, err := pictures.New(p)
	if err != nil {
		t.Fatal(err)
	}
	var log bytes.Buffer
	e := picEnv(t, store, &log)
	picSet(t, e, gus, picPhotoA, picPhotoB)
	w := raced(t, e, []string{`UPDATE club_players SET revision = revision + 1 WHERE id = '` + gus + `'`},
		picRequest(e, t, smash, "PATCH", gus, picUploadForm(picturestest.Photo(t, "png", 9, 9).Data)))
	picExpect(t, w, 409, picStale)
	if got := log.String(); strings.Count(got, "deleting unused pictures failed") != 1 || !strings.Contains(got, fmt.Sprintf("clubs/%s/%s/", smashClub, gus)) {
		t.Errorf("logged %q", got)
	}
}

// picSlowStore keeps files in memory. How long a request takes, and whether an upload that was kept is answered with an error, goes by the
// saved player in its key.
type picSlowStore struct {
	put, remove map[string]time.Duration
	failed      map[string]bool

	mu      sync.Mutex
	files   map[string]bool
	deleted map[string]int
}

func (s *picSlowStore) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	player := strings.Split(r.URL.Path, "/")[4] // /bucket/clubs/<club>/<player>/<file>
	_, _ = io.Copy(io.Discard, r.Body)
	if r.Method == http.MethodDelete {
		time.Sleep(s.remove[player])
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.files, r.URL.Path)
		s.deleted[player]++
		w.WriteHeader(http.StatusNoContent)
		return
	}
	time.Sleep(s.put[player]) // the file lands at the end, also when nobody waits any more
	s.mu.Lock()
	defer s.mu.Unlock()
	s.files[r.URL.Path] = true
	if s.failed[player] {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	w.Header().Set("ETag", `"x"`)
}

// of counts the files kept for a player and the deletes they had.
func (s *picSlowStore) of(player string) (files, deleted int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for path := range s.files {
		if strings.Contains(path, "/"+player+"/") {
			files++
		}
	}
	return files, s.deleted[player]
}

// The apps stop waiting after 10 seconds and say that nothing was saved, so by then Go has answered, or it saves nothing. A file that no
// record got is deleted, whatever the store said about it. The cases wait at the same time, each on its own saved player.
func TestClubPicturePhotoSlowStore(t *testing.T) {
	const (
		appWait = 10 * time.Second // GO_FORWARD_TIMEOUT_MS
		hal     = "c6000000-0000-4000-8000-000000000007"
		ivy     = "c6000000-0000-4000-8000-000000000008"
	)
	slow := &picSlowStore{
		put:    map[string]time.Duration{gus: 6 * time.Second, gail: 8 * time.Second},
		remove: map[string]time.Duration{gus: 4 * time.Second},
		failed: map[string]bool{hal: true},
		files:  map[string]bool{}, deleted: map[string]int{},
	}
	service := httptest.NewServer(slow)
	defer service.Close()
	p := config.Pictures{Endpoint: service.URL, Region: "test-region-1", Bucket: "test-pictures", AccessKeyID: "testkeyid", SecretAccessKey: "topsecretvalue", PublicBase: "https://pictures.test"}
	store, err := pictures.New(p)
	if err != nil {
		t.Fatal(err)
	}
	e := picEnv(t, store, io.Discard)
	photo := picUploadForm(picturestest.Photo(t, "png", 9, 9).Data)
	mine := store.Address("clubs/" + smashClub + "/" + gus + "/old.webp")
	for _, id := range []string{gus, gail, hal, ivy} {
		picSet(t, e, id, picPhotoA, picPhotoB)
	}
	picSet(t, e, gus, picPhotoA, mine)

	// Another change holds Ivy's row for longer than an upload may take.
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(e.Ctx) }()
	if _, err := tx.Exec(e.Ctx, `SELECT 1 FROM club_players WHERE id = $1 FOR UPDATE`, ivy); err != nil {
		t.Fatal(err)
	}

	type answer struct {
		w    *httptest.ResponseRecorder
		took time.Duration
	}
	began := time.Now()
	answers := map[string]chan answer{}
	for _, id := range []string{gus, gail, hal, ivy} {
		request, done := picRequest(e, t, smash, "PATCH", id, photo), make(chan answer, 1)
		answers[id] = done
		go func() { w := e.Do(request); done <- answer{w, time.Since(began)} }()
	}
	gone := func(player string, deletes int) {
		t.Helper()
		waitFor(t, e, func() bool { files, deleted := slow.of(player); return files == 0 && deleted == deletes })
	}
	unsaved := func(player string) {
		t.Helper()
		if got, want := picRowOf(t, e, player), (picRow{picPhotoA, picPhotoB, 7, false}); got != want {
			t.Errorf("%s: row %+v, want %+v", player, got, want)
		}
	}

	// The store keeps the file and answers an error.
	a := <-answers[hal]
	picExpect(t, a.w, 503, picOff)
	unsaved(hal)
	gone(hal, 1)

	// The upload takes too long; the file lands after the answer.
	a = <-answers[gail]
	picExpect(t, a.w, 503, picOff)
	if a.took >= appWait {
		t.Errorf("a slow upload was answered after %s", a.took)
	}
	time.Sleep(time.Until(began.Add(8500 * time.Millisecond)))
	unsaved(gail)

	// The row is free again only after the limit: the change is undone.
	if err := tx.Commit(e.Ctx); err != nil {
		t.Fatal(err)
	}
	a = <-answers[ivy]
	picExpect(t, a.w, 503, picOff)
	unsaved(ivy)
	gone(ivy, 1)

	// A slow upload and a slow delete: saved and answered in time, and the delete is still finished.
	a = <-answers[gus]
	if a.w.Code != 200 || a.took >= appWait {
		t.Errorf("answered %d after %s, want 200 within %s", a.w.Code, a.took, appWait)
	}
	if got := picRowOf(t, e, gus); got.revision != 8 || got.previous != picPhotoA {
		t.Errorf("row %+v", got)
	}
	waitFor(t, e, func() bool { _, deleted := slow.of(gus); return deleted == 1 })
	gone(gail, 1)
}
