package queuewrites

import (
	"bytes"
	"compress/zlib"
	"context"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// The club logo of PATCH /api/club (packages/db/src/admin/club-logo.ts). The Queue app's picker sends a finished PNG of 256 by 256 as a
// data: URL; it is checked, stored under a new key and its address is saved. A replaced or removed logo is never deleted: saved results
// still show it.

const (
	logoPrefix   = "data:image/png;base64,"
	logoSide     = 256
	maxLogo      = 512 << 10
	minLogo      = 57 // the signature, IHDR and an empty IDAT and IEND
	pngSignature = "\x89PNG\r\n\x1a\n"
)

var wholeNumber = regexp.MustCompile(`^\d+$`)

// saveClubLogo is updateClubLogo. The revision is checked before the upload, so that a stale request stores nothing, and again at the save.
// The TypeScript's first read also fills a missing invite code; this one does not. The times are those of a saved player's photo
// (pictureStoreBy and the two after it), from began, the start of the request.
func (s *server) saveClubLogo(r *http.Request, club pgtype.UUID, body writes.Body, began time.Time) (writes.Result, error) {
	ctx := r.Context()
	if err := s.entitled(ctx, club); err != nil {
		return writes.Result{}, err
	}
	expected, ok := body["expectedRevision"].(string)
	if !ok || !wholeNumber.MatchString(expected) {
		return writes.Result{}, writes.Fail(httpapi.ErrInvalid, map[string]string{"revision": writes.RevisionNotWhole})
	}
	var png []byte
	remove := body["logoUrl"] == nil
	if !remove {
		var fault logoFault
		if png, fault = readLogo(body["logoUrl"]); fault != "" {
			return writes.Result{}, writes.Fail(httpapi.ErrInvalid, map[string]string{"logoUrl": "That image could not be read"})
		}
	}
	revision, err := sqlcgen.New(s.pool).GetClubRevision(ctx, club)
	if errors.Is(err, pgx.ErrNoRows) {
		return writes.Result{}, writes.Fail(httpapi.ErrNotFound, nil)
	}
	if err != nil {
		return writes.Result{}, err
	}
	if err := requireRevision(revision, expected); err != nil {
		return writes.Result{}, err
	}
	if remove {
		out, err := s.setClubLogo(ctx, club, expected, pgtype.Text{}, time.Time{})
		return writes.Result{Body: out}, err
	}
	if s.pictures == nil {
		return writes.Result{}, writes.Fail(httpapi.ErrUnavailable, nil)
	}
	key := "logos/" + club.String() + "/" + randomID().String() + ".png"
	if err := s.putLogo(ctx, key, png, began); err != nil {
		return writes.Result{}, err
	}
	out, err := s.setClubLogo(ctx, club, expected, pgtype.Text{String: s.pictures.Address(key), Valid: true}, began.Add(pictureSaveBy))
	if refused := (*writes.Error)(nil); errors.As(err, &refused) {
		// A refusal did not commit, so nothing points at the new file. After any other error the commit may have gone through: the file stays.
		s.deleteLogoBy(ctx, key, began.Add(pictureAnswerBy))
	}
	return writes.Result{Body: out}, err
}

// setClubLogo is updateClubSettings with a logoRef, which checks the entitlement again. What is not written by saveBy is rolled back and
// answers `unavailable`, also while it waits for the club's lock; a client that left does not stop it. A zero saveBy is no limit.
func (s *server) setClubLogo(ctx context.Context, club pgtype.UUID, expected string, ref pgtype.Text, saveBy time.Time) (any, error) {
	inTime := func(ctx context.Context, run func(ctx context.Context) error) error {
		if saveBy.IsZero() {
			return run(ctx)
		}
		ctx, cancel := context.WithDeadline(context.WithoutCancel(ctx), saveBy)
		defer cancel()
		err := run(ctx)
		var refused *writes.Error
		if ctx.Err() != nil && !errors.As(err, &refused) {
			return writes.Fail(httpapi.ErrUnavailable, nil)
		}
		return err
	}
	if err := inTime(ctx, func(ctx context.Context) error { return s.entitled(ctx, club) }); err != nil {
		return nil, err
	}
	return s.inClub(ctx, club, func(t *txn) (out any, err error) {
		err = inTime(t.ctx, func(ctx context.Context) error {
			locked, err := t.q.LockClub(ctx, club)
			if errors.Is(err, pgx.ErrNoRows) {
				return writes.Fail(httpapi.ErrNotFound, nil)
			}
			if err != nil {
				return err
			}
			if err := requireRevision(locked.Revision, expected); err != nil {
				return err
			}
			row, err := t.q.SetClubLogo(ctx, sqlcgen.SetClubLogoParams{LogoRef: ref, Now: t.stamp(), ID: club})
			out = map[string]any{"club": clubSettingsOf(sqlcgen.UpdateClubSettingsRow(row))}
			return err
		})
		return out, err
	})
}

// putLogo stores a logo and waits for that until pictureStoreBy; a failure is logged and answers `unavailable`. A failed upload may still
// have left the file, so the file is deleted. An upload that takes longer is not cut off, because the file could then land after its
// delete: it goes on, and the file is deleted once it ends. A client that left changes nothing. This is putPhoto, whose cleanup deletes
// only files under clubs/.
func (s *server) putLogo(ctx context.Context, key string, png []byte, began time.Time) error {
	ctx = context.WithoutCancel(ctx)
	stored := make(chan error, 1)
	go func() {
		ctx, cancel := context.WithTimeout(ctx, picturePutTimeout)
		defer cancel()
		stored <- s.pictures.Put(ctx, key, "image/png", png)
	}()
	var err error
	select {
	case err = <-stored:
		if err == nil {
			return nil
		}
		if !errors.Is(err, pictures.ErrExists) { // a file that was there before is not this upload's
			s.deleteLogoBy(ctx, key, began.Add(pictureAnswerBy))
		}
	case <-time.After(time.Until(began.Add(pictureStoreBy))):
		err = errors.New("the picture store takes too long")
		go func() {
			if err := <-stored; !errors.Is(err, pictures.ErrExists) {
				s.deleteLogo(ctx, key)
			}
		}()
	}
	s.log.LogAttrs(ctx, slog.LevelWarn, "storing a picture failed",
		slog.String("request_id", httpapi.RequestIDFrom(ctx)), slog.String("error", err.Error()))
	return writes.Fail(httpapi.ErrUnavailable, nil)
}

// deleteLogoBy is deleteLogo that is waited for until answerBy at most, and goes on after that.
func (s *server) deleteLogoBy(ctx context.Context, key string, answerBy time.Time) {
	done := make(chan struct{})
	go func() {
		defer close(done)
		s.deleteLogo(ctx, key)
	}()
	select {
	case <-done:
	case <-time.After(time.Until(answerBy)):
	}
}

// deleteLogo deletes the file of an upload that was not saved. A failure leaves a file nobody uses: it is logged and never changes the answer.
func (s *server) deleteLogo(ctx context.Context, key string) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), pictureCleanupTimeout)
	defer cancel()
	if err := s.pictures.Delete(ctx, key); err != nil {
		s.log.LogAttrs(ctx, slog.LevelWarn, "deleting unused pictures failed",
			slog.String("request_id", httpapi.RequestIDFrom(ctx)), slog.String("error", err.Error()))
	}
}

