package queuewrites_test

import (
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// TestOtherSessionGolden replays the warning asked before an add or a confirm (one session at a time, D-2026-11-29-02): POST
// /api/sessions/{id}/roster/other-session answers only other_club, own_club or null. Cases from gen-writes-queue-onesession-cases.py, which
// also appends the `os_` cases of the add, batch, confirm, match, court fill and join groups.
func TestOtherSessionGolden(t *testing.T) { writetest.Replay(t, "testdata", "othersession", build) }
