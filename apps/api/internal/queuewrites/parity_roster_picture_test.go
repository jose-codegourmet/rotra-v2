package queuewrites_test

import (
	"net/http"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// B2-1 (D-2026-11-23-01, clubPlayerForProfile in packages/db/src/queue/session-roster.ts): a club that adds another club's unclaimed
// player from Player lookup starts its own record with the picture of the club that saved them first, the one lookup showed. A
// restored record takes it only when it has none of its own.

const (
	prPicSmash = "avatars/club/smash-eve.webp"
	prPicOther = "avatars/club/other-eve.webp"
)

// prPictureOf is the avatar_ref of Other Club's record of Eve ("" for none).
func prPictureOf(t *testing.T, e *writetest.Env) string {
	t.Helper()
	var ref *string
	if err := e.Pool.QueryRow(e.Ctx, `SELECT avatar_ref FROM club_players WHERE club_id = $1 AND shared_entry_id = $2`, osOtherClub, ufEve).Scan(&ref); err != nil {
		t.Fatal(err)
	}
	if ref == nil {
		return ""
	}
	return *ref
}

func TestParityRosterDirectoryAddKeepsFirstClubsPicture(t *testing.T) {
	e, seed := oneSessionEnv(t)
	smashPicture := `UPDATE club_players SET avatar_ref = '` + prPicSmash + `' WHERE id = '` + ufEveSmash + `'`
	removedOther := func(picture string) []string {
		stmts := []string{`UPDATE club_players SET removed_at = TIMESTAMPTZ '2026-11-10 00:00:00+00' WHERE id = '` + ufEveOther + `'`}
		if picture != "" {
			stmts = append(stmts, `UPDATE club_players SET avatar_ref = '`+picture+`' WHERE id = '`+ufEveOther+`'`)
		}
		return stmts
	}
	directory := map[string]any{"source": "directory", "playerId": ufEve, "name": "Eve Other"}
	single := func(op int) writetest.Request { return osAdd(e, t, op, directory) }
	batch := func(op int) writetest.Request { return ufBatchOf(e, t, osOtherSubject, osSession9, op, directory) }
	cases := []struct {
		name     string
		scenario []string
		req      func(op int) writetest.Request
		ok       int
		want     string
	}{
		{"single new record", append(append([]string{}, ufSmashOnly...), smashPicture), single, http.StatusCreated, prPicSmash},
		{"batch new record", append(append([]string{}, ufSmashOnly...), smashPicture), batch, http.StatusOK, prPicSmash},
		{"single restored record without a picture", append(append(append([]string{}, ufBoth...), smashPicture), removedOther("")...), single, http.StatusCreated, prPicSmash},
		{"batch restored record without a picture", append(append(append([]string{}, ufBoth...), smashPicture), removedOther("")...), batch, http.StatusOK, prPicSmash},
		{"single restored record keeps its own picture", append(append(append([]string{}, ufBoth...), smashPicture), removedOther(prPicOther)...), single, http.StatusCreated, prPicOther},
		{"batch restored record keeps its own picture", append(append(append([]string{}, ufBoth...), smashPicture), removedOther(prPicOther)...), batch, http.StatusOK, prPicOther},
	}
	for i, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			e.Reseed(t, seed, c.scenario)
			w := e.Do(c.req(8100 + i))
			if w.Code != c.ok {
				t.Fatalf("add: %d %s", w.Code, w.Body.String())
			}
			if got := prPictureOf(t, e); got != c.want {
				t.Errorf("Other Club's record has picture %q, want %q", got, c.want)
			}
		})
	}
}
