package publicreads_test

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/session"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/store"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/publicreads"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// A person can play as a club's saved record with no account and register afterwards. Their roster entry has no player
// of its own (player_id_at_entry is null); the record is linked to them now. The game's page and every co-player's list
// of games must answer as if they had registered before the game. The rows are the last block of playerpages.seed.sql.

const (
	lateLena   = "d1000000-0000-4000-8000-00000000000b" // registered after Late Night
	lateCora   = "d1000000-0000-4000-8000-00000000000c" // Public, registered all along, in every game
	lateRita   = "d1000000-0000-4000-8000-00000000000e" // the record Owen played Moved Record as points at her now
	lateRecord = "e2000000-0000-4000-8000-000000000031"
	lenaClub   = "https://example.test/lena-club.png" // the picture the club set for the record
	lenaOwn    = "https://example.test/lena.png"      // the player's own

	lateNightPage     = "/api/matches/f3000000-0000-4000-8000-000000000072" // the second game: the first is an earlier game
	movedRecordPage   = "/api/matches/f3000000-0000-4000-8000-000000000082"
	deletedRecordPage = "/api/matches/f3000000-0000-4000-8000-000000000092"
	coraGames         = "/api/players/" + lateCora + "/games"
)

// subjectOf is the auth subject the seed gives a signed-in viewer.
func subjectOf(player string) string { return "d9" + player[2:] }

// signedInEnv is the public reads with the real sign-in in front of the viewer-aware ones, on the seed file.
func signedInEnv(t *testing.T, seedFile string, now time.Time) *writetest.Env {
	t.Helper()
	e := writetest.NewEnv(t, now, func(pool *pgxpool.Pool, auth *session.Authenticator, log *slog.Logger, now func() time.Time) func(*http.ServeMux) {
		v := publicreads.NewViewerReads(publicreads.Deps{
			Pool: pool, Logger: log, Now: now, Limiter: httpapi.NewRateLimiter(1_000_000, nil), ApprovedAlgorithms: []string{"rank-test-v1"},
		})
		player := auth.Optional(store.AudiencePlayer)
		return func(mux *http.ServeMux) {
			mux.Handle("GET /api/players/{playerId}/games", player(v.Games))
			mux.Handle("GET /api/matches/{matchId}", player(v.MatchPage))
		}
	})
	e.Exec(t, writetest.ReadSeed(t, "testdata", seedFile))
	e.RelinkPlayers(t)
	return e
}

// getAs reads a path as the Player behind an auth subject; "" is a visitor.
func getAs(t *testing.T, e *writetest.Env, path, subject string) *httptest.ResponseRecorder {
	t.Helper()
	r := writetest.Request{Method: http.MethodGet, Path: path, App: "player"}
	if subject != "" {
		if r.Bearer = e.PlayerPass(t, subject); r.Bearer == "" {
			t.Fatalf("no sign-in behind %s", subject)
		}
	}
	return e.Do(r)
}

func lateEnv(t *testing.T) *writetest.Env {
	t.Helper()
	e := signedInEnv(t, "playerpages.seed.sql", time.Date(2026, 11, 17, 12, 0, 0, 0, time.UTC))
	e.Exec(t, `UPDATE players SET profile_state = 'claimed'`)
	return e
}

type lateFace struct {
	Name         string           `json:"name"`
	Picture      *string          `json:"picture"`
	PlayerID     *string          `json:"playerId"`
	OpensProfile *bool            `json:"opensProfile"`
	SkillGroup   *string          `json:"skillGroup"`
	EarlierGames []map[string]any `json:"earlierGames"`
	BeforeGame   *struct {
		Played, Wins, Losses int
	} `json:"beforeGame"`
}

type lateChance struct {
	A, B int
}

type latePage struct {
	Match struct {
		TeamA, TeamB []lateFace
		WinChance    struct {
			Chance *lateChance
			Upset  *bool
			TeamA  struct {
				Players []struct{ Rows []any }
			}
		}
	}
}

type lateGames struct {
	Games []struct {
		Title string
		Games []struct {
			Partners, Opponents             []string
			PartnerPlayers, OpponentPlayers []lateFace
			WinChance                       *lateChance
			Upset                           *bool
		}
	}
}

