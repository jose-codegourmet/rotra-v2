package pictures_test

import (
	"bytes"
	"encoding/binary"
	"math/rand/v2"
	"strings"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/pictures/picturestest"
)

func samples(t *testing.T) []picturestest.Sample {
	return append([]picturestest.Sample{
		picturestest.Photo(t, "jpg", 31, 18), picturestest.Photo(t, "png", 33, 21), picturestest.Photo(t, "gif", 35, 22),
	}, picturestest.SharpSamples...)
}

func formatOf(s picturestest.Sample) pictures.Format {
	return pictures.Format{ContentType: s.ContentType, Extension: s.Extension, Width: s.Width, Height: s.Height}
}

func TestInspect(t *testing.T) {
	for _, s := range samples(t) {
		if got, err := pictures.Inspect(s.Data); err != nil || got != formatOf(s) {
			t.Errorf("%s: %+v %v, want %+v", s.Name, got, err, formatOf(s))
		}
		// The samples are of the kinds they are named after.
		if s.Extension == "webp" && !strings.HasPrefix(s.Name, strings.TrimSpace(string(s.Data[12:16]))) {
			t.Errorf("%s starts with a %s chunk", s.Name, s.Data[12:16])
		}
	}
}

// patched is a copy of data with these bytes at an offset.
func patched(data []byte, at int, b ...byte) []byte {
	out := bytes.Clone(data)
	copy(out[at:], b)
	return out
}

// webp is a WebP of one chunk with the right lengths.
func webp(name string, body ...byte) []byte {
	out := append([]byte("RIFF\x00\x00\x00\x00WEBP"+name), 0, 0, 0, 0)
	binary.LittleEndian.PutUint32(out[4:], uint32(12+len(body)))
	binary.LittleEndian.PutUint32(out[16:], uint32(len(body)))
	return append(out, body...)
}

// webpChunk is one chunk, padded to an even length.
func webpChunk(name string, body ...byte) []byte {
	out := append(binary.LittleEndian.AppendUint32([]byte(name), uint32(len(body))), body...)
	return append(out, make([]byte, len(body)&1)...)
}

// extended is a WebP with this canvas and these chunks.
func extended(width, height int, chunks ...[]byte) []byte {
	canvas := append(append([]byte{2, 0, 0, 0}, three(width-1)...), three(height-1)...)
	out := append([]byte("RIFF\x00\x00\x00\x00WEBP"), webpChunk("VP8X", canvas...)...)
	for _, c := range chunks {
		out = append(out, c...)
	}
	binary.LittleEndian.PutUint32(out[4:], uint32(len(out)-8))
	return out
}

func three(n int) []byte { return []byte{byte(n), byte(n >> 8), byte(n >> 16)} }

func lossy(width, height int) []byte {
	return webpChunk("VP8 ", 0, 0, 0, 0x9d, 1, 0x2a, byte(width), byte(width>>8), byte(height), byte(height>>8))
}

func lossless(width, height int) []byte {
	return webpChunk("VP8L", append([]byte{0x2f}, binary.LittleEndian.AppendUint32(nil, uint32(width-1|(height-1)<<14))...)...)
}

// moving is a frame of an animation at twice x, y.
func moving(x, y, width, height int, chunks ...[]byte) []byte {
	var body []byte
	for _, n := range []int{x, y, width - 1, height - 1, 100} {
		body = append(body, three(n)...)
	}
	return webpChunk("ANMF", append(append(body, 0), bytes.Join(chunks, nil)...)...)
}

// gifFile is a GIF with a screen of 4 by 3 and no color table, then these blocks.
func gifFile(blocks string) []byte { return []byte("GIF89a\x04\x00\x03\x00\x00\x00\x00" + blocks) }

// gifFrame is a frame at x, y with a table of two colors and one byte of data.
func gifFrame(x, y, w, h byte) string {
	return string([]byte{0x2c, x, 0, y, 0, w, 0, h, 0, 0x80}) + "abcdef" + "\x02\x01\x44\x00"
}

