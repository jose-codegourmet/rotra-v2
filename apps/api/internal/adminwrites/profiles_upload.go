package adminwrites

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/session"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/profilecharacter"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// The uploads of the profile libraries: POST /api/profile-banners and POST /api/profile-characters. Ports of the POST handlers of
// apps/admin/src/app/api/profile-banners/route.ts and profile-characters/route.ts and of addProfileBanner and addProfileCharacter in
// packages/db/src/admin.
//
// The body is { id, image }: a UUID the client chose, so a retry returns the saved row, and a data: URL. The order is the TypeScript's: the
// body and its size (`invalid`), the id, the image, a row that is there already (deleted: `conflict`; else it is the answer), the store
// (`unavailable`), the upload, and the row under the library's lock, shown and after the last one. The answer is 201 each time.
//
// The file's key is the id's own, so a second try writes over the file of the first. For the same reason a file is never deleted here: a
// try that failed cannot tell whether another try of the same id is using the file by now. The TypeScript deletes only after a known
// refusal of the transaction, and it has none. What a failed try leaves is a file no row points at.

const (
	// The largest bodies (MAX_BODY_BYTES of the two Route Handlers): the largest image in base64 and room for the id.
	maxBannerBody    = 2_900_000
	maxCharacterBody = 1_500_000
	// The largest images: PROFILE_BANNER_MAX_BYTES and PROFILE_CHARACTER_MAX_BYTES.
	maxBannerImage    = 2 << 20
	maxCharacterImage = 1 << 20

	msgLibraryID    = "Expected a lowercase UUID."
	msgLibraryImage = "That image couldn't be read."
)

var libraryUploadID = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// readLibraryUpload is the body of both uploads, checked.
func readLibraryUpload(r *http.Request, maxBody int64, maxImage int, pngSize func(width, height uint64) bool) (id string, image uploadedImage, err error) {
	body, err := readUploadBody(r, maxBody)
	if err != nil {
		return "", image, err
	}
	id = body.Text("id")
	if !libraryUploadID.MatchString(id) {
		return "", image, invalid("id", msgLibraryID)
	}
	image, ok := readImage(body.Text("image"), maxImage, pngSize)
	if !ok {
		return "", image, invalid("image", msgLibraryImage)
	}
	return id, image, nil
}

// storeLibraryImage stores the image under folder and returns its public address.
func (s *server) storeLibraryImage(ctx context.Context, began time.Time, folder, id string, image uploadedImage) (string, error) {
	if s.pictures == nil {
		return "", writes.Fail(httpapi.ErrUnavailable, nil)
	}
	key := folder + "/" + id + "." + image.extension
	if err := s.storeImage(ctx, began, func(ctx context.Context) error {
		return s.pictures.Replace(ctx, key, image.contentType, image.data)
	}, nil); err != nil {
		return "", err
	}
	return s.pictures.Address(key), nil
}

// uploadTime is the time of a new row: now, or a millisecond after the last row's when that is later, so upload order is the order of the
// numbers.
func (s *server) uploadTime(last pgtype.Timestamptz) pgtype.Timestamptz {
	now := s.stamp()
	if after := last.Time.Truncate(time.Millisecond).Add(time.Millisecond); after.After(now.Time) {
		now.Time = after
	}
	return now
}

// addBanner is POST /api/profile-banners. A PNG must be the 5:2 crop the browser makes.
func (s *server) addBanner(r *http.Request, p session.Principal) (writes.Result, error) {
	began := time.Now()
	id, image, err := readLibraryUpload(r, maxBannerBody, maxBannerImage, func(width, height uint64) bool { return width*2 == height*5 })
	if err != nil {
		return writes.Result{}, err
	}
	ctx := r.Context()
	saved, err := sqlcgen.New(s.pool).GetProfileBanner(ctx, id)
	switch {
	case err == nil && saved.DeletedAt.Valid:
		return writes.Result{}, bannerMissing()
	case err == nil:
		return writes.Result{Status: http.StatusCreated, Body: bannerBody{toBanner(saved)}}, nil
	case !errors.Is(err, pgx.ErrNoRows):
		return writes.Result{}, err
	}
	address, err := s.storeLibraryImage(ctx, began, "banners", id, image)
	if err != nil {
		return writes.Result{}, err
	}
	err = s.inTxBy(ctx, began.Add(uploadSaveBy), func(ctx context.Context, q *sqlcgen.Queries) error {
		if err := q.LockProfileBanners(ctx); err != nil {
			return err
		}
		var err error
		if saved, err = q.GetProfileBanner(ctx, id); !errors.Is(err, pgx.ErrNoRows) {
			return err // another try of the same upload saved it (nil), or the read failed
		}
		last, err := q.GetLastProfileBanner(ctx)
		if err != nil {
			return err
		}
		if saved, err = q.InsertProfileBanner(ctx, sqlcgen.InsertProfileBannerParams{ID: id, Image: address, UploadedAt: s.uploadTime(last.UploadedAt), Number: last.Number + 1}); err != nil {
			return err
		}
		return s.bannerAudit(ctx, q, pgtype.UUID{Bytes: p.AccountID, Valid: true}, "profile_banner.added", saved, nil)
	})
	if err != nil {
		return writes.Result{}, err
	}
	return writes.Result{Status: http.StatusCreated, Body: bannerBody{toBanner(saved)}}, nil
}

// addCharacter is POST /api/profile-characters. A PNG must be the square crop the browser makes.
func (s *server) addCharacter(r *http.Request, p session.Principal) (writes.Result, error) {
	began := time.Now()
	id, image, err := readLibraryUpload(r, maxCharacterBody, maxCharacterImage, func(width, height uint64) bool { return width == height })
	if err != nil {
		return writes.Result{}, err
	}
	ctx := r.Context()
	saved, err := sqlcgen.New(s.pool).GetProfileCharacter(ctx, id)
	switch {
	case err == nil && saved.DeletedAt.Valid:
		return writes.Result{}, characterRefusal(profilecharacter.Missing)
	case err == nil:
		return writes.Result{Status: http.StatusCreated, Body: characterBody{toCharacter(saved)}}, nil
	case !errors.Is(err, pgx.ErrNoRows):
		return writes.Result{}, err
	}
	address, err := s.storeLibraryImage(ctx, began, "characters", id, image)
	if err != nil {
		return writes.Result{}, err
	}
	err = s.inTxBy(ctx, began.Add(uploadSaveBy), func(ctx context.Context, q *sqlcgen.Queries) error {
		if err := q.LockProfileCharacters(ctx); err != nil {
			return err
		}
		var err error
		if saved, err = q.GetProfileCharacter(ctx, id); !errors.Is(err, pgx.ErrNoRows) {
			return err // another try of the same upload saved it (nil), or the read failed
		}
		last, err := q.GetLastProfileCharacter(ctx)
		if err != nil {
			return err
		}
		if saved, err = q.InsertProfileCharacter(ctx, sqlcgen.InsertProfileCharacterParams{ID: id, Image: address, UploadedAt: s.uploadTime(last.UploadedAt), Number: last.Number + 1}); err != nil {
			return err
		}
		return s.characterAudit(ctx, q, pgtype.UUID{Bytes: p.AccountID, Valid: true}, "profile_character.added", saved)
	})
	if err != nil {
		return writes.Result{}, err
	}
	return writes.Result{Status: http.StatusCreated, Body: characterBody{toCharacter(saved)}}, nil
}
