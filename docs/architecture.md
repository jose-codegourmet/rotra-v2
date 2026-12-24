# Architecture — ROTRA v1

**Last verified:** 2026-11-13 (D-2026-11-13-01 rows) · **Status:** target architecture for the v1 rebuild. Mock mode is the
default; an opt-in real mode is partly connected (§5, §8, §10). Current status: [MVP hub](mvp/README.md).

**Read this when** you add an app, package, route, provider, data hook, or dependency, or need to know
where something belongs. For *how to write* the code, read [coding-conventions.md](coding-conventions.md).

---

## 1. What exists today

| Path | State |
|---|---|
| `apps/` | Three Next.js 16 apps with mock route/container code, plus the separate static prototype app in `apps/mockup`. Queue includes preparation, console, results and public sessions; Player includes profiles, ranking/history and account flows; Admin includes sign-in and workspace navigation. File presence is not end-to-end verification |
| `packages/config` | Shared tsconfig and `theme.css`: Tailwind 4 tokens copied from the prototypes (F02.1) |
| `packages/ui` | Shared visual components and forms with stories and metadata, plus `cn`, `ComponentMeta` and the one Storybook |
| `packages/schema` | Shared Zod field families, phone/money tests, Vitest (F05.1) |
| `packages/data` | In-memory store, mock auth, club/session and Player fixtures, fetchers, query keys and hooks |
| `packages/db` | Server-only Prisma 7 package (F07.8 scaffold); schema groups and services land through [F07 #241](https://github.com/jose-codegourmet/rotra-v2/issues/241) (§10) |
| `openspec/` | Focused Player implementation records restored at the product owner’s request; see `openspec/README.md`. Product and prototype docs retain precedence |
| `apps/mockup/*/*.html` | The three clickable prototypes: the design source of truth |
| `Makefile`, root `package.json` scripts | Run the three apps through Turborepo (F01.1) |
| `.husky/`, `.github/` | Commitlint hook (pre-commit lint disabled) and advisory CI; see ways-of-working §5 |

All three apps mount QueryClient providers. Flows use in-memory mocks by default; real mode connects
Route Handlers and `packages/db` services for parts of each app (see the [MVP hub](mvp/README.md)). Player implementation and remaining account/claim
scope are recorded in `openspec/specs/player-information/spec.md`; no complete numerical ranking
engine is implemented.

---

## 2. The shape of the system

Three Next.js 16 apps share a component library and a data layer that runs on mocks by default.
Opt-in real mode (Supabase + Prisma) keeps the screen and hook contracts and swaps mock fetchers for
Route Handlers; the offline infrastructure in §5 and §9 is not built yet.

```text
rotra/
├── apps/
│   ├── queue/        @rotra/queue    Club operator app (main v1 product)      :9000
│   ├── player/       @rotra/player   Player Information: profiles, leaderboard :9001
│   ├── admin/        @rotra/admin    Platform owner tools                      :9002
│   ├── mockup/       @rotra/mockups  Canonical routed HTML prototypes          :9003
│   ├── landingpage/  @rotra/landingpage rotra.club marketing site (static export) :9004
│   └── e2e/          @rotra/e2e      Playwright regression suite, local Supabase :9100-9102
├── packages/
│   ├── ui/           @rotra/ui       Every visual component and form + the one Storybook
│   ├── data/         @rotra/data     Domain types, fixtures, mock store, fetchers, query keys, hooks
│   ├── schema/       @rotra/schema   Shared Zod field schemas (email, phone, date, money, …)
│   ├── config/       @rotra/config   tsconfig bases + Tailwind 4 theme tokens (CSS)
│   ├── api-proxy/    @rotra/api-proxy Server-only proxy code the apps share: Go forwarding, data mode check
│   └── db/           @rotra/db       Prisma schema + server services (real mode)
├── docs/                             Product, screen, database, and engineering docs
└── email-templates/                  Supabase auth email HTML (copy-paste artifacts)
```

Ports are set in each app's `dev` and `start` scripts.

The separate prototype workspace `apps/mockup` runs on port 9003 (`pnpm mockups`). Its
Node HTTP server and browser History API expose `/player`, `/queue`, and `/admin`, with the
actual app paths beneath those prefixes. It serves the canonical HTML designs with optional
routing adapters and keeps their fictional browser-local stores. It does not import the real
apps or provide operational persistence/auth. See its [route map](../apps/mockup/README.md).

Production uses one Vercel Services project rooted at `./`. Host rewrites map `mockup.rotra.club`,
`queue.rotra.club`, `player.rotra.club` and `admin.rotra.club` to their matching `apps/` directories.
The mockup service publishes `dist/public` as static files; the other services use Next.js. The manual
Deploy production workflow builds and publishes all five services together. Domain attachment/DNS
is configured outside the repository; see the [deployment setup](../README.md#production-deployments).

The Queue, Player and Admin services export OpenTelemetry traces to Grafana Cloud when
`OTEL_EXPORTER_OTLP_ENDPOINT` is set; locally, `make observability-up` runs a Grafana stack. See
[observability](observability.md).


### Product → app

| Product | App | Prototype (design reference) | Business rules |
|---|---|---|---|
| Queue | `apps/queue` | [rotra-queue.html](../apps/mockup/queue-app/rotra-queue.html) | [Queue](business_logic/product/queue/README.md) |
| Player Information | `apps/player` | [rotra-player.html](../apps/mockup/player-app/rotra-player.html) | [Player Information](business_logic/product/player-information/README.md) |
| Admin | `apps/admin` | [rotra-admin.html](../apps/mockup/admin-app/rotra-admin.html) | [Admin](business_logic/product/admin/README.md) |

The **public session page** (session link) is part of the Queue product but is served by the Player
app at `/s/[slug]` ([D-2026-11-28-01](mvp/decisions/2026-11-28.md#d-2026-11-28-01)): no sign-in,
separate audience, its own route group, no Player top bar. Queue keeps `/s/[slug]` as a permanent
redirect for links already shared. Its containers live in `@rotra/session-page`, which the Player page
and Queue's operator preview both render. World is v2: no app, no routes.

---

## 3. Dependency rules

```text
apps/*  ──►  @rotra/ui  ──►  @rotra/schema
   │             │  (import type only)
   │             └──────────►  @rotra/data (types)
   ├──────►  @rotra/session-page  ──►  @rotra/ui, @rotra/data, @rotra/schema
   ├──────►  @rotra/data  ──►  @rotra/schema
   ├──────►  @rotra/schema
   └──────►  @rotra/config        (everything may use config)
```

| Rule | Why |
|---|---|
| `@rotra/ui` never imports hooks, fetchers, or the mock store, only `import type` from `@rotra/data` | Components stay pure and Storybook-able; data wiring lives in apps |
| `@rotra/data` never imports `@rotra/ui` or an app | Swapping mocks for real fetchers touches one package |
| Apps never import each other | Each app builds independently; the Services deployment releases them together |
| A package never imports from an app | No cycles |
| `@rotra/db` is imported only by server code (route handlers) | Prisma never reaches a client bundle |
| `@rotra/api-proxy` is server-only (`proxy.ts`, server pages, route handlers, `@rotra/db`); it imports no other workspace package | The proxy secret and data mode never reach a client bundle, and it outlives `@rotra/db` (B-51) |
| `@rotra/session-page` holds only the public session page's containers (hooks + `@rotra/ui` pieces); apps import it, it never imports an app or `@rotra/db` | The Player page and Queue's operator preview render one copy ([D-2026-11-28-01](mvp/decisions/2026-11-28.md#d-2026-11-28-01)) |

**Imports go through `package.json` `exports` subpaths**, one per component or module, e.g.
`@rotra/ui/match-card`, `@rotra/data/queue-session`, `@rotra/schema/phone`. There are no `index.ts`
barrels anywhere.

### Shared queue rules: Go and WebAssembly

**Decided, not built** ([D-2026-11-14-01](mvp/decisions/2026-11-14.md#d-2026-11-14-01),
[D-2026-11-13-08](mvp/decisions/2026-11-13.md#d-2026-11-13-08)). The rules both the device (offline) and the
server run (court fill, match checks, courts and time, game counts, roster and waitlist) have **one
copy, in Go**, under `apps/api/internal/rules`. The server calls it directly; the device runs the same
code built to WebAssembly (`apps/api/cmd/ruleswasm` → `packages/rules-wasm`, a `.wasm` file plus a
typed wrapper that `@rotra/data` imports). Every other rule lives only in Go.

**Changing a shared rule** means changing the Go rule; there is no other copy to edit. In the same PR:

1. Edit the Go rule and its JSON cases in `@rotra/rule-cases`.
2. Rebuild the `.wasm` and regenerate the TypeScript types (`tygo`), and commit both.
3. A change in what the rule returns adds a new rules version, not an edit of the live one, so a
   running Queue Session keeps the rules it started with.

`make check` compares a fingerprint of the Go rule files with the committed build and fails when the
`.wasm` is stale. Until the swap to the wrapper, today's TypeScript copies in `@rotra/data` still run:
a PR changing one updates its cases in the same PR, and the Go copy follows before the next Go merge.
Details: [rule-cases track](../conductor/tracks/rule-cases_20261113/spec.md#shipping-a-rule-change-g13g16).

**Written in TypeScript first, Go copy pending.** A new rule (not an edit of a live one) is written in
`@rotra/data` or `@rotra/schema` with its cases committed, then the Go copy, the runner, the `.wasm` rebuild and the
wrapper export follow before the next Go merge. Until then the Go tests and the WebAssembly wrapper test skip that
one file through a named list (`GoCopyPending` in `apps/api/internal/rulecases`, `GO_COPY_PENDING` in
`packages/rules-wasm/test/rulesWasm.test.ts`); the PR that adds the Go rule removes the key from both. `expectedFinish`
(courts and time; expected finish per scoring mode, [D-2026-11-23-08](mvp/decisions/2026-11-23.md#d-2026-11-23-08), #1067)
is `match.ExpectedFinishOf` (`apps/api/internal/rules/match/expectedfinish.go`, next to the scoring table it reads), and
`levelRestrictionBlock` (roster; session level restrictions, [D-2026-11-19-12](mvp/decisions/2026-11-19.md#d-2026-11-19-12),
#1076) is `apps/api/internal/rules/roster/level_restriction.go`; its cases are
`packages/rule-cases/cases/v1/roster/levelRestrictionBlock.json`. `ordinaryOpenSlots` (roster; reserved session
slots, [D-2026-12-03-01](mvp/decisions/2026-12-03.md#d-2026-12-03-01), #1216) and `rankedAtFinish` (roster; ranked
sessions need 2 courts and 16 players present at Finish, [D-2026-12-14-02](mvp/decisions/2026-12-14.md#d-2026-12-14-02))
went through this too and are now in Go (`apps/api/internal/rules/roster/roster.go`); their cases are
`packages/rule-cases/cases/v1/roster/ordinaryOpenSlots.json` and `rankedAtFinish.json`. None is pending now. The Plan Ahead pool and ranking are a draft-generation strategy, not a
shared rule: they live only in `@rotra/data` (`match/planAhead.rules.ts`).

---

## 4. Inside an app (Next.js 16 App Router)

```text
apps/queue/src/
├── app/
│   ├── layout.tsx                       Root layout: fonts, <html data-theme>, providers, fixed-scale viewport (queue)
│   ├── (auth)/login/page.tsx            Club sign-in
│   ├── (operator)/                      Signed-in club screens; shared shell layout
│   │   ├── layout.tsx                   Top bar (sync status, theme switch), left nav, bottom dock
│   │   ├── page.tsx                     Home dashboard
│   │   └── sessions/[sessionId]/
│   │       ├── page.tsx                 Thin server component: awaits params, renders the container
│   │       ├── loading.tsx · error.tsx
│   │       └── _components/
│   │           └── session-console/
│   │               ├── SessionConsole.tsx       'use client' container: hooks + @rotra/ui pieces
│   │               └── SessionConsole.meta.ts
│   └── (public)/s/[slug]/page.tsx       Redirect to the Player app's public session page
├── providers/                           QueryClientProvider, Redux Provider, ThemeProvider, Toaster
├── store/                               Redux Toolkit: auth + UI chrome only
│   └── slices/<name>Slice.ts
└── proxy.ts                             Route guard (Next 16 replaces middleware.ts)
```

Route paths above illustrate the pattern; the real route list comes from the screen docs' navigation
([navigation.md](screens/product/navigation.md)) and is fixed in each app's scaffold ticket. Screen IDs
(`Q-CONSOLE`, …) are documentation names, not URLs.

| Layer | Owns | Never |
|---|---|---|
| `page.tsx` / `layout.tsx` | Route params, metadata, choosing the container | Data fetching through hooks, visual markup beyond layout |
| `_components/<name>/` | Calling `@rotra/data` hooks, mutations, toasts, arranging `@rotra/ui` pieces | Its own visual design: anything with its own look goes in `@rotra/ui` |
| `@rotra/ui` component | Markup, styles, animation, accessibility, local UI state | Fetching, routing, global state |

### Share-link previews

Three routes export `generateMetadata` (title, description, Open Graph `website` with `siteName`
ROTRA, Twitter `summary`) so a pasted link previews the page instead of the app title (#720):
`apps/player/src/app/(public)/s/[slug]/page.tsx` (session title), `apps/player/src/app/(auth)/register/[clubId]/page.tsx`
(club name; `?k=` is never read) and `apps/player/src/app/(auth)/claim/[token]/page.tsx` (one copy
for both the profile invite and the claim-play link, never a person's name). The copy lives in each
`page.tsx`. Real mode reads the name through the same `@rotra/db` service the route's Route Handler
uses; mock mode reads `@rotra/data/fixtures/*`. Any failure, unknown id or missing name falls back to
the ticket's generic copy; `generateMetadata` never throws.

---

## 5. Data flow

### Mock phase (now)

Individual presence uses a transient QueryClient/session-scoped DebouncedBatch overlay, observed by useSessionRoster. Accepted query data remains separate so background refetches cannot overwrite newer intent. useDebouncedBatch handles lifecycle flushes; setPresenceMany makes one guarded atomic mock write. Other roster mutations await pending presence first. Payments use the same helper: useSetPaymentMarks batches desired paid states, and useSessionPayments overlays intent onto accepted marks for every reader and derives totals with the existing paymentTotals rule. Both use 800 ms and flush on panel exit; this is not durable offline storage.

The roster burst batch (#718) uses the same helper for structural changes: adding a player (saved, Player Information or new), removing a roster player, and accepting or declining a join request, in preparation and live. `session-roster/rosterBatch.ts` keys each tap (player added, row removed, request decided), lays the pending operations over the accepted roster read in `useSessionRoster` (temporary row ids until the server replies), and after 800 ms without another tap sends the burst in click order as one `applyRosterBatch` call: in the mock one `queueMutation` with one Roster sync entry; in real mode one `POST /api/sessions/[sessionId]/roster/batch` over `@rotra/db/queue/session-roster#applyRosterBatch`, one locked-session transaction that reuses the single-op rules and is repeat-safe per `operationId`. Add then remove of the same player before sending cancels out; accept then decline of the same request sends the last decision. A refused burst drops only its own operations from the overlay (later taps stay), and the last error callback the screen passed shows one toast with the server's reason. The hooks (`useAddSavedPlayerToSession`, `useRemoveRosterPlayer`, `useConfirmRequest`, `useDeclineJoinRequest`, …) keep `mutate(input, options)` and settle at once; `flushSessionRoster(sessionId)` runs where the presence flush runs (tab changes, Session done, page hide and exit), and every other roster command awaits both batches first.

```text
@rotra/ui component (props)
  ◄── _components container ('use client')
        └─ useQueueSession(id) / useStartMatch()        @rotra/data/<domain>/hooks
             └─ TanStack Query (queryKeys.ts)
                  └─ fetchers.ts  ──►  mock store (in memory, seeded from fixtures, fake latency)
```

- **Generate matches drafts** (formerly called Auto Queue; renamed 2026-11-06; code names unchanged) are per-session in-memory batches outside accepted matches. Selection and clearing write no sync log; only explicit atomic transfer allocates match numbers. Drafts and confirmations reset with the mock store (in real mode they live in `real/autoQueue.ts` and reset on reload).
- **Fixtures** in `@rotra/data/fixtures/` copy the prototypes' sample clubs, players, sessions, and
  results. Storybook and the mock store use the same fixtures.
- **The mock store** keeps state in memory for the page visit and resets on reload. Mutations change
  it and invalidate the right query keys, so screens behave like the prototype.
- **Dev toggles** (offline, license expired, next save fails, conflict) mirror each prototype's
  "Prototype" menu. They are developer tools, never product features, and are excluded from production builds.

Profile picture drafts (#567) remain in the shared sheet until Done. `@rotra/data/player/photo`
prepares HEIC locally with the approved lazy `libheif-js` worker and mocks the final transform in memory.
Real Done sends the original web-format file plus crop to the owner-only `/api/me/profile` handler;
Next's bundled Sharp preserves each GIF/WebP frame and encodes immutable multi-format Storage objects.
See [picture storage](database_design/product/player-information/modules/identity.md#profile-picture-storage-542).

### Real mode (opt-in, partial)

The frontend compatibility goal is to keep visual components and hook contracts stable as
`fetchers.ts` calls the app's Route Handlers:

```text
fetchers.ts ──► app/api/<feature>/route.ts ──► @rotra/db/<feature>-service ──► Prisma ──► Supabase Postgres
```

Writes go through **route handlers**, not Server Actions: the Queue app's offline sync needs a stable
HTTP API, and one write path is easier to review. Adding a Server Action needs a decision first.

This also requires real session verification, authorized domain services, reviewed Prisma schemas,
serialization/error contracts, account-scoped caches, and the Queue working copy/outbox/replay
engine. Mocks are not a fallback after a real write fails. The [command inventory](database_design/product/command-contracts.md)
records the existing code surface and unresolved transport decisions; it does not approve API URLs.

**No Supabase Realtime.** Screens refetch with TanStack Query. Live updates come from the Go API ([D-2026-11-13-01](mvp/decisions/2026-11-13.md#d-2026-11-13-01), B-08): in real mode with `NEXT_PUBLIC_ROTRA_STREAM_URL` set, each app's `LiveBridge` (`packages/data/src/live`) opens one stream and marks the matching TanStack Query roots stale on each `changed`; the session version goes in the read's request (`minVersion`), never in a query key. Otherwise nothing pushes. Refresh, pull-down and tab-return refresh stay the fallback.

---

## 6. Styling, theming, and motion

| Concern | Decision |
|---|---|
| CSS | Tailwind CSS 4, configured in CSS (`@theme`), not a JS config |
| Tokens | Copied from the prototypes' CSS variables (`--bg`, `--surface`, `--elev`, `--fg`, `--fg2`, `--fg3`, `--accent`, `--border`, `--warn`, `--error`, `--court*`, `--r`, …) into `@rotra/config`, mapped to Tailwind utilities |
| Themes | Both ship. **Dark by default**; light via `<html data-theme="light">`; choice remembered per device. The prototypes' theme rules are the reference |
| Fonts | Manrope (UI) and JetBrains Mono (IDs, numbers), plus Silkscreen for the Player leaderboard podium, loaded with `next/font` |
| Base components | shadcn/ui (Radix) **for behaviour and accessibility only**; restyled to match the prototypes exactly |
| Motion | `motion` (`motion/react`) for component animation; all motion respects reduced-motion |
| Tables | TanStack Table v8 behind a `@rotra/ui` data-table component |

The tokens live in `packages/config/theme.css` ([its AGENTS.md](../packages/config/AGENTS.md) lists the
utilities). The old visual spec in [branding.md](branding/branding.md) is superseded by the prototypes
for every visual decision.

---

## 7. State

| Kind | Tool | Examples |
|---|---|---|
| Server / mock data | TanStack Query v5 | Sessions, roster, queue, matches, profiles, leaderboard, clubs, licenses |
| Global client state | Redux Toolkit | Signed-in account, nav collapsed, dev toggles |
| Component state | `useState` / `useReducer` | Sheet open, selected tab, draft lineup before confirm |
| Form state | React Hook Form + Zod | Every form |
| Theme | Small provider in `@rotra/ui` | `data-theme` + per-device storage |

Redux never holds server data and has no async thunks.

---

## 8. Auth (real for Queue, Admin and Player)

| App | Who signs in | How |
|---|---|---|
| Queue | Club account | Username + password. Forgotten password is reset by the platform owner |
| Player Information | Registered player | Email + password; Admin-reviewed recovery requests (#491) |
| Admin | Platform owner | Admin sign-in |
| Public pages | Nobody | No auth |

In mock mode, sign-in is mocked like the prototypes (anything signs in) and `proxy.ts` only checks a
mock session. In real mode, Queue (club), Admin and Player sign-in use Supabase Auth (below); Player
registration (`/api/claim/[token]`) and Admin-reviewed password reset (`/api/auth/{password-reset,reset-password}`; #491)
are real too (#483). **No Facebook or any social login**, except Google sign-in for players behind the
`player_google_sign_in` flag ([D-2026-11-16-01](mvp/decisions/2026-11-16.md#d-2026-11-16-01)): written on Supabase Auth,
not run against Google yet ([setup and design](backend/google-sign-in-setup.md)).

**Server boundary (F07.20).** `ROTRA_DATA_MODE` (server-only, default `mock`) picks the path; there is
no fallback from real to mock. `NEXT_PUBLIC_ROTRA_DATA_MODE` (F07.34) is its client mirror: set both
to `real` in each app's own `.env.local` (Next reads env files from the app folder, not the repo root).
Dev-only, mock mode: `NEXT_PUBLIC_ROTRA_MOCK_FLAGS=player_google_sign_in` (comma-separated keys) forces those feature flags on in an app, because Admin's and the Player app's mock stores are separate; ignored in real mode and in production builds. The Player app reads flags with `readPlayerGoogleSignInEnabled()` in the root layout and `usePlayerGoogleSignInEnabled()` (real mode: a fresh server read over `@rotra/db/player/feature-flags`, which makes Player pages dynamic).

| Layer | Real mode |
|---|---|
| `proxy.ts` | `@rotra/db/auth/proxy-session` verifies the Supabase JWT (`getClaims`), refreshes session cookies, deletes `rotra-mock-*` cookies, and redirects. Navigation only; it never loads Prisma |
| Beta forwarding | `@rotra/api-proxy/go-forward` and `@rotra/api-proxy/go-read` (`readFromGo`: server-side GET to Go with the proxy secret, 10 s timeout, null on 404, throws otherwise; used only by Queue `/s/[slug]` `generateMetadata` when `ROTRA_GO_API_URL` is set, since the other service-reading pages need the viewer's sign-in or aren't ported) (called first in every `proxy.ts`; lives in `packages/api-proxy` with `@rotra/api-proxy/data-mode`, B-51). Only with `ROTRA_GO_API_URL` set: `/api/*` paths under `ROTRA_GO_MOVED_AREAS` (comma-separated prefixes, whole-segment match, empty = none) are forwarded to Go with `X-Rotra-Proxy-Secret: $ROTRA_PROXY_SECRET` and the client IP (`X-Forwarded-For`, `X-Real-IP`), 10 s timeout, no retry (one exception since 2026-12-24, D-2026-12-24-03: the club app's `PATCH /api/club/players/{clubPlayerId}/picture` is never forwarded; its Route Handler processes the photo and sends the finished picture to Go itself; the same holds for the Player app's `PATCH /api/me/profile`, D-2026-12-24-05, whose handler also sends a plain JSON save on to Go unchanged); timeout or network failure answers `503 { error: { code: 'unavailable', message } }`. In that mode `proxy.ts` never calls Supabase: everyone is signed out (protected pages redirect to `/login`, other paths pass through). Unset: nothing changes (B-30, B-32, B-46). Prefixes are added per move track. Once their Go routes are deployed: Queue `/api/clubs,/api/profile-banners,/api/profile-characters,/api/license,/api/sync,/api/players,/api/leaderboard` and, with go-writes-queue (listable once its local offline-replay check, task 5.1, and the owner's money and finalization sign-off are done), `/api/inventory,/api/join-requests,/api/sessions,/api/venues,/api/public-sessions`; Player `/api/profile-banners,/api/profile-characters,/api/ranking-settings,/api/leaderboard,/api/rtr-ids,/api/invites,/api/players,/api/account,/api/matches` and, with go-writes-queue, `/api/clubs,/api/public-sessions` (every route and method under it is in Go, including `POST /api/public-sessions/[slug]/sign-out`); Admin `/api/audit-events,/api/sales,/api/license-operations,/api/clubs,/api/contact-change-requests,/api/feature-flags,/api/password-reset-requests,/api/ranking-settings,=/api/players/archive,=/api/players/gender` (go-writes-admin-player; the last two are exact paths, since the `/api/players` prefix is not listable yet). Not listable yet (each still has a write or a route Go does not serve): Player `/api/me` (its `PATCH /api/me/profile` answers 503 for the picture upload, which is the pictures track; every other `/api/me/*` route is in Go, so a deeper prefix such as `/api/me/clubs` is listable on its own), `/api/register` (`GET /api/register/[clubId]` is in Go since 2026-12-23, BL-50, and BL-66, BL-67 and BL-69 are fixed (the `GET` is behind the public-read limiter, D-2026-12-23-08; a `session` value with a null character answers 404, D-2026-12-23-09); `POST /api/register/[clubId]/google` is registered in Go, `auth/register/google.go`), `/api/claim` (every route, `POST /api/claim/[token]/google` included, is registered in Go, `auth/google/google.go`; no missing route is known, and the claim behaviours Go did differently, BL-45 to BL-47 in `conductor/tracks.md`, were fixed 2026-12-22: it is listed together with `/api/auth`), `/api/auth` (every route, the Google routes included, is registered in Go, `auth/google/google.go`; no missing route is known: it waits on the go-sign-in track and on Google sign-in being checked against real Google, BL-21); Queue `/api/club` (`PATCH /api/club` with a `logoUrl` answers 503: the logo upload is the pictures track); Admin `/api/players` as a prefix (`PATCH /api/players/{playerId}` with a new photo is not in Go: pictures track; Archive and Set gender, `PATCH /api/players/archive` and `PATCH /api/players/gender`, are in Go and listed above as exact paths), the banner and character libraries (their create routes upload an image: pictures track); when all have moved the value is `/api`, and ship-and-retire deletes the variable so every `/api/*` goes to Go ([lifecycle](backend/infrastructure.md#side-by-side-with-the-current-apps-b-10)) |
| Route Handler | `handleAccountRequest(audience, routeCookieAdapter(await cookies()), run)` from `@rotra/db/service/handler`: verifies the session again, maps the subject to the app's account type from current server state (provisioned/not disabled club account, not disabled player account, active admin), then `run` checks scope with `@rotra/db/service/authorize` (`requireOwnClub`, `requireOwnPlayer`, `requireAdmin`, `requireClubEntitlement`, `requireRevision`) |
| Sign-in | `@rotra/db/auth/sign-in` (`handleSignIn`, `handleSessionRead`, `handleSignOut`) behind `/api/auth/{sign-in,session,sign-out}` in Queue and Admin (and Player since #483). Bodies are the shapes the existing hooks read (`MockSession`, `AdminSession`) |
| Session cookie | One per app: `sb-rotra-{club,player,admin}-auth` (`authCookieName(audience)` in `@rotra/db/auth/supabase`), never Supabase's default shared name. Cookies ignore the port and are shared across a parent domain, so a shared name would make the apps one session: a club sign-in on `localhost:9000` would replace the Admin sign-in on `localhost:9002`. Every Supabase client, the proxy included, passes the app's audience |
| `@rotra/data` fetchers | Journey fetchers branch on `isRealDataMode()` (`@rotra/data/real/mode`) to `real/*` clients that call the app's own `/api/*` and map DTOs back to the hook types; errors become the same `MockError` kinds. Every other fetcher, and any mock store read or write, fails with "This part of ROTRA isn't connected to saved data yet." in real mode |
| Public reads | `handlePublicRead(id, run)`; only IDs in `PUBLIC_READS` are anonymous, each with an allowlisted projection |
| Responses | Private: `Cache-Control: private, no-store`, `Vary: Cookie`. Bodies pass `toJson` (`@rotra/db/service/serialize`): UUIDs as strings, instants as ISO strings, bigint revisions as decimal strings, money as `{ amountMinor, currency }`, null kept; class instances such as Prisma models are refused. Errors are `{ error: { code, message, fields? } }` (`@rotra/db/service/errors`); another club's or player's ID answers `not_found` |
| Client | `useAccountScope(accountId)` / `clearAccountQueries` (`@rotra/data/auth/account-scope`) drop the previous account's queries on account change or sign-out, keeping `auth`/`sync` queries and every mutation, so unsynced evidence survives |

**Club logos (#374).** In real mode, the existing logo picker writes through `PATCH /api/club`.
The authorized service uploads a normalized PNG to the public `club-logos` Supabase Storage bucket
and persists its immutable URL in `clubs.logo_ref` under the displayed settings revision. Removing
it saves null. Queue and Admin readers expose the saved reference instead of returning no logo.
Bucket setup and snapshot retention are documented in [clubs/licenses](database_design/product/admin/modules/clubs-licenses.md#club-logo-persistence-374).

**Inventory (#375).** In real mode the `@rotra/data/inventory` fetchers call Queue's
`GET`/`POST /api/inventory`, `POST /api/inventory/[itemId]/stock` and `DELETE /api/inventory/[itemId]`,
backed by `@rotra/db/queue/financials`. The hooks, `inventoryKeys.list` and the DTO (`items[].runningLow`,
`stockValue` in centavos) are unchanged, so Q-INVENTORY, the session-setup cost estimate and the
operator shell read saved items. An add uses an ID generated once per open sheet (a retry saves one
item); an edit sends the displayed `revision` and a stale one is a conflict; − / + are atomic ±1 with
no revision check, so quick taps never conflict. Inventory is online only in real mode (#245): offline,
nothing is sent and the screen says so.

**Leaderboards (#918).** The Player app reads annual, monthly and weekly top-50 standings from
`GET /api/leaderboard?period=&offset=&limit=` and `GET /api/leaderboard/search?period=&q=`. Both
apply the viewer's privacy rules and send `private, no-store`. The account-only
`GET /api/leaderboard/me?period=` also returns the player's place and wins below the cutoff. Profiles
and Compare use the same top-50 places. The mock and Prisma readers apply the same ordering and
calendar rules to recorded matches. Skill-rating constants remain open in #247.

**Public session (#398).** In real mode the `@rotra/data/public-session` fetchers call Queue's
`GET /api/public-sessions/[slug]` (`handlePublicRead('public-session.page')`), `POST …/join-request`
and `GET …/my-request` (`handleVisitorRequest`), backed by `@rotra/db/queue/public-session`. Hooks,
`publicSessionKeys` and the `PublicSessionPage` / `MyJoinRequest` DTOs are unchanged, so Q-PUBLIC-*,
the operator's public-page preview and the Record › Public tab read the allowlisted page. A 404 stays
`PublicSessionNotFoundError`. Request to join sends a `requestId` generated once per open sheet (a
retry with the same fields saves one request); the receipt (proposal pending #248) is set only as an
httpOnly, same-site browser-session cookie scoped to `/api/public-sessions/[slug]`, so a reload keeps
the visitor's status and a missing or non-matching receipt reads as null. Receipt expiry and
lost-receipt recovery stay open in #248. Sending needs internet; offline nothing is sent.

**Device, sync and batch (#399, #477, #722).** Real mode has a durable device copy and an outbox
([D-2026-11-11-04](mvp/decisions/2026-11-11.md#d-2026-11-11-04), option A). The copy is raw IndexedDB
(`packages/data/src/device/deviceCopy.ts`, database `rotra-queue-device`, keys scoped by account id,
stores `bodies`, `downloads`, `outbox`, `aliases`): `downloadSession` fetches every GET the session
screens read and writes them with one download record in a single transaction, `realRequest` keeps
later successful GETs of a downloaded session (and the club-level reads while one is downloaded) and
answers those GETs from the copy while offline, or while the session has changes waiting in the
outbox; `getDeviceDownloads` lists the records and sign-out clears the account's copy, outbox and
aliases. **Offline writes** go through one door, `dispatch(name, args, local)` in
`packages/data/src/outbox/dispatch.ts`: mock mode runs the mock path; real mode online sends the
real adapter named in the registry (`outbox/commands.ts`); real mode offline on a downloaded session
(or online while that session still has commands waiting, so order is kept) builds a `MockState`
from the copy's bodies (`outbox/workingState.ts`), runs the existing mock reducer over it through
`withWorkingState` in `mock/store.ts`, writes the changed bodies and the command
(`{ operationId, name, args, recordedAt, sessionId, text, area, localData, created }`) in one
transaction, and answers "· Saved on this device, waiting to sync". A storage failure answers that
the change could not be saved on this device and changes nothing. **Replay** (`outbox/replay.ts`)
runs when the connectivity signal returns online (and at startup): commands in sequence order through
their real adapters with the command's own `operationId`, a fresh queue read before each so the
revisions sent are current, server ids learned from each reply (or a roster re-read) and rewritten
into the commands that follow; a 409 marks the command for Q-CONFLICT (Keep the server's version
drops it, Retry sends it again), any other failure keeps it and the sync status needs attention;
a session with nothing left waiting has its copy downloaded again. Still online only: setup, Start,
Delete, Cancel, Session done, Publish, Manual | Auto Queue, Generate matches drafts › Add to Main
Queue, global player search, roster level and remove, join-request decisions. `@rotra/data/sync`
reports the outbox: `pendingCount` is its length, `syncing` a running replay, `problem: 'retry'` a
refused replay, `canFinishAndSync` is online with nothing waiting; `getSyncLog` lists the outbox as
Waiting to sync and this tab's replayed commands as Synced; `retrySync` replays then re-reads
`GET /api/sync`; `getSessionIntegrity` reports a refused command as `conflicts`, unsent commands or
offline as `records_missing`, else the server's completeness; `answerInterruption` Yes replays
(`awaiting_original` while offline), No clears the session's commands and removes its copy.
**Play-history file** (`outbox/playHistory.ts`): `playhistory.json` =
`{ format, version, exportedAt, clubCopy, sessions: [{ session, deviceCopy, outbox }] }`; import
merges commands by `operationId` after this device's own, takes the file's copy only for sessions not
held here, then replays. The server's stream protocol (`registerDevice`, `enrollStream`,
`uploadOperations`, `sealStream`) is not built for MVP. `@rotra/data/batch` is a client-side debounce
over each domain's own fetcher (presence, payment marks, and the roster burst batch of #718), so it
needs no adapter; the batches flush before a roster command and land through the same door.

**Session cost and payments (#397).** In real mode `getSessionCostEstimate` calls Queue's
`GET /api/sessions/[sessionId]/cost`, and the `@rotra/data/session-payment` fetchers call
`GET`/`POST /api/sessions/[sessionId]/payments`, `POST …/payments/mark-all` and
`POST …/payments/amount` (one player's amount received, #479), backed by
`@rotra/db/queue/financials` (adapters in `packages/data/src/real/financials.ts`). Hooks, query keys
and DTOs are unchanged, so the preparation overview, the session record's Financials tab, the setup
estimate and the Payments checklist read saved data. The 800 ms switch batch (#300) is one
transaction keyed by club player; a refused mark rolls the whole batch back. Not connected: a new
paid tick with no fee set is refused (what it means is open in #245), payments are online only until
sync is wired (#399), and editing a saved estimate waits on the session edit command.

**Feature flags and ranking settings (#402).** In real mode the `@rotra/data/feature-flag` fetchers call
Admin's `GET`/`POST /api/feature-flags` and `PATCH /api/feature-flags/[key]`, and the
`@rotra/data/ranking-settings` fetchers call `GET`/`POST /api/ranking-settings`, backed by
`@rotra/db/admin/configuration`. Hooks, query keys and the DTOs are unchanged. A switch sends the
displayed `revision` and a settings save sends the `baseVersion`; a stale one comes back as a
`ConflictError` carrying the flag or the version in effect (re-read), never last-write-wins. Each add
and save carries a command ID. Saving appends a version with the algorithm reference carried forward
(`unapproved` until #247); it records configuration only and no rank is recalculated. Admin accounts
store a display name, not an email, so the `…ByEmail` fields show that name (empty for the seeded
version 1). Player Information serves its own public `GET /api/ranking-settings` (`ranking.settings`
public read, November 8, 2026): the versions' numbers without change notes or names. Not connected: the
Player dev settings control and the
Admin "Show a placeholder flag" dev toggle, which is client-only mock UI state and never adds a row
over saved flags.

**Player Information player and account (#400).** In real mode the `@rotra/data/player` public reads
call Player Information's `GET /api/players/[playerId]`, `…/rank`, `…/games` and `GET /api/rtr-ids/[rtrId]`
(`handleVisitorRequest`, private and never cached because names, links and access follow the viewer,
D-2026-12-15-01; `player.public-profile` / `player.match-history`), backed by `@rotra/db/player/profile`
and `player/projections`. Rank is the stored projection only: with no approved formula (#247) the level
is null and the screens show their truthful no-rank state. The own-account reads and saves
(`getMyAccount`, `updateMyProfile`, `setPhonePrivacy`) call `GET /api/me/account`, `PATCH /api/me/profile`
and `POST /api/me/phone-privacy` behind `handleAccountRequest('player', …)`; saves send the player
revision of the last account read, and a stale one is a conflict. Hooks, query keys and DTOs are
unchanged. Player sign-in, password reset and registration (claim) links stay not connected: the login mapping
and claim-link rules were decided in #244 (November 7, 2026) but the routes and claim provisioning are
not built, so without a player session the own-account routes are not reachable from the screens yet.

**Admin audit and contact changes (#401).** In real mode `@rotra/data/admin-audit` reads Admin's
`GET /api/audit-events`, and `@rotra/data/contact-change-request` reads Admin's
`GET /api/contact-change-requests[/[requestId]]`, declines through `POST …/[requestId]/decline`, and
reads and submits the player's own request through Player's `GET`/`POST /api/account/contact-change`.
Hooks, query keys and DTOs are unchanged; list filters and counts reuse the mock rules over the loaded
rows. Approve, Retry application and Check status run in real mode since #575 (`POST …/[requestId]/approve|retry|check`; they set the Supabase login email, read it back, then update the private contact). Admin name/nickname save uses `PATCH /api/players/[playerId]`, and Player's private `GET /api/me/profile` reads the "Changed by ROTRA Admin" note. See [services.md](database_design/product/services.md#admin-audit-and-contact-change-reads-401).

**Session lifecycle (2026-11-02).** In real mode the rest of a Queue Session's life also reads and
writes saved data through `packages/data/src/real/session-live.ts`: Start session
(`POST /api/sessions/[sessionId]/start`, sending the session revision it just read; a retry returns the
active session), Edit preparation (`PATCH /api/sessions/[sessionId]` with `commandId`, `expectedRevision`
and the input, then the cost estimate), the join-requests switches (`PATCH` with `acceptJoinRequests` or `alwaysRequireRequest`),
Add/Remove court (`POST …/courts`, `DELETE …/courts/[courtId]`), Extend (`POST …/extend`), presence
(`POST …/presence`, `{ all }` or `{ changes }`), Remove from roster (`DELETE …/roster/[rosterId]`), the
waitlist (`POST …/waitlist/[waitlistId]/slot`, `POST …/waitlist/fill`, `DELETE …/waitlist/[waitlistId]`)
and join requests (`POST /api/join-requests/[requestId]/confirm` and `…/decline`). The session Record
and its history are built from the saved session, roster and matches. Still not connected: editing a
court's label or start, opening courts early (no service yet), deleting a session, and the device
download.

**Matches and results (#396).** In real mode the `@rotra/data/match` queue and control commands,
`getSessionMatches`, `getLiveStandings`, the `@rotra/data/session-result` fetchers and
`invalidateSession` call Queue's `/api/sessions/[sessionId]/matches…`, `…/results…` and `…/invalid`
Route Handlers (list in [services](database_design/product/services.md)), backed by
`@rotra/db/queue/match-queue`, `match-control`, `results` and `finalization`. Hooks and query keys are
unchanged. `real/match.ts` keeps the last read of each session's queue: reorder, lineup edits,
switch sides, remove, Generate matches, Regenerate and an accepted suggestion send its queue revision (a
suggestion also its session revision), so a change made elsewhere is a conflict; match control
sends the screen's `operationId`, other commands a fresh one. Live standings use the shared
counting rule over the saved roster and matches. Offline, these commands are recorded in the outbox
and replayed (#722); a match made offline carries a temporary number until its replay. **Generate matches drafts** (formerly called Auto Queue) stay a working set on the device
(`real/autoQueue.ts`, one per session, lost on reload): built from the saved session, roster and
matches and generated with the shared `autoQueue.rules` (the prototype's draft weights, pending
#247), never the mock store. Add to Main Queue rechecks each draft against a fresh read, then sends
the reviewed lineups as `POST …/matches` `source: 'auto'` (`addAutoQueueDrafts`) with that read's
queue and session revisions and each draft's ID as its operation ID: a stale revision or a draft
that needs attention is a conflict, and a retry returns the matches already saved.

**Session done (#396, owner request).** In real mode `getSessionDoneReview`, `finalizeSession` and
`getFinalizationStatus` call `…/done-review` and `…/finalization` (`real/finalization.ts`), backed by
`@rotra/db/queue/finalization` as proposed: the barriers (no active match, completeness proven, an
effective ranking policy) are the **proposed #246 barriers, pending that decision**. The server's
blocker codes become the sheet's `SessionDoneError` blockers. No projection worker is hosted yet
(#243), so the Route Handler is the interim in-request worker: after the commit the same request
runs the session's own result-snapshot, history and rank jobs (`driveFinalizationJobs`, bounded,
idempotent), and every status read runs whatever is still outstanding, so a lost request still
finishes and the results view reads the generated snapshot. Online only; the dev stage toggle is
mock-only.

Wrong account types, forged mock cookies, and cross-club/player IDs are denied at the handler, not only
in the proxy. Database credentials and Supabase keys are read only from server env. Application tables
have no `anon`/`authenticated` grants, so the Data API exposes none of them.

---

## 9. Offline (Queue only)

The Queue app must keep running a downloaded session without internet. Rules:
[Offline](business_logic/product/queue/modules/offline/README.md) · data model:
[offline-sync](database_design/product/queue/modules/offline-sync.md).

- **Mock phase:** UI states only (offline banner, pending-sync counts, recovery and reconciliation
  screens), driven by a dev toggle in the mock store.
- **Real mode (#399, #477, #722, [D-2026-11-11-04](mvp/decisions/2026-11-11.md#d-2026-11-11-04)):** a
  downloaded, started session keeps working offline. Reads come from the device copy; every write the
  offline rules allow is applied to the copy by the mock reducers and recorded in the IndexedDB
  outbox, replayed in order through the real adapters when the internet returns, with 409s reviewed
  in Q-CONFLICT. Club settings › This device exports and imports `playhistory.json` (copy + outbox).
  Session done needs internet, an empty outbox, the server's proven completeness and the guest
  review (a notice today; see "Device, sync and batch" in §5). No Service Worker: the page shell
  itself still needs the network to load.

---

## 10. Database

- Supabase Postgres; Prisma in `@rotra/db`.
- The **Prisma schema is split into files** by product and entity group. Never one `schema.prisma`:

```text
packages/db/
├── prisma.config.ts                 schema: "prisma/schema", migrations: "prisma/migrations"
└── prisma/
    ├── schema/
    │   ├── base.prisma              generator + datasource only
    │   ├── admin/                   club, admin-account, license, configuration, contact-request
    │   ├── queue/                   club-player, session, match, sync, results, financials
    │   └── player/                  player, ranking
    └── migrations/
```

- Tables and fields follow the [database design](database_design/product/README.md) and its
  [conventions](database_design/product/conventions.md). Entity names match [product terms §12](product-terms.md#12-term--code-identifier).
- **Scaffolded (F07.8):** `packages/db` pins Prisma **7.10.1** (latest stable 7.x; 8 is still a release
  candidate) with the `prisma-client` generator, `@prisma/adapter-pg` and `pg`. The generated client
  goes to `src/generated/prisma` (gitignored) and is exposed only through the server-only
  `@rotra/db/client` subpath. Final approval of the version and migration ownership is still tracked in
  [#243](https://github.com/jose-codegourmet/rotra-v2/issues/243).
- **Connections:** `DATABASE_URL` (pooled, runtime role) for the apps; `DIRECT_URL` (migration role)
  for the CLI through `prisma.config.ts`. Both are server-only; see `packages/db/.env.example`.
- **No silent DDL:** `db:migrate:draft` writes SQL with `--create-only`; applying a migration needs the
  §13 sign-off. Package commands are listed in `packages/db/AGENTS.md`.

---

## 11. Email templates

Supabase sends auth emails (password reset, verification) through custom SMTP. Templates are standalone
HTML in `email-templates/` that a person pastes into the Supabase dashboard. No app imports them, and
editing one changes nothing until it is pasted. See [email-templates.md](email-templates.md).

---

## 12. Open architecture decisions

| Decision | Status |
|---|---|
| Prisma 7 vs 8 | Open; recommend 7 |
| Real auth details (Supabase Auth setup for club usernames) | Open; auth epic |
| Mock store persistence across reloads | In-memory for now |
| Hosting | Next.js apps settled as below. The API and database move to Railway under [D-2026-11-13-01](mvp/decisions/2026-11-13.md#d-2026-11-13-01) (not built yet). Settled: one Vercel project with [services](https://vercel.com/docs/services) (`vercel.json`), routed by host: `queue.rotra.club`, `player.rotra.club`, `admin.rotra.club`. Functions run in `sin1` (Singapore) via `regions` in `vercel.json`, next to the Supabase database; Vercel's default was `iad1`. Automatic Git deployments are disabled with `git.deploymentEnabled: false`. Deploy manually from `main` through `.github/workflows/deploy.yml`; the GitHub `production` environment restricts deployments to `main` and holds the deployment credentials. See [deployment setup](../README.md#production-deployments). Storybook is not deployed. What the bare domain shows is open |
| App ports | Settled: 9000 / 9001 / 9002 (F01.1) |
| Test runner for money and ranking math | Vitest (F05.1); also allowed for phone parsing and queue rules |
| Backend runtime, hosting, sign-in, pictures and live updates | Decided 2026-11-13 ([D-2026-11-13-01](mvp/decisions/2026-11-13.md#d-2026-11-13-01)): Go API + Postgres on Railway (Singapore), Go-owned sign-in, Railway Buckets, live updates, apps rewrite `/api/*` to the Go API. **Not built yet:** until each area moves, this page describes what runs. Follow-ups in [backend open decisions](backend/open-decisions.md) |


### Player access to a public Queue session (#569)

The browser on Queue calls `GET /api/public-sessions/[slug]/access` **on the Player origin** with
`credentials: include`. Player's host-only, audience-specific Supabase cookie stays on Player; no
provider token is copied, no shared parent-domain cookie is assumed and Queue club auth is untouched.
The endpoint uses `handleAccountRequest('player')`, loads the enabled Player account, resolves actual
roster linkage server-side, and returns a narrow allowlisted waiting-queue / masked-participant DTO.
All names remain masked; full roster means uncapped tiles. Only confirmed roster membership unlocks
that cap; any signed-in Player can read waiting lineups. Read-only; no admission mutations.

Supported pairs are `https://queue.rotra.club` → `https://player.rotra.club` and development
`http://localhost:9000` → `http://localhost:9001`. These are same-site credentialed requests, not a
third-party-cookie dependency. The handler requires the exact Queue Origin paired with its own Player
origin; missing/null/unknown/mismatched origins fail closed. No wildcard, reflected arbitrary origin,
credential proxy or generic CORS access to other Player APIs. Responses (including denial) are private,
no-store and vary by Origin/Cookie. Preview domains are unsupported until explicitly configured.

The Player-access query has zero cache retention, revalidates on mount/focus and every 15 seconds,
and renders no privileged projection after a failed check or signed-out response. A sign-out in another
Player tab is observed on the next check; it cannot revoke information already seen. Mock mode uses
only its explicit Player mock marker and server fixture snapshot, never the real authorization path;
separate app in-memory mock edits are not a durable shared backend.

Temporary context is UI data only: a strict allowlisted Queue public-session return URL with `tab` and
`join`, and an expiring same-tab pending return for invitation registration/claim. Queue-local request
fields, retry ID and navigation state live in sessionStorage for 30 minutes. Auth credentials/tokens
never enter URLs or this context. The existing Queue httpOnly visitor receipt remains on Queue and is
not replaced by identity or transferred between apps.
