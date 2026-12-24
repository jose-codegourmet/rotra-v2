package playerwrites

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"regexp"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/session"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/publicreads"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/profilecharacter"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// The multipart body of PATCH /api/me/profile: the signed-in player's own picture (updatePlayerAvatar in packages/db/src/player/avatar.ts).
// The Player app's Route Handler crops, turns and shrinks an uploaded photo; what arrives here is the finished file, which is checked,
// stored and saved, never decoded. The file of the picture before stays in the store and avatar_previous_ref is not touched, as in the
// TypeScript.

const (
	pictureUnreadable = "That image could not be read."
	photoRefused      = "That image could not be read or exceeds 2 MiB."

	// maxPhoto is MAX_PHOTO_BYTES and maxPhotoSide the width and height the Route Handler shrinks a photo to.
	maxPhoto     = 2 << 20
	maxPhotoSide = 512

	// The app gives up after 10 seconds (GO_FORWARD_TIMEOUT_MS in packages/api-proxy/src/go-forward.ts) and tells the player that nothing
	// was saved. So these three count from the start of the request, not one after the other: a photo not stored by the first is not
	// saved, a change not made by the second is rolled back, and the answer waits for a delete until the third.
	pictureStoreBy  = 7 * time.Second
	pictureSaveBy   = 8 * time.Second
	pictureAnswerBy = 9 * time.Second

	// picturePutTimeout bounds an upload that the answer no longer waits for.
	picturePutTimeout = 30 * time.Second
	// pictureCleanupTimeout bounds a delete, which goes on after the answer.
	pictureCleanupTimeout = 5 * time.Second
)

type beganKey struct{}

// timed notes when a request came in, before its pass is checked: the app's wait has started by then.
func timed(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), beganKey{}, time.Now())))
	})
}

func beganAt(ctx context.Context) time.Time {
	if began, ok := ctx.Value(beganKey{}).(time.Time); ok {
		return began
	}
	return time.Now()
}

// setPicture saves initials, a character or a photo under the loaded revision. The order is the TypeScript's: the form, the text of the
// revision, the character, the photo, the revision, the store.
func (s *server) setPicture(r *http.Request, p session.Principal) (writes.Result, error) {
	ctx := r.Context()
	began := beganAt(ctx)
	form, err := readPictureForm(r)
	if err != nil || !form.complete() {
		return writes.Result{}, writes.Fail(httpapi.ErrInvalid, map[string]string{"picture": pictureUnreadable})
	}
	expected, err := pictureRevision(form.revision.value)
	if err != nil {
		return writes.Result{}, err
	}
	var next pgtype.Text // null is initials
	var format pictures.Format
	photo := form.kind.is("photo")
	switch {
	case photo:
		format, err = pictures.Inspect(form.photo.data)
		if err != nil || len(form.photo.data) > maxPhoto || format.Width > maxPhotoSide || format.Height > maxPhotoSide {
			return writes.Result{}, writes.Fail(httpapi.ErrInvalid, map[string]string{"picture": photoRefused})
		}
	case form.kind.is("character"):
		if err := s.requirePickable(ctx, form.id.value); err != nil {
			return writes.Result{}, err
		}
		next = pgtype.Text{String: "character:" + form.id.value, Valid: true}
	}
	id := self(p)
	stored, err := sqlcgen.New(s.pool).GetPlayerRevision(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return writes.Result{}, writes.Fail(httpapi.ErrNotFound, nil)
	}
	if err != nil {
		return writes.Result{}, err
	}
	if stored != expected {
		return writes.Result{}, writes.Fail(httpapi.ErrConflict, nil)
	}
	if !photo {
		out, _, err := s.savePicture(ctx, id, expected, next, began)
		return out, err
	}

	if s.pictures == nil {
		return writes.Result{}, writes.Fail(httpapi.ErrUnavailable, nil)
	}
	key := "players/" + id.String() + "/" + uuid.NewString() + "." + format.Extension
	if err := s.putPhoto(ctx, key, format.ContentType, form.photo.data, began); err != nil {
		s.log.LogAttrs(ctx, slog.LevelWarn, "storing a picture failed",
			slog.String("request_id", httpapi.RequestIDFrom(ctx)), slog.String("error", err.Error()))
		return writes.Result{}, writes.Fail(httpapi.ErrUnavailable, nil)
	}
	next = pgtype.Text{String: s.pictures.Address(key), Valid: true}
	out, undone, err := s.savePicture(ctx, id, expected, next, began)
	if err != nil {
		s.waitUntil(began.Add(pictureAnswerBy), func() {
			// A commit whose answer was lost may have gone through, and a player with no RTR ID is saved: then the file is in use and stays.
			if undone || s.unusedPhoto(ctx, id, next.String) {
				s.deletePhoto(ctx, key)
			}
		})
	}
	return out, err
}

// revisionText is what updatePlayerAvatar takes as a revision, before the largest bigint is refused.
var revisionText = regexp.MustCompile(`^[0-9]{1,19}\z`)

