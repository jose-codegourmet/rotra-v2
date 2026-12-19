package queuewrites_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// H2: in the crossed scenario of race_auto_queue_fill_deadlock_test.go, a match that loses its player to the other club stays in the
// queue. Each of A1, A2, B1 and B2 ends either On court with all its holds or waiting in the queue with none, both fills answer 200,
// and at least one of the four is waiting (Ann and Ben can each be On court at one club only). Both the racing and the pinned rounds.
func TestCrossedAutoQueueFillsLeaveTheLosingMatchesWaiting(t *testing.T) {
	for _, mode := range []string{"racing", "pinned"} {
		t.Run(mode, func(t *testing.T) {
			stmts := afScenario(t)
			e, seed := aqEnv(t, stmts)
			outcomes := map[string]int{}
			for i := range afRounds {
				e.Reseed(t, seed, stmts)
				var got []*httptest.ResponseRecorder
				if mode == "racing" {
					got = e.DoAll([]writetest.Request{afSmashFill(e, t), afLapsedFill(e, t)})
				} else {
					got = afPinned(t, e, i)
				}
				problems := afWaitingProblems(t, e, got)
				if len(problems) > 0 {
					outcomes["failed"]++
					t.Errorf("round %d: %s", i, strings.Join(problems, "; "))
					continue
				}
				outcomes[afWinner(t, e)]++
			}
			t.Logf("%d rounds: %v", afRounds, outcomes)
		})
	}
}

// afWaitingProblems says what is wrong with one crossed round: an answer that is not 200, a match neither On court with its holds
// nor waiting in the queue with none, or no match waiting at all.
func afWaitingProblems(t *testing.T, e *writetest.Env, got []*httptest.ResponseRecorder) []string {
	t.Helper()
	problems := []string{}
	for i, name := range []string{"Smash's court fill (S3)", "Lapsed Club's court fill (S8)"} {
		if got[i].Code != http.StatusOK {
			problems = append(problems, fmt.Sprintf("%s answered %d %s, want 200", name, got[i].Code, got[i].Body.String()))
		}
	}
	waiting := 0
	for _, m := range []struct{ name, id string }{{"A1", afA1}, {"A2", afA2}, {"B1", afB1}, {"B2", afB2}} {
		holds := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE match_id = $1`, m.id)
		open := count(t, e, `SELECT count(*)::int FROM match_participations WHERE match_id = $1 AND left_at IS NULL`, m.id)
		switch state := pdState(t, e, m.id); {
		case state == "on_court" && holds == open:
		case state == "waiting" && holds == 0 &&
			count(t, e, `SELECT count(*)::int FROM matches WHERE id = $1 AND queue_position IS NOT NULL AND placed_at IS NULL`, m.id) == 1:
			waiting++
		default:
			problems = append(problems, fmt.Sprintf("%s is %s with %d of %d holds, want On court with all or waiting in the queue with none", m.name, state, holds, open))
		}
	}
	if waiting == 0 {
		problems = append(problems, "no match is waiting, but Ann and Ben can be On court at one club only")
	}
	return problems
}
