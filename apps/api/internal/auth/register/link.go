package register

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/store"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/clubjoin"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// link is what the registration page's context says about where the visitor came from (guestRegistrationClub): the club's
// name and, from a session link, the session's title and slug. Nothing about a guest, a player or a private contact.
type link struct {
	clubName     string
	club         pgtype.UUID
	sessionTitle *string
	sessionSlug  *string
}

// linkOf is guestRegistrationClub. A session link (`?session=`, the Register with ROTRA button of a session page, #689) must
// be this club's session with a live publication; it needs no code. Without one this is the club invite link, which needs the
// club's current code `k` (#712). An empty value counts as absent, as `|| null` makes it.
func linkOf(ctx context.Context, q *sqlcgen.Queries, clubText string, query url.Values) (link, error) {
	slug, code := query.Get("session"), query.Get("k")
	if slug == "" {
		club, err := clubjoin.RequireInvite(ctx, q, clubText, code)
		if err != nil {
			return link{}, err
		}
		return link{clubName: club.Name, club: club.ID}, nil
	}
	club, ok := clubjoin.ParseUUID(clubText)
	if !ok {
		return link{}, writes.Fail(httpapi.ErrNotFound, nil)
	}
	name, err := q.GetClubName(ctx, club)
	if errors.Is(err, pgx.ErrNoRows) {
		return link{}, writes.Fail(httpapi.ErrNotFound, nil)
	}
	if err != nil {
		return link{}, err
	}
	unavailable := writes.Fail(httpapi.ErrNotFound, map[string]string{"session": "This session link is not available."})
	// BL-69: no slug can contain NUL, and Postgres refuses NUL in text (a 500), so a slug with one is a session link that is
	// not available, as an unknown slug is, and is never sent to the query. A deliberate Go-only difference (2026-12-23).
	if strings.IndexByte(slug, 0) >= 0 {
		return link{}, unavailable
	}
	s, err := q.GetSessionForRegistration(ctx, slug)
	if errors.Is(err, pgx.ErrNoRows) {
		return link{}, unavailable
	}
	if err != nil {
		return link{}, err
	}
	// The club ids are compared as text, the way the TypeScript compares the path's with the stored one: a club id written in
	// capitals reaches the club above and is never this session's.
	if uuid.UUID(s.ClubID.Bytes).String() != clubText || s.PublicationState == "deleted" {
		return link{}, unavailable
	}
	title, public := s.Title, s.PublicSlug
	return link{clubName: name, club: club, sessionTitle: &title, sessionSlug: &public}, nil
}

// linkContext is what GET /api/register/{clubId} answers (guestRegistrationClub's return): the club's name and, from a session
// link, the session's title, its slug and its page's path. From a club link the three session keys are null.
type linkContext struct {
	ClubName       string  `json:"clubName"`
	SessionTitle   *string `json:"sessionTitle"`
	SessionSlug    *string `json:"sessionSlug"`
	SessionPageURL *string `json:"sessionPageUrl"`
}

// forPlayerApp refuses every request that is not from the Player app (the catalog's 404), before anything is counted.
func forPlayerApp(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if store.Audience(r.Header.Get(AppHeader)) != store.AudiencePlayer {
			httpapi.WriteError(w, httpapi.ErrNotFound, nil)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// get is GET /api/register/{clubId}: the registration page's context. In order: the app header (forPlayerApp, as the POST);
// the public-read budget (B-43, 300 a minute per address: a Go-only protection the TypeScript route lacks, BL-67); the link
// (linkOf, the same 404s as the POST's).
func (h *handlers) get(w http.ResponseWriter, r *http.Request) {
	where, err := linkOf(r.Context(), sqlcgen.New(h.pool), r.PathValue("clubId"), searchParams(r.URL.RawQuery))
	if err != nil {
		writes.Write(w, r, h.log, err)
		return
	}
	body := linkContext{ClubName: where.clubName, SessionTitle: where.sessionTitle, SessionSlug: where.sessionSlug}
	if where.sessionSlug != nil {
		page := "/s/" + encodeURIComponent(*where.sessionSlug)
		body.SessionPageURL = &page
	}
	httpapi.WriteJSON(w, http.StatusOK, body, httpapi.Private)
}

// encodeURIComponent is JavaScript's: every byte of the UTF-8 text is percent-encoded (uppercase hex) except the letters, the
// digits and - _ . ! ~ * ' ( ). Go's url.PathEscape and url.QueryEscape keep or encode a different set. A stored slug is
// [a-z0-9-] (queue_sessions_public_slug_check), so today it passes through unchanged.
func encodeURIComponent(s string) string {
	const hex = "0123456789ABCDEF"
	var b strings.Builder
	b.Grow(len(s))
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case 'A' <= c && c <= 'Z', 'a' <= c && c <= 'z', '0' <= c && c <= '9', strings.IndexByte("-_.!~*'()", c) >= 0:
			b.WriteByte(c)
		default:
			b.WriteByte('%')
			b.WriteByte(hex[c>>4])
			b.WriteByte(hex[c&15])
		}
	}
	return b.String()
}

// searchParams reads the query of the GET and the POST as the TypeScript route does (`new URL(request.url).searchParams`,
// the URL standard's application/x-www-form-urlencoded parser), not as url.ParseQuery does: only `&` separates pairs (a `;`
// is part of the value), `+` is a space, a `%` not followed by two hex digits stays as it is, and bytes that are not UTF-8 become U+FFFD. So
// `?session=friday-night;x`, `?session=bad%zz` and `?session=%FF` are session links that are not available, as in TypeScript,
// for the read and the registration alike (BL-66).
func searchParams(raw string) url.Values {
	v := url.Values{}
	for _, pair := range strings.Split(raw, "&") {
		if pair == "" {
			continue
		}
		name, value, _ := strings.Cut(pair, "=")
		v.Add(formDecode(name), formDecode(value))
	}
	return v
}

// formDecode is the parser's decoding of one name or value: `+` to a space, lenient percent-decoding, then UTF-8 decoding
// with U+FFFD for each byte that is not part of a valid sequence.
func formDecode(s string) string {
	b := make([]byte, 0, len(s))
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case c == '+':
			b = append(b, ' ')
		case c == '%' && i+2 < len(s) && isHex(s[i+1]) && isHex(s[i+2]):
			b = append(b, unhex(s[i+1])<<4|unhex(s[i+2]))
			i += 2
		default:
			b = append(b, c)
		}
	}
	if utf8.Valid(b) {
		return string(b)
	}
	var out strings.Builder
	for len(b) > 0 {
		r, n := utf8.DecodeRune(b)
		out.WriteRune(r)
		b = b[n:]
	}
	return out.String()
}

func isHex(c byte) bool {
	return '0' <= c && c <= '9' || 'a' <= c && c <= 'f' || 'A' <= c && c <= 'F'
}

func unhex(c byte) byte {
	switch {
	case c >= 'a':
		return c - 'a' + 10
	case c >= 'A':
		return c - 'A' + 10
	}
	return c - '0'
}
