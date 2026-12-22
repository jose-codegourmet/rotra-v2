package adminwrites_test

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/signedin"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// A-CLUB-PRICE, PATCH /api/clubs/{clubId}/price (apps/admin/src/app/api/clubs/[clubId]/price/route.ts and setClubPricing in
// packages/db/src/admin/clubs.ts). Plain Go tests: there is no capture of this Route Handler, so the expected values are
// read from the TypeScript.

const (
	// lahug (clubname_race_test.go) is paid 150000 / 1500000 at revision 3.
	freeBirds    = "d1000000-0000-4000-8000-000000000002" // free, keeps 100000 / 1000000, revision 1
	ownerAccount = "ad000000-0000-4000-8000-000000000001" // the owner's admin account (clubs.seed.sql)
	priceCommand = "c2000000-0000-4000-8000-000000000901"
	invalidBody  = `{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"price":"%s"}}}`
	notFound     = `{"error":{"code":"not_found","message":"Not found."}}`
	conflictBody = `{"error":{"code":"conflict","message":"This changed since you loaded it. Refresh and try again."}}`
)

func patchPrice(t *testing.T, e *writetest.Env, club, body string) (int, string) {
	t.Helper()
	w := e.Do(writetest.Request{Method: "PATCH", Path: "/api/clubs/" + club + "/price", App: "admin", Bearer: e.AdminPass(t, owner), Body: body})
	return w.Code, strings.TrimSpace(w.Body.String())
}

func priceBody(command, revision, price string) string {
	return `{"sourceCommandId":"` + command + `","expectedRevision":"` + revision + `","price":` + price + `}`
}

type storedPrice struct {
	Pricing         string
	Monthly, Yearly *int32
	Revision        int64
}

func clubPrice(t *testing.T, e *writetest.Env, club string) storedPrice {
	t.Helper()
	var p storedPrice
	if err := e.Pool.QueryRow(e.Ctx, `SELECT license_pricing::text, license_monthly_minor, license_yearly_minor, revision FROM clubs WHERE id = $1`, club).
		Scan(&p.Pricing, &p.Monthly, &p.Yearly, &p.Revision); err != nil {
		t.Fatal(err)
	}
	return p
}

func i32(v int32) *int32 { return &v }

func samePrice(a, b storedPrice) bool {
	eq := func(x, y *int32) bool { return x == nil && y == nil || x != nil && y != nil && *x == *y }
	return a.Pricing == b.Pricing && eq(a.Monthly, b.Monthly) && eq(a.Yearly, b.Yearly) && a.Revision == b.Revision
}

func priceEvents(t *testing.T, e *writetest.Env) int {
	return count(t, e, `SELECT count(*) FROM admin_audit_events WHERE action = 'club.price_changed'`)
}

