package publicreads

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/winchance"
)

// What the game page's Win chance gives a viewer of a game with an Always private player (D-2026-12-26-01).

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

func TestHideWinChanceFacesLeavesOnlyThePercentageWithAnyHiddenFace(t *testing.T) {
	b := testBreakdown()
	if !b.Upset {
		t.Fatal("the test game is not an Upset")
	}
	want := `{"chance":` + jsonOf(t, b.Chance) +
		`,"teamA":{"players":[{"id":"a0","rows":null,"rating":null},{"id":"a1","rows":null,"rating":null}],"average":null}` +
		`,"teamB":{"players":[{"id":"b0","rows":null,"rating":null},{"id":"b1","rows":null,"rating":null}],"average":null}` +
		`,"lasting":true,"upset":true}`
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
