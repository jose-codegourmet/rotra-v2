package queuewrites_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Rename, Delete saved player and the Same person move beside the other commands that meet the same record or its sessions (BL-75): the locks they
// share with each other must not make them, or the other command, wait in a circle.

const recordRounds = 20

// recordCommand is one command of a race and its name.
type recordCommand struct {
	name string
	req  func(e *writetest.Env, t *testing.T) writetest.Request
}

func editRequest(e *writetest.Env, t *testing.T, player string) writetest.Request {
	t.Helper()
	return clubRequest(e, t, "PATCH", "/api/club/players/"+player, `{"fullName":"Edited Name","nickname":"Eddy","level":"advanced_low"}`)
}

func TestRaceRecordCommandsAndOtherCommands(t *testing.T) {
	on := func(name string, make func(*writetest.Env, *testing.T, string) writetest.Request, player string) recordCommand {
		return recordCommand{name, func(e *writetest.Env, t *testing.T) writetest.Request { return make(e, t, player) }}
	}
	invalid := func(e *writetest.Env, t *testing.T) writetest.Request {
		return clubRequest(e, t, "POST", "/api/sessions/"+liveSession+"/invalid", `{"reason":"Power cut"}`)
	}
	for _, group := range []struct {
		record string
		mains  []recordCommand
		others []recordCommand
	}{
		{"Hal",
			[]recordCommand{on("Rename", renameRequest, halSaved), on("Delete", deleteRequest, halSaved), on("Same person move", moveRequest, halSaved)},
			[]recordCommand{
				{"Session done", func(e *writetest.Env, t *testing.T) writetest.Request { return finalizeRequest(e, t, finalizeCmd1) }},
				{"Mark session invalid", invalid},
				// Hal's own record, given as the id of the new one: he gets a place in a session he was not in.
				{"New player add", func(e *writetest.Env, t *testing.T) writetest.Request {
					return ufBatchOf(e, t, smash, moveNoonSess, 9300, map[string]any{"source": "new", "name": "Hal Guest", "clubPlayerId": halSaved})
				}},
				on("Edit details", editRequest, halSaved),
			}},
		{"Una, whom Hal is moved into",
			[]recordCommand{on("Rename", renameRequest, unaSaved), on("Delete", deleteRequest, unaSaved), on("Same person move", moveRequest, halSaved)},
			[]recordCommand{
				{"New player add with her email", func(e *writetest.Env, t *testing.T) writetest.Request {
					return ufBatchOf(e, t, smash, moveNoonSess, 9310, map[string]any{"source": "new", "name": "Una Again", "email": "una@example.test"})
				}},
				on("Edit details", editRequest, unaSaved),
			}},
	} {
		for _, main := range group.mains {
			for _, other := range group.others {
				t.Run(group.record+"/"+main.name+" and "+other.name, func(t *testing.T) {
					e, reseed := moveRaceEnv(t, true)
					// What the two answer one after the other, in both orders, with nothing beside them.
					var allowed [][2]int
					for _, mainFirst := range []bool{true, false} {
						reseed()
						var m, o int
						if mainFirst {
							m = e.Do(main.req(e, t)).Code
							o = e.Do(other.req(e, t)).Code
						} else {
							o = e.Do(other.req(e, t)).Code
							m = e.Do(main.req(e, t)).Code
						}
						if m >= http.StatusInternalServerError || o >= http.StatusInternalServerError {
							t.Fatalf("one after the other: %d and %d", m, o)
						}
						allowed = append(allowed, [2]int{m, o})
					}
					before := deadlocksOf(t, e)
					got := map[[2]int]int{}
					for i := range recordRounds {
						reseed()
						m, o := headStart(t, e, i, main.req(e, t), other.req(e, t))
						codes := [2]int{m.Code, o.Code}
						if got[codes]++; !slices.Contains(allowed, codes) {
							t.Errorf("round %d: %d %s | %d %s, want the answers of one of the orders %v", i, m.Code, m.Body, o.Code, o.Body, allowed)
						}
					}
					t.Logf("answers: %v; one after the other: %v", got, allowed)
					wantNoDeadlockSince(t, e, before)
				})
			}
		}
	}
}

