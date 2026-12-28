package queuewrites

import (
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/store"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/player/fields"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/player/identity"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/phone"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/signedin"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// Edit details of a saved player (packages/db/src/queue/club-player-details.ts, owner decision 2026-11-08, D-2026-11-16-04): the club
// fills in what it knows about its own guest or unclaimed player. A registered player owns their details. The email is the club's
// once and never changed here; a phone already on file is never replaced. The GET of the same path is a read (signedin).

const (
	detailsNotEditable = "This player registered, so they keep their own details."
	detailsEmailError  = "Enter an email address, like name@example.com."
	detailsPhoneError  = "Enter a Philippine mobile number, like 0917 555 0142."
	ownDetailsVersion  = 1
)

var socialProviders = []string{"facebook", "instagram", "youtube", "linkedin"}

func (s *server) registerClubPlayerDetails(rt *signedin.Router) {
	rt.Handle("PATCH /api/club/players/{clubPlayerId}", store.AudienceClub, s.club(s.editClubPlayerDetails))
	rt.Handle("PATCH /api/club/players/{clubPlayerId}/name", store.AudienceClub, s.club(s.renameClubPlayer))
}

// detailsAnswer is what Edit details answers: the message for the toast, and who the typed email turned out to be already.
type detailsAnswer struct {
	ClubPlayerID string      `json:"clubPlayerId"`
	Message      string      `json:"message"`
	SamePerson   *samePerson `json:"samePerson"`
}

type samePerson struct {
	ClubPlayerID string `json:"clubPlayerId"`
	Name         string `json:"name"`
}

// editClubPlayerDetails is PATCH /api/club/players/{id}. The route parses the phone before the service runs (so before the
// entitlement check); the service then checks the name, the phone again, and the experience before it reads the saved player.
func (s *server) editClubPlayerDetails(r *http.Request, club pgtype.UUID) (writes.Result, error) {
	body, err := writes.ReadBody(r)
	if err != nil {
		return writes.Result{}, err
	}
	typedPhone := fields.JSTrim(body.Text("phone"))
	e164 := ""
	if typedPhone != "" {
		var ok bool
		if e164, ok = phone.Parse(typedPhone); !ok {
			return writes.Result{}, writes.Fail(httpapi.ErrInvalid, map[string]string{"phone": detailsPhoneError})
		}
	}
	links := map[string]string{}
	given := body.Object("socialLinks")
	for _, p := range socialProviders {
		links[p], _ = given[p].(string)
	}
	in := detailsInput{
		fullName: body.Text("fullName"), nickname: body.Text("nickname"), phone: e164, email: body.Text("email"),
		playingStyle: body.Text("playingStyle"), links: links, level: body.Text("level"),
	}
	in.years, in.hasYears = body.NumberOrNull("experienceYears")
	in.months, in.hasMonths = body.NumberOrNull("experienceMonths")
	if err := s.entitled(r.Context(), club); err != nil {
		return writes.Result{}, err
	}
	in.name = fields.JSTrim(in.fullName)
	if in.name == "" {
		return writes.Result{}, writes.Fail(httpapi.ErrInvalid, map[string]string{"fullName": "Enter a name."})
	}
	experience, err := in.experience()
	if err != nil {
		return writes.Result{}, err
	}
	id, err := parseRowID(r.PathValue("clubPlayerId"))
	if err != nil {
		return writes.Result{}, err
	}
	out, err := s.inClub(r.Context(), club, func(t *txn) (any, error) {
		return t.updateDetails(id, in, experience)
	})
	return writes.Result{Body: out}, err
}

type detailsInput struct {
	fullName, nickname, phone, email, playingStyle, level string
	links                                                 map[string]string
	years, months                                         float64
	hasYears, hasMonths                                   bool
	name                                                  string
}

// experience is the months of experience typed, nil when both are empty. Whole years from 0 to 80 and months from 0 to 11.
func (in detailsInput) experience() (*int64, error) {
	years, months := in.years, in.months
	if !in.hasYears {
		years = 0
	}
	if !in.hasMonths {
		months = 0
	}
	whole := func(f float64) bool { return !math.IsNaN(f) && !math.IsInf(f, 0) && f == math.Trunc(f) }
	if !whole(years) || !whole(months) || years < 0 || years > 80 || months < 0 || months > 11 {
		return nil, writes.Fail(httpapi.ErrInvalid, map[string]string{"experience": "Enter whole years from 0 to 80 and months from 0 to 11."})
	}
	if !in.hasYears && !in.hasMonths {
		return nil, nil
	}
	total := int64(years)*12 + int64(months)
	return &total, nil
}

// updateDetails is the transaction of updateClubPlayerDetails.
//
// Its writes are the TypeScript's, its first lock is not (BL-75): the record's own lock (lockSavedPlayers), before it reads. It writes the record and
// then takes the email's lock, as a claim does, and the Same person move takes the two the other way round; so the two run one after the other.
func (t *txn) updateDetails(id pgtype.UUID, in detailsInput, experience *int64) (any, error) {
	if err := t.lockSavedPlayers(id); err != nil {
		return nil, err
	}
	row, err := t.q.GetQueueClubPlayerEditable(t.ctx, sqlcgen.GetQueueClubPlayerEditableParams{ClubID: t.club, ClubPlayerID: id})
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && row.RemovedAt.Valid) {
		return nil, writes.Fail(httpapi.ErrNotFound, nil)
	}
	if err != nil {
		return nil, err
	}
	if row.ProfileState.Valid && row.ProfileState.PlayerProfileState == sqlcgen.PlayerProfileStateClaimed {
		return nil, writes.Fail(httpapi.ErrForbidden, map[string]string{"player": detailsNotEditable})
	}
	onFile := row.InputPhone.Valid && row.InputPhone.String != ""
	unclaimed := row.SharedEntryID.Valid || row.PlayerID.Valid || onFile
	// #1019: a record saved with a social link only has an entry and no email yet: one can be added.
	linkOnly := row.SharedEntryID.Valid && !row.PlayerID.Valid && row.EntryEmail.String == ""
	emailOnFile := (row.SharedEntryID.Valid || row.PlayerID.Valid) && !linkOnly
	typedEmail, email := "", ""
	if !emailOnFile {
		typedEmail = fields.JSTrim(in.email)
		if typedEmail != "" {
			email, _ = identity.NormalizeEmail(typedEmail)
		}
	}
	if typedEmail != "" && email == "" {
		return nil, writes.Fail(httpapi.ErrInvalid, map[string]string{"email": detailsEmailError})
	}
	now := t.stamp()
	nick := pgtype.Text{}
	if n := fields.JSTrim(in.nickname); n != "" {
		nick = pgtype.Text{String: n, Valid: true}
	}
	if err := t.q.UpdateClubPlayerDetails(t.ctx, sqlcgen.UpdateClubPlayerDetailsParams{DisplayName: in.name, Nickname: nick, Now: now, ClubID: t.club, ID: row.ID}); err != nil {
		return nil, err
	}
	if in.level != shownLevel(row) {
		if err := t.setSavedLevel(row.ID, in.level, now); err != nil {
			return nil, err
		}
	}
	// A phone is taken only for an unclaimed player with none on file; a guest has none.
	newPhone := pgtype.Text{}
	if unclaimed && in.phone != "" && !onFile {
		newPhone = pgtype.Text{String: in.phone, Valid: true}
		taken, err := t.q.FindSavedPlayerWithPhone(t.ctx, sqlcgen.FindSavedPlayerWithPhoneParams{ClubID: t.club, ID: row.ID, Phone: newPhone})
		if err == nil {
			return nil, writes.Fail(httpapi.ErrConflict, map[string]string{"phone": taken + " already has this number."})
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
	}
	if unclaimed {
		raw, err := ownDetailsJSON(row.PresetFields, in, experience, t.at())
		if err != nil {
			return nil, err
		}
		if err := t.q.UpsertClubPlayerOwnDetails(t.ctx, sqlcgen.UpsertClubPlayerOwnDetailsParams{
			ClubPlayerID: row.ID, ClubID: t.club, Phone: newPhone, PresetFields: raw, Now: now,
		}); err != nil {
			return nil, err
		}
	}
	message := "Details saved · " + in.name
	if linkOnly && row.SharedEntryID.Valid && email != "" {
		// The email joins the person when nobody on ROTRA has it; the link wins otherwise.
		if err := t.q.LockEmailAddress(t.ctx, email); err != nil {
			return nil, err
		}
		registered, err := t.registeredPlayerByEmail(email)
		if err != nil {
			return nil, err
		}
		taken := registered.Valid
		if !taken {
			if _, err := t.q.GetOpenSharedEntryByEmail(t.ctx, pgtype.Text{String: email, Valid: true}); err == nil {
				taken = true
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return nil, err
			}
		}
		if !taken {
			if err := t.q.SetSharedEntryEmail(t.ctx, sqlcgen.SetSharedEntryEmailParams{Email: pgtype.Text{String: email, Valid: true}, Now: now, ID: row.SharedEntryID}); err != nil {
				return nil, err
			}
		}
	}
	// #1019: the entry's link key follows this club's links; no email and no link left is a guest.
	if row.SharedEntryID.Valid && !row.PlayerID.Valid {
		stored, err := t.q.GetClubPlayerPresetFields(t.ctx, row.ID)
		if err != nil {
			return nil, err
		}
		guest, err := t.followClubLinks(row.ID, row.SharedEntryID, signedin.OwnDetailsOf(stored).Links)
		if err != nil {
			return nil, err
		}
		if guest {
			return detailsAnswer{ClubPlayerID: row.ID.String(), Message: message + " · now a guest"}, nil
		}
	}
	if email == "" || linkOnly {
		return detailsAnswer{ClubPlayerID: row.ID.String(), Message: message}, nil
	}
	known, err := t.resolveEmail(email, now, false)
	if err != nil {
		return nil, err
	}
	if known != nil {
		same, err := t.savedRecordExcept(known, row.ID)
		if err != nil {
			return nil, err
		}
		if same != nil {
			who := same.DisplayName
			if same.PlayerFullName.Valid && same.PlayerFullName.String != "" {
				who = same.PlayerFullName.String
			}
			return detailsAnswer{ClubPlayerID: row.ID.String(), Message: message, SamePerson: &samePerson{ClubPlayerID: same.ID.String(), Name: who}}, nil
		}
	}
	resolution := known
	if resolution == nil {
		if resolution, err = t.resolveEmail(email, now, true); err != nil {
			return nil, err
		}
	}
	if err := t.pointRecordAt(row.ID, resolution); err != nil {
		return nil, err
	}
	if resolution.registered {
		// This route has no operation id: the record is the notice's source, so one record tells the player once.
		if err := t.notifySavedPlayer(resolution.playerID, row.ID); err != nil {
			return nil, err
		}
	}
	return detailsAnswer{ClubPlayerID: row.ID.String(), Message: message + " · " + emailWords(resolution)}, nil
}

// ownDetailsJSON is ownDetailsJson of the details after this save: the playing style and links as typed (an empty text replaces what
// was there), and the experience months and the date they were recorded, which move together. An unchanged count keeps its date.
func ownDetailsJSON(stored []byte, in detailsInput, experience *int64, now time.Time) ([]byte, error) {
	own := signedin.OwnDetailsOf(stored)
	var shown *int64
	if own.Months != nil {
		m := signedin.CurrentExperienceMonths(*own.Months, own.RecordedAt, now)
		shown = &m
	}
	months, recorded := own.Months, any(nil)
	if own.RecordedAt != "" {
		recorded = own.RecordedAt
	}
	same := (experience == nil && shown == nil) || (experience != nil && shown != nil && *experience == *shown)
	if !same {
		months, recorded = experience, nil
		if experience != nil {
			recorded = now.UTC().Format("2006-01-02T15:04:05.000Z")
		}
	}
	links := map[string]string{}
	for _, p := range socialProviders {
		links[p] = fields.JSTrim(in.links[p])
	}
	return json.Marshal(map[string]any{
		"version": ownDetailsVersion, "playingStyle": fields.JSTrim(in.playingStyle), "experienceMonths": months,
		"experienceRecordedAt": recorded, "socialLinks": links,
	})
}

// shownLevel is levelCodeFor(savedLevelOf(row)): the level Saved players show, the one the club gave outside a session or the latest
// session assessment, whichever is newer; "" for none.
func shownLevel(row sqlcgen.GetQueueClubPlayerEditableRow) string {
	id := row.AssessedLevelID // -1 for never assessed
	if row.SavedSkillLevelID.Valid && row.SavedLevelAt.Valid {
		if !row.AssessedAt.Valid || row.AssessedAt.Time.UnixMilli() <= row.SavedLevelAt.Time.UnixMilli() {
			id = row.SavedSkillLevelID.Int16
		}
	}
	if id < 0 || int(id) >= len(levels) {
		return ""
	}
	return levels[id]
}

// setSavedLevel is setSavedLevel: a level code saves it with the time, an empty one clears it. A code that is no level is refused.
func (t *txn) setSavedLevel(id pgtype.UUID, level string, now pgtype.Timestamptz) error {
	params := sqlcgen.SetClubPlayerSavedLevelParams{Now: now, ClubID: t.club, ID: id}
	if level != "" {
		lvl, err := levelID(level)
		if err != nil {
			return err
		}
		params.Level, params.LevelAt = lvl, now
	}
	return t.q.SetClubPlayerSavedLevel(t.ctx, params)
}

// saveLevel is the saved level Add player gives a new saved player: a level chosen is saved, none leaves it alone.
func (t *txn) saveLevel(id pgtype.UUID, level string) error {
	if level == "" {
		return nil
	}
	return t.setSavedLevel(id, level, t.stamp())
}

const (
	fullNameTooShort = "Enter the full name, at least 2 characters."
	fullNameTooLong  = "Keep the full name to 60 characters or fewer."
	nicknameMax      = 24
)

// collapseSpaces is normalizeFullName: runs of whitespace become one space and the ends are trimmed (JavaScript's whitespace).
func collapseSpaces(value string) string {
	var b strings.Builder
	space := false
	for _, r := range value {
		if fields.IsJSSpace(r) {
			space = true
			continue
		}
		if space && b.Len() > 0 {
			b.WriteByte(' ')
		}
		space = false
		b.WriteRune(r)
	}
	return b.String()
}

// renameClubPlayer is PATCH /api/club/players/{id}/name, Edit player Save changes (D-2026-11-26-07): the club renames a guest or
// unclaimed player it made and sets its one nickname (empty removes it). A registered player's name is their own. The saved player and
// the name on their live roster entries change together.
//
// Its writes are the TypeScript's, its locks are not (BL-75): like Delete saved player and the Same person move it locks the record's open
// sessions and then the record's own lock before it reads, and runs again when it finds a roster entry in a session it did not lock
// (withSessionLocks). So it never meets one of them half way, and a session that is ending keeps the names it ends with.
func (s *server) renameClubPlayer(r *http.Request, club pgtype.UUID) (writes.Result, error) {
	body, err := writes.ReadBody(r)
	if err != nil {
		return writes.Result{}, err
	}
	if err := s.entitled(r.Context(), club); err != nil {
		return writes.Result{}, err
	}
	id, err := parseRowID(r.PathValue("clubPlayerId"))
	if err != nil {
		return writes.Result{}, err
	}
	fullName := collapseSpaces(body.Text("fullName"))
	if n := utf16Len(fullName); n < 2 {
		return writes.Result{}, writes.Fail(httpapi.ErrInvalid, map[string]string{"fullName": fullNameTooShort})
	} else if n > 60 {
		return writes.Result{}, writes.Fail(httpapi.ErrInvalid, map[string]string{"fullName": fullNameTooLong})
	}
	nickname := collapseSpaces(body.Text("nickname"))
	if utf16Len(nickname) > nicknameMax {
		return writes.Result{}, writes.Fail(httpapi.ErrInvalid, map[string]string{"nickname": "Use 24 characters or fewer."})
	}
	out, err := s.withSessionLocks(r.Context(), club, func(t *txn) (any, error) {
		locked, err := t.q.LockSessionsOfClubPlayer(t.ctx, sqlcgen.LockSessionsOfClubPlayerParams{ClubID: t.club, ClubPlayerID: id})
		if err != nil {
			return nil, err
		}
		if err := t.lockSavedPlayers(id); err != nil {
			return nil, err
		}
		row, err := t.q.GetQueueClubPlayerEditable(t.ctx, sqlcgen.GetQueueClubPlayerEditableParams{ClubID: t.club, ClubPlayerID: id})
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && row.RemovedAt.Valid) {
			return nil, writes.Fail(httpapi.ErrNotFound, nil)
		}
		if err != nil {
			return nil, err
		}
		if row.ProfileState.Valid && row.ProfileState.PlayerProfileState == sqlcgen.PlayerProfileStateClaimed {
			return nil, writes.Fail(httpapi.ErrForbidden, map[string]string{"player": detailsNotEditable})
		}
		now := t.stamp()
		nick := pgtype.Text{String: nickname, Valid: nickname != ""}
		if err := t.q.UpdateClubPlayerDetails(t.ctx, sqlcgen.UpdateClubPlayerDetailsParams{DisplayName: fullName, Nickname: nick, Now: now, ClubID: t.club, ID: row.ID}); err != nil {
			return nil, err
		}
		entries, err := t.q.ListLiveEntriesOfClubPlayer(t.ctx, sqlcgen.ListLiveEntriesOfClubPlayerParams{ClubID: t.club, ClubPlayerID: row.ID})
		if err != nil {
			return nil, err
		}
		for _, entry := range entries {
			if err := requireLockedSession(locked, entry.SessionID); err != nil {
				return nil, err
			}
			if err := t.q.RenameSessionPlayer(t.ctx, sqlcgen.RenameSessionPlayerParams{Name: fullName, Now: now, ID: entry.ID}); err != nil {
				return nil, err
			}
		}
		var nickOut *string
		if nickname != "" {
			nickOut = &nickname
		}
		return map[string]any{"clubPlayerId": row.ID.String(), "fullName": fullName, "nickname": nickOut, "message": "Details saved · " + fullName}, nil
	})
	return writes.Result{Body: out}, err
}
