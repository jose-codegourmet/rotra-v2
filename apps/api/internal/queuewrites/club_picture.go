package queuewrites

import (
	"bufio"
	"context"
	"errors"
	"io"
	"log/slog"
	"math"
	"mime"
	"mime/multipart"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/publicreads"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/profilecharacter"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// Saved players › Edit details › Profile picture (packages/db/src/queue/club-player-picture.ts, D-2026-11-09-12): the club sets the
// picture of its own guest or unclaimed player. A registered player owns theirs. The saved player keeps the current and the previous
// photo (D-2026-11-09-10); a photo that falls out of both is deleted from the store. Upload photo is not served yet (503).

const (
	pictureUnreadable = "That image could not be read."
	pictureReload     = "Reload and try again."

	// maxPictureRequest is MAX_REQUEST_BYTES: a photo of 4 MiB and the form around it.
	maxPictureRequest = 4<<20 + 16<<10
	// maxPictureField is how much of a field is kept. The longest value that means anything is a character's id, 36 characters.
	maxPictureField = 64
	// maxPicturePair is the same for a name=value pair of a URL-encoded form, where one character may take three.
	maxPicturePair = 512
	// maxPartHeaders is how much may be read before a part's content starts, so that a body of headers alone is not held in memory.
	maxPartHeaders = 64 << 10

	// pictureCleanupTimeout bounds the deletes after a saved change: the answer waits for them.
	pictureCleanupTimeout = 5 * time.Second
)

// setClubPlayerPicture is PATCH: Choose a character (kind=character, id). The form is read before anything about the club or the
// saved player is checked, as the Route Handler does. Upload photo (kind=photo) answers 503 once its form is read.
func (s *server) setClubPlayerPicture(r *http.Request, club pgtype.UUID) (writes.Result, error) {
	form, err := readPictureForm(r)
	if err != nil {
		return writes.Result{}, unreadablePicture()
	}
	switch {
	case form.kind.is("photo"):
		return writes.Result{}, writes.Fail(httpapi.ErrUnavailable, nil)
	case !form.kind.is("character") || !form.id.text:
		return writes.Result{}, unreadablePicture()
	}
	row, err := s.loadPictureRow(r, club)
	if err != nil {
		return writes.Result{}, err
	}
	if err := s.requirePickable(r.Context(), form.id.value); err != nil {
		return writes.Result{}, err
	}
	next := picturePair{current: pgtype.Text{String: "character:" + form.id.value, Valid: true}, previous: previousAfter(row)}
	return s.savePicture(r.Context(), club, row, next, "Picture updated")
}

// removeClubPlayerPicture is DELETE: Remove, back to initials. A removed photo is kept as the previous one.
func (s *server) removeClubPlayerPicture(r *http.Request, club pgtype.UUID) (writes.Result, error) {
	row, err := s.loadPictureRow(r, club)
	if err != nil {
		return writes.Result{}, err
	}
	return s.savePicture(r.Context(), club, row, picturePair{previous: previousAfter(row)}, "Using initials")
}

// restoreClubPlayerPicture is POST: Use previous picture, which swaps the current and the previous photo.
func (s *server) restoreClubPlayerPicture(r *http.Request, club pgtype.UUID) (writes.Result, error) {
	row, err := s.loadPictureRow(r, club)
	if err != nil {
		return writes.Result{}, err
	}
	if !isPhoto(row.AvatarPreviousRef) {
		return writes.Result{}, writes.Fail(httpapi.ErrConflict, map[string]string{"picture": "No previous picture to restore."})
	}
	next := picturePair{current: row.AvatarPreviousRef}
	if isPhoto(row.AvatarRef) {
		next.previous = row.AvatarRef
	}
	return s.savePicture(r.Context(), club, row, next, "Previous picture restored")
}

// loadPictureRow is loadRow: the entitlement, then the club's saved player, which must be current and not registered.
func (s *server) loadPictureRow(r *http.Request, club pgtype.UUID) (sqlcgen.GetClubPlayerPictureRow, error) {
	var none sqlcgen.GetClubPlayerPictureRow
	if err := s.entitled(r.Context(), club); err != nil {
		return none, err
	}
	id, err := parseRowID(r.PathValue("clubPlayerId"))
	if err != nil {
		return none, err
	}
	row, err := sqlcgen.New(s.pool).GetClubPlayerPicture(r.Context(), sqlcgen.GetClubPlayerPictureParams{ClubID: club, ID: id})
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && (row.RemovedAt.Valid || row.LinkedToClubPlayerID.Valid)) {
		return none, writes.Fail(httpapi.ErrNotFound, nil)
	}
	if err != nil {
		return none, err
	}
	if row.ProfileState.Valid && row.ProfileState.PlayerProfileState == sqlcgen.PlayerProfileStateClaimed {
		return none, writes.Fail(httpapi.ErrForbidden, map[string]string{"picture": detailsNotEditable})
	}
	return row, nil
}

