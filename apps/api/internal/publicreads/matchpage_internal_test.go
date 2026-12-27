package publicreads

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/winchance"
)

// What the Win chance of the game page and the games list gives a viewer of a game with an Always private player (D-2026-12-26-01).

// testBreakdown is a doubles game the Favored pair (Team A) lost, so chance and upset both say something.
func testBreakdown() *winchance.Breakdown {
	rate := 0.7
	return winchance.GameBreakdown(
		[]winchance.Face{{Level: 8, Form: &winchance.Form{ClubWinRate: &rate, BestDay: true}}, {Level: 5}},
		[]winchance.Face{{Level: -1}, {Level: 3}}, false)
}

func jsonOf(t *testing.T, v any) string {
	t.Helper()
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestHideWinChanceFacesChangesNothingWithNoHiddenFace(t *testing.T) {
	b := testBreakdown()
	want := jsonOf(t, b)
	if got := jsonOf(t, hideWinChanceFaces(b, []bool{false, false}, []bool{false, false})); got != want {
		t.Errorf("\n got %s\nwant %s", got, want)
	}
	if got := hideWinChanceFaces(nil, nil, nil); got != nil {
		t.Errorf("no breakdown = %+v, want nil", got)
	}
}

func TestHideWinChanceFacesLeavesOnlyTheFaceIdsWithAnyHiddenFace(t *testing.T) {
	b := testBreakdown()
	if !b.Upset {
		t.Fatal("the test game is not an Upset")
	}
	want := `{"chance":null` +
		`,"teamA":{"players":[{"id":"a0","rows":null,"rating":null},{"id":"a1","rows":null,"rating":null}],"average":null}` +
		`,"teamB":{"players":[{"id":"b0","rows":null,"rating":null},{"id":"b1","rows":null,"rating":null}],"average":null}` +
		`,"lasting":true,"upset":null}`
	for _, c := range []struct {
		name             string
		hiddenA, hiddenB []bool
	}{
		{"one on side A", []bool{false, true}, []bool{false, false}},
		{"one on side B", []bool{false, false}, []bool{true, false}},
		{"both partners", []bool{true, true}, []bool{false, false}},
		{"one on each side", []bool{true, false}, []bool{false, true}},
	} {
		if got := jsonOf(t, hideWinChanceFaces(b, c.hiddenA, c.hiddenB)); got != want {
			t.Errorf("%s:\n got %s\nwant %s", c.name, got, want)
		}
	}
	if !reflect.DeepEqual(b, testBreakdown()) {
		t.Error("the full breakdown was changed")
	}
}

func TestWinChanceHiddenOnlyForAnAlwaysPrivatePlayerSeenByOthers(t *testing.T) {
	me, partner := pgtype.UUID{Bytes: [16]byte{1}, Valid: true}, pgtype.UUID{Bytes: [16]byte{2}, Valid: true}
	visitor, viewer := viewerRef{}, viewerRef{id: me, ok: true}
	const public, private, always = sqlcgen.ProfileVisibilityPublic, sqlcgen.ProfileVisibilityPrivate, sqlcgen.ProfileVisibilityAlwaysPrivate
	for _, c := range []struct {
		name       string
		guest      bool
		visibility sqlcgen.ProfileVisibility
		player     pgtype.UUID
		v          viewerRef
		want       bool
	}{
		{"a guest, to a visitor", true, "", pgtype.UUID{}, visitor, false},
		{"a guest, to a Player", true, "", pgtype.UUID{}, viewer, false},
		{"a Public player, to a visitor", false, public, partner, visitor, false},
		{"a Private player, to a visitor", false, private, partner, visitor, false},
		{"a Private player, to another Player", false, private, partner, viewer, false},
		{"an Always private player, to a visitor", false, always, me, visitor, true},
		{"an Always private player, to themself", false, always, me, viewer, false},
		{"an Always private player, to their Always private partner", false, always, partner, viewer, true},
	} {
		if got := winChanceHidden(c.guest, c.visibility, c.player, c.v); got != c.want {
			t.Errorf("%s: hidden = %v, want %v", c.name, got, c.want)
		}
	}
}

func TestEntryWinChanceHiddenReadsTheEffectiveVisibility(t *testing.T) {
	id := pgtype.UUID{Bytes: [16]byte{1}, Valid: true}
	vis := func(v sqlcgen.ProfileVisibility) sqlcgen.NullProfileVisibility {
		return sqlcgen.NullProfileVisibility{ProfileVisibility: v, Valid: true}
	}
	always, private := vis(sqlcgen.ProfileVisibilityAlwaysPrivate), vis(sqlcgen.ProfileVisibilityPrivate)
	claimed := sqlcgen.NullPlayerProfileState{PlayerProfileState: sqlcgen.PlayerProfileStateClaimed, Valid: true}
	unclaimed := sqlcgen.NullPlayerProfileState{}
	for _, c := range []struct {
		name       string
		playerID   pgtype.UUID
		hasRtrID   bool
		visibility sqlcgen.NullProfileVisibility
		state      sqlcgen.NullPlayerProfileState
		v          viewerRef
		want       bool
	}{
		{"no entry or no player", pgtype.UUID{}, false, sqlcgen.NullProfileVisibility{}, unclaimed, viewerRef{}, false},
		{"Always private with no RTR ID is a guest", id, false, always, claimed, viewerRef{}, false},
		{"Always private", id, true, always, claimed, viewerRef{}, true},
		{"Always private, not registered", id, true, always, unclaimed, viewerRef{}, true},
		{"Always private, to themself", id, true, always, claimed, viewerRef{id: id, ok: true}, false},
		{"Private", id, true, private, claimed, viewerRef{}, false},
	} {
		if got := entryWinChanceHidden(c.playerID, c.hasRtrID, c.visibility, c.state, c.v); got != c.want {
			t.Errorf("%s: hidden = %v, want %v", c.name, got, c.want)
		}
	}
}

func TestGameWinChanceIsAbsentNullOrAValue(t *testing.T) {
	const start = `{"id":"m","format":"doubles","partners":null,"opponents":null,"partnerPlayers":null,"opponentPlayers":null,` +
		`"counting":"counted","result":"lost","score":null`
	played := winchance.OfGame([]winchance.Face{{Level: 8}}, []winchance.Face{{Level: -1}}, false)
	even := winchance.OfGame([]winchance.Face{{Level: 3}}, []winchance.Face{{Level: 3}}, true)
	for _, c := range []struct {
		name   string
		chance *gameChanceDTO
		want   string
	}{
		{"a read without win chance, or a partial game", nil, ""},
		{"no two sides", gameChance(nil, false), ""},
		{"no two sides, hidden", gameChance(nil, true), ""},
		{"hidden", gameChance(played, true), `,"winChance":null,"upset":null`},
		{"an Upset", gameChance(played, false), `,"winChance":` + jsonOf(t, played.Chance) + `,"upset":true`},
		{"even", gameChance(even, false), `,"winChance":{"a":50,"b":50,"favored":null,"strong":false},"upset":false`},
	} {
		g := gameDTO{ID: "m", Format: "doubles", Counting: "counted", Result: "lost", gameChanceDTO: c.chance}
		if got, want := jsonOf(t, g), start+c.want+"}"; got != want {
			t.Errorf("%s:\n got %s\nwant %s", c.name, got, want)
		}
	}
}