func readAs[T any](t *testing.T, e *writetest.Env, path, player string) T {
	t.Helper()
	subject := ""
	if player != "" {
		subject = subjectOf(player)
	}
	rec := getAs(t, e, path, subject)
	if rec.Code != http.StatusOK {
		t.Fatalf("%s = %d: %s", path, rec.Code, rec.Body.String())
	}
	var body T
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	return body
}

// said is a face in words: the name, the player ID's last digits ("closed" for a player who opens nothing, "-" for a guest) and
// the picture.
func (f lateFace) said() string {
	id, picture := "-", "none"
	switch {
	case f.PlayerID != nil:
		id = (*f.PlayerID)[34:]
	case f.OpensProfile != nil && !*f.OpensProfile:
		id = "closed"
	}
	if f.Picture != nil {
		picture = *f.Picture
	}
	return fmt.Sprintf("%s %s %s", f.Name, id, picture)
}

// lateSeen is everything the game's page and Cora's list of games say about the first player of Late Night, in words.
type lateSeen struct {
	face, level, earlier, pageChance string
	listFaces, listChances           []string
}

func chanceSaid(c *lateChance, upset *bool) string {
	if c == nil && upset == nil {
		return "hidden"
	}
	if c == nil || upset == nil {
		return "half hidden"
	}
	return fmt.Sprintf("%d/%d upset %v", c.A, c.B, *upset)
}

func seenOf(t *testing.T, e *writetest.Env, page, title, viewer string) lateSeen {
	t.Helper()
	m := readAs[latePage](t, e, page, viewer).Match
	f := m.TeamA[0]
	out := lateSeen{face: f.said(), level: "hidden", earlier: "hidden", pageChance: chanceSaid(m.WinChance.Chance, m.WinChance.Upset)}
	if m.WinChance.TeamA.Players[0].Rows == nil {
		out.pageChance += ", no rows"
	}
	if f.SkillGroup != nil {
		out.level = *f.SkillGroup
	}
	if f.BeforeGame != nil {
		out.earlier = fmt.Sprintf("%d games, %d-%d", len(f.EarlierGames), f.BeforeGame.Wins, f.BeforeGame.Losses)
	} else if len(f.EarlierGames) != 0 {
		t.Errorf("%d earlier games with no record before the game", len(f.EarlierGames))
	}
	for _, s := range readAs[lateGames](t, e, coraGames, viewer).Games {
		if s.Title != title {
			continue
		}
		for _, g := range s.Games {
			// Newest first: they played against Cora, then with her. The names repeat the faces.
			faces, names := g.PartnerPlayers, g.Partners
			if len(out.listFaces) == 0 {
				faces, names = g.OpponentPlayers, g.Opponents
			}
			if names[0] != faces[0].Name {
				t.Errorf("the list names %q and shows %q", names[0], faces[0].Name)
			}
			out.listFaces = append(out.listFaces, faces[0].said())
			out.listChances = append(out.listChances, chanceSaid(g.WinChance, g.Upset))
		}
	}
	return out
}

