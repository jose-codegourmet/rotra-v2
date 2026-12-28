package testpg

import (
	"context"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

// TestContainerEndsWithItsOwner starts a second container with a twelve-second limit: it must outlive that limit while
// the owner connection is open, and be gone with its volume once the connection is closed.
func TestContainerEndsWithItsOwner(t *testing.T) {
	if os.Getenv("DATABASE_URL_TEST") != "" {
		t.Skip("DATABASE_URL_TEST is set: testpg starts no container")
	}
	t.Parallel()
	pg, err := startContainer(time.Second, 12)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pg.stop)
	out, err := exec.Command("docker", "inspect", "-f", "{{range .Mounts}}{{.Name}}{{end}}", pg.name).Output()
	volume := strings.TrimSpace(string(out))
	if err != nil || volume == "" {
		t.Fatalf("no volume found: %q %v", out, err)
	}

	time.Sleep(15 * time.Second)
	ctx := context.Background()
	c, err := pgx.Connect(ctx, pg.url)
	if err != nil {
		t.Fatalf("the container ended while its owner was connected: %v", err)
	}
	_ = c.Close(ctx)

	pg.dropOwner()
	deadline := time.Now().Add(90 * time.Second)
	for _, args := range [][]string{{"inspect", pg.name}, {"volume", "inspect", volume}} {
		for exec.Command("docker", args...).Run() == nil {
			if time.Now().After(deadline) {
				t.Fatalf("docker %s still finds it 90 seconds after the owner went", strings.Join(args, " "))
			}
			time.Sleep(200 * time.Millisecond)
		}
	}
}
