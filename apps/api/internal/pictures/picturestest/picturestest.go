// Package picturestest gives tests a real S3-compatible bucket: a throwaway SeaweedFS container on a random localhost port. It is
// started by the test that needs it and removed with its volume when that test ends. Without docker the test fails with the reason.
package picturestest

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"io"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/config"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures"
)

// serverImage refuses a second put on a key (If-None-Match: *) and checks the credentials; TestStoreOnARealBucket holds it to both.
const serverImage = "chrislusf/seaweedfs:3.97@sha256:bb05d66d2963b1cc48073190781c3dd29e2c4c88a2ae2986bf58e38c86d89c6e"

// The credentials exist only inside the container.
const (
	accessKey = "test-access-key"
	secretKey = "test-secret-key"
	identity  = `{"identities":[{"name":"test","credentials":[{"accessKey":"` + accessKey + `","secretKey":"` + secretKey + `"}],"actions":["Admin","Read","Write","List","Tagging"]}]}`
)

// Bucket is an empty bucket and the store on it.
type Bucket struct {
	Store    *pictures.Store
	Settings config.Pictures
	client   *minio.Client
}

// Object is a stored file as the bucket serves it.
type Object struct {
	Data                      string
	ContentType, CacheControl string
}

// Start runs the container for the length of the test.
func Start(t testing.TB) *Bucket {
	t.Helper()
	if _, err := exec.LookPath("docker"); err != nil {
		t.Fatal("no picture bucket for tests: docker not found")
	}
	if out, err := exec.Command("docker", "info", "--format", "{{.ServerVersion}}").CombinedOutput(); err != nil {
		t.Fatalf("no picture bucket for tests: docker daemon unavailable: %s", strings.TrimSpace(string(out)))
	}
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	name := "rotra-api-pictures-test-" + hex.EncodeToString(b)
	// Registered first, so a run that fails half way leaves nothing behind either. -v: the image declares a volume for its data, which would stay behind.
	t.Cleanup(func() { _ = exec.Command("docker", "rm", "-f", "-v", name).Run() })
	// The Hashicorp raft elects the lone master at once; the default one takes over 20 seconds.
	out, err := exec.Command("docker", "run", "-d", "--rm", "--name", name, "-e", "S3_IDENTITY="+identity, "-p", "127.0.0.1::8333", "--entrypoint", "sh", serverImage,
		"-c", `printf %s "$S3_IDENTITY" >/tmp/s3.json && exec weed server -dir=/tmp -ip=127.0.0.1 -ip.bind=0.0.0.0 -master.raftHashicorp -s3 -s3.config=/tmp/s3.json`).CombinedOutput()
	if err != nil {
		t.Fatalf("no picture bucket for tests: docker run %s: %s", serverImage, strings.TrimSpace(string(out)))
	}
	port, err := exec.Command("docker", "port", name, "8333/tcp").Output()
	if err != nil || len(strings.Fields(string(port))) == 0 {
		t.Fatalf("docker port: %q %v", port, err)
	}
	host := strings.Fields(string(port))[0] // 127.0.0.1:49153
	bucket := &Bucket{Settings: config.Pictures{
		Endpoint: "http://" + host, Bucket: "test-pictures", AccessKeyID: accessKey, SecretAccessKey: secretKey, PublicBase: "https://pictures.test/files",
	}}
	if bucket.client, err = minio.New(host, &minio.Options{Creds: credentials.NewStaticV4(accessKey, secretKey, ""), MaxRetries: 1}); err != nil {
		t.Fatal(err)
	}
	if bucket.Store, err = pictures.New(bucket.Settings); err != nil {
		t.Fatal(err)
	}
	bucket.waitReady(t)
	return bucket
}

// waitReady makes the bucket and waits until it takes and returns a file: the S3 port answers before the storage behind it does.
func (b *Bucket) waitReady(t testing.TB) {
	t.Helper()
	const probe = "ready"
	deadline := time.Now().Add(60 * time.Second)
	for {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		exists, err := b.client.BucketExists(ctx, b.Settings.Bucket)
		if err == nil && !exists {
			err = b.client.MakeBucket(ctx, b.Settings.Bucket, minio.MakeBucketOptions{})
		}
		if err == nil {
			_, err = b.client.PutObject(ctx, b.Settings.Bucket, probe, strings.NewReader(probe), int64(len(probe)), minio.PutObjectOptions{})
		}
		if err == nil {
			err = b.client.RemoveObject(ctx, b.Settings.Bucket, probe, minio.RemoveObjectOptions{})
		}
		cancel()
		if err == nil {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("the picture bucket did not become ready: %v", err)
		}
		time.Sleep(300 * time.Millisecond)
	}
}

// Put stores a file and returns its public address.
func (b *Bucket) Put(t testing.TB, key string) string {
	t.Helper()
	if err := b.Store.Put(context.Background(), key, "image/webp", []byte("picture "+key)); err != nil {
		t.Fatal(err)
	}
	return b.Store.Address(key)
}

// Get reads a file past the store; ok is false when the bucket has none under key.
func (b *Bucket) Get(t testing.TB, key string) (got Object, ok bool) {
	t.Helper()
	obj, err := b.client.GetObject(context.Background(), b.Settings.Bucket, key, minio.GetObjectOptions{})
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = obj.Close() }()
	data, err := io.ReadAll(obj)
	if minio.ToErrorResponse(err).Code == minio.NoSuchKey {
		return Object{}, false
	}
	if err != nil {
		t.Fatalf("reading %s: %v", key, err)
	}
	info, err := obj.Stat()
	if err != nil {
		t.Fatal(err)
	}
	return Object{Data: string(data), ContentType: info.ContentType, CacheControl: info.Metadata.Get("Cache-Control")}, true
}

// Keys lists the keys of every file in the bucket, past the store.
func (b *Bucket) Keys(t testing.TB) []string {
	t.Helper()
	keys := []string{}
	for obj := range b.client.ListObjects(context.Background(), b.Settings.Bucket, minio.ListObjectsOptions{Recursive: true}) {
		if obj.Err != nil {
			t.Fatalf("listing the bucket: %v", obj.Err)
		}
		keys = append(keys, obj.Key)
	}
	return keys
}
