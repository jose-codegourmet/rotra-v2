// Package pictures is the store of uploaded pictures: one bucket of any S3-compatible service, whose files are public under one address.
// Which service it is comes from the settings alone (config.Pictures); no address, bucket or region is written here.
package pictures

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/config"
)

// cacheControl is what every picture is stored with: a key is never written twice, so a browser may keep the file for a year.
const cacheControl = "max-age=31536000"

// ErrExists is Put on a key that already holds a file. The file is left as it was.
var ErrExists = errors.New("pictures: the key already holds a file")

// Store puts and deletes files in the bucket. It is safe for concurrent use.
type Store struct {
	client *minio.Client
	bucket string
	base   string // the public address, with no trailing slash
}

// New makes the store of complete settings. It calls nothing: a wrong key or bucket shows on the first Put or Delete.
func New(p config.Pictures) (*Store, error) {
	if !p.Set() {
		return nil, errors.New("pictures: the store is not configured")
	}
	endpoint, err := url.Parse(p.Endpoint)
	if err != nil {
		return nil, errors.New("pictures: the endpoint is no address")
	}
	client, err := minio.New(endpoint.Host, &minio.Options{
		Creds:  credentials.NewStaticV4(p.AccessKeyID, p.SecretAccessKey, ""),
		Secure: endpoint.Scheme == "https",
		Region: p.Region, // empty: the library asks the service for the bucket's region once
		// One try. A repeated Put whose first answer was lost would find its own file and answer ErrExists, and a request waits for a Delete.
		MaxRetries: 1,
	})
	if err != nil {
		return nil, fmt.Errorf("pictures: %w", err)
	}
	return &Store{client: client, bucket: p.Bucket, base: strings.TrimRight(p.PublicBase, "/")}, nil
}

// Open is New for the API's start: no settings, or settings that cannot work, leave the store off (nil) and say so in the log. A
// picture store never stops the API from starting.
func Open(p config.Pictures, log *slog.Logger) *Store {
	problem := p.Problem
	if p.Set() {
		s, err := New(p)
		if err == nil {
			return s
		}
		problem = err.Error()
	}
	if problem == "" {
		log.Info("ROTRA_PICTURES_S3_ENDPOINT is not set: the picture store is off")
	} else {
		log.Warn("the picture store is off: " + problem)
	}
	return nil
}

// Put stores a new file under key. It never replaces one: a key in use is ErrExists.
func (s *Store) Put(ctx context.Context, key, contentType string, data []byte) error {
	if !validKey(key) {
		return fmt.Errorf("pictures: %q is no key", key)
	}
	opts := minio.PutObjectOptions{ContentType: contentType, CacheControl: cacheControl, DisableMultipart: true}
	opts.SetMatchETagExcept("*") // If-None-Match: *
	_, err := s.client.PutObject(ctx, s.bucket, key, bytes.NewReader(data), int64(len(data)), opts)
	if err == nil {
		return nil
	}
	if minio.ToErrorResponse(err).StatusCode == http.StatusPreconditionFailed {
		return ErrExists
	}
	return fmt.Errorf("pictures: putting %s: %w", key, err)
}

// Delete removes the files of keys; one that is not there is no error. It tries every key and answers what failed.
func (s *Store) Delete(ctx context.Context, keys ...string) error {
	var failed []error
	for _, key := range keys {
		if err := s.client.RemoveObject(ctx, s.bucket, key, minio.RemoveObjectOptions{}); err != nil && minio.ToErrorResponse(err).Code != minio.NoSuchKey {
			failed = append(failed, fmt.Errorf("pictures: deleting %s: %w", key, err))
		}
	}
	return errors.Join(failed...)
}

// Address is the public address of key.
func (s *Store) Address(key string) string {
	parts := strings.Split(key, "/")
	for i, p := range parts {
		parts[i] = url.PathEscape(p)
	}
	return s.base + "/" + strings.Join(parts, "/")
}

// Key is the key of a public address of this store. Only an address exactly as Address writes it is one: a query, a fragment, a
// traversal, an escape that does not decode or a sibling of the public base (https://host/base-other) names no file here.
func (s *Store) Key(address string) (string, bool) {
	rest, ok := strings.CutPrefix(address, s.base+"/")
	if !ok {
		return "", false
	}
	key, err := url.PathUnescape(rest)
	if err != nil || !validKey(key) || s.Address(key) != address {
		return "", false
	}
	return key, true
}

// validKey is a relative path of plain segments: none empty, "." or "..", no backslash and no control character.
func validKey(key string) bool {
	if strings.ContainsFunc(key, func(r rune) bool { return r < ' ' || r == 0x7f || r == '\\' }) {
		return false
	}
	for _, part := range strings.Split(key, "/") {
		if part == "" || part == "." || part == ".." {
			return false
		}
	}
	return true
}
