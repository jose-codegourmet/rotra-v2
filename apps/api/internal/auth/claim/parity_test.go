package claim_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// socialEntry adds an open shared entry with this social link key and no email (#1019), its RTR ID on 2026-11-01 in PH/CEB.
func (e *env) socialEntry(t testing.TB, club uuid.UUID, key string) (uuid.UUID, string) {
	t.Helper()
	ceb := e.location(t, "PH", "CEB")
	e.exec(t, `INSERT INTO player_id_counters (location_code_id, sync_date, last_sequence) VALUES ($1, DATE '2026-11-01', 7) ON CONFLICT DO NOTHING`, ceb)
	entry, rtr := uuid.New(), "RTR-PH-CEB-110126-0007"
	e.exec(t, `INSERT INTO shared_player_entries (id, email, social_key, rtr_id, creating_club_id, location_code_id, country_code, city_code, sync_date, sequence, allocated_at, created_at, updated_at)
	  VALUES ($1, NULL, $2, $3, $4, $5, 'PH', 'CEB', DATE '2026-11-01', 7, now(), now(), now())`, entry, key, rtr, club, ceb)
	return entry, rtr
}

// D3: claiming from a club record's link whose shared entry was saved with a social link and no email (completeRecordClaim passes
// record.sharedEntry?.id to allocateRtrId and claimSharedEntry): the person keeps the entry's RTR ID, the entry is claimed with
// its key cleared, and another club's record under it joins the account.
func TestPostRecordClaimKeepsTheSocialLinkEntry(t *testing.T) {
	e := newEnv(t)
	clubA, clubB := e.club(t, "Lahug Smash Club"), e.club(t, "Other Club")
	entry, rtr := e.socialEntry(t, clubA, "facebook.com/ana")
	token, recA := e.recordLink(t, clubA, recordOpts{name: "Ana Reyes", phone: phoneA})
	e.exec(t, `UPDATE club_players SET shared_entry_id = $1 WHERE id = $2`, entry, recA)
	recB := uuid.New()
	e.exec(t, `INSERT INTO club_players (id, club_id, display_name, shared_entry_id, added_at, updated_at) VALUES ($1, $2, 'Ana from B', $3, now(), now())`, recB, clubB, entry)

	got := e.mustClaim(t, token, claimBody(obj{"email": "ana@example.com"}))
	if got.RTRID != rtr {
		t.Errorf("rtrId %q, want the entry's %q", got.RTRID, rtr)
	}
	var claimed *uuid.UUID
	var key *string
	if err := e.pool.QueryRow(e.ctx, `SELECT claimed_player_id, social_key FROM shared_player_entries WHERE id = $1`, entry).Scan(&claimed, &key); err != nil {
		t.Fatal(err)
	}
	if claimed == nil || *claimed != got.PlayerID || key != nil {
		t.Errorf("entry: claimed by %v, key %v", claimed, key)
	}
	if n := e.count(t, `SELECT count(*) FROM club_players WHERE id = $1 AND player_id = $2 AND nickname IS NULL`, recB, got.PlayerID); n != 1 {
		t.Errorf("the other club's record joined: %d", n)
	}
}

// D5: registering from a club record's link starts the player with the picture the club set (D-2026-11-09-12; avatarRef:
// record.avatarRef in completeRecordClaim).
func TestPostRecordClaimCopiesTheClubPicture(t *testing.T) {
	e := newEnv(t)
	club := e.club(t, "Lahug Smash Club")
	token, rec := e.recordLink(t, club, recordOpts{name: "Ana Reyes", phone: phoneA})
	e.exec(t, `UPDATE club_players SET avatar_ref = 'character:a' WHERE id = $1`, rec)
	got := e.mustClaim(t, token, claimBody(nil))
	var avatar *string
	if err := e.pool.QueryRow(e.ctx, `SELECT avatar_ref FROM players WHERE id = $1`, got.PlayerID).Scan(&avatar); err != nil {
		t.Fatal(err)
	}
	if avatar == nil || *avatar != "character:a" {
		t.Errorf("avatar_ref %v, want character:a", avatar)
	}
}

