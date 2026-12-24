package queuewrites

import (
	"bytes"
	"compress/zlib"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"hash/crc32"
	"slices"
	"strings"
	"testing"
)

// The samples are exported for club_logo_test.go, which sends the same ones to the route.

// LogoSample is a logoUrl and why it is refused ("" when it is taken). PNG is the file inside a good one.
type LogoSample struct {
	Name  string
	Value any
	PNG   []byte
	fault logoFault
}

func logoURL(png []byte) string { return logoPrefix + base64.StdEncoding.EncodeToString(png) }

// logoPart is one whole chunk with its right length and checksum.
func logoPart(tag string, data []byte) []byte {
	out := binary.BigEndian.AppendUint32(nil, uint32(len(data)))
	out = append(append(out, tag...), data...)
	return binary.BigEndian.AppendUint32(out, crc32.ChecksumIEEE(out[4:]))
}

// logoHead is the IHDR content of a good logo with this color type.
func logoHead(color byte) []byte { return []byte{0, 0, 1, 0, 0, 0, 1, 0, 8, color, 0, 0, 0} }

// logoRows are the unpacked pixels, with each of the five row filters.
func logoRows(channels int) []byte {
	rows := make([]byte, 0, (1+256*channels)*256)
	for y := range 256 {
		rows = append(rows, byte(y%5))
		rows = append(rows, bytes.Repeat([]byte{byte(y)}, 256*channels)...)
	}
	return rows
}

func logoPacked(rows []byte) []byte {
	var out bytes.Buffer
	w := zlib.NewWriter(&out)
	_, _ = w.Write(rows)
	_ = w.Close()
	return out.Bytes()
}

func logoFile(parts ...[]byte) []byte {
	return append([]byte(pngSignature), bytes.Join(parts, nil)...)
}

// logoSized is a good logo of exactly this many bytes.
func logoSized(size int) []byte {
	head, idat, end := logoPart("IHDR", logoHead(2)), logoPart("IDAT", logoPacked(logoRows(3))), logoPart("IEND", nil)
	rest := size - len(logoFile(head, idat, end)) - 12
	return logoFile(head, logoPart("teSt", make([]byte, rest)), idat, end)
}

// GoodLogos are taken as they are.
func GoodLogos() []LogoSample {
	rgb, rgba, end := logoPart("IHDR", logoHead(2)), logoPart("IHDR", logoHead(6)), logoPart("IEND", nil)
	packed := logoPacked(logoRows(3))
	idat := logoPart("IDAT", packed)
	var out []LogoSample
	for _, s := range []struct {
		name string
		png  []byte
	}{
		{"RGB", logoFile(rgb, idat, end)},
		{"RGBA", logoFile(rgba, logoPart("IDAT", logoPacked(logoRows(4))), end)},
		{"several IDAT chunks", logoFile(rgb, logoPart("IDAT", packed[:1]), logoPart("IDAT", nil), logoPart("IDAT", packed[1:20]), logoPart("IDAT", packed[20:]), end)},
		{"other chunks", logoFile(rgb, logoPart("gAMA", []byte{0, 0, 1, 2}), idat, logoPart("teSt", nil), end)},
		{"bytes after the packed pixels, as Node takes them", logoFile(rgb, logoPart("IDAT", append(slices.Clone(packed), "xyz"...)), end)},
		{"exactly 512 KiB", logoSized(512 * 1024)},
	} {
		out = append(out, LogoSample{Name: s.name, Value: logoURL(s.png), PNG: s.png})
	}
	return out
}