func TestInspectSizes(t *testing.T) {
	for _, c := range []struct {
		name          string
		data          []byte
		width, height int
	}{
		{"VP8 scale bits are no size", webp("VP8 ", 0, 0, 0, 0x9d, 1, 0x2a, 0x2c, 0x41, 0x90, 0x81), 300, 400},
		{"VP8 largest", webp("VP8 ", 0, 0, 0, 0x9d, 1, 0x2a, 0xff, 0xff, 0xff, 0xff), 16383, 16383},
		{"VP8L largest", webp("VP8L", 0x2f, 0xff, 0xff, 0xff, 0x1f), 16384, 16384},
		{"VP8X largest", extended(1<<24, 1<<24, lossy(1, 1)), 1 << 24, 1 << 24},
		{"VP8X each byte", extended(0x030202, 0x060505, lossy(1, 1)), 0x030202, 0x060505},
		{"VP8X with frames up to the edge", extended(9, 9, webpChunk("ICCP", 1), moving(0, 0, 9, 9, webpChunk("ALPH", 1), lossy(9, 9)), moving(4, 4, 1, 1, lossless(1, 1)), webpChunk("EXIF", 1)), 9, 9},
		{"VP8X with a lossless still", extended(9, 9, lossless(9, 9)), 9, 9},
		{"GIF frames up to the edge", gifFile("\x21\xfe\x01x\x00" + gifFrame(0, 0, 4, 3) + gifFrame(3, 2, 1, 1) + ";"), 4, 3},
		{"what follows the GIF trailer is ignored", gifFile(gifFrame(0, 0, 1, 1) + ";" + gifFrame(0, 0, 9, 9)), 4, 3},
	} {
		if got, err := pictures.Inspect(c.data); err != nil || got.Width != c.width || got.Height != c.height {
			t.Errorf("%s: %+v %v, want %d by %d", c.name, got, err, c.width, c.height)
		}
	}
}

