package queuewrites_test

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Freeze racing a Same person move (#1008). TypeScript freezeSessionHostsIn reads the current rows first and then updates each one by id,
// so a host row a concurrent move hands to another record (committed while the freeze waits on it) is still frozen, with the name the
// freeze read. The ended session's reads need frozen_at, so a skipped row would vanish from GET hosts and the public page for good.
func TestParityHostsFreezeWaitsOnSamePersonMove(t *testing.T) {
	e := writetest.NewEnv(t, clock, buildWithPublicPage)
	e.Clubs = true
	e.Reseed(t, writetest.ReadSeed(t, "testdata", "queue.seed.sql"), nil)
	insertHosts(t, e, hostRow{id: hostHal, session: liveSession, player: halSaved, name: "Hal Guest", assigned: *at("2026-11-18T10:00:00Z")})

	// The move's host step, uncommitted: Hal's row goes to Una with her name (MoveSessionHostRowTo).
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(e.Ctx) }()
	if _, err := tx.Exec(e.Ctx, `UPDATE session_hosts SET club_player_id = $1, name_snapshot = 'Una Alonzo', revision = revision + 1, updated_at = $2 WHERE id = $3`,
		unaSaved, clock, hostHal); err != nil {
		t.Fatal(err)
	}
	var pid int
	if err := tx.QueryRow(e.Ctx, `SELECT pg_backend_pid()`).Scan(&pid); err != nil {
		t.Fatal(err)
	}
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		done <- e.Do(clubRequest(e, t, "POST", "/api/sessions/"+liveSession+"/invalid", `{"reason":"Power cut"}`))
	}()
	waitFor(t, e, func() bool {
		select {
		case w := <-done:
			t.Fatalf("Mark session invalid answered before the move committed: %d %s", w.Code, w.Body.String())
		default:
		}
		return count(t, e, `SELECT count(*)::int FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`, pid) > 0
	})
	if err := tx.Commit(e.Ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case w := <-done:
		if w.Code != 200 {
			t.Fatalf("Mark session invalid answered %d: %s", w.Code, w.Body)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("Mark session invalid never answered after the move committed")
	}

	got := readHost(t, e, hostHal)
	if got.Player != unaSaved || !sameTime(got.Frozen, clock) || got.Removed != nil || got.Revision != 3 {
		t.Fatalf("host row after the race: %+v, want it on Una, frozen at %s, revision 3", got, clock)
	}
	// The name the freeze read before the move committed, as the TypeScript writes it.
	if got.Name != "Hal Guest" {
		t.Errorf("frozen name %q, want %q", got.Name, "Hal Guest")
	}
	if hosts := listedHosts(t, e, liveSession); !equalStrings(hosts, []string{unaSaved + "=Hal Guest"}) {
		t.Errorf("GET hosts of the invalid session: %v, want the one frozen row", hosts)
	}
}
