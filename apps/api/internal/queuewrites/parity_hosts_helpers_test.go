package queuewrites_test

import (
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Shared setup of the parity_hosts tests: session_hosts rows written straight into the seed, and their state read back.

const (
	smashClub = "c9000000-0000-4000-8000-000000000001"
	annSaved  = "c6000000-0000-4000-8000-000000000003"
	rexSaved  = "c6000000-0000-4000-8000-000000000006" // deleted from the club (club_players.removed_at set) in the seed
	halSaved  = "c6000000-0000-4000-8000-000000000007"
	ivySaved  = "c6000000-0000-4000-8000-000000000008"
	unaSaved  = "c6000000-0000-4000-8000-000000000005"
)

// hostRow is one session_hosts row of a test.
type hostRow struct {
	id, session, player, name string
	assigned                  time.Time
	removed, frozen           *time.Time
}

// parityEnv is the seed with the signed-in reads mounted (GET hosts).
func parityEnv(t *testing.T) *writetest.Env {
	t.Helper()
	e := writetest.NewEnv(t, clock, buildWithReads)
	e.Clubs = true
	e.Reseed(t, writetest.ReadSeed(t, "testdata", "queue.seed.sql"), nil)
	return e
}

func at(s string) *time.Time {
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		panic(err)
	}
	return &t
}

func insertHosts(t *testing.T, e *writetest.Env, rows ...hostRow) {
	t.Helper()
	for _, r := range rows {
		e.Exec(t, `INSERT INTO session_hosts (id, club_id, session_id, club_player_id, assigned_at, removed_at, name_snapshot, frozen_at, created_at, updated_at, revision)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $5, $5, 1)`, r.id, smashClub, r.session, r.player, r.assigned, r.removed, r.name, r.frozen)
	}
}

// hostState is what a test asserts of a session_hosts row after a command.
type hostState struct {
	Player   string
	Name     string
	Removed  *time.Time
	Frozen   *time.Time
	Updated  time.Time
	Revision int64
}

func readHost(t *testing.T, e *writetest.Env, id string) hostState {
	t.Helper()
	var s hostState
	if err := e.Pool.QueryRow(e.Ctx, `SELECT club_player_id::text, name_snapshot, removed_at, frozen_at, updated_at, revision FROM session_hosts WHERE id = $1`, id).
		Scan(&s.Player, &s.Name, &s.Removed, &s.Frozen, &s.Updated, &s.Revision); err != nil {
		t.Fatalf("read host %s: %v", id, err)
	}
	return s
}

func sameTime(a *time.Time, b time.Time) bool { return a != nil && a.Equal(b) }

func clubRequest(e *writetest.Env, t *testing.T, method, path, body string) writetest.Request {
	t.Helper()
	return writetest.Request{Method: method, Path: path, App: "club", Bearer: e.ClubPass(t, smash), Body: body}
}

// listedHosts is GET /api/sessions/{id}/hosts: the names, oldest first.
func listedHosts(t *testing.T, e *writetest.Env, session string) []string {
	t.Helper()
	w := e.Do(clubRequest(e, t, "GET", "/api/sessions/"+session+"/hosts", ""))
	if w.Code != 200 {
		t.Fatalf("GET hosts answered %d: %s", w.Code, w.Body)
	}
	var body struct {
		Hosts []struct {
			ClubPlayerID string `json:"clubPlayerId"`
			Name         string `json:"name"`
		} `json:"hosts"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	out := make([]string, 0, len(body.Hosts))
	for _, h := range body.Hosts {
		out = append(out, fmt.Sprintf("%s=%s", h.ClubPlayerID, h.Name))
	}
	return out
}
