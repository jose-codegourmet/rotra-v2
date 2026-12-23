package google

import (
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestLevelLabelAndInitialsFollowTheTypeScript(t *testing.T) {
	for in, want := range map[string]string{"beginner_low": "Beginner Low", "advanced_high": "Advanced High", "intermediate_mid": "Intermediate Mid"} {
		if got := levelLabel(in); got != want {
			t.Errorf("levelLabel(%q) = %q, want %q", in, got, want)
		}
	}
	for in, want := range map[string]string{"Lahug Smash Club": "LS", "  cebu   birdie  club ": "CB", "Solo": "S", "": "", "Ñandú Club": "ÑC"} {
		if got := initials(in); got != want {
			t.Errorf("initials(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestReadOwnDetailsReadsAnythingMalformedAsNotEntered(t *testing.T) {
	d := readOwnDetails([]byte(`{"playingStyle":"Net","experienceMonths":14,"experienceRecordedAt":"2026-05-01T00:00:00.000Z","socialLinks":{"facebook":"f","instagram":3}}`))
	if d.style != "Net" || d.months == nil || *d.months != 14 || d.recordedAt == nil || !d.recordedAt.Equal(time.Date(2026, 5, 1, 0, 0, 0, 0, time.UTC)) {
		t.Fatalf("%+v", d)
	}
	if !reflect.DeepEqual(d.links, map[string]string{"facebook": "f", "instagram": "", "youtube": "", "linkedin": ""}) {
		t.Fatalf("links %v", d.links)
	}
	for _, bad := range []string{``, `null`, `[]`, `"x"`, `{"experienceMonths":1.5,"experienceRecordedAt":"nope","socialLinks":[]}`, `{"playingStyle":7}`} {
		d := readOwnDetails([]byte(bad))
		if d.style != "" || d.months != nil || d.recordedAt != nil {
			t.Errorf("%q read as %+v", bad, d)
		}
	}
}

// TestSafeReturnPath checks the rule against the TypeScript's own answers: every expected value is what
// safeReturnPath in packages/db/src/auth/google-oauth.ts answered in Node 24 (new URL against https://rotra.local:
// dot segments, %2e, tabs and newlines, trailing controls, the encode sets of the path and the query, the hash
// dropped, an authority that only appears once a tab is removed, and the length in UTF-16 code units).
func TestSafeReturnPath(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"/me?x=1&y=2", "/me?x=1&y=2"},
		{"/", "/"},
		{"/a/b", "/a/b"},
		{"/api", "/api"},
		{"", "/login"},
		{"//x", "/login"},
		{"/\\x", "/login"},
		{"/api/x", "/login"},
		{"x", "/login"},
		{"http://x", "/login"},
		{"/me/../api/x", "/login"},
		{"/./api/x", "/login"},
		{"/me/%2e%2e/api/x", "/login"},
		{"/me/%2E%2E/api/x", "/login"},
		{"/me/.%2e/api/x", "/login"},
		{"/me/%2e./api/x", "/login"},
		{"/a/b/../../api/x", "/login"},
		{"/../api/x", "/login"},
		{"/%2e/api/x", "/login"},
		{"/%2E/api/", "/login"},
		{"/me/..?/api/x", "/?/api/x"},
		{"/a/..", "/"},
		{"/a/.", "/a/"},
		{"/a/./b", "/a/b"},
		{"/a/../b", "/b"},
		{"/a/b/../c/./d", "/a/c/d"},
		{"/..", "/"},
		{"/.", "/"},
		{"/../..", "/"},
		{"/a/%2e%2e", "/login"},
		{"/a/%2e", "/login"},
		{"/api/..", "/"},
		{"/api/.", "/login"},
		{"/a/../api", "/api"},
		{"/api/../me", "/me"},
		{"/apix/../api", "/api"},
		{"/a/...", "/a/..."},
		{"/a/.../b", "/a/.../b"},
		{"/a/.b", "/a/.b"},
		{"/a/b.", "/a/b."},
		{"/.//evil", "//evil"},
		{"/./evil", "/evil"},
		{"/a/..//evil", "//evil"},
		{"/api/", "/login"},
		{"/api?x", "/api?x"},
		{"/api#x", "/api"},
		// Stricter than the TypeScript on purpose (owner's decision, December 23, 2026): every spelling of a path under
		// /api/ falls back, once decoded, with a backslash as "/", slashes collapsed, dot segments resolved and case ignored.
		{"/API/x", "/login"},
		{"/%61pi/x", "/login"},
		{"/%41PI/x", "/login"},
		{"/a%70i/x", "/login"},
		{"/api%2Fx", "/login"},
		{"/api%2fx", "/login"},
		{"/ap%69/", "/login"},
		{"/me/../%61pi/x", "/login"},
		{"/me/%2e%2e/%61pi/x", "/login"},
		{"/x/..%2fapi/x", "/login"},
		{"/x%2f..%2fapi%2fx", "/login"},
		{"/%2561pi/x", "/login"},
		{"/%252561pi/x", "/login"},
		{"/api%5cx", "/login"},
		{"/%2fapi/x", "/login"},
		{"/.//api/x", "/login"},
		{"/a/..//api/x", "/login"},
		{"/%61pi%2f", "/login"},
		{"/%61pi", "/login"},
		{"/%61pix/y", "/login"},
		{"/me/%61pi/x", "/login"},
		{"/api%zz/x", "/login"},
		// An empty segment before ".." counts, as in the URL parser: `/api//../x` is `/api/x`.
		{"/api//../x", "/login"},
		{"/api%2F%2F..%2Fx", "/login"},
		{"/%61pi//..%2Fx", "/login"},
		{"/api%2F/..%2Fx", "/login"},
		{"/%61pi%2F%2F..%2Fx", "/login"},
		{"/me/..%2Fapi%2F%2F..%2Fx", "/login"},
		{"/%61pi%2F%2F%2e%2e%2Fx", "/login"},
		{"/a//../x", "/a/x"},
		// The path part must be plain text (owner's decision, December 23, 2026): a "%" before the first "?" or "#", or a
		// tab, line feed or carriage return anywhere, falls back. A "%" in the query or the hash is fine.
		{"/api%09/x", "/login"},
		{"/api%0a/x", "/login"},
		{"/api%0D/x", "/login"},
		{"/%0aapi/x", "/login"},
		{"/%09api/x", "/login"},
		{"/%0d%0aapi/x", "/login"},
		{"/%61pi/x%3f/..%2f..%2f..%2fme", "/login"},
		{"/%61pi/x%23/..%2f..%2fme", "/login"},
		{"/me%3F/../x", "/login"},
		{"/me%", "/login"},
		{"/api\t/x", "/login"},
		{"/\napi/x", "/login"},
		{"/me?x=\t", "/login"},
		{"/me#\r", "/login"},
		{"/me?x=%20", "/me?x=%20"},
		{"/me?a=%2F..%2Fapi%2Fx", "/me?a=%2F..%2Fapi%2Fx"},
		{"/me?%3f..%2f", "/me?%3f..%2f"},
		{"/me#%61pi", "/me"},
		{"/me?a=1#%2e%2e", "/me?a=1"},
		{"/register/c1?session=thu-open&invite=k7m2p9qw", "/register/c1?session=thu-open&invite=k7m2p9qw"},
		{"/players/0b8f3c2e-1d4a-4f6b-9c7e-2a5d8e1f3b70/sessions", "/players/0b8f3c2e-1d4a-4f6b-9c7e-2a5d8e1f3b70/sessions"},
		{"/card/RTR-PH-CEB-031526-0001", "/card/RTR-PH-CEB-031526-0001"},
		{"/claim/AbC-_9xYz?x=1", "/claim/AbC-_9xYz?x=1"},
		// Found by comparing with Node: a ".." that only decoding puts after "api", and a mixed %2e and %2F spelling.
		{"/ap%69%2fx/.%2e/", "/login"},
		{"/a%70i%252Fapi/..", "/login"},
		{"/%2e%2%45%2f%61pi/..%252F%2e./ap%69", "/login"},
		{"/me?", "/me"},
		{"/me?#x", "/me"},
		{"/me#x", "/me"},
		{"/me#", "/me"},
		{"/me?a=1#h", "/me?a=1"},
		{"/me?a b'c\"d<e>f`g{h}i|j^k", "/me?a%20b%27c%22d%3Ce%3Ef`g{h}i|j^k"},
		{"/me?x=%zz", "/me?x=%zz"},
		{"/me??x", "/me??x"},
		{"/me?a=/api/x", "/me?a=/api/x"},
		{"/me?q=\u00e9\u4e2d", "/me?q=%C3%A9%E4%B8%AD"},
		{"/me#?x", "/me"},
		{"/?", "/"},
		{"/#", "/"},
		{"/a b", "/a%20b"},
		{"/a\"b", "/a%22b"},
		{"/a<b>c", "/a%3Cb%3Ec"},
		{"/a`b", "/a%60b"},
		{"/a{b}c", "/a%7Bb%7Dc"},
		{"/a|b", "/a|b"},
		{"/a^b", "/a%5Eb"},
		{"/a'b", "/a'b"},
		{"/a%zz", "/login"},
		{"/a%", "/login"},
		{"/a%2", "/login"},
		{"/a%20b", "/login"},
		{"/a%2Fb", "/login"},
		{"/caf\u00e9", "/caf%C3%A9"},
		{"/\u4e2d\u6587", "/%E4%B8%AD%E6%96%87"},
		{"/\U0001f600", "/%F0%9F%98%80"},
		{"/a\u007fb", "/a%7Fb"},
		{"/a\u0001b", "/a%01b"},
		{"/a\u0000b", "/a%00b"},
		{"/~user", "/~user"},
		{"/a;b=c", "/a;b=c"},
		{"/a@b", "/a@b"},
		{"/a:b", "/a:b"},
		{"/a!$&()*+,=", "/a!$&()*+,="},
		{"/a[b]", "/a[b]"},
		{"/%c3%a9", "/login"},
		{"/ap\ti/x", "/login"},
		{"/me\tx", "/login"},
		{"/me ", "/me"},
		{"/me\u0001", "/me"},
		{"/me\n", "/login"},
		{"/a\r\nb", "/login"},
		{"/api\t/x", "/login"},
		{"/me \t ", "/login"},
		{"/ ", "/"},
		{"/a b ", "/a%20b"},
		{"/ api/x", "/%20api/x"},
		{"/\t/evil.com", "/login"},
		{"/\t/rotra.local/x", "/login"},
		{"/\n/rotra.local", "/login"},
		{"/\t/user:pw@rotra.local/x", "/login"},
		{"/\t/ROTRA.LOCAL/x", "/login"},
		{"/\t/rotra.local:443/x", "/login"},
		{"/\t/rotra.local:0443/x", "/login"},
		{"/\t/rotra.local:/x", "/login"},
		{"/\t/rotra.local:444/x", "/login"},
		{"/\t/rotra.local:00/x", "/login"},
		{"/\t/rotra.local./x", "/login"},
		{"/\t/%72otra.local/x", "/login"},
		{"/\t/rotra.local?q", "/login"},
		{"/\t/rotra.local#h", "/login"},
		{"/\t/rotra.local", "/login"},
		{"/\t//rotra.local/a", "/login"},
		{"/\t/rotra.local/api/x", "/login"},
		{"/\t/rotra.local/../api/x", "/login"},
		{"/\t/@rotra.local/x", "/login"},
		{"/\t/a@b@rotra.local/x", "/login"},
		{"/\t/rotra.local@evil/x", "/login"},
		{"/\t/evil@rotra.local/x", "/login"},
		{"/\t/[::1]/x", "/login"},
		{"/\t/127.0.0.1/x", "/login"},
		{"/\t/rotra.local:99999/x", "/login"},
		{"/\t/rotra.local:4a3/x", "/login"},
		{"/\t//", "/login"},
		{"/\t/", "/login"},
		{"/\t", "/login"},
		{"/\t/rot%zzra.local/x", "/login"},
		{"/a\\b", "/login"},
		{"\\\\evil", "/login"},
		{"//evil", "/login"},
		{"///evil", "/login"},
		{"https://evil", "/login"},
		{"/https://evil", "/https://evil"},
		{"/ /evil", "/%20/evil"},
		{"?x", "/login"},
		{"#x", "/login"},
		{"./x", "/login"},
		{"../x", "/login"},
		{"/a//b", "/a//b"},
		{"//", "/login"},
		{"/\u3000", "/%E3%80%80"},
		{"/a\u00a0", "/a%C2%A0"},
		{"/" + strings.Repeat("a", 1999), "/" + strings.Repeat("a", 1999)},
		{"/" + strings.Repeat("a", 2000), "/login"},
		{"/" + strings.Repeat("\u00e9", 1999), "/" + strings.Repeat("%C3%A9", 1999)},
		{"/" + strings.Repeat("\u00e9", 2000), "/login"},
		{"/" + strings.Repeat("\U0001f600", 999), "/" + strings.Repeat("%F0%9F%98%80", 999)},
		{"/" + strings.Repeat("\U0001f600", 1000), "/login"},
		{"/" + strings.Repeat("a", 1998) + "\U0001f600", "/login"},
	} {
		if got := safeReturnPath(c.in); got != c.want {
			t.Errorf("safeReturnPath(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}