// logoFault is why an image is refused; "" is none. Every one has the same answer: the tests tell them apart.
type logoFault string

const (
	logoNotText       logoFault = "not a string"
	logoNotPNGURL     logoFault = "not a base64 data: URL of a PNG"
	logoTextTooLong   logoFault = "the base64 is too long"
	logoTooSmall      logoFault = "too few bytes for a PNG"
	logoTooLarge      logoFault = "over 512 KiB"
	logoNotCanonical  logoFault = "not canonical base64"
	logoNoSignature   logoFault = "no PNG signature"
	logoHeaderLength  logoFault = "the first chunk is not 13 bytes"
	logoHeaderTag     logoFault = "the first chunk is not IHDR"
	logoWidth         logoFault = "not 256 wide"
	logoHeight        logoFault = "not 256 tall"
	logoDepth         logoFault = "not 8 bits per channel"
	logoColour        logoFault = "neither RGB nor RGBA"
	logoCompression   logoFault = "unknown compression"
	logoFilterMethod  logoFault = "unknown filter method"
	logoInterlaced    logoFault = "interlaced"
	logoChunkCut      logoFault = "too few bytes for a chunk"
	logoChunkPastEnd  logoFault = "a chunk reaches past the end"
	logoChunkChecksum logoFault = "a chunk has a wrong checksum"
	logoSecondHeader  logoFault = "a second IHDR"
	logoEndNotEmpty   logoFault = "IEND has content"
	logoAfterEnd      logoFault = "bytes after IEND"
	logoNoEnd         logoFault = "no IEND"
	logoNoPixels      logoFault = "no IDAT"
	logoBrokenPixels  logoFault = "the pixels do not unpack"
	logoPixelsShort   logoFault = "too few pixels"
	logoPixelsLong    logoFault = "too many pixels"
	logoRowFilter     logoFault = "unknown row filter"
)

