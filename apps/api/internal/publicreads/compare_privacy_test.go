package publicreads_test

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/session"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/signedin"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Compare lists the games two players share, and other people were on court in them. What the viewer sees of those people follows the
// rules of the game's own page. Characterized against the real Player Route Handler: see testdata/tools/capture-compare.test.mjs.

type compareCases struct {
	Now       time.Time           `json:"now"`
	Reset     []string            `json:"reset"`
	Scenarios map[string][]string `json:"scenarios"`
	Cases     []struct {
		Name     string `json:"name"`
		Scenario string `json:"scenario"`
		Path     string `json:"path"`
		Player   string `json:"player"`
	} `json:"cases"`
}

// compareEnv is the signed-in routes on compare.seed.sql.
func compareEnv(t *testing.T) (*writetest.Env, compareCases) {
	t.Helper()
	var cases compareCases
	readTestdata(t, "compare.cases.json", &cases)
	e := writetest.NewEnv(t, cases.Now, func(pool *pgxpool.Pool, auth *session.Authenticator, log *slog.Logger, now func() time.Time) func(*http.ServeMux) {
		register, err := signedin.Register(signedin.Deps{Pool: pool, Auth: auth, Logger: log, Now: now, Limiter: httpapi.NewRateLimiter(1_000_000, nil)})
		if err != nil {
			t.Fatal(err)
		}
		return register
	})
	e.Exec(t, writetest.ReadSeed(t, "testdata", "compare.seed.sql"))
	e.RelinkPlayers(t)
	return e, cases
}

// compareGet reads a path as the Player behind an auth subject; "" is a visitor.
func compareGet(t *testing.T, e *writetest.Env, path, subject string) *httptest.ResponseRecorder {
	t.Helper()
	r := writetest.Request{Method: http.MethodGet, Path: path, App: "player"}
	if subject != "" {
		r.Bearer = e.PlayerPass(t, subject)
	}
	return e.Do(r)
}

func TestCompareMatchesTheRouteHandler(t *testing.T) {
	e, cases := compareEnv(t)
	golden := map[string]playerGoldenCase{}
	readTestdata(t, "compare.golden.json", &golden)
	if len(golden) != len(cases.Cases) {
		t.Fatalf("%d golden cases for %d case definitions: rerun apps/api/testdata/tools/capture-compare.test.mjs", len(golden), len(cases.Cases))
	}
	for _, c := range cases.Cases {
		t.Run(c.Name, func(t *testing.T) {
			e.Setup(t, cases.Reset, cases.Scenarios[c.Scenario])
			rec := compareGet(t, e, c.Path, c.Player)
			want, ok := golden[c.Name]
			if !ok {
				t.Fatalf("no golden for %s", c.Name)
			}
			if rec.Code != want.Status {
				t.Errorf("status %d, want %d", rec.Code, want.Status)
			}
			got := map[string]string{}
			for k := range rec.Header() {
				if !strings.EqualFold(k, httpapi.RequestIDHeader) { // the Go server adds it; the Route Handler does not
					got[strings.ToLower(k)] = rec.Header().Get(k)
				}
			}
			if !reflect.DeepEqual(got, want.Headers) {
				t.Errorf("headers %v, want %v", got, want.Headers)
			}
			if !reflect.DeepEqual(decode(t, rec.Body.Bytes()), decode(t, want.Body)) {
				t.Errorf("body\n got %s\nwant %s", rec.Body.Bytes(), want.Body)
			}
		})
	}
}

// Cara is Always private and her entry was made for her: whoever compares, the shared game shows of her what the game's page shows them.
func TestCompareShowsAHiddenFaceAsTheMatchPageDoes(t *testing.T) {
	const (
		cara    = "d1000000-0000-4000-8000-000000000003"
		match   = "a3000000-0000-4000-8000-000000000006"
		player  = "d1000000-0000-4000-8000-00000000000"
		subject = "f1000000-0000-4000-8000-00000000000"
	)
	type face struct {
		PlayerID *string
		Name     string
		Picture  *string
	}
	read := func(t *testing.T, e *writetest.Env, path, as string, into any) {
		t.Helper()
		rec := compareGet(t, e, path, as)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s = %d: %s", path, rec.Code, rec.Body.String())
		}
		if err := json.Unmarshal(rec.Body.Bytes(), into); err != nil {
			t.Fatal(err)
		}
	}
	isCara := func(id *string) bool { return id != nil && *id == cara }

	e, cases := compareEnv(t)
	e.Setup(t, cases.Reset)
	for _, c := range []struct{ name, viewer, other string }{
		{"Alice compares with Ben", "1", "2"}, {"Ben compares with Alice", "2", "1"}, {"Eve compares with Alice", "5", "1"},
	} {
		t.Run(c.name, func(t *testing.T) {
			var page struct {
				Match struct {
					TeamA, TeamB []struct {
						face
						SkillGroup *string
					}
				}
			}
			read(t, e, "/api/matches/"+match, subject+c.viewer, &page)
			var onPage []face
			for _, f := range append(page.Match.TeamA, page.Match.TeamB...) {
				if isCara(f.PlayerID) {
					onPage = append(onPage, f.face)
					if f.SkillGroup != nil {
						t.Errorf("the page shows her skill group %q", *f.SkillGroup)
					}
				}
			}

			var body struct {
				Compare struct {
					Games []struct {
						ID           string
						Mine, Theirs []struct {
							PlayerID          *string
							Name, PictureName string
							PictureURL        *string
							Level             *string
						}
					}
				}
			}
			read(t, e, "/api/players/"+player+c.other+"/compare", subject+c.viewer, &body)
			var inCompare []face
			for _, g := range body.Compare.Games {
				if g.ID != match {
					continue
				}
				for _, f := range append(g.Mine, g.Theirs...) {
					if isCara(f.PlayerID) {
						inCompare = append(inCompare, face{f.PlayerID, f.Name, f.PictureURL})
						if f.Level != nil || f.PictureName != f.Name {
							t.Errorf("level %v and picture name %q beside the name %q", f.Level, f.PictureName, f.Name)
						}
					}
				}
			}
			if len(onPage) != 1 || onPage[0].Name != "C*** O*** N***" || onPage[0].Picture == nil {
				t.Fatalf("the page shows %+v", onPage)
			}
			if !reflect.DeepEqual(inCompare, onPage) {
				t.Errorf("Compare shows %+v, the page %+v", inCompare, onPage)
			}
		})
	}
}
