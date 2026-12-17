package queuewrites_test

import (
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// TestDiscountGolden replays one player's discount on payments (#1215): the discount route, and the discounted amount due in a
// paid tick, Mark all paid, a session refund, Approve and Reject and refund. Its GET .../payments steps need the read routes.
func TestDiscountGolden(t *testing.T) { writetest.Replay(t, "testdata", "discount", buildWithReads) }
