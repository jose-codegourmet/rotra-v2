package playerwrites

import (
	"errors"
	"io"
	"math"
	"mime"
	"mime/multipart"
	"net/http"
	"strings"
)

// The form of the picture save: `expectedRevision`, `kind` (initials, character with `id`, or photo with `photo`).

const (
	// maxPictureRequest is MAX_REQUEST_BYTES of the Route Handler: a photo of 4 MiB and the form around it.
	maxPictureRequest = 4<<20 + 16<<10
	// maxPictureField is how much of a text field is kept. The longest value that means anything is a character's id, 36 characters.
	maxPictureField = 64
	// maxPartHeaders is how much may be read before a part's content starts, so that a body of headers alone is not held in memory.
	maxPartHeaders = 64 << 10
)

// pictureField is form.get(name): the first field of the name. A file is not text.
type pictureField struct {
	seen, text bool
	value      string // the first maxPictureField+1 bytes, so a value cut short is never one that means something
}

func (f pictureField) is(value string) bool { return f.text && f.value == value }

// photoField is form.get('photo'): the first field of the name, which may be a text field.
type photoField struct {
	seen, file bool
	data       []byte // the first maxPhoto+1 bytes, so a photo that is too large shows
}

type pictureForm struct {
	revision, kind, id pictureField
	photo              photoField
}

// complete is what readAvatarRequest asks of the fields.
func (f *pictureForm) complete() bool {
	return f.revision.text && (f.kind.is("initials") || f.kind.is("character") && f.id.text || f.kind.is("photo") && f.photo.file)
}

// field is the text field of a name while it has not been seen, nil for a later one and for a name that is not used.
func (f *pictureForm) field(name string) *pictureField {
	switch {
	case name == "expectedRevision" && !f.revision.seen:
		return &f.revision
	case name == "kind" && !f.kind.seen:
		return &f.kind
	case name == "id" && !f.id.seen:
		return &f.id
	}
	return nil
}

// readPictureForm is readForm: it reads the body as a stream and to its end, so a body that is too large or malformed is refused whatever
// its first fields say.
func readPictureForm(r *http.Request) (*pictureForm, error) {
	if r.ContentLength > maxPictureRequest {
		return nil, errors.New("the declared length is over the limit")
	}
	mediaType, params, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil && !errors.Is(err, mime.ErrInvalidMediaParameter) {
		return nil, err
	}
	if mediaType != "multipart/form-data" || params["boundary"] == "" {
		return nil, errors.New("the body is no multipart form")
	}
	body := http.MaxBytesReader(nil, r.Body, maxPictureRequest)
	limited := &budgetReader{r: body}
	// The blank lines are a tail for a body that stops right after a boundary line: without them NextRawPart answers io.EOF there, as it
	// does after the closing boundary.
	parts := multipart.NewReader(io.MultiReader(limited, strings.NewReader("\r\n\r\n")), params["boundary"])
	form := &pictureForm{}
	for {
		limited.left = maxPartHeaders
		part, err := parts.NextRawPart()
		if err == io.EOF { // only the closing boundary: a body that stops early is a wrapped EOF
			break
		}
		if err != nil {
			return nil, err
		}
		limited.left = math.MaxInt
		if err := form.read(part); err != nil {
			return nil, err
		}
	}
	// What follows the closing boundary is ignored, and it counts.
	if _, err := io.Copy(io.Discard, body); err != nil {
		return nil, err
	}
	return form, nil
}

func (f *pictureForm) read(part *multipart.Part) error {
	disposition, params, err := mime.ParseMediaType(part.Header.Get("Content-Disposition"))
	if err != nil {
		return err
	}
	name, named := params["name"]
	if disposition != "form-data" || !named {
		return errors.New("a part has no field name")
	}
	_, file := params["filename"] // an empty file name makes it a file too
	if field := f.field(name); field != nil {
		value, err := io.ReadAll(io.LimitReader(part, maxPictureField+1))
		if err != nil {
			return err
		}
		*field = pictureField{seen: true, text: !file, value: string(value)}
	} else if name == "photo" && !f.photo.seen {
		data, err := io.ReadAll(io.LimitReader(part, maxPhoto+1))
		if err != nil {
			return err
		}
		f.photo = photoField{seen: true, file: file, data: data}
	}
	_, err = io.Copy(io.Discard, part)
	return err
}

// budgetReader refuses to read once left is used up.
type budgetReader struct {
	r    io.Reader
	left int
}

func (b *budgetReader) Read(p []byte) (int, error) {
	if b.left <= 0 {
		return 0, errors.New("the headers of a part are too long")
	}
	n, err := b.r.Read(p)
	b.left -= n
	return n, err
}
