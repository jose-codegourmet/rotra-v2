// Package testpg gives tests a real Postgres. It uses DATABASE_URL_TEST when set (CI service container);
// otherwise Main starts a throwaway container with `docker run` on a random localhost port and removes it
// and its volume afterwards. When neither is possible, Main prints why and still runs the package's tests: those
// that ask for a database fail with that reason, the others run as usual. Each test gets its own empty database from NewDatabase.
//
// A run that dies (go test's timeout, a panic, kill -9, Ctrl-C) never reaches that removal, so the container also
// ends itself: see watchdog. Nothing here ever looks for or removes another run's container.
package testpg

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const image = "postgres:16-alpine"

// ownerApp is the application_name of the connection that marks a container as in use.
const ownerApp = "testpg-owner"

// The container ends after ownerMisses checks in a row, ownerPoll apart, that find no owner: about 75 seconds, and
// under two minutes on a busy machine. It must stay longer than readyTimeout, the longest a live run may take to connect.
const (
	ownerPoll    = 5 * time.Second
	ownerMisses  = 15
	readyTimeout = 60 * time.Second
)

// watchdog is the container's main process; $1 is the seconds between checks and $2 the misses allowed. When it exits,
// Docker stops Postgres and, because of --rm, deletes the container and its volume. The test process holds one
// connection named ownerApp for as long as it lives, and the kernel closes it however the process dies. Only a query
// that succeeds and finds no owner is a miss: a failed one (Postgres starting, no free connection) says nothing.
const watchdog = `
docker-entrypoint.sh postgres &
pg=$!
misses=0
while [ "$misses" -lt "$2" ]; do
	sleep "$1"
	kill -0 "$pg" 2>/dev/null || exit 1
	owners=$(timeout 3 psql -U postgres -Atc "SELECT count(*) FROM pg_stat_activity WHERE application_name = '` + ownerApp + `'" 2>/dev/null) || continue
	if [ "$owners" = 0 ]; then misses=$((misses + 1)); else misses=0; fi
done
echo "testpg: the test run is gone, stopping"
`

var adminURL string

// startErr is why Main has no database; nil when it has one or never ran.
var startErr error

// Main is the body of TestMain: `func TestMain(m *testing.M) { testpg.Main(m) }`.
func Main(m *testing.M) {
	os.Exit(run(m))
}

func run(m *testing.M) int {
	if u := os.Getenv("DATABASE_URL_TEST"); u != "" {
		adminURL = u
		return m.Run()
	}
	c, err := startContainer(ownerPoll, ownerMisses)
	if err != nil {
		startErr = fmt.Errorf("no Postgres for tests (set DATABASE_URL_TEST or start docker): %w", err)
		fmt.Fprintln(os.Stderr, startErr)
		return m.Run()
	}
	defer c.stop()
	adminURL = c.url
	return m.Run()
}

// Available reports whether Main found a database.
func Available() bool { return adminURL != "" }

type container struct {
	url, name string
	dropOwner context.CancelFunc // closes the owner connection
}

// stop removes the container. -v: the image declares a volume for its data, which would stay behind.
func (c *container) stop() {
	c.dropOwner()
	_ = exec.Command("docker", "rm", "-f", "-v", c.name).Run()
}

// startContainer starts a Postgres that ends itself after misses checks in a row, poll apart, without its owner.
func startContainer(poll time.Duration, misses int) (*container, error) {
	if _, err := exec.LookPath("docker"); err != nil {
		return nil, fmt.Errorf("docker not found")
	}
	if out, err := exec.Command("docker", "info", "--format", "{{.ServerVersion}}").CombinedOutput(); err != nil {
		return nil, fmt.Errorf("docker daemon unavailable: %s", strings.TrimSpace(string(out)))
	}
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	name := "rotra-api-test-" + hex.EncodeToString(b)
	ownerCtx, dropOwner := context.WithCancel(context.Background())
	pg := &container{name: name, dropOwner: dropOwner}
	docker := exec.Command("docker", "run", "-d", "--rm", "--name", name,
		"-e", "POSTGRES_PASSWORD=test", "-p", "127.0.0.1::5432", image,
		"sh", "-c", watchdog, "testpg", fmt.Sprint(poll.Seconds()), fmt.Sprint(misses))
	// Its own process group: Ctrl-C between create and start would leave a container that never runs its watchdog.
	docker.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	out, err := docker.CombinedOutput()
	if err != nil {
		pg.stop() // a failed run can leave the created container
		return nil, fmt.Errorf("docker run %s: %s", image, strings.TrimSpace(string(out)))
	}
	portOut, err := exec.Command("docker", "port", name, "5432/tcp").Output()
	if err != nil {
		pg.stop()
		return nil, fmt.Errorf("docker port: %w", err)
	}
	line := strings.Fields(string(portOut))[0] // 127.0.0.1:49153
	u := "postgres://postgres:test@" + line + "/postgres?sslmode=disable"
	ready, cancelReady := context.WithTimeout(ownerCtx, readyTimeout)
	defer cancelReady()
	for {
		ctx, cancel := context.WithTimeout(ready, 2*time.Second)
		c, err := pgx.Connect(ctx, u)
		cancel()
		if err == nil {
			// The image restarts once during init; require two good pings in a row.
			ok := c.Ping(ready) == nil
			_ = c.Close(context.Background())
			if ok {
				time.Sleep(500 * time.Millisecond)
				owner, err := connectOwner(ready, u)
				if err == nil {
					go holdOwner(ownerCtx, u, owner)
					pg.url = u
					return pg, nil
				}
			}
		}
		if ready.Err() != nil {
			pg.stop()
			return nil, fmt.Errorf("postgres did not become ready")
		}
		time.Sleep(300 * time.Millisecond)
	}
}