// BadLogos are each wrong in one way: every other length and checksum is right.
func BadLogos() []LogoSample {
	head, end := logoPart("IHDR", logoHead(2)), logoPart("IEND", nil)
	rows := logoRows(3)
	packed := logoPacked(rows)
	idat, other := logoPart("IDAT", packed), logoPart("teSt", []byte("content"))
	good := logoFile(head, idat, end)
	smallest := logoFile(head, logoPart("IDAT", nil), end) // 57 bytes

	changed := func(data []byte, at int, value byte) []byte {
		data = slices.Clone(data)
		data[at] = value
		return data
	}
	withHead := func(at int, value byte) []byte {
		return logoFile(logoPart("IHDR", changed(logoHead(2), at, value)), idat, end)
	}
	withPixels := func(packed []byte) []byte { return logoFile(head, logoPart("IDAT", packed), end) }
	width255, height255 := logoHead(2), logoHead(2)
	copy(width255[:4], []byte{0, 0, 0, 255})
	copy(height255[4:8], []byte{0, 0, 0, 255})
	// Its length is 1 over a multiple of 3, so the last character of its base64 before == carries four unused bits, all zero.
	odd := logoURL(logoSized(3001))
	const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
	last := len(odd) - 3
	unusedBit := odd[:last] + string(alphabet[strings.IndexByte(alphabet, odd[last])+1]) + "=="
	wrongSum := changed(other, len(other)-1, other[len(other)-1]^1)
	lengthOf := func(part []byte, length uint32) []byte {
		part = slices.Clone(part)
		binary.BigEndian.PutUint32(part, length)
		return part
	}

	samples := []LogoSample{
		{Name: "a number", Value: 5, fault: logoNotText},
		{Name: "false", Value: false, fault: logoNotText},
		{Name: "an object", Value: map[string]any{"url": logoURL(good)}, fault: logoNotText},
		{Name: "an empty string", Value: "", fault: logoNotPNGURL},
		{Name: "an address", Value: "https://pictures.test/files/logos/a.png", fault: logoNotPNGURL},
		{Name: "called a JPEG", Value: strings.Replace(logoURL(good), "png", "jpeg", 1), fault: logoNotPNGURL},
		{Name: "a prefix in capitals", Value: strings.Replace(logoURL(good), "data", "DATA", 1), fault: logoNotPNGURL},
		{Name: "a line end in the base64", Value: logoPrefix + "\n" + strings.TrimPrefix(logoURL(good), logoPrefix), fault: logoNotCanonical},
		{Name: "a first character that is no base64", Value: logoPrefix + "!" + strings.TrimPrefix(logoURL(good), logoPrefix)[1:], fault: logoNotCanonical},
		{Name: "an unused bit set", Value: unusedBit, fault: logoNotCanonical},
		{Name: "no padding", Value: strings.TrimSuffix(odd, "=="), fault: logoNotCanonical},
	}
	for _, s := range []struct {
		name  string
		png   []byte
		fault logoFault
	}{
		{"base64 too long", logoSized(512*1024 + 2), logoTextTooLong},
		{"no bytes", nil, logoTooSmall},
		{"56 bytes", smallest[:56], logoTooSmall},
		{"57 bytes are enough to look at", smallest, logoBrokenPixels},
		{"one byte over 512 KiB", logoSized(512*1024 + 1), logoTooLarge},
		{"signature", changed(good, 0, 0x88), logoNoSignature},
		{"signature, last byte", changed(good, 7, '\r'), logoNoSignature},
		{"IHDR of 14 bytes", logoFile(logoPart("IHDR", append(logoHead(2), 0)), idat, end), logoHeaderLength},
		{"first chunk is no IHDR", logoFile(logoPart("teSt", logoHead(2)), idat, end), logoHeaderTag},
		{"width", logoFile(logoPart("IHDR", width255), idat, end), logoWidth},
		{"height", logoFile(logoPart("IHDR", height255), idat, end), logoHeight},
		{"16 bits", withHead(8, 16), logoDepth},
		{"gray", withHead(9, 0), logoColour},
		{"palette", withHead(9, 3), logoColour},
		{"gray with alpha", withHead(9, 4), logoColour},
		{"compression", withHead(10, 1), logoCompression},
		{"filter method", withHead(11, 1), logoFilterMethod},
		{"interlaced", withHead(12, 1), logoInterlaced},
		{"11 bytes left for a chunk", good[:len(good)-1], logoChunkCut},
		{"a chunk one byte past the end", logoFile(head, idat, lengthOf(end, 1)), logoChunkPastEnd},
		{"a chunk of 4 GiB", logoFile(head, idat, lengthOf(end, 0xffffffff)), logoChunkPastEnd},
		{"checksum", logoFile(head, wrongSum, idat, end), logoChunkChecksum},
		{"second IHDR", logoFile(head, head, idat, end), logoSecondHeader},
		{"IEND with content", logoFile(head, idat, logoPart("IEND", []byte{0})), logoEndNotEmpty},
		{"a chunk after IEND", logoFile(head, idat, end, other), logoAfterEnd},
		{"no IEND", logoFile(head, idat), logoNoEnd},
		{"no IDAT", logoFile(head, other, end), logoNoPixels},
		{"zlib header", withPixels(changed(packed, 0, packed[0]^1)), logoBrokenPixels},
		{"zlib checksum", withPixels(changed(packed, len(packed)-1, packed[len(packed)-1]^1)), logoBrokenPixels},
		{"zlib checksum cut off", withPixels(packed[:len(packed)-4]), logoBrokenPixels},
		{"pixels cut off", withPixels(packed[:len(packed)/2]), logoBrokenPixels},
		{"one byte too few", withPixels(logoPacked(rows[:len(rows)-1])), logoPixelsShort},
		{"one byte too many", withPixels(logoPacked(append(slices.Clone(rows), 0))), logoPixelsLong},
		{"row filter 5 in the first row", withPixels(logoPacked(changed(rows, 0, 5))), logoRowFilter},
		{"row filter 5 in the last row", withPixels(logoPacked(changed(rows, 255*769, 5))), logoRowFilter},
	} {
		samples = append(samples, LogoSample{Name: s.name, Value: logoURL(s.png), fault: s.fault})
	}
	return samples
}

func TestReadLogo(t *testing.T) {
	for _, s := range GoodLogos() {
		if png, fault := readLogo(s.Value); fault != "" || !bytes.Equal(png, s.PNG) {
			t.Errorf("%s: %d bytes, fault %q, want %d bytes", s.Name, len(png), fault, len(s.PNG))
		}
	}
	names := map[string]bool{}
	for _, s := range BadLogos() {
		if png, fault := readLogo(s.Value); fault != s.fault || png != nil {
			t.Errorf("%s: fault %q, want %q", s.Name, fault, s.fault)
		}
		if raw, _ := json.Marshal(s.Value); len(raw) > 1<<20-100 || names[s.Name] {
			t.Errorf("%s: %d bytes of JSON, or its name is used twice", s.Name, len(raw))
		}
		names[s.Name] = true
	}
	if n := len(logoSized(512 * 1024)); n != 524288 {
		t.Errorf("the largest logo has %d bytes", n)
	}
	if n := len(logoSized(512*1024 + 1)); n != 524289 {
		t.Errorf("the logo over the limit has %d bytes", n)
	}
}