// D6: the claim read masks phones with maskPhone in packages/schema/src/phone.ts: a number of ten digits or fewer keeps two
// digits as the country code, so +123456789 reads as +12 345 ••• ••89.
func TestGetMasksPhonesWithTheSharedRule(t *testing.T) {
	e := newEnv(t)
	club := e.club(t, "Lahug Smash Club")
	recToken, _ := e.recordLink(t, club, recordOpts{name: "Ana Reyes", phone: "+123456789"})
	playerToken, _ := e.playerLink(t, club, playerOpts{name: "Ben Cruz", phone: "+123456789"})
	for name, token := range map[string]string{"record": recToken, "player": playerToken} {
		w := e.get(token)
		if w.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", name, w.Code, w.Body.String())
		}
		got := decode(t, w).(map[string]any)["link"].(map[string]any)["preview"].(map[string]any)["maskedPhone"]
		if got != "+12 345 "+dots+"89" {
			t.Errorf("%s: maskedPhone %v", name, got)
		}
	}
}

// D9 (owner's decision, deliberately unlike completeRecordClaim in claim.ts): the record's shared entry changed while the claim
// waited for the record's row (here the Queue Master removed a wrong link in Edit details) is refused like the other stale-record
// cases, and nothing attaches: no RTR ID from the old entry, no other club's record joined, the entry left open.
func TestRecordSharedEntryChangedWhileWaitingIsRefused(t *testing.T) {
	e := newEnv(t)
	clubA, clubB := e.club(t, "Lahug Smash Club"), e.club(t, "Other Club")
	entry, _ := e.socialEntry(t, clubB, "facebook.com/ana")
	token, recA := e.recordLink(t, clubA, recordOpts{name: "Ben Cruz", phone: phoneA})
	e.exec(t, `UPDATE club_players SET shared_entry_id = $1 WHERE id = $2`, entry, recA)
	recB := uuid.New()
	e.exec(t, `INSERT INTO club_players (id, club_id, display_name, shared_entry_id, added_at, updated_at) VALUES ($1, $2, 'Ana Reyes', $3, now(), now())`, recB, clubB, entry)
	players := e.count(t, `SELECT count(*) FROM players`)

	w := e.holdThen(t, `SELECT id FROM club_players WHERE id = '`+recA.String()+`' FOR UPDATE`,
		func(tx pgx.Tx) { exec(t, tx, `UPDATE club_players SET shared_entry_id = NULL WHERE id = $1`, recA) },
		func() *httptest.ResponseRecorder { return e.post(token, claimBody(nil)) })
	wantErr(t, w, http.StatusForbidden, "forbidden", fields1("link", msgExpired))
	if len(w.Result().Cookies()) != 0 {
		t.Error("no cookies")
	}
	if got := e.count(t, `SELECT count(*) FROM players`); got != players {
		t.Errorf("players %d, want %d", got, players)
	}
	if e.count(t, `SELECT count(*) FROM player_id_allocations`) != 0 || e.count(t, `SELECT count(*) FROM auth_identities`) != 0 || e.count(t, `SELECT count(*) FROM player_accounts`) != 0 {
		t.Error("the refused claim left an allocation, identity or account behind")
	}
	if e.count(t, `SELECT count(*) FROM club_players WHERE id = $1 AND player_id IS NULL`, recB) != 1 {
		t.Error("the other club's record joined")
	}
	if e.count(t, `SELECT count(*) FROM shared_player_entries WHERE id = $1 AND claimed_player_id IS NULL AND social_key = 'facebook.com/ana'`, entry) != 1 {
		t.Error("the entry was claimed")
	}
}

// D9: a record with no shared entry that the Queue Master links to one (here another club's entry) while the claim waited for
// the record's row is refused the same way, and nothing attaches: no RTR ID from the new entry, no other club's record joined,
// the entry left open.
func TestRecordSharedEntryLinkedWhileWaitingIsRefused(t *testing.T) {
	e := newEnv(t)
	clubA, clubB := e.club(t, "Lahug Smash Club"), e.club(t, "Other Club")
	entry, _ := e.socialEntry(t, clubB, "facebook.com/ana")
	token, recA := e.recordLink(t, clubA, recordOpts{name: "Ben Cruz", phone: phoneA})
	recB := uuid.New()
	e.exec(t, `INSERT INTO club_players (id, club_id, display_name, shared_entry_id, added_at, updated_at) VALUES ($1, $2, 'Ana Reyes', $3, now(), now())`, recB, clubB, entry)
	players := e.count(t, `SELECT count(*) FROM players`)

	w := e.holdThen(t, `SELECT id FROM club_players WHERE id = '`+recA.String()+`' FOR UPDATE`,
		func(tx pgx.Tx) {
			exec(t, tx, `UPDATE club_players SET shared_entry_id = $1 WHERE id = $2`, entry, recA)
		},
		func() *httptest.ResponseRecorder { return e.post(token, claimBody(nil)) })
	wantErr(t, w, http.StatusForbidden, "forbidden", fields1("link", msgExpired))
	if len(w.Result().Cookies()) != 0 {
		t.Error("no cookies")
	}
	if got := e.count(t, `SELECT count(*) FROM players`); got != players {
		t.Errorf("players %d, want %d", got, players)
	}
	if e.count(t, `SELECT count(*) FROM player_id_allocations`) != 0 || e.count(t, `SELECT count(*) FROM auth_identities`) != 0 || e.count(t, `SELECT count(*) FROM player_accounts`) != 0 {
		t.Error("the refused claim left an allocation, identity or account behind")
	}
	if e.count(t, `SELECT count(*) FROM club_players WHERE id = $1 AND player_id IS NULL`, recB) != 1 {
		t.Error("the other club's record joined")
	}
	if e.count(t, `SELECT count(*) FROM shared_player_entries WHERE id = $1 AND claimed_player_id IS NULL AND social_key = 'facebook.com/ana'`, entry) != 1 {
		t.Error("the entry was claimed")
	}
}