// directoryAnswer is what GET /api/clubs/{clubId} sends for the club: the answer of a price change.
func directoryAnswer(t *testing.T, e *writetest.Env, club string) string {
	t.Helper()
	var id pgtype.UUID
	if err := id.Scan(club); err != nil {
		t.Fatal(err)
	}
	rows, err := signedin.ReadAdminClubDirectory(e.Ctx, sqlcgen.New(e.Pool), id)
	if err != nil || len(rows) != 1 {
		t.Fatalf("directory: %v %d", err, len(rows))
	}
	raw, err := json.Marshal(struct {
		Club signedin.AdminClub `json:"club"`
	}{rows[0]})
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestClubPriceValidation(t *testing.T) {
	e, reset := clubsEnv(t)
	pair := strings.Replace(invalidBody, "%s", "Enter a monthly and yearly price.", 1)
	discount := strings.Replace(invalidBody, "%s", "The yearly price must be less than 12 months.", 1)
	for _, tc := range []struct{ name, club, body, want string }{
		{"no amounts", lahug, priceBody(priceCommand, "3", `{"pricing":"paid"}`), pair},
		{"no price at all reads paid", lahug, `{"sourceCommandId":"` + priceCommand + `","expectedRevision":"3"}`, pair},
		{"a price that is not an object", lahug, priceBody(priceCommand, "3", `"free"`), pair},
		{"amounts as text", lahug, priceBody(priceCommand, "3", `{"pricing":"paid","monthly":"150000","yearly":"1500000"}`), pair},
		{"a fraction of a centavo", lahug, priceBody(priceCommand, "3", `{"pricing":"paid","monthly":150000.5,"yearly":1500000}`), pair},
		{"zero monthly", lahug, priceBody(priceCommand, "3", `{"pricing":"paid","monthly":0,"yearly":1500000}`), pair},
		{"negative yearly", lahug, priceBody(priceCommand, "3", `{"pricing":"paid","monthly":150000,"yearly":-1}`), pair},
		{"beyond a safe integer", lahug, priceBody(priceCommand, "3", `{"pricing":"paid","monthly":9007199254740992,"yearly":1}`), pair},
		{"yearly at twelve months", lahug, priceBody(priceCommand, "3", `{"pricing":"paid","monthly":150000,"yearly":1800000}`), discount},
		{"yearly above twelve months", lahug, priceBody(priceCommand, "3", `{"pricing":"paid","monthly":150000,"yearly":2000000}`), discount},
		// validatePricing runs before the club is looked up
		{"an unknown club with a bad price", "d1000000-0000-4000-8000-0000000000ff", priceBody(priceCommand, "3", `{"pricing":"paid"}`), pair},
		{"a body that is not JSON", lahug, `nope`, `{"error":{"code":"invalid","message":"Check the details and try again."}}`},
		{"an array body", lahug, `[]`, `{"error":{"code":"invalid","message":"Check the details and try again."}}`},
		{"a revision that is not a whole number", lahug, priceBody(priceCommand, "three", `{"pricing":"paid","monthly":150000,"yearly":1500000}`),
			`{"error":{"code":"invalid","message":"Check the details and try again.","fields":{"revision":"Expected a whole-number revision."}}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			reset()
			before := clubPrice(t, e, lahug)
			code, body := patchPrice(t, e, tc.club, tc.body)
			if code != 422 || body != tc.want {
				t.Errorf("got %d %s, want 422 %s", code, body, tc.want)
			}
			if after := clubPrice(t, e, lahug); !samePrice(before, after) {
				t.Errorf("price changed: %+v -> %+v", before, after)
			}
			if n := priceEvents(t, e); n != 0 {
				t.Errorf("%d audit events", n)
			}
		})
	}
}

// The club ID is checked first (36 hex digits or dashes, else not_found, before the body is read); 36 such characters
// that are no UUID, an unknown club and a command ID that is no UUID are not_found too.
func TestClubPriceNotFound(t *testing.T) {
	e, reset := clubsEnv(t)
	good := `{"pricing":"paid","monthly":150000,"yearly":1400000}`
	for _, tc := range []struct{ name, club, body string }{
		{"a short id", "nope", priceBody(priceCommand, "3", good)},
		{"a short id with no body", "nope", ``},
		{"a 36-character id with other letters", strings.Repeat("z", 36), `nope`},
		{"36 dashes", strings.Repeat("-", 36), priceBody(priceCommand, "3", good)},
		{"an unknown club", "d1000000-0000-4000-8000-0000000000ff", priceBody(priceCommand, "3", good)},
		{"a command id that is no UUID", lahug, priceBody("nope", "3", good)},
		{"no command id", lahug, `{"expectedRevision":"3","price":` + good + `}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			reset()
			code, body := patchPrice(t, e, tc.club, tc.body)
			if code != 404 || body != notFound {
				t.Errorf("got %d %s, want 404 %s", code, body, notFound)
			}
			if n := priceEvents(t, e); n != 0 {
				t.Errorf("%d audit events", n)
			}
		})
	}
}

func TestClubPriceRevisionConflict(t *testing.T) {
	e, _ := clubsEnv(t)
	before := clubPrice(t, e, lahug)
	code, body := patchPrice(t, e, lahug, priceBody(priceCommand, "2", `{"pricing":"paid","monthly":200000,"yearly":2000000}`))
	if code != 409 || body != conflictBody {
		t.Errorf("got %d %s", code, body)
	}
	if after := clubPrice(t, e, lahug); !samePrice(before, after) {
		t.Errorf("price changed: %+v -> %+v", before, after)
	}
	if n := priceEvents(t, e); n != 0 {
		t.Errorf("%d audit events", n)
	}
}