func connectOwner(ctx context.Context, u string) (*pgx.Conn, error) {
	cfg, err := pgx.ParseConfig(u)
	if err != nil {
		return nil, err
	}
	cfg.RuntimeParams["application_name"] = ownerApp
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	return pgx.ConnectConfig(ctx, cfg)
}

// holdOwner keeps the owner connection open until ctx ends, and replaces it if it breaks while the run goes on.
func holdOwner(ctx context.Context, u string, c *pgx.Conn) {
	for {
		select {
		case <-ctx.Done():
			if c != nil {
				_ = c.Close(context.Background())
			}
			return
		case <-time.After(ownerPoll):
		}
		if c != nil {
			pingCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
			err := c.Ping(pingCtx)
			cancel()
			if err == nil || ctx.Err() != nil {
				continue
			}
			_ = c.Close(context.Background())
		}
		c, _ = connectOwner(ctx, u)
	}
}

// NewDatabase creates an empty database and returns its URL; it is dropped when the test ends.
func NewDatabase(t testing.TB) string {
	t.Helper()
	if startErr != nil {
		t.Fatal(startErr)
	}
	if adminURL == "" {
		t.Fatal("no Postgres for tests: testpg.Main never ran; the package needs func TestMain(m *testing.M) { testpg.Main(m) }")
	}
	ctx := context.Background()
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	name := "t_" + hex.EncodeToString(b)
	admin, err := pgx.Connect(ctx, adminURL)
	if err != nil {
		t.Fatalf("connect admin: %v", err)
	}
	defer func() { _ = admin.Close(ctx) }()
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatalf("create database: %v", err)
	}
	t.Cleanup(func() {
		c, err := pgx.Connect(context.Background(), adminURL)
		if err != nil {
			return
		}
		defer func() { _ = c.Close(context.Background()) }()
		_, _ = c.Exec(context.Background(), "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)")
	})
	u, err := url.Parse(adminURL)
	if err != nil {
		t.Fatalf("parse url: %v", err)
	}
	u.Path = "/" + name
	return u.String()
}

// MigrationFiles lists the Prisma migration.sql files in apply order.
func MigrationFiles() ([]string, error) {
	_, file, _, _ := runtime.Caller(0)
	root := filepath.Join(filepath.Dir(file), "..", "..", "..", "..", "packages", "db", "prisma", "migrations")
	files, err := filepath.Glob(filepath.Join(root, "*", "migration.sql"))
	if err != nil {
		return nil, err
	}
	sort.Strings(files)
	return files, nil
}

// ApplyMigrations runs every Prisma migration, in order, on the (throwaway) database at dsn.
func ApplyMigrations(t testing.TB, dsn string) {
	t.Helper()
	files, err := MigrationFiles()
	if err != nil || len(files) == 0 {
		t.Fatalf("no migrations found: %v", err)
	}
	ctx := context.Background()
	c, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer func() { _ = c.Close(ctx) }()
	// Supabase provides these roles; the migrations revoke from and grant to them. Roles are cluster-wide,
	// so another package's test may have created them already.
	for _, role := range []string{"anon", "authenticated", "service_role"} {
		var pgErr *pgconn.PgError
		if _, err := c.Exec(ctx, "CREATE ROLE "+role+" NOLOGIN"); err != nil &&
			(!errors.As(err, &pgErr) || (pgErr.Code != "42710" && pgErr.Code != "23505")) {
			t.Fatalf("create role %s: %v", role, err)
		}
	}
	for _, f := range files {
		sql, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		// No arguments: pgx uses the simple protocol, which allows many statements per call.
		if _, err := c.Exec(ctx, string(sql)); err != nil {
			t.Fatalf("migration %s: %v", filepath.Base(filepath.Dir(f)), err)
		}
	}
}

// NewMigratedPool creates an empty database, applies every migration and opens a pool of up to maxConns
// connections on it. The pool is closed and the database dropped when the test ends.
func NewMigratedPool(t testing.TB, maxConns int32) *pgxpool.Pool {
	t.Helper()
	dsn := NewDatabase(t)
	ApplyMigrations(t, dsn)
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatalf("parse dsn: %v", err)
	}
	cfg.MaxConns = maxConns
	pool, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		t.Fatalf("open pool: %v", err)
	}
	t.Cleanup(pool.Close)
	return pool
}
