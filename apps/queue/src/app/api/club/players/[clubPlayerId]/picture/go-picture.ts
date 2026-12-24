import { sendToGo } from '@rotra/api-proxy/go-forward'
import { errorBody, ServiceError } from '@rotra/db/service/errors'
import { invalid, parseForm, readBody, readPhoto } from './picture-request'

/** As `handleAccountRequest` answers: never in a shared cache. */
function respond(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
      'Content-Type': 'application/json',
    },
  })
}

/**
 * PATCH picture while the Go API owns it. The photo is finished here with the same checks as without
 * Go, because Go has no image library; Go checks the finished file, stores it and saves the saved
 * player. Any other form goes to Go as it came. Supabase and Prisma are never used.
 */
export async function sendClubPictureToGo(request: Request): Promise<Response> {
  const { pathname, search } = new URL(request.url)
  const send = (body: Uint8Array | null, contentType: string | null) => {
    const headers = new Headers(request.headers)
    if (contentType === null) headers.delete('content-type')
    else headers.set('content-type', contentType)
    return sendToGo({ method: 'PATCH', headers, body, nextUrl: { pathname, search } }, 'club')
  }
  try {
    // Nobody who is signed out may cost a 4 MiB read and an image decode. Go checks the pass before it
    // reads the form, so a request with no form gets 422 when the club is signed in, and Go's real
    // answer otherwise. Checking the pass here is not enough: Go also refuses a revoked session and a
    // disabled account.
    const signedIn = await send(null, null)
    if (signedIn.status !== 422) return signedIn
    await signedIn.body?.cancel()

    const body = await readBody(request).catch(() => {
      throw invalid()
    })
    const form = await parseForm(request, body)
    if (form.get('kind') !== 'photo') return await send(body, request.headers.get('content-type'))

    const photo = await readPhoto(form)
    const finished = new FormData()
    finished.set('kind', 'photo')
    finished.set('photo', new Blob([new Uint8Array(photo.bytes)], { type: photo.contentType }))
    // Response writes the form and names its boundary.
    const encoded = new Response(finished)
    return await send(
      new Uint8Array(await encoded.arrayBuffer()),
      encoded.headers.get('content-type'),
    )
  } catch (error) {
    if (error instanceof ServiceError) return respond(error.status, errorBody(error))
    console.error(
      '[club picture] unexpected error',
      error instanceof Error ? error.name : typeof error,
    )
    return respond(500, { error: { code: 'internal', message: 'Something went wrong.' } })
  }
}
