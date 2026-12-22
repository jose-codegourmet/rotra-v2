package queuewrites_test

import "testing"

// Delete a prepared session (packages/db/src/queue/session-delete.ts): "Host records go with the session (#1004)" — the session's host rows,
// current and ended alike, are deleted first (tx.sessionHost.deleteMany({ where: { sessionId } })). The session_hosts foreign key to the
// session is ON DELETE RESTRICT, so without that step the delete fails.
func TestParityHostsDeletePreparedSessionWithHosts(t *testing.T) {
	const midnightRun = "a3000000-0000-4000-8000-000000000005" // prepared, nobody confirmed
	e := raceEnv(t)
	insertHosts(t, e,
		hostRow{id: "a5200000-0000-4000-8000-0000000000b1", session: midnightRun, player: halSaved, name: "Hal Guest", assigned: *at("2026-11-18T10:00:00Z")},
		hostRow{id: "a5200000-0000-4000-8000-0000000000b2", session: midnightRun, player: ivySaved, name: "Ivy Guest", assigned: *at("2026-11-18T10:00:00Z"), removed: at("2026-11-18T11:00:00Z")},
	)
	w := e.Do(clubRequest(e, t, "DELETE", "/api/sessions/"+midnightRun, ""))
	if w.Code != 200 {
		t.Fatalf("delete answered %d: %s", w.Code, w.Body)
	}
	if want := `{"id":"` + midnightRun + `","title":"Midnight Run"}`; w.Body.String() != want {
		t.Errorf("body %s, want %s", w.Body, want)
	}
	if n := count(t, e, `SELECT count(*)::int FROM session_hosts WHERE session_id = $1`, midnightRun); n != 0 {
		t.Errorf("%d host rows left, want 0", n)
	}
	if n := count(t, e, `SELECT count(*)::int FROM queue_sessions WHERE id = $1`, midnightRun); n != 0 {
		t.Errorf("the session is still there")
	}
}
