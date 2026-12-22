package fields

import "strings"

// isJSSpace is the set shared by JavaScript's trim() and /\s/: white space plus line terminators. It is not
// unicode.IsSpace: JavaScript counts U+FEFF and does not count U+0085. (Copied from internal/publicreads, which
// keeps its own unexported copy.)
func isJSSpace(r rune) bool {
	switch {
	case r >= '\t' && r <= '\r', r == ' ', r == 0xa0, r == 0x1680, r >= 0x2000 && r <= 0x200a,
		r == 0x2028, r == 0x2029, r == 0x202f, r == 0x205f, r == 0x3000, r == 0xfeff:
		return true
	}
	return false
}

// IsJSSpace reports whether r is white space to JavaScript.
func IsJSSpace(r rune) bool { return isJSSpace(r) }

// JSTrim is String.prototype.trim.
func JSTrim(s string) string { return strings.TrimFunc(s, isJSSpace) }

// FirstName is firstNameOf in claim.ts: the nickname when it is not empty, else the full name up to its first
// single space (String.split(' ')[0]), else the full name when that is empty.
func FirstName(fullName string, nickname *string) string {
	if nickname != nil && *nickname != "" {
		return *nickname
	}
	if first, _, _ := strings.Cut(fullName, " "); first != "" {
		return first
	}
	return fullName
}