// readLogo is readLogo for a value that is not null: the PNG of the data: URL, or why it is refused. Only a whole PNG of 256 by 256 in RGB
// or RGBA passes, whose pixels unpack to exactly that size.
func readLogo(value any) ([]byte, logoFault) {
	url, ok := value.(string)
	if !ok {
		return nil, logoNotText
	}
	text, ok := strings.CutPrefix(url, logoPrefix)
	if !ok {
		return nil, logoNotPNGURL
	}
	if len(text) > (maxLogo+2)/3*4 {
		return nil, logoTextTooLong
	}
	png, err := base64.StdEncoding.DecodeString(text)
	switch {
	case err != nil: // what was read up to the error says nothing about the size
		return nil, logoNotCanonical
	case len(png) < minLogo:
		return nil, logoTooSmall
	case len(png) > maxLogo:
		return nil, logoTooLarge
	case base64.StdEncoding.EncodeToString(png) != text: // the decoder skips line ends and takes unused bits that are set
		return nil, logoNotCanonical
	case string(png[:8]) != pngSignature:
		return nil, logoNoSignature
	case binary.BigEndian.Uint32(png[8:]) != 13:
		return nil, logoHeaderLength
	case string(png[12:16]) != "IHDR":
		return nil, logoHeaderTag
	case binary.BigEndian.Uint32(png[16:]) != logoSide:
		return nil, logoWidth
	case binary.BigEndian.Uint32(png[20:]) != logoSide:
		return nil, logoHeight
	case png[24] != 8:
		return nil, logoDepth
	case png[25] != 2 && png[25] != 6:
		return nil, logoColour
	case png[26] != 0:
		return nil, logoCompression
	case png[27] != 0:
		return nil, logoFilterMethod
	case png[28] != 0:
		return nil, logoInterlaced
	}
	packed, fault := logoPixelData(png)
	if fault != "" {
		return nil, fault
	}
	channels := 3
	if png[25] == 6 {
		channels = 4
	}
	if fault := checkLogoPixels(packed, 1+logoSide*channels); fault != "" {
		return nil, fault
	}
	return png, ""
}

// logoPixelData walks the chunks (a length, a tag, the content and a checksum of the last two) and joins the content of the IDAT ones.
func logoPixelData(png []byte) ([]byte, logoFault) {
	var packed []byte
	pixels, ended := false, false
	for at := len(pngSignature); at < len(png); {
		if len(png)-at < 12 {
			return nil, logoChunkCut
		}
		length := int(binary.BigEndian.Uint32(png[at:]))
		end := at + 12 + length
		if end > len(png) {
			return nil, logoChunkPastEnd
		}
		if crc32.ChecksumIEEE(png[at+4:end-4]) != binary.BigEndian.Uint32(png[end-4:]) {
			return nil, logoChunkChecksum
		}
		switch string(png[at+4 : at+8]) {
		case "IHDR":
			if at != len(pngSignature) {
				return nil, logoSecondHeader
			}
		case "IDAT":
			pixels = true
			packed = append(packed, png[at+8:end-4]...)
		case "IEND":
			if length != 0 {
				return nil, logoEndNotEmpty
			}
			if end != len(png) {
				return nil, logoAfterEnd
			}
			ended = true
		}
		at = end
	}
	if !ended {
		return nil, logoNoEnd
	}
	if !pixels {
		return nil, logoNoPixels
	}
	return packed, ""
}

// checkLogoPixels unpacks the pixels, no more than one byte over their size: 256 rows of a filter byte and the row. The read goes to the end
// of the data, where a cut stream and a wrong checksum show.
func checkLogoPixels(packed []byte, rowSize int) logoFault {
	unpack, err := zlib.NewReader(bytes.NewReader(packed))
	if err != nil {
		return logoBrokenPixels
	}
	rows, err := io.ReadAll(io.LimitReader(unpack, int64(rowSize*logoSide)+1))
	switch {
	case err != nil:
		return logoBrokenPixels
	case len(rows) < rowSize*logoSide:
		return logoPixelsShort
	case len(rows) > rowSize*logoSide:
		return logoPixelsLong
	}
	for at := 0; at < len(rows); at += rowSize {
		if rows[at] > 4 {
			return logoRowFilter
		}
	}
	return ""
}
