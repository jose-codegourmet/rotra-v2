package queuewrites_test

import "testing"

// Same person (packages/db/src/queue/club-player-move.ts, #1008): after the waitlist spots and before the pending join requests, each current
// host row (removedAt null, frozenAt null) of the moved record in a prepared or active session moves to the kept record, taking its name
// ({ clubPlayerId: target.id, nameSnapshot: name, revision: { increment: 1 } }); where the kept record already has a current host row in
// that session, the moved row ends instead ({ removedAt: now, revision: { increment: 1 } }). Finished sessions keep their frozen rows, and
// rows ended earlier stay as they are.
func TestParityHostsSamePersonMovesHostRows(t *testing.T) {
	const (
		gusS1     = "a5200000-0000-4000-8000-0000000000c1"
		gusS3     = "a5200000-0000-4000-8000-0000000000c2"
		unaS3     = "a5200000-0000-4000-8000-0000000000c3"
		gusS4     = "a5200000-0000-4000-8000-0000000000c4"
		gusS2Gone = "a5200000-0000-4000-8000-0000000000c5"
		gusS6     = "a5200000-0000-4000-8000-0000000000c6"
		unaS6Gone = "a5200000-0000-4000-8000-0000000000c7"
		lastWeek  = "a3000000-0000-4000-8000-000000000004"
		noonBreak = "a3000000-0000-4000-8000-000000000006"
	)
	e := parityEnv(t)
	assigned := *at("2026-11-12T10:00:00Z")
	insertHosts(t, e,
		hostRow{id: gusS1, session: session1, player: gus, name: "Gus Guest", assigned: assigned},
		hostRow{id: gusS3, session: liveSession, player: gus, name: "Gus Guest", assigned: assigned},
		hostRow{id: unaS3, session: liveSession, player: unaSaved, name: "Una Alonzo", assigned: assigned},
		hostRow{id: gusS4, session: lastWeek, player: gus, name: "Gus Guest", assigned: assigned, frozen: at("2026-11-13T14:00:00Z")},
		hostRow{id: gusS2Gone, session: session2, player: gus, name: "Gus Guest", assigned: assigned, removed: at("2026-11-12T11:00:00Z")},
		hostRow{id: gusS6, session: noonBreak, player: gus, name: "Gus Guest", assigned: assigned},
		hostRow{id: unaS6Gone, session: noonBreak, player: unaSaved, name: "Una Alonzo", assigned: assigned, removed: at("2026-11-12T11:00:00Z")},
	)
	w := e.Do(clubRequest(e, t, "POST", "/api/club/players/"+gus+"/move", `{"intoClubPlayerId":"`+unaSaved+`","email":"una@example.test"}`))
	if w.Code != 200 {
		t.Fatalf("move answered %d: %s", w.Code, w.Body)
	}
	moved := func(id string) {
		t.Helper()
		got := readHost(t, e, id)
		if got.Player != unaSaved || got.Name != "Una Alonzo" || got.Removed != nil || got.Revision != 2 || !got.Updated.Equal(clock) {
			t.Errorf("host %s: %+v, want it moved to Una with her name, revision 2", id, got)
		}
	}
	untouched := func(id, player, name string) {
		t.Helper()
		got := readHost(t, e, id)
		if got.Player != player || got.Name != name || got.Revision != 1 {
			t.Errorf("host %s: %+v, want it untouched", id, got)
		}
	}
	moved(gusS1)
	moved(gusS6) // Una's ended row on the session does not count as hosting it
	ended := readHost(t, e, gusS3)
	if ended.Player != gus || ended.Name != "Gus Guest" || !sameTime(ended.Removed, clock) || ended.Revision != 2 {
		t.Errorf("host row of a session Una already hosts: %+v, want it ended at %s on Gus's record", ended, clock)
	}
	untouched(unaS3, unaSaved, "Una Alonzo")
	untouched(gusS4, gus, "Gus Guest")
	untouched(gusS2Gone, gus, "Gus Guest")
	untouched(unaS6Gone, unaSaved, "Una Alonzo")
	if got, want := listedHosts(t, e, liveSession), []string{unaSaved + "=Una Alonzo"}; !equalStrings(got, want) {
		t.Errorf("hosts of the live session: %v, want %v", got, want)
	}
}