func TestAPlayerWhoRegisteredAfterAGameIsAPlayerInIt(t *testing.T) {
	e := lateEnv(t)
	const (
		full, closed = "Lena Late 0b " + lenaOwn, "L*** L*** closed " + lenaOwn
		card         = "L*** L*** 0b " + lenaOwn
	)
	shown := []string{"9/91 upset false", "91/9 upset true"}
	open := lateSeen{face: full, level: "advanced", earlier: "1 games, 0-1", pageChance: "91/9 upset false",
		listFaces: []string{full, full}, listChances: shown}
	hidden := func(face string) lateSeen {
		return lateSeen{face: face, level: "hidden", earlier: "hidden", pageChance: "hidden, no rows",
			listFaces: []string{face, face}, listChances: []string{"hidden", "hidden"}}
	}
	for _, c := range []struct {
		visibility, who, viewer string
		want                    lateSeen
	}{
		{"always_private", "a visitor", "", hidden(closed)},
		{"always_private", "another Player", lateCora, hidden(card)},
		{"always_private", "the player", lateLena, open},
		{"private", "a visitor", "", lateSeen{face: closed, level: "advanced", earlier: "hidden", pageChance: "91/9 upset false",
			listFaces: []string{closed, closed}, listChances: shown}},
		{"private", "another Player", lateCora, open},
		{"private", "the player", lateLena, open},
		{"public", "a visitor", "", open},
		{"public", "another Player", lateCora, open},
		{"public", "the player", lateLena, open},
	} {
		t.Run(c.visibility+" seen by "+c.who, func(t *testing.T) {
			e.Exec(t, `UPDATE players SET profile_visibility = $1::text::profile_visibility WHERE id = $2`, c.visibility, lateLena)
			subject := ""
			if c.viewer != "" {
				subject = subjectOf(c.viewer)
			}
			bodies := func() []any {
				var out []any
				for _, path := range []string{lateNightPage, coraGames} {
					out = append(out, decode(t, getAs(t, e, path, subject).Body.Bytes()))
				}
				return out
			}
			if got := seenOf(t, e, lateNightPage, "Late Night", c.viewer); !reflect.DeepEqual(got, c.want) {
				t.Errorf("\n got %+v\nwant %+v", got, c.want)
			}
			// The whole answers are the ones of an entry made after they registered.
			after := bodies()
			const entry = `UPDATE session_players SET player_id_at_entry = $1 WHERE club_player_id = $2`
			e.Exec(t, entry, lateLena, lateRecord)
			registeredBefore := bodies()
			e.Exec(t, entry, nil, lateRecord)
			if !reflect.DeepEqual(after, registeredBefore) {
				t.Errorf("registered after the game\n%v\nregistered before it\n%v", after, registeredBefore)
			}
		})
	}
}

func TestARecordWithNoPlayerStaysAGuestInItsGames(t *testing.T) {
	e := lateEnv(t)
	e.Exec(t, `UPDATE club_players SET player_id = NULL WHERE id = $1`, lateRecord)
	for _, c := range []struct{ viewer, page string }{{"", "L*** L*** - none"}, {lateCora, "Lena Late - none"}} {
		list := "Lena Late - " + lenaClub
		want := lateSeen{face: c.page, level: "hidden", earlier: "1 games, 0-1", pageChance: "91/9 upset false",
			listFaces: []string{list, list}, listChances: []string{"9/91 upset false", "91/9 upset true"}}
		if got := seenOf(t, e, lateNightPage, "Late Night", c.viewer); !reflect.DeepEqual(got, want) {
			t.Errorf("viewer %q\n got %+v\nwant %+v", c.viewer, got, want)
		}
	}
}

// The entry's own player and the player of a deleted record, both Always private, stay hidden.
func TestAnEntryKeepsItsPlayerWhenItsRecordMovesOnOrIsDeleted(t *testing.T) {
	e := lateEnv(t)
	for _, c := range []struct{ name, page, title, viewer, face string }{
		{"moved, to a visitor", movedRecordPage, "Moved Record", "", "O*** O*** closed https://example.test/owen.png"},
		{"moved, to another Player", movedRecordPage, "Moved Record", lateCora, "O*** O*** 0d https://example.test/owen.png"},
		{"moved, to the record's player now", movedRecordPage, "Moved Record", lateRita, "O*** O*** 0d https://example.test/owen.png"},
		{"deleted, to a visitor", deletedRecordPage, "Deleted Record", "", "D*** D*** closed https://example.test/dina.png"},
		{"deleted, to another Player", deletedRecordPage, "Deleted Record", lateCora, "D*** D*** 0f https://example.test/dina.png"},
	} {
		want := lateSeen{face: c.face, level: "hidden", earlier: "hidden", pageChance: "hidden, no rows",
			listFaces: []string{c.face, c.face}, listChances: []string{"hidden", "hidden"}}
		if got := seenOf(t, e, c.page, c.title, c.viewer); !reflect.DeepEqual(got, want) {
			t.Errorf("%s\n got %+v\nwant %+v", c.name, got, want)
		}
	}
}
