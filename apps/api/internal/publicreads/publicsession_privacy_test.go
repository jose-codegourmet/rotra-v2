package publicreads_test

import (
	"bytes"
	"testing"
	"time"

	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/publicreads"
)

// Whose level the visitor's page shows, by profile visibility: publicsession.privacy.cases.json on the publicsession seed, against
// what the Route Handler answers (testdata/tools/capture-publicsession.test.mjs).
func TestPublicSessionHidesAlwaysPrivateLevels(t *testing.T) {
	var cases sessionCasesFile
	readTestdata(t, "publicsession.privacy.cases.json", &cases)
	golden := map[string]sessionGolden{}
	readTestdata(t, "publicsession.privacy.golden.json", &golden)
	if len(golden) != len(cases.Cases) || len(golden) == 0 {
		t.Fatalf("%d golden cases for %d case definitions: rerun apps/api/testdata/tools/capture-publicsession.test.mjs", len(golden), len(cases.Cases))
	}
	pool := openSeededWith(t, "publicsession.seed.sql")
	clk := &clock{t: time.Date(2026, 11, 17, 10, 0, 0, 0, time.UTC)}
	h := server(publicreads.Deps{Pool: pool.Raw(), Limiter: httpapi.NewRateLimiter(1_000_000, nil), Now: clk.Now})
	for _, c := range cases.Cases {
		t.Run(c.Name, func(t *testing.T) {
			scenario, ok := cases.Scenarios[c.Scenario]
			if !ok {
				t.Fatalf("no scenario %s", c.Scenario)
			}
			mutate(t, pool.Raw(), append(append([]string{}, cases.Reset...), scenario...)...)
			clk.Advance(sessionTTL) // the previous case's snapshot has expired
			want, ok := golden[c.Name]
			if !ok {
				t.Fatalf("no golden for %s", c.Name)
			}
			rec := get(h, c.Path, "198.51.100.1")
			if rec.Code != want.Status {
				t.Errorf("status %d, want %d", rec.Code, want.Status)
			}
			if wantBody := compact(t, want.Body); !bytes.Equal(rec.Body.Bytes(), wantBody) {
				t.Errorf("body\n got %s\nwant %s", rec.Body.Bytes(), wantBody)
			}
		})
	}
}
