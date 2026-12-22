package queuewrites_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// B2-3 (publicCopy in packages/db/src/queue/results.ts): the public copy of the standings re-shares the positions before it is stored
// (sharePositions: the same wins and losses share one position, the next record takes the next number), whatever the snapshot saved.

const prLastWeek = "a3000000-0000-4000-8000-000000000004"

func TestParityRosterPublishSharesPositions(t *testing.T) {
	e := writetest.NewEnv(t, clock, build)
	e.Clubs = true
	e.Reseed(t, writetest.ReadSeed(t, "testdata", "queue.seed.sql"), []string{
		`INSERT INTO session_result_snapshots (id, club_id, session_id, version, calculation_version, standings, awards, off_day, baseline_session_ids, generated_at) VALUES ('a8000000-0000-4000-8000-000000000001', '` + pdSmashClub + `', '` + prLastWeek + `', 1, 'prototype-reference', '[{"position": 1, "name": "Hal", "wins": 2, "losses": 0, "games": 2}, {"position": 2, "name": "Ann", "wins": 2, "losses": 0, "games": 2}, {"position": 3, "name": "Ben", "wins": 1, "losses": 1, "games": 2}]'::jsonb, '{"mvp": null, "mostImproved": null}'::jsonb, '[]'::jsonb, '{}', TIMESTAMPTZ '2026-11-19 02:00:00+00')`,
	})
	w := e.Do(writetest.Request{
		Method: "POST", Path: "/api/sessions/" + prLastWeek + "/results/publication", App: "club", Bearer: e.ClubPass(t, smash),
		Body: `{"commandId":"b6000000-0000-4000-8000-000000008301","slides":["standings"]}`,
	})
	if w.Code != http.StatusOK {
		t.Fatalf("publish: %d %s", w.Code, w.Body.String())
	}
	var raw []byte
	if err := e.Pool.QueryRow(e.Ctx, `SELECT public_results FROM session_publications WHERE session_id = $1`, prLastWeek).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var stored struct {
		Standings []struct {
			Position int    `json:"position"`
			Name     string `json:"name"`
		} `json:"standings"`
	}
	if err := json.Unmarshal(raw, &stored); err != nil {
		t.Fatal(err)
	}
	positions := make([]int, len(stored.Standings))
	for i, r := range stored.Standings {
		positions[i] = r.Position
	}
	if !slices.Equal(positions, []int{1, 1, 2}) {
		t.Errorf("stored positions %v, want [1 1 2] (%s)", positions, raw)
	}
}
