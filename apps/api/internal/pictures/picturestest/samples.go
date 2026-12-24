package picturestest

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"testing"
)

// Sample is a whole picture file and what it is.
type Sample struct {
	Name, Extension, ContentType string
	Width, Height                int
	Data                         []byte
}

// SharpSamples are written by sharp, which finishes the photos in the Next.js apps: every kind of WebP it writes (the standard library
// writes none) and an animated GIF whose second frame is smaller than the first.
var SharpSamples = []Sample{
	{"VP8", "webp", "image/webp", 512, 512, sampleBytes("UklGRiACAABXRUJQVlA4IBQCAACwOgCdASoAAgACPjEYjESiIaEQBAAgAwS0t3C7sI9uA/AAAArN2vFych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvSAAP7/1G////mCV+QbtQ///0uD9Lg/S4P/RcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")},
	{"VP8L", "webp", "image/webp", 17, 9, sampleBytes("UklGRh4AAABXRUJQVlA4TBEAAAAvEAACAAdQjyLXo/+BiOh/AAA=")},
	{"VP8X with alpha", "webp", "image/webp", 40, 24, sampleBytes("UklGRnAAAABXRUJQVlA4WAoAAAAQAAAAJwAAFwAAQUxQSAoAAAABB1DAiAhERP8DVlA4IEAAAABwAwCdASooABgAPjEYikOiIaEStAAgAwSzgDsAfgAAL4uqmAAA/va+B//8wSvyDdqH//6XB+lwfpcH/ouAAAAA")},
	{"VP8X animated", "webp", "image/webp", 30, 20, sampleBytes("UklGRtoAAABXRUJQVlA4WAoAAAACAAAAHQAAEwAAQU5JTQYAAAD/////AABBTk1GVgAAAAAAAAAAAB0AABMAAGQAAAJWUDggPgAAAFADAJ0BKh4AFAA+MRiKQ6IhoRQEACADBLKAOwB+AABGv9gAAP72vgf//MEr8g3ah//+lwfpcH6XB/6LgAAAQU5NRlAAAAAAAAAAAAAdAAATAABkAAAAVlA4IDgAAACUAgCdASoeABQAPjEUh0OCgAAAYJZQB2AACKrigAD++/8p//9Lg/+lwf/S4P/Rxv/0KNlEvmAAAA==")},
	{"animated GIF", "gif", "image/gif", 30, 20, sampleBytes("R0lGODlhHgAUAIAAAExpccgeHiH/C05FVFNDQVBFMi4wAwEAAAAh+QQFCgAAACwAAAAAHgAUAAACF4yPqcvtD6OctNqLs968+w+G4kiWZlIAACH5BAUKAAAALAoADAAFAAQAgUxpcR4eyMgeHgAAAAIEjI+ZBQA7")},
}

func sampleBytes(encoded string) []byte {
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		panic(err)
	}
	return data
}

// Photo is a picture of one color made with the standard library. The extension is jpg, png or gif.
func Photo(t testing.TB, extension string, width, height int) Sample {
	t.Helper()
	img := image.NewPaletted(image.Rect(0, 0, width, height), color.Palette{color.RGBA{R: 200, G: 30, B: 30, A: 255}, color.Black})
	s := Sample{Name: extension, Extension: extension, ContentType: "image/" + extension, Width: width, Height: height}
	var out bytes.Buffer
	var err error
	switch extension {
	case "jpg":
		s.ContentType = "image/jpeg"
		err = jpeg.Encode(&out, img, nil)
	case "png":
		err = png.Encode(&out, img)
	case "gif":
		err = gif.Encode(&out, img, nil)
	default:
		t.Fatalf("no sample of %q", extension)
	}
	if err != nil {
		t.Fatal(err)
	}
	s.Data = out.Bytes()
	return s
}