// D9: a record whose shared entry the Queue Master replaces with another (a wrong link fixed in Edit details) while the claim
// waited for the record's row is refused the same way, and nothing attaches: neither entry is claimed and no other club's record
// under either joins.
func TestRecordSharedEntryReplacedWhileWaitingIsRefused(t *testing.T) {
	e := newEnv(t)
	clubA, clubB, clubC := e.club(t, "Lahug Smash Club"), e.club(t, "Other Club"), e.club(t, "Third Club")
	oldEntry, _ := e.socialEntry(t, clubB, "facebook.com/ana")
	newEntry := uuid.New()
	e.exec(t, `INSERT INTO shared_player_entries (id, email, social_key, rtr_id, creating_club_id, location_code_id, country_code, city_code, sync_date, sequence, allocated_at, created_at, updated_at)
	  VALUES ($1, NULL, 'facebook.com/ben', 'RTR-PH-CEB-110126-0008', $2, $3, 'PH', 'CEB', DATE '2026-11-01', 8, now(), now(), now())`, newEntry, clubC, e.location(t, "PH", "CEB"))
	token, recA := e.recordLink(t, clubA, recordOpts{name: "Ben Cruz", phone: phoneA})
	e.exec(t, `UPDATE club_players SET shared_entry_id = $1 WHERE id = $2`, oldEntry, recA)
	recB, recC := uuid.New(), uuid.New()
	e.exec(t, `INSERT INTO club_players (id, club_id, display_name, shared_entry_id, added_at, updated_at) VALUES ($1, $2, 'Ana Reyes', $3, now(), now())`, recB, clubB, oldEntry)
	e.exec(t, `INSERT INTO club_players (id, club_id, display_name, shared_entry_id, added_at, updated_at) VALUES ($1, $2, 'Ben Cruz', $3, now(), now())`, recC, clubC, newEntry)
	players := e.count(t, `SELECT count(*) FROM players`)

	w := e.holdThen(t, `SELECT id FROM club_players WHERE id = '`+recA.String()+`' FOR UPDATE`,
		func(tx pgx.Tx) {
			exec(t, tx, `UPDATE club_players SET shared_entry_id = $1 WHERE id = $2`, newEntry, recA)
		},
		func() *httptest.ResponseRecorder { return e.post(token, claimBody(nil)) })
	wantErr(t, w, http.StatusForbidden, "forbidden", fields1("link", msgExpired))
	if len(w.Result().Cookies()) != 0 {
		t.Error("no cookies")
	}
	if got := e.count(t, `SELECT count(*) FROM players`); got != players {
		t.Errorf("players %d, want %d", got, players)
	}
	if e.count(t, `SELECT count(*) FROM player_id_allocations`) != 0 || e.count(t, `SELECT count(*) FROM auth_identities`) != 0 || e.count(t, `SELECT count(*) FROM player_accounts`) != 0 {
		t.Error("the refused claim left an allocation, identity or account behind")
	}
	if e.count(t, `SELECT count(*) FROM club_players WHERE id IN ($1, $2) AND player_id IS NULL`, recB, recC) != 2 {
		t.Error("another club's record joined")
	}
	if e.count(t, `SELECT count(*) FROM shared_player_entries WHERE id = $1 AND claimed_player_id IS NULL AND social_key = 'facebook.com/ana'`, oldEntry) != 1 {
		t.Error("the old entry was claimed")
	}
	if e.count(t, `SELECT count(*) FROM shared_player_entries WHERE id = $1 AND claimed_player_id IS NULL AND social_key = 'facebook.com/ben'`, newEntry) != 1 {
		t.Error("the new entry was claimed")
	}
}
