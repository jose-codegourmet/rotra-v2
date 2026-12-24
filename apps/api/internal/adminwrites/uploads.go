package adminwrites

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// What the three Admin uploads share: a profile banner, a profile character (profiles_upload.go) and the photo of Edit player
// (players_edit_photo.go). The browser has cropped and shrunk the image and sends it as a base64 data: URL inside the JSON body. Go
// checks the bytes, never decodes them, and stores them in the one bucket of internal/pictures.

const (
	// The Admin app gives up after 10 seconds (GO_FORWARD_TIMEOUT_MS in packages/api-proxy/src/go-forward.ts) and says that nothing was
	// saved. So these three count from the start of the request: an image not stored by the first is not saved, one not saved by the
	// second is rolled back, and the answer waits for a delete until the third. They are the club player picture's (queuewrites).
	uploadStoreBy  = 7 * time.Second
	uploadSaveBy   = 8 * time.Second
	uploadAnswerBy = 9 * time.Second

	// uploadPutTimeout bounds an upload that the answer no longer waits for.
	uploadPutTimeout = 30 * time.Second
	// uploadCleanupTimeout bounds a delete; it goes on after the answer.
	uploadCleanupTimeout = 5 * time.Second
)

// readUploadBody is writes.ReadBody for a body that carries an image: the same reading, with a limit of its own (writes.ReadBody stops at
// 1 MiB). A body that declares more is refused unread, and one that turns out longer is read no further than the limit.
func readUploadBody(r *http.Request, limit int64) (writes.Body, error) {
	refused := writes.Fail(httpapi.ErrInvalid, nil)
	if r.ContentLength > limit {
		return nil, refused
	}
	raw, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if err != nil || int64(len(raw)) > limit {
		return nil, refused
	}
	dec := json.NewDecoder(bytes.NewReader(bytes.TrimPrefix(raw, []byte{0xef, 0xbb, 0xbf})))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return nil, refused
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) { // text after the value
		return nil, refused
	}
	obj, ok := v.(map[string]any)
	if !ok {
		return nil, refused
	}
	return writes.Body(obj), nil
}

// uploadedImage is an image whose bytes are what its data: URL says.
type uploadedImage struct {
	contentType, extension string
	data                   []byte
}

// readImage reads the data: URL of a PNG, JPEG or WebP of 24 to limit bytes. The base64 must encode back to the same text, and the bytes
// must start as the named type does; the size in the header of a PNG must pass pngSize. A JPEG's or a WebP's size is not looked at, as in
// the TypeScript.
func readImage(dataURL string, limit int, pngSize func(width, height uint64) bool) (uploadedImage, bool) {
	label, text, _ := strings.Cut(dataURL, ";base64,")
	if len(text) > (limit+2)/3*4 {
		return uploadedImage{}, false
	}
	data, err := base64.StdEncoding.DecodeString(text)
	if err != nil || len(data) < 24 || len(data) > limit || base64.StdEncoding.EncodeToString(data) != text {
		return uploadedImage{}, false
	}
	image := uploadedImage{data: data}
	valid := false
	switch label {
	case "data:image/png":
		image.contentType, image.extension = "image/png", "png"
		valid = string(data[:8]) == "\x89PNG\r\n\x1a\n" && string(data[12:16]) == "IHDR" &&
			pngSize(uint64(binary.BigEndian.Uint32(data[16:])), uint64(binary.BigEndian.Uint32(data[20:])))
	case "data:image/jpeg":
		image.contentType, image.extension = "image/jpeg", "jpg"
		valid = string(data[:3]) == "\xff\xd8\xff"
	case "data:image/webp":
		image.contentType, image.extension = "image/webp", "webp"
		valid = string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP"
	}
	return image, valid
}