func pictureRevision(text string) (int64, error) {
	n, err := strconv.ParseInt(text, 10, 64)
	if !revisionText.MatchString(text) || err != nil || n == 1<<63-1 {
		return 0, writes.Fail(httpapi.ErrInvalid, map[string]string{"revision": "Reload and try again."})
	}
	return n, nil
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

// savePicture writes the reference at the expected revision. It answers the player's own profile as GET does (readMyProfile, with the
// leaderboard places that the other saves leave out) and the next revision. After an error, undone is true when the change certainly did
// not commit. Once the app stopped waiting nothing may be saved any more, so the statements end at pictureSaveBy, also one that waits for
// another change of the row.
func (s *server) savePicture(ctx context.Context, id pgtype.UUID, expected int64, next pgtype.Text, began time.Time) (out writes.Result, undone bool, err error) {
	undone = true
	noProfile := false
	var mine any
	err = writes.InTx(ctx, s.pool, func(ctx context.Context, q *sqlcgen.Queries) error {
		ctx, cancel := context.WithDeadline(ctx, began.Add(pictureSaveBy))
		defer cancel()
		n, err := q.SetPlayerPicture(ctx, sqlcgen.SetPlayerPictureParams{AvatarRef: next, Now: s.stamp(), ID: id, Revision: expected})
		if err == nil && n == 0 {
			return writes.Fail(httpapi.ErrConflict, nil)
		}
		if err == nil {
			mine, err = publicreads.ReadMyProfile(ctx, q, id, s.at())
		}
		if ctx.Err() != nil {
			return writes.Fail(httpapi.ErrUnavailable, nil)
		}
		noProfile = errors.Is(err, publicreads.ErrProfileNotFound)
		if err != nil && !noProfile {
			return err
		}
		undone = false // the commit comes next
		return nil
	})
	if err != nil {
		return writes.Result{}, undone, err
	}
	if noProfile { // a player with no RTR ID is saved and answered not_found, as in the TypeScript
		return writes.Result{}, false, writes.Fail(httpapi.ErrNotFound, nil)
	}
	return writes.Result{Body: profileAnswer{Profile: mine, Revision: strconv.FormatInt(expected+1, 10)}}, false, nil
}

// putPhoto stores a file and waits for that until pictureStoreBy. A failed upload may still have left the file (the store kept it and its
// answer was lost), so the file is deleted. An upload that takes longer is not cut off, because the file could then land after its
// delete: it goes on, and the file is deleted once it ends. A client that left changes nothing.
func (s *server) putPhoto(ctx context.Context, key, contentType string, data []byte, began time.Time) error {
	stored := make(chan error, 1)
	go func() {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), picturePutTimeout)
		defer cancel()
		stored <- s.pictures.Put(ctx, key, contentType, data)
	}()
	select {
	case err := <-stored:
		if err != nil && !errors.Is(err, pictures.ErrExists) { // a file that was there before is not this upload's
			s.waitUntil(began.Add(pictureAnswerBy), func() { s.deletePhoto(ctx, key) })
		}
		return err
	case <-time.After(time.Until(began.Add(pictureStoreBy))):
		go func() {
			if err := <-stored; !errors.Is(err, pictures.ErrExists) {
				s.deletePhoto(ctx, key)
			}
		}()
		return errors.New("the picture store takes too long")
	}
}

// waitUntil runs a cleanup and waits for it until the instant at most; it goes on after that.
func (s *server) waitUntil(by time.Time, cleanup func()) {
	done := make(chan struct{})
	go func() {
		defer close(done)
		cleanup()
	}()
	select {
	case <-done:
	case <-time.After(time.Until(by)):
	}
}

// unusedPhoto says that no record has the address. It takes the player's row lock first, so a change whose commit was cut off has
// ended, one way or the other. When that can't be told the file counts as used.
func (s *server) unusedPhoto(ctx context.Context, id pgtype.UUID, address string) bool {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), pictureCleanupTimeout)
	defer cancel()
	unused := false
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlcgen.New(tx)
		if err := q.LockPlayer(ctx, id); err != nil {
			return err
		}
		inUse, err := q.ListPicturesInUse(ctx, []string{address})
		unused = err == nil && len(inUse) == 0
		return err
	})
	if err != nil {
		s.log.LogAttrs(ctx, slog.LevelWarn, "looking for a picture's use failed",
			slog.String("request_id", httpapi.RequestIDFrom(ctx)), slog.String("error", err.Error()))
	}
	return unused
}

// deletePhoto deletes a file that no record has. A failure is logged and never changes the answer.
func (s *server) deletePhoto(ctx context.Context, key string) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), pictureCleanupTimeout)
	defer cancel()
	if err := s.pictures.Delete(ctx, key); err != nil {
		s.log.LogAttrs(ctx, slog.LevelWarn, "deleting an unused picture failed",
			slog.String("request_id", httpapi.RequestIDFrom(ctx)), slog.String("error", err.Error()))
	}
}