type priceAudit struct {
	Actor, Target, TargetType, Command string
	Metadata                           map[string]any
}

func readPriceAudit(t *testing.T, e *writetest.Env) priceAudit {
	t.Helper()
	var a priceAudit
	var raw []byte
	if err := e.Pool.QueryRow(e.Ctx, `SELECT actor_admin_id::text, target_id, target_type, source_command_id::text, metadata FROM admin_audit_events WHERE action = 'club.price_changed'`).
		Scan(&a.Actor, &a.Target, &a.TargetType, &a.Command, &raw); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &a.Metadata); err != nil {
		t.Fatal(err)
	}
	return a
}

func metadataJSON(t *testing.T, m map[string]any) string {
	t.Helper()
	raw, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

// A paid price replaces both amounts, counts the revision, records club.price_changed with the before and after price,
// adds a club live event, and answers the club as the directory reads it.
func TestClubPriceSavesAPaidPrice(t *testing.T) {
	e, _ := clubsEnv(t)
	events := count(t, e, `SELECT count(*) FROM live_update_events WHERE club_id = $1 AND kind = 'club'`, lahug)
	code, body := patchPrice(t, e, lahug, priceBody(priceCommand, "3", `{"pricing":"paid","monthly":200000,"yearly":2000000}`))
	if code != 200 {
		t.Fatalf("got %d %s", code, body)
	}
	if want := (storedPrice{"paid", i32(200000), i32(2000000), 4}); !samePrice(clubPrice(t, e, lahug), want) {
		t.Errorf("stored %+v", clubPrice(t, e, lahug))
	}
	if want := directoryAnswer(t, e, lahug); body != want {
		t.Errorf("answer %s\nwant   %s", body, want)
	}
	var answer struct {
		Club struct {
			ID, LicensePricing, Revision  string
			LicenseMonthly, LicenseYearly struct {
				AmountMinor int
				Currency    string
			}
		}
	}
	if err := json.Unmarshal([]byte(body), &answer); err != nil {
		t.Fatal(err)
	}
	if c := answer.Club; c.ID != lahug || c.LicensePricing != "paid" || c.Revision != "4" || c.LicenseMonthly.AmountMinor != 200000 || c.LicenseYearly.AmountMinor != 2000000 {
		t.Errorf("answer club %+v", c)
	}
	a := readPriceAudit(t, e)
	if a.Actor != ownerAccount || a.Target != lahug || a.TargetType != "club" || a.Command != priceCommand {
		t.Errorf("audit %+v", a)
	}
	want := `{"after":{"monthlyMinor":200000,"pricing":"paid","yearlyMinor":2000000},"before":{"monthlyMinor":150000,"pricing":"paid","yearlyMinor":1500000}}`
	if got := metadataJSON(t, a.Metadata); got != want {
		t.Errorf("metadata %s\nwant     %s", got, want)
	}
	if n := count(t, e, `SELECT count(*) FROM live_update_events WHERE club_id = $1 AND kind = 'club'`, lahug); n != events+1 {
		t.Errorf("%d club events, want %d", n, events+1)
	}
}

// Switching to Free keeps the last paid amounts, so switching back starts from them; the amounts sent are ignored.
func TestClubPriceFreeKeepsTheLastPaidAmounts(t *testing.T) {
	e, _ := clubsEnv(t)
	code, body := patchPrice(t, e, lahug, priceBody(priceCommand, "3", `{"pricing":"free","monthly":1,"yearly":999999999}`))
	if code != 200 {
		t.Fatalf("got %d %s", code, body)
	}
	if want := (storedPrice{"free", i32(150000), i32(1500000), 4}); !samePrice(clubPrice(t, e, lahug), want) {
		t.Errorf("stored %+v", clubPrice(t, e, lahug))
	}
	if want := directoryAnswer(t, e, lahug); body != want {
		t.Errorf("answer %s\nwant   %s", body, want)
	}
	want := `{"after":{"monthlyMinor":150000,"pricing":"free","yearlyMinor":1500000},"before":{"monthlyMinor":150000,"pricing":"paid","yearlyMinor":1500000}}`
	if got := metadataJSON(t, readPriceAudit(t, e).Metadata); got != want {
		t.Errorf("metadata %s\nwant     %s", got, want)
	}
	// and back to paid from Free
	code, body = patchPrice(t, e, lahug, priceBody("c2000000-0000-4000-8000-000000000902", "4", `{"pricing":"paid","monthly":150000,"yearly":1500000}`))
	if code != 200 {
		t.Fatalf("back to paid: %d %s", code, body)
	}
	if want := (storedPrice{"paid", i32(150000), i32(1500000), 5}); !samePrice(clubPrice(t, e, lahug), want) {
		t.Errorf("stored %+v", clubPrice(t, e, lahug))
	}
}

// A club that never had paid amounts records them as null.
func TestClubPriceAuditOfAClubWithNoAmounts(t *testing.T) {
	e, _ := clubsEnv(t)
	e.Exec(t, `UPDATE clubs SET license_monthly_minor = NULL, license_yearly_minor = NULL WHERE id = $1`, freeBirds)
	code, body := patchPrice(t, e, freeBirds, priceBody(priceCommand, "1", `{"pricing":"free"}`))
	if code != 200 {
		t.Fatalf("got %d %s", code, body)
	}
	if want := (storedPrice{"free", nil, nil, 2}); !samePrice(clubPrice(t, e, freeBirds), want) {
		t.Errorf("stored %+v", clubPrice(t, e, freeBirds))
	}
	want := `{"after":{"monthlyMinor":null,"pricing":"free","yearlyMinor":null},"before":{"monthlyMinor":null,"pricing":"free","yearlyMinor":null}}`
	if got := metadataJSON(t, readPriceAudit(t, e).Metadata); got != want {
		t.Errorf("metadata %s\nwant     %s", got, want)
	}
	if want := directoryAnswer(t, e, freeBirds); body != want {
		t.Errorf("answer %s\nwant   %s", body, want)
	}
}

// A repeat of the same command ID returns the club without changes: no revision check, no second event. The price is
// still checked first.
func TestClubPriceRepeatOfTheSameCommand(t *testing.T) {
	e, _ := clubsEnv(t)
	first := priceBody(priceCommand, "3", `{"pricing":"paid","monthly":200000,"yearly":2000000}`)
	if code, body := patchPrice(t, e, lahug, first); code != 200 {
		t.Fatalf("first: %d %s", code, body)
	}
	stored := clubPrice(t, e, lahug)
	for _, again := range []string{first, priceBody(priceCommand, "1", `{"pricing":"free"}`)} {
		code, body := patchPrice(t, e, lahug, again)
		if code != 200 || body != directoryAnswer(t, e, lahug) {
			t.Errorf("repeat %s: %d %s", again, code, body)
		}
		if now := clubPrice(t, e, lahug); !samePrice(stored, now) {
			t.Errorf("repeat changed the price: %+v -> %+v", stored, now)
		}
	}
	if n := priceEvents(t, e); n != 1 {
		t.Errorf("%d audit events", n)
	}
	pair := strings.Replace(invalidBody, "%s", "Enter a monthly and yearly price.", 1)
	if code, body := patchPrice(t, e, lahug, priceBody(priceCommand, "4", `{"pricing":"paid"}`)); code != 422 || body != pair {
		t.Errorf("repeat with a bad price: %d %s", code, body)
	}
	// The lookup is by command ID alone: the command repeated on another club answers that other club unchanged too.
	other := clubPrice(t, e, freeBirds)
	code, body := patchPrice(t, e, freeBirds, priceBody(priceCommand, "1", `{"pricing":"paid","monthly":100000,"yearly":1000000}`))
	if code != 200 || body != directoryAnswer(t, e, freeBirds) {
		t.Errorf("repeat on another club: %d %s", code, body)
	}
	if now := clubPrice(t, e, freeBirds); !samePrice(other, now) {
		t.Errorf("the other club changed: %+v -> %+v", other, now)
	}
}
