package register

// SetAfterStage installs the seam that runs between the staging and the claim; the returned function removes it.
func SetAfterStage(f func()) func() {
	afterStage = f
	return func() { afterStage = nil }
}

// EncodeURIComponent is the encoder of the session page's path.
var EncodeURIComponent = encodeURIComponent

// SearchParams is the reader of the GET's query.
var SearchParams = searchParams