// storeImage runs put and waits for it until storeBy; a failure is logged and answers `unavailable`. An upload that takes longer is not
// cut off, because the file could then still land: it goes on. abandon (nil for none) deletes the file of an upload that failed or came
// too late, once the upload has ended. A client that left changes nothing.
func (s *server) storeImage(ctx context.Context, began time.Time, put func(context.Context) error, abandon func(context.Context)) error {
	ctx = context.WithoutCancel(ctx)
	if abandon == nil {
		abandon = func(context.Context) {}
	}
	stored := make(chan error, 1)
	go func() {
		ctx, cancel := context.WithTimeout(ctx, uploadPutTimeout)
		defer cancel()
		stored <- put(ctx)
	}()
	var err error
	select {
	case err = <-stored:
		if err == nil {
			return nil
		}
		if !errors.Is(err, pictures.ErrExists) { // a file that was there before is not this upload's
			waitUntil(began.Add(uploadAnswerBy), inBackground(func() { abandon(ctx) }))
		}
	case <-time.After(time.Until(began.Add(uploadStoreBy))):
		err = errors.New("the picture store takes too long")
		go func() {
			if err := <-stored; !errors.Is(err, pictures.ErrExists) {
				abandon(ctx)
			}
		}()
	}
	s.log.LogAttrs(ctx, slog.LevelWarn, "storing a picture failed",
		slog.String("request_id", httpapi.RequestIDFrom(ctx)), slog.String("error", err.Error()))
	return writes.Fail(httpapi.ErrUnavailable, nil)
}

// inTxBy is writes.InTx for a change whose image is stored: what is not written by saveBy is rolled back and answers `unavailable`, also
// while it waits for a lock. A zero saveBy is no limit.
func (s *server) inTxBy(ctx context.Context, saveBy time.Time, fn func(ctx context.Context, q *sqlcgen.Queries) error) error {
	if saveBy.IsZero() {
		return writes.InTx(ctx, s.pool, fn)
	}
	return writes.InTx(ctx, s.pool, func(ctx context.Context, q *sqlcgen.Queries) error {
		ctx, cancel := context.WithDeadline(ctx, saveBy)
		defer cancel()
		err := fn(ctx, q)
		var refused *writes.Error
		if ctx.Err() != nil && !errors.As(err, &refused) {
			return writes.Fail(httpapi.ErrUnavailable, nil)
		}
		return err
	})
}

// deleteImage deletes one file. A failure leaves a file nobody uses: it is logged and never changes the answer.
func (s *server) deleteImage(ctx context.Context, key string) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), uploadCleanupTimeout)
	defer cancel()
	if err := s.pictures.Delete(ctx, key); err != nil {
		s.logCleanup(ctx, err)
	}
}

func (s *server) logCleanup(ctx context.Context, err error) {
	s.log.LogAttrs(ctx, slog.LevelWarn, "deleting an unused picture failed",
		slog.String("request_id", httpapi.RequestIDFrom(ctx)), slog.String("error", err.Error()))
}

// playerPhotoFile is the name of an uploaded photo in its player's folder, as removeSupersededAdminPicture reads it: no slash, no dots
// but the one before the extension.
var playerPhotoFile = regexp.MustCompile(`(?i)^[0-9a-f-]+\.(?:png|jpg|gif|webp)$`)

func playerPhotoFolder(player pgtype.UUID) string { return "players/" + player.String() + "/" }

// deleteSupersededPhoto is removeSupersededAdminPicture: it deletes the photo at address when it is a file of this player's own folder in
// this store and no player or saved player has it any more (a club's saved player may have started with it). Anything else, a file in the
// old Supabase storage too, is left alone. The key comes from Store.Key, which refuses a traversal and any spelling but the store's own.
func (s *server) deleteSupersededPhoto(ctx context.Context, player pgtype.UUID, address string) {
	if s.pictures == nil {
		return
	}
	key, ok := s.pictures.Key(address)
	if !ok {
		return
	}
	file, ok := strings.CutPrefix(key, playerPhotoFolder(player))
	if !ok || !playerPhotoFile.MatchString(file) {
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), uploadCleanupTimeout)
	defer cancel()
	inUse, err := sqlcgen.New(s.pool).ListPicturesInUse(ctx, []string{address})
	if err != nil {
		s.logCleanup(ctx, err)
		return
	}
	if len(inUse) == 0 {
		s.deleteImage(ctx, key)
	}
}

// inBackground runs fn and closes the channel it returns when fn is done.
func inBackground(fn func()) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		defer close(done)
		fn()
	}()
	return done
}

// waitUntil waits for done, until t at most. A nil channel is nothing to wait for.
func waitUntil(t time.Time, done <-chan struct{}) {
	if done == nil {
		return
	}
	select {
	case <-done:
	case <-time.After(time.Until(t)):
	}
}
