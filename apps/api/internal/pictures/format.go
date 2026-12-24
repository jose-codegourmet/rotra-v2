package pictures

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/gif"
	"image/jpeg"
	"image/png"
)

// Format is what the bytes of a picture say it is, never what its sender calls it.
type Format struct {
	ContentType, Extension string
	Width, Height          int // every frame of an animation fits in it
}

var errTruncated = errors.New("pictures: the file is cut short")

// Inspect reads the type and the size of a JPEG, PNG, GIF or WebP from its headers. No pixel is decoded, so a small file that would unpack
// to a huge picture costs nothing here, and a file with broken pixels passes. Anything else is an error.
func Inspect(data []byte) (Format, error) {
	var f Format
	var err error
	switch {
	case bytes.HasPrefix(data, []byte("\xff\xd8\xff")):
		f = Format{ContentType: "image/jpeg", Extension: "jpg"}
		err = f.size(jpeg.DecodeConfig(bytes.NewReader(data)))
	case bytes.HasPrefix(data, []byte("\x89PNG\r\n\x1a\n")):
		f = Format{ContentType: "image/png", Extension: "png"}
		err = f.size(png.DecodeConfig(bytes.NewReader(data)))
	case bytes.HasPrefix(data, []byte("GIF87a")), bytes.HasPrefix(data, []byte("GIF89a")):
		f = Format{ContentType: "image/gif", Extension: "gif"}
		if err = f.size(gif.DecodeConfig(bytes.NewReader(data))); err == nil {
			err = checkGIFFrames(data, f.Width, f.Height)
		}
	case len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP":
		f = Format{ContentType: "image/webp", Extension: "webp"}
		f.Width, f.Height, err = webpSize(data)
	default:
		err = errors.New("pictures: not a JPEG, PNG, GIF or WebP")
	}
	if err == nil && (f.Width <= 0 || f.Height <= 0) {
		err = errors.New("pictures: the picture has no size")
	}
	if err != nil {
		return Format{}, err
	}
	return f, nil
}

func (f *Format) size(c image.Config, err error) error {
	if err != nil {
		return fmt.Errorf("pictures: %w", err)
	}
	f.Width, f.Height = c.Width, c.Height
	return nil
}

// checkGIFFrames walks the blocks of a GIF up to its trailer and refuses a frame that reaches out of the screen: browsers grow a small
// screen to a bigger first frame, so the size in the header alone could lie.
func checkGIFFrames(data []byte, width, height int) error {
	at := 13 // the signature and the screen; gif.DecodeConfig has read them
	at += gifColorTable(data[10])
	for frames := 0; at < len(data); {
		switch data[at] {
		case 0x21: // an extension: its label, then data
			at += 2
		case 0x2c: // a frame: its rectangle, flags, color table and LZW code size, then data
			if len(data) < at+10 {
				return errTruncated
			}
			box := data[at+1:]
			x, y := int(binary.LittleEndian.Uint16(box)), int(binary.LittleEndian.Uint16(box[2:]))
			w, h := int(binary.LittleEndian.Uint16(box[4:])), int(binary.LittleEndian.Uint16(box[6:]))
			if w == 0 || h == 0 || x+w > width || y+h > height {
				return errors.New("pictures: a GIF frame does not fit its screen")
			}
			frames++
			at += 10 + gifColorTable(box[8]) + 1
		case 0x3b:
			if frames == 0 {
				return errors.New("pictures: the GIF has no frame")
			}
			return nil
		default:
			return errors.New("pictures: unknown GIF block")
		}
		// The data is in blocks that start with their length; an empty one ends it.
		for {
			if at >= len(data) {
				return errTruncated
			}
			length := int(data[at])
			at += 1 + length
			if length == 0 {
				break
			}
		}
	}
	return errTruncated
}

// gifColorTable is the length of the color table that these flags announce.
func gifColorTable(flags byte) int {
	if flags&0x80 == 0 {
		return 0
	}
	return 3 << (flags&7 + 1)
}