// requirePickable is isProfileCharacterPickable: the character exists, is shown and is not deleted.
func (s *server) requirePickable(ctx context.Context, id string) error {
	refused := writes.Fail(httpapi.ErrInvalid, map[string]string{"picture": "Choose a character."})
	if !profilecharacter.ValidID(id) {
		return refused
	}
	_, err := sqlcgen.New(s.pool).GetShownCharacter(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return refused
	}
	return err
}

// picturePair is what the saved player keeps: the current picture (a photo, a character or none) and the previous photo.
type picturePair struct{ current, previous pgtype.Text }

// pictureAnswer is what each of the three actions answers.
type pictureAnswer struct {
	ClubPlayerID string       `json:"clubPlayerId"`
	Message      string       `json:"message"`
	Picture      pictureState `json:"picture"`
}

// pictureState is ClubPictureStateDto, the Profile picture field's state.
type pictureState struct {
	Kind        string  `json:"kind"`
	Reference   *string `json:"reference"`
	CharacterID *string `json:"characterId"`
	PreviousSrc *string `json:"previousSrc"`
}

func pictureStateOf(p picturePair) pictureState {
	state := pictureState{Kind: "initials"}
	if isPhoto(p.previous) {
		state.PreviousSrc = &p.previous.String
	}
	if id, ok := strings.CutPrefix(p.current.String, "character:"); ok {
		state.Kind, state.Reference, state.CharacterID = "character", &p.current.String, &id
	} else if isPhoto(p.current) {
		state.Kind, state.Reference = "photo", &p.current.String
	}
	return state
}

func isPhoto(ref pgtype.Text) bool {
	return strings.HasPrefix(ref.String, "http://") || strings.HasPrefix(ref.String, "https://")
}

// previousAfter is the previous photo once the current picture is replaced; a character or initials holds no file.
func previousAfter(row sqlcgen.GetClubPlayerPictureRow) pgtype.Text {
	if isPhoto(row.AvatarRef) {
		return row.AvatarRef
	}
	return row.AvatarPreviousRef
}

// savePicture is save: it writes the new pair at the loaded revision, then deletes the photos that dropped out.
func (s *server) savePicture(ctx context.Context, club pgtype.UUID, row sqlcgen.GetClubPlayerPictureRow, next picturePair, message string) (writes.Result, error) {
	out, err := s.inClub(ctx, club, func(t *txn) (any, error) {
		n, err := t.q.SetClubPlayerPicture(t.ctx, sqlcgen.SetClubPlayerPictureParams{
			AvatarRef: next.current, AvatarPreviousRef: next.previous, Now: t.stamp(), ClubID: t.club, ID: row.ID, Revision: row.Revision,
		})
		if err != nil {
			return nil, err
		}
		if n == 0 {
			return nil, writes.Fail(httpapi.ErrConflict, map[string]string{"picture": pictureReload})
		}
		return pictureAnswer{ClubPlayerID: row.ID.String(), Message: message + " · " + row.DisplayName, Picture: pictureStateOf(next)}, nil
	})
	if err != nil {
		return writes.Result{}, err
	}
	var dropped []string
	for _, ref := range []pgtype.Text{row.AvatarRef, row.AvatarPreviousRef} {
		if isPhoto(ref) && ref != next.current && ref != next.previous {
			dropped = append(dropped, ref.String)
		}
	}
	if err := s.deleteUnusedPhotos(ctx, dropped); err != nil {
		s.log.LogAttrs(ctx, slog.LevelWarn, "deleting unused pictures failed",
			slog.String("request_id", httpapi.RequestIDFrom(ctx)), slog.String("error", err.Error()))
	}
	return writes.Result{Body: out}, nil
}

// deleteUnusedPhotos is removePhotos: it deletes the club-set photos among addresses that no record has any more. A photo another
// record still uses is kept: a club that saved an unclaimed player from another club starts with that club's picture
// (D-2026-11-23-01), and registering copies it to the player. Only files under clubs/ in this store are the club's to delete. The
// change is committed by now, so a client that left does not stop it, and a failure leaves a file nobody uses.
func (s *server) deleteUnusedPhotos(ctx context.Context, addresses []string) error {
	if s.pictures == nil || len(addresses) == 0 {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), pictureCleanupTimeout)
	defer cancel()
	inUse, err := sqlcgen.New(s.pool).ListPicturesInUse(ctx, addresses)
	if err != nil {
		return err
	}
	var keys []string
	for _, address := range addresses {
		if slices.ContainsFunc(inUse, func(used pgtype.Text) bool { return used.String == address }) {
			continue
		}
		if key, ok := s.pictures.Key(address); ok && strings.HasPrefix(key, "clubs/") {
			keys = append(keys, key)
		}
	}
	return s.pictures.Delete(ctx, keys...)
}