func TestInspectRefuses(t *testing.T) {
	vp8 := picturestest.SharpSamples[0].Data
	png := picturestest.Photo(t, "png", 3, 3).Data
	jpg := picturestest.Photo(t, "jpg", 3, 3).Data
	sof := bytes.Index(jpg, []byte{0xff, 0xc0}) // its length, the precision, then the height and the width
	for name, data := range map[string][]byte{
		"nothing":                     nil,
		"text":                        []byte("hello"),
		"SVG":                         []byte(`<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>`),
		"HTML":                        []byte("<!doctype html><script>1</script>"),
		"HEIC":                        []byte("\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic"),
		"BMP":                         []byte("BM" + strings.Repeat("\x00", 60)),
		"a picture after other bytes": append([]byte("x"), png...),
		"JPEG of zero height":         patched(jpg, sof+5, 0, 0),
		"JPEG of zero width":          patched(jpg, sof+7, 0, 0),
		"PNG with a wrong checksum":   patched(png, 19, 9),
		"GIF of another version":      append([]byte("GIF88a"), gifFile(gifFrame(0, 0, 1, 1) + ";")[6:]...),
		"GIF of zero width":           patched(gifFile(gifFrame(0, 0, 1, 1)+";"), 6, 0),
		"GIF of zero height":          patched(gifFile(gifFrame(0, 0, 1, 1)+";"), 8, 0),
		"GIF with no frame":           gifFile(";"),
		"GIF with no trailer":         gifFile(gifFrame(0, 0, 1, 1)),
		"GIF first frame too wide":    gifFile(gifFrame(0, 0, 5, 3) + ";"),
		"GIF first frame too tall":    gifFile(gifFrame(0, 0, 4, 4) + ";"),
		"GIF second frame off right":  gifFile(gifFrame(0, 0, 4, 3) + gifFrame(1, 0, 4, 3) + ";"),
		"GIF second frame off below":  gifFile(gifFrame(0, 0, 4, 3) + gifFrame(0, 1, 4, 3) + ";"),
		"GIF frame of no width":       gifFile(gifFrame(0, 0, 0, 1) + ";"),
		"GIF frame of no height":      gifFile(gifFrame(0, 0, 1, 0) + ";"),
		"GIF with an unknown block":   gifFile(gifFrame(0, 0, 1, 1) + "\x00;"),
		"VP8 of zero width":           webp("VP8 ", 0, 0, 0, 0x9d, 1, 0x2a, 0, 0, 1, 0),
		"VP8 of zero height":          webp("VP8 ", 0, 0, 0, 0x9d, 1, 0x2a, 1, 0, 0, 0),
		"VP8 that is no key frame":    patched(vp8, 20, vp8[20]|1),
		"VP8 with a wrong start code": patched(vp8, 23, 0),
		"VP8 cut in its header":       webp("VP8 ", 0, 0, 0, 0x9d, 1, 0x2a, 1, 0, 1),
		"VP8L with a wrong signature": webp("VP8L", 0x2e, 0, 0, 0, 0),
		"VP8L of another version":     webp("VP8L", 0x2f, 0, 0, 0, 0x20),
		"VP8L cut in its header":      webp("VP8L", 0x2f, 0, 0, 0),
		"VP8X cut in its header":      webp("VP8X", 0, 0, 0, 0, 1, 0, 0, 1, 0),
		"VP8X with no frame":          extended(9, 9),
		"VP8X still too wide":         extended(9, 9, lossy(513, 9)),
		"VP8X still too tall":         extended(9, 9, lossy(9, 513)),
		"VP8X lossless too wide":      extended(9, 9, webpChunk("ALPH", 1), lossless(10, 9)),
		"VP8X second still too wide":  extended(9, 9, lossy(9, 9), lossy(10, 9)),
		"VP8X frame too wide":         extended(9, 9, moving(0, 0, 512, 9, lossy(512, 9))),
		"VP8X frame too tall":         extended(9, 9, moving(0, 0, 9, 512, lossy(9, 512))),
		"VP8X frame off right":        extended(9, 9, moving(0, 0, 9, 9, lossy(9, 9)), moving(1, 0, 8, 9, lossy(8, 9))),
		"VP8X frame off below":        extended(9, 9, moving(0, 1, 9, 8, lossy(9, 8))),
		"VP8X frame says it is small": extended(9, 9, moving(0, 0, 9, 9, lossy(512, 512))),
		"VP8X frame with no picture":  extended(9, 9, moving(0, 0, 9, 9)),
		"VP8X frame cut short":        extended(9, 9, webpChunk("ANMF", make([]byte, 15)...)),
		"VP8X chunk longer than it":   extended(9, 9, lossy(9, 9), []byte("EXIF\xff\xff\xff\xff")),
		"WebP that starts elsewhere":  webp("ALPH", make([]byte, 20)...),
		"WebP longer than the file":   patched(vp8, 4, 0xff, 0xff, 0xff, 0xff),
		"WebP chunk longer than it":   patched(vp8, 16, 0xff, 0xff, 0xff, 0xff),
		"another RIFF file":           patched(vp8, 8, 'W', 'A', 'V', 'E'),
	} {
		if got, err := pictures.Inspect(data); err == nil || got != (pictures.Format{}) {
			t.Errorf("%s: %+v %v, want an error", name, got, err)
		}
	}
}

// A file cut anywhere is refused or still says the right size: a JPEG or a PNG is only read up to its size.
func TestInspectCutShort(t *testing.T) {
	for _, s := range samples(t) {
		for n := range len(s.Data) {
			got, err := pictures.Inspect(s.Data[:n:n])
			if err == nil && (s.Extension == "gif" || s.Extension == "webp" || got != formatOf(s)) {
				t.Errorf("%s: the first %d of %d bytes are %+v", s.Name, n, len(s.Data), got)
			}
		}
	}
}

// Damaged headers never panic, and what passes has a size.
func TestInspectDamaged(t *testing.T) {
	random := rand.New(rand.NewPCG(1, 2))
	for _, s := range samples(t) {
		for range 20_000 {
			data := bytes.Clone(s.Data[:1+random.IntN(len(s.Data))])
			for range 1 + random.IntN(4) {
				data[random.IntN(min(len(data), 64))] = byte(random.UintN(256))
				data[random.IntN(len(data))] = byte(random.UintN(256))
			}
			if got, err := pictures.Inspect(data); err == nil && (got.Width <= 0 || got.Height <= 0 || got.Extension == "") {
				t.Fatalf("%s: %+v from %x", s.Name, got, data)
			}
		}
	}
}