// webpSize is the size of a WebP: of its one lossy or lossless frame, or the canvas of an extended file, whose frames must all fit in it.
func webpSize(data []byte) (width, height int, err error) {
	const head = 20 // RIFF, its length, WEBP, the chunk's name and its length
	if len(data) < head {
		return 0, 0, errTruncated
	}
	riff, chunk := uint64(binary.LittleEndian.Uint32(data[4:])), uint64(binary.LittleEndian.Uint32(data[16:]))
	if riff+8 > uint64(len(data)) || head+chunk > riff+8 {
		return 0, 0, errTruncated
	}
	name, body := string(data[12:16]), data[head:head+chunk]
	if name != "VP8X" {
		return webpFrameSize(name, body)
	}
	if len(body) < 10 {
		return 0, 0, errTruncated
	}
	// Three bytes each, less one, after the flags.
	width, height = uint24(body[4:])+1, uint24(body[7:])+1
	return width, height, checkWebPFrames(data[12:riff+8], width, height)
}

// checkWebPFrames walks the chunks of an extended WebP, or of one frame of an animation, and refuses a frame that reaches out of its canvas:
// the canvas size alone could lie. There must be a frame.
func checkWebPFrames(chunks []byte, width, height int) error {
	frames := 0
	for len(chunks) > 0 {
		if len(chunks) < 8 {
			return errTruncated
		}
		name, length := string(chunks[:4]), uint64(binary.LittleEndian.Uint32(chunks[4:]))
		if length > uint64(len(chunks)-8) {
			return errTruncated
		}
		body := chunks[8 : 8+length]
		switch name {
		case "VP8 ", "VP8L":
			w, h, err := webpFrameSize(name, body)
			if err != nil {
				return err
			}
			if w > width || h > height {
				return errors.New("pictures: a WebP frame does not fit its canvas")
			}
			frames++
		case "ANMF": // the place in units of two and the size less one, three bytes each, the duration and flags, then the frame's own chunks
			if len(body) < 16 {
				return errTruncated
			}
			x, y, w, h := 2*uint24(body), 2*uint24(body[3:]), uint24(body[6:])+1, uint24(body[9:])+1
			if x+w > width || y+h > height {
				return errors.New("pictures: a WebP frame does not fit its canvas")
			}
			if err := checkWebPFrames(body[16:], w, h); err != nil {
				return err
			}
			frames++
		}
		// A chunk of an odd length is padded; the last one's padding may be missing.
		chunks = chunks[min(8+length+length&1, uint64(len(chunks))):]
	}
	if frames == 0 {
		return errors.New("pictures: the WebP has no frame")
	}
	return nil
}

// webpFrameSize is the size in the header of a lossy or a lossless frame.
func webpFrameSize(name string, body []byte) (width, height int, err error) {
	switch {
	case name == "VP8 " && len(body) >= 10:
		if body[0]&1 != 0 || body[3] != 0x9d || body[4] != 0x01 || body[5] != 0x2a {
			return 0, 0, errors.New("pictures: the WebP does not start with a key frame")
		}
		// The two high bits of each are a scale that browsers ignore.
		return int(binary.LittleEndian.Uint16(body[6:]) & 0x3fff), int(binary.LittleEndian.Uint16(body[8:]) & 0x3fff), nil
	case name == "VP8L" && len(body) >= 5:
		bits := binary.LittleEndian.Uint32(body[1:])
		if body[0] != 0x2f || bits>>29 != 0 { // the last three bits are the version
			return 0, 0, errors.New("pictures: the lossless WebP has a wrong signature")
		}
		return int(bits&0x3fff) + 1, int(bits>>14&0x3fff) + 1, nil
	}
	return 0, 0, errors.New("pictures: unknown WebP chunk")
}

func uint24(b []byte) int { return int(b[0]) | int(b[1])<<8 | int(b[2])<<16 }