// ---- the form of PATCH

func unreadablePicture() error {
	return writes.Fail(httpapi.ErrInvalid, map[string]string{"picture": pictureUnreadable})
}

// pictureField is form.get(name): the first field of the name. A file is not text.
type pictureField struct {
	seen, text bool
	value      string // the first maxPictureField+1 bytes, so a value cut short is never one that means something
}

func (f pictureField) is(value string) bool { return f.text && f.value == value }

type pictureForm struct{ kind, id pictureField }

// field is the field of a name while it has not been seen, nil for a later one and for a name that is not used.
func (f *pictureForm) field(name string) *pictureField {
	switch {
	case name == "kind" && !f.kind.seen:
		return &f.kind
	case name == "id" && !f.id.seen:
		return &f.id
	}
	return nil
}

// readPictureForm is readForm and request.formData(): the fields of a multipart or URL-encoded body. It reads the body as a stream and
// to its end, so a body that is too large or malformed is refused whatever its first fields say; the photo's bytes are not kept.
func readPictureForm(r *http.Request) (pictureForm, error) {
	if r.ContentLength > maxPictureRequest {
		return pictureForm{}, errors.New("the declared length is over the limit")
	}
	mediaType, params, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil && !errors.Is(err, mime.ErrInvalidMediaParameter) {
		return pictureForm{}, err
	}
	body := http.MaxBytesReader(nil, r.Body, maxPictureRequest)
	var form pictureForm
	switch mediaType {
	case "multipart/form-data":
		form, err = readMultipartFields(body, params["boundary"])
	case "application/x-www-form-urlencoded":
		form, err = readURLEncodedFields(body)
	default:
		err = errors.New("the body is no form")
	}
	if err != nil {
		return pictureForm{}, err
	}
	// What follows the closing boundary is ignored, and it counts.
	if _, err := io.Copy(io.Discard, body); err != nil {
		return pictureForm{}, err
	}
	return form, nil
}

func readMultipartFields(body io.Reader, boundary string) (pictureForm, error) {
	var form pictureForm
	limited := &budgetReader{r: body}
	// The blank lines are a tail for a body that stops right after a boundary line: without them NextRawPart answers io.EOF there, as it
	// does after the closing boundary.
	parts := multipart.NewReader(io.MultiReader(limited, strings.NewReader("\r\n\r\n")), boundary)
	for {
		limited.left = maxPartHeaders
		part, err := parts.NextRawPart()
		if err == io.EOF { // only the closing boundary: a body that stops early is a wrapped EOF
			return form, nil
		}
		if err != nil {
			return form, err
		}
		limited.left = math.MaxInt
		disposition, params, err := mime.ParseMediaType(part.Header.Get("Content-Disposition"))
		if err != nil {
			return form, err
		}
		name, named := params["name"]
		if disposition != "form-data" || !named {
			return form, errors.New("a part has no field name")
		}
		if f := form.field(name); f != nil {
			value, err := io.ReadAll(io.LimitReader(part, maxPictureField+1))
			if err != nil {
				return form, err
			}
			_, file := params["filename"] // an empty file name makes it a file too
			*f = pictureField{seen: true, text: !file, value: string(value)}
		}
		if _, err := io.Copy(io.Discard, part); err != nil {
			return form, err
		}
	}
}

// budgetReader refuses to read once left is used up.
type budgetReader struct {
	r    io.Reader
	left int
}

func (b *budgetReader) Read(p []byte) (int, error) {
	if b.left <= 0 {
		return 0, errors.New("the headers of a part are too long")
	}
	n, err := b.r.Read(p)
	b.left -= n
	return n, err
}

func readURLEncodedFields(body io.Reader) (pictureForm, error) {
	var form pictureForm
	in := bufio.NewReader(body)
	pair := make([]byte, 0, maxPicturePair)
	for {
		c, err := in.ReadByte()
		if err != nil && err != io.EOF {
			return form, err
		}
		if err == nil && c != '&' {
			if len(pair) < maxPicturePair {
				pair = append(pair, c)
			}
			continue
		}
		for _, name := range []string{"kind", "id"} {
			if value, ok := publicreads.QueryValue(string(pair), name); ok {
				if f := form.field(name); f != nil {
					*f = pictureField{seen: true, text: true, value: value}
				}
			}
		}
		pair = pair[:0]
		if err == io.EOF {
			return form, nil
		}
	}
}
