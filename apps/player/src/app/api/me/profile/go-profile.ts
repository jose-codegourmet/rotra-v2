import { sendToGo } from '@rotra/api-proxy/go-forward'
import { errorBody, ServiceError } from '@rotra/db/service/errors'
import { readAvatarRequest } from './avatar-request'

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

/** The picture choice as a new form, with only the fields that Go reads and a photo already finished. */
async function pictureForm(request: Request): Promise<Response> {
  const { choice, expectedRevision } = await readAvatarRequest(request)
  const form = new FormData()
  form.set('expectedRevision', expectedRevision)
  form.set('kind', choice.kind)
  if (choice.kind === 'character') form.set('id', choice.id)
  if (choice.kind === 'photo')
    form.set('photo', new Blob([new Uint8Array(choice.bytes)], { type: choice.contentType }))
  // Response writes the form and names its boundary.
  return new Response(form)
}

/**
 * PATCH profile while the Go API owns it. A JSON save goes to Go as it came. A picture is read with the
 * same checks as without Go and a photo is finished here, because Go has no image library; Go checks the
 * finished file, stores it and saves the player. Supabase and Prisma are never used.
 */
export async function sendProfileToGo(request: Request): Promise<Response> {
  const nextUrl = { pathname: '/api/me/profile', search: new URL(request.url).search }
  const send = (body: ReadableStream<Uint8Array> | Uint8Array | null, contentType?: string) => {
    const headers = new Headers(request.headers)
    if (contentType) headers.set('content-type', contentType)
    return sendToGo({ method: 'PATCH', headers, body, nextUrl }, 'player')
  }
  // The same test as the TypeScript path and Go make, so all three agree on what is a picture.
  if (!request.headers.get('content-type')?.startsWith('multipart/form-data'))
    return send(request.body)
  try {
    // Nobody who is signed out may cost a 4 MiB read and an image decode. Go checks the pass before it
    // reads the form, so an empty form gets 422 when a player is signed in, and Go's real answer
    // otherwise. Checking the pass here is not enough: Go also refuses a revoked session, a disabled
    // account and a player who must connect Google.
    const signedIn = await send(null, 'multipart/form-data')
    if (signedIn.status !== 422) return signedIn
    await signedIn.body?.cancel()

    const form = await pictureForm(request)
    return await send(
      new Uint8Array(await form.arrayBuffer()),
      form.headers.get('content-type') ?? undefined,
    )
  } catch (error) {
    if (error instanceof ServiceError) return respond(error.status, errorBody(error))
    console.error(
      '[profile picture] unexpected error',
      error instanceof Error ? error.name : typeof error,
    )
    return respond(500, { error: { code: 'internal', message: 'Something went wrong.' } })
  }
}
