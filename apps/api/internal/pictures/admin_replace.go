package pictures

import (
	"bytes"
	"context"
	"fmt"

	"github.com/minio/minio-go/v7"
)

// Replace stores a file under key, over one that is there. It is for a key that belongs to one record's id, where a file that is already
// there is an earlier try of the same upload (`upsert: true` in the TypeScript). Every other upload takes a new key and Put.
func (s *Store) Replace(ctx context.Context, key, contentType string, data []byte) error {
	if !validKey(key) {
		return fmt.Errorf("pictures: %q is no key", key)
	}
	opts := minio.PutObjectOptions{ContentType: contentType, CacheControl: cacheControl, DisableMultipart: true}
	if _, err := s.client.PutObject(ctx, s.bucket, key, bytes.NewReader(data), int64(len(data)), opts); err != nil {
		return fmt.Errorf("pictures: replacing %s: %w", key, err)
	}
	return nil
}
