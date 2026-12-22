package queuewrites_test

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/session"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/publicreads"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Freeze hosts (#1008): packages/db/src/queue/session-host-snapshots.ts freezeSessionHostsIn, called by finalization.ts at Session done
// (after the session turns completed) and by invalidateSession at Mark session invalid (after it turns invalid), in that command's
// transaction. The rows still current (removedAt null, frozenAt null) get the host's name once more (hostName: the ROTRA full name of a
// linked record, else the club's display name; a saved player the club deleted keeps the row's last name), frozenAt = now and revision + 1
// (Prisma's update also stamps updatedAt). A row removed earlier stays unfrozen and untouched.

// buildWithPublicPage is buildWithReads with the public session page mounted too.
func buildWithPublicPage(pool *pgxpool.Pool, auth *session.Authenticator, log *slog.Logger, now func() time.Time) func(*http.ServeMux) {
	reads := buildWithReads(pool, auth, log, now)
	public := publicreads.Register(publicreads.Deps{Pool: pool, Logger: log, Now: now})
	return func(mux *http.ServeMux) {
		reads(mux)
		public(mux)
	}
}

const (
	hostHal = "a5200000-0000-4000-8000-0000000000a1"
	hostAnn = "a5200000-0000-4000-8000-0000000000a2"
	hostRex = "a5200000-0000-4000-8000-0000000000a3"
	hostIvy = "a5200000-0000-4000-8000-0000000000a4"
)

// seedLiveHosts gives the live session four host rows: Hal (a guest, a stale name), Ann (a linked record whose ROTRA full name differs from
// the club's name for her), Rex (a saved player the club deleted since) and Ivy (removed as a host before the end).
func seedLiveHosts(t *testing.T, e *writetest.Env) {
	t.Helper()
	e.Exec(t, `UPDATE players SET full_name = 'Ann Reyes-Cruz' WHERE id = 'd4000000-0000-4000-8000-000000000001'`)
	insertHosts(t, e,
		hostRow{id: hostHal, session: liveSession, player: halSaved, name: "Old Hal", assigned: *at("2026-11-18T10:00:00Z")},
		hostRow{id: hostAnn, session: liveSession, player: annSaved, name: "Annie", assigned: *at("2026-11-18T11:00:00Z")},
		hostRow{id: hostRex, session: liveSession, player: rexSaved, name: "Rex Then", assigned: *at("2026-11-18T12:00:00Z")},
		hostRow{id: hostIvy, session: liveSession, player: ivySaved, name: "Ivy Guest", assigned: *at("2026-11-18T09:00:00Z"), removed: at("2026-11-18T13:00:00Z")},
	)
}

// publicHostNames is the Hosts section of the public session page: the masked names, oldest first.
func publicHostNames(t *testing.T, e *writetest.Env, slug string) []string {
	t.Helper()
	w := e.Do(writetest.Request{Method: "GET", Path: "/api/public-sessions/" + slug})
	if w.Code != 200 {
		t.Fatalf("public page answered %d: %s", w.Code, w.Body)
	}
	var page struct {
		Hosts []struct {
			Name string `json:"name"`
		} `json:"hosts"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	out := make([]string, 0, len(page.Hosts))
	for _, h := range page.Hosts {
		out = append(out, h.Name)
	}
	return out
}

func assertFrozen(t *testing.T, e *writetest.Env, now time.Time) {
	t.Helper()
	for id, name := range map[string]string{hostHal: "Hal Guest", hostAnn: "Ann Reyes-Cruz", hostRex: "Rex Then"} {
		got := readHost(t, e, id)
		if got.Name != name || !sameTime(got.Frozen, now) || got.Revision != 2 || !got.Updated.Equal(now) || got.Removed != nil {
			t.Errorf("host %s: %+v, want name %q frozen at %s, revision 2, updated at %s", id, got, name, now, now)
		}
	}
	ivy := readHost(t, e, hostIvy)
	if ivy.Frozen != nil || ivy.Revision != 1 || ivy.Name != "Ivy Guest" {
		t.Errorf("a host removed before the end: %+v, want it unfrozen and untouched", ivy)
	}
	want := []string{halSaved + "=Hal Guest", annSaved + "=Ann Reyes-Cruz", rexSaved + "=Rex Then"}
	if got := listedHosts(t, e, liveSession); !equalStrings(got, want) {
		t.Errorf("GET hosts of the finished session: %v, want %v", got, want)
	}
	// The page shows a finished session's frozen names, masked: the refreshed ones (the stale "Old Hal" and "Annie" would be O*** H*** and A***).
	if got, want := publicHostNames(t, e, "live-now"), []string{"H*** G***", "A*** R***", "R*** T***"}; !equalStrings(got, want) {
		t.Errorf("public page hosts %v, want %v", got, want)
	}
}

func equalStrings(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func TestParityHostsFreezeAtSessionDone(t *testing.T) {
	var cf writetest.CaseFile
	writetest.ReadJSON(t, "testdata", "finalize.cases.json", &cf)
	e := writetest.NewEnv(t, clock, buildWithPublicPage)
	e.Clubs = true
	e.Reseed(t, writetest.ReadSeed(t, "testdata", "queue.seed.sql"), cf.Scenarios["played"])
	seedLiveHosts(t, e)
	if w := e.Do(finalizeRequest(e, t, finalizeCmd1)); w.Code != 200 {
		t.Fatalf("Session done answered %d: %s", w.Code, w.Body)
	}
	assertFrozen(t, e, clock)
}

func TestParityHostsFreezeAtMarkSessionInvalid(t *testing.T) {
	e := writetest.NewEnv(t, clock, buildWithPublicPage)
	e.Clubs = true
	e.Reseed(t, writetest.ReadSeed(t, "testdata", "queue.seed.sql"), nil)
	seedLiveHosts(t, e)
	if w := e.Do(clubRequest(e, t, "POST", "/api/sessions/"+liveSession+"/invalid", `{"reason":"Power cut"}`)); w.Code != 200 {
		t.Fatalf("Mark session invalid answered %d: %s", w.Code, w.Body)
	}
	assertFrozen(t, e, clock)
}
