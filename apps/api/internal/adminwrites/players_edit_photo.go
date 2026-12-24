package adminwrites

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/adminplayer"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

const (
	msgImage = "That image could not be read."

	// maxPlayerPhoto is the largest photo of Edit player, 1 MiB.
	maxPlayerPhoto = 1 << 20
	// maxEditBody is the largest body of PATCH /api/players/{playerId}: that photo in base64, and the 1 MiB that every other write may
	// have (writes.ReadBody). The Route Handler has no limit of its own.
	maxEditBody = (maxPlayerPhoto+2)/3*4 + 1<<20
)

// storePlayerPhoto is uploadAdminPlayerPicture (player-edit-picture.ts): it checks the photo the Admin form prepared (a PNG of 192 by 192
// or a JPEG, adminplayer.ImageReadable), stores it under a new key in the player's folder and returns the key and the public address.
func (s *server) storePlayerPhoto(ctx context.Context, began time.Time, player pgtype.UUID, dataURL string) (storedKey, address string, err error) {
	if !adminplayer.ImageReadable(dataURL) {
		return "", "", invalid("picture", msgImage)
	}
	image, ok := readImage(dataURL, maxPlayerPhoto, func(uint64, uint64) bool { return true }) // the size is checked above
	if !ok {
		return "", "", invalid("picture", msgImage)
	}
	if s.pictures == nil {
		return "", "", writes.Fail(httpapi.ErrUnavailable, nil)
	}
	key := playerPhotoFolder(player) + uuid.NewString() + "." + image.extension
	if err := s.storeImage(ctx, began, func(ctx context.Context) error {
		return s.pictures.Put(ctx, key, image.contentType, image.data)
	}, func(ctx context.Context) { s.deleteImage(ctx, key) }); err != nil {
		return "", "", err
	}
	return key, s.pictures.Address(key), nil
}
