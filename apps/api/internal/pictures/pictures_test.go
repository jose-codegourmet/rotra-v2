package pictures_test

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"strings"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/config"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures/picturestest"
)

func settings() config.Pictures {
	return config.Pictures{Endpoint: "http://127.0.0.1:1", Bucket: "test-pictures", AccessKeyID: "id", SecretAccessKey: "topsecretvalue", PublicBase: "https://pictures.test/files"}
}

func newStore(t *testing.T, base string) *pictures.Store {
	t.Helper()
	p := settings()
	p.PublicBase = base
	s, err := pictures.New(p)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestStoreOnARealBucket(t *testing.T) {
	b := picturestest.Start(t)
	ctx := context.Background()
	const key = "clubs/c1/p1/a.webp"
	if err := b.Store.Put(ctx, key, "image/webp", []byte("first")); err != nil {
		t.Fatal(err)
	}
	want := picturestest.Object{Data: "first", ContentType: "image/webp", CacheControl: "max-age=31536000"}
	if got, ok := b.Get(t, key); !ok || got != want {
		t.Fatalf("stored %+v %v, want %+v", got, ok, want)
	}
	if err := b.Store.Put(ctx, key, "image/png", []byte("second")); !errors.Is(err, pictures.ErrExists) {
		t.Fatalf("a second put answered %v, want ErrExists", err)
	}
	if got, ok := b.Get(t, key); !ok || got != want {
		t.Fatalf("after the refused put: %+v %v, want the first file %+v", got, ok, want)
	}

	wrong := b.Settings
	wrong.SecretAccessKey = "not-the-secret"
	stranger, err := pictures.New(wrong)
	if err != nil {
		t.Fatal(err)
	}
	if err := stranger.Put(ctx, "clubs/c1/p1/b.webp", "image/webp", []byte("x")); err == nil || errors.Is(err, pictures.ErrExists) || strings.Contains(err.Error(), "not-the-secret") {
		t.Errorf("a put with the wrong secret answered %v", err)
	}
	if err := stranger.Delete(ctx, key); err == nil {
		t.Error("a delete with the wrong secret answered no error")
	}
	if _, ok := b.Get(t, key); !ok {
		t.Error("a delete with the wrong secret removed the file")
	}

	b.Put(t, "clubs/c1/p1/c.webp")
	if err := b.Store.Delete(ctx, key, "clubs/c1/p1/never-there.webp", "clubs/c1/p1/c.webp"); err != nil {
		t.Fatalf("deleting two files and a missing one: %v", err)
	}
	for _, k := range []string{key, "clubs/c1/p1/c.webp"} {
		if _, ok := b.Get(t, k); ok {
			t.Errorf("%s is still there after the delete", k)
		}
	}
	// A key with characters that need escaping round-trips through its address.
	const odd = "clubs/a b/ü+%.webp"
	address := b.Put(t, odd)
	if got, ok := b.Store.Key(address); !ok || got != odd {
		t.Errorf("Key(%s) = %q %v", address, got, ok)
	}
	if got, ok := b.Get(t, odd); !ok || got.Data != "picture "+odd {
		t.Errorf("odd key: %+v %v", got, ok)
	}
}

// With a region set the library asks the service nothing first; the bucket takes the call either way.
func TestStoreWithARegion(t *testing.T) {
	b := picturestest.Start(t)
	p := b.Settings
	p.Region = "test-region-1"
	s, err := pictures.New(p)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Put(context.Background(), "clubs/r.webp", "image/webp", []byte("r")); err != nil {
		t.Fatal(err)
	}
	if got, ok := b.Get(t, "clubs/r.webp"); !ok || got.Data != "r" {
		t.Fatalf("%+v %v", got, ok)
	}
}

func TestAddressAndKey(t *testing.T) {
	for _, base := range []string{"https://pictures.test/files", "https://pictures.test/files/"} {
		s := newStore(t, base)
		if got := s.Address("clubs/c 1/a.webp"); got != "https://pictures.test/files/clubs/c%201/a.webp" {
			t.Errorf("base %s: address %s", base, got)
		}
		for address, want := range map[string]string{
			"https://pictures.test/files/clubs/c1/a.webp":        "clubs/c1/a.webp",
			"https://pictures.test/files/clubs/c%201/a.webp":     "clubs/c 1/a.webp",
			"https://pictures.test/files":                        "",
			"https://pictures.test/files/":                       "",
			"https://pictures.test/files-other/clubs/a.webp":     "",
			"https://pictures.test/clubs/a.webp":                 "",
			"https://pictures.test.evil.test/files/clubs/a":      "",
			"http://pictures.test/files/clubs/a.webp":            "",
			"https://pictures.test/files/clubs/a.webp?v=1":       "",
			"https://pictures.test/files/clubs/a.webp?":          "",
			"https://pictures.test/files/clubs/a.webp#x":         "",
			"https://pictures.test/files/clubs/%zz.webp":         "",
			"https://pictures.test/files/clubs/%":                "",
			"https://pictures.test/files/clubs/../players/a":     "",
			"https://pictures.test/files/clubs/%2e%2e/players/a": "",
			"https://pictures.test/files/clubs/..%2fplayers/a":   "",
			"https://pictures.test/files/clubs%2Fa.webp":         "",
			"https://pictures.test/files/clubs/./a":              "",
			"https://pictures.test/files/clubs//a":               "",
			"https://pictures.test/files//clubs/a":               "",
			"https://pictures.test/files/clubs/a%00":             "",
			"https://pictures.test/files/clubs/a%5Cb":            "",
			"character:a": "",
			"":            "",
		} {
			if got, ok := s.Key(address); got != want || ok != (want != "") {
				t.Errorf("base %s: Key(%q) = %q %v, want %q", base, address, got, ok, want)
			}
		}
	}
	// A public base that is a bare origin.
	if got, ok := newStore(t, "https://pictures.test").Key("https://pictures.test/clubs/a.webp"); !ok || got != "clubs/a.webp" {
		t.Errorf("bare origin: %q %v", got, ok)
	}
}

func TestPutRefusesAKeyThatIsNoPath(t *testing.T) {
	s := newStore(t, "https://pictures.test")
	for _, key := range []string{"", "/a", "a/", "a//b", "../a", "a/./b", "a\\b", "a\x00"} {
		if err := s.Put(context.Background(), key, "image/webp", nil); err == nil || !strings.Contains(err.Error(), "is no key") {
			t.Errorf("Put(%q) = %v", key, err)
		}
	}
}

func TestOpen(t *testing.T) {
	host := settings()
	host.Endpoint = "http://store-" // passes as an origin, refused by the library
	for name, c := range map[string]struct {
		p     config.Pictures
		on    bool
		level string
		text  string
	}{
		"unset":                      {config.Pictures{}, false, "INFO", "the picture store is off"},
		"a problem":                  {config.Pictures{Problem: "why it is off"}, false, "WARN", "why it is off"},
		"refused by the library":     {host, false, "WARN", "the picture store is off"},
		"complete (nothing reached)": {settings(), true, "", ""},
	} {
		var out bytes.Buffer
		s := pictures.Open(c.p, slog.New(slog.NewTextHandler(&out, nil)))
		if (s != nil) != c.on || !strings.Contains(out.String(), c.text) || !strings.Contains(out.String(), c.level) {
			t.Errorf("%s: on %v, log %s", name, s != nil, &out)
		}
		if strings.Contains(out.String(), "topsecretvalue") {
			t.Errorf("%s: the log has the secret: %s", name, &out)
		}
	}
}