// A roster entry of Lee that appears in another open session after the rename locked its sessions: the rename runs again, holds that session too and
// renames the entry. That it holds the session shows in Cancel session, which waits for the rename while the test holds the new entry.
func TestRenameRunsAgainForASessionItDidNotLock(t *testing.T) {
	const (
		row  = "a7000000-0000-4000-8000-0000000000e1"
		spot = "a3300000-0000-4000-8000-0000000000e2" // Lee's spot in the prepared session1
	)
	e := moveEnv(t)
	moveInsertSpot(t, e, spot, session1, moveLee, "2026-11-18T10:00:00Z")
	events := count(t, e, `SELECT count(*)::int FROM live_update_events`)
	rename := renameRequest(e, t, moveLee)
	cancel := clubRequest(e, t, "POST", "/api/sessions/"+moveNoonSess+"/cancel", `{"reason":null}`)
	session, sessionPid := hold(t, e, `SELECT 1 FROM queue_sessions WHERE id = $1 FOR NO KEY UPDATE`, session1)
	renamed := send(e, rename)
	waitBlocked(t, e, "the rename", renamed, sessionPid) // its first statement began, and does not see the entry that comes now
	moveInsertSlot(t, e, row, moveNoonSess, moveLee, "Lee Guest")
	held, heldPid := hold(t, e, gateSlot, row)
	letGo(t, e, session)
	renamePid := waitBlocked(t, e, "the rename", renamed, heldPid)
	cancelled := send(e, cancel)
	waitsForSession(t, e, "Cancel session", waitBlocked(t, e, "Cancel session", cancelled, renamePid))
	letGo(t, e, held)
	mustAnswer200(t, "rename", answerOf(t, "the rename", renamed))
	mustAnswer200(t, "Cancel session", answerOf(t, "Cancel session", cancelled))
	if player, name := rosterOwner(t, e, row); player != moveLee || name != "Newly Named" {
		t.Errorf("the entry that appeared during the rename: on %s as %q, want it renamed", player, name)
	}
	// The run that was rolled back left nothing: the record changed once, and one event each for the rename and the cancel.
	if n := count(t, e, `SELECT count(*)::int FROM club_players WHERE id = $1 AND display_name = 'Newly Named' AND revision = 2`, moveLee); n != 1 {
		t.Errorf("Lee's record: %s, want it renamed once", rowOf(t, e, "club_players", moveLee))
	}
	if n := count(t, e, `SELECT count(*)::int FROM live_update_events`); n != events+2 {
		t.Errorf("%d live update events, want 2", n-events)
	}
}

// Rename and the end of the live session, the end first: it changed the state and waits on Jo's host row, which the test holds. The rename waits for it
// and leaves the ended session the name it ended with; the prepared sessions and the record take the new one.
func TestRenameWaitsForASessionThatIsEnding(t *testing.T) {
	for _, ending := range moveEndings() {
		if !ending.host {
			continue
		}
		t.Run(ending.name, func(t *testing.T) {
			e, _ := moveRaceEnv(t, true)
			end, rename := ending.end(e, t), renameRequest(e, t, halSaved)
			tx, pid := hold(t, e, `SELECT 1 FROM session_hosts WHERE id = $1 FOR UPDATE`, moveGateHost)
			ended := send(e, end)
			endPid := waitBlocked(t, e, "ending the session", ended, pid)
			renamed := send(e, rename)
			waitsForSession(t, e, "the rename", waitBlocked(t, e, "the rename", renamed, endPid))
			letGo(t, e, tx)
			mustAnswer200(t, "ending the session", answerOf(t, "ending the session", ended))
			mustAnswer200(t, "rename", answerOf(t, "the rename", renamed))
			wantSessionState(t, e, liveSession, ending.state)
			if _, name := rosterOwner(t, e, moveHalLive); name != "Hal Guest" {
				t.Errorf("Hal's entry in the ended session is %q, want the name it ended with", name)
			}
			if _, name := rosterOwner(t, e, moveHalPrep); name != "Newly Named" {
				t.Errorf("Hal's entry in a prepared session is %q, want the new name", name)
			}
		})
	}
}
