# Workstream — Backend decisions & infrastructure

**Last verified:** 2026-11-13 (backend proposal links); 2026-11-07 (code audit of `main` @ `51abb94f`; traced, not run) · [MVP hub](../README.md)

## Goal

Close the remaining open design decisions where they block implementation (#241 and the
[database open decisions](../../database_design/product/open-decisions.md)), and keep the platform able
to run the MVP in real mode.

## In scope

Next.js apps, shared packages, Prisma/Supabase services and the manual GitHub Actions deployment (see
[architecture](../../architecture.md) and the [root README](../../../README.md#production-deployments));
real-mode switch; scheduled jobs; decision gates #243–#248 under [F07 #241](https://github.com/jose-codegourmet/rotra-v2/issues/241).

## Out of scope / deferred

- Product features themselves (see the other workstream pages).

## Current state

| Capability | Status | Evidence | Tickets |
|---|---|---|---|
| Real-mode switch | implemented (opt-in) | Client `NEXT_PUBLIC_ROTRA_DATA_MODE=real` (`packages/data/src/real/mode.ts:9`), server `ROTRA_DATA_MODE=real` (`packages/api-proxy/src/data-mode.ts:10`); default `mock` (`packages/db/.env.example:10`) | — |
| Production deployment | implemented (manual) | `.github/workflows/deploy.yml`: Actions → Deploy production → `main` only; env pulled from Vercel | #389 closed (hosted signed-in verification) |
| Production data mode | unknown | Whether production sets `real` is not in the repo | Ticket: needed (or owner confirms) |
| Mock fallback in real mode | implemented | Unwired fetchers throw `NotConnectedError` (`packages/data/src/mock/store.ts:207,229`, `mock/latency.ts:18`) | #386 (tracking) |
| Finalization projection worker | partially connected | In-request worker (`packages/db/src/player/projections.ts`) | #243 open (worker design) |
| Scheduled jobs (license lapse, retention, ageing) | not implemented | `refreshLapsedEntitlements`, `runRetentionSweep`, `scheduleAgeingJobs` have no caller yet. Decided: Supabase pg_cron calls protected Admin Route Handlers ([D-2026-11-08-04](../decisions/2026-11-08.md#d-2026-11-08-04)) | #545; #546 (blocked on #248), #547 (blocked on #247) |
| Offline sync services | partially connected | `packages/db/src/queue/sync.ts:165-629`, no route ([queue-offline.md](queue-offline.md)) | #246 open |
| RLS on public tables | not implemented | RLS disabled on 55 public tables; `anon` can execute `rotra_next_player_sequence()` (database open decisions, F07.34 gaps) | #387 (migration sign-off) |

## Remaining work

- [ ] Confirm production sets `ROTRA_DATA_MODE` / `NEXT_PUBLIC_ROTRA_DATA_MODE=real`. Ticket: needed (or owner confirms).
- [ ] Scheduler for license-lapse refresh, retention sweep and ageing jobs ([D-2026-11-08-04](../decisions/2026-11-08.md#d-2026-11-08-04)): **parked, not for MVP** ([D-2026-11-11-10](../decisions/2026-11-11.md#d-2026-11-11-10)); license state, ageing and eligibility are computed on read. Tickets: #545, #546, #547 (parked).
- [x] Decision gates answered November 11, 2026 ([D-2026-11-11-04](../decisions/2026-11-11.md#d-2026-11-11-04) to [D-10](../decisions/2026-11-11.md#d-2026-11-11-10)): #243 closed as overtaken; #244, #245, #247, #248 unblocked and carry only their remaining implementation items; #246 stays as before.
- [ ] RLS / `anon` grant fix. Ticket: #387.
- [ ] Go API on Railway ([D-2026-11-13-01](../decisions/2026-11-13.md#d-2026-11-13-01)): epic and tickets needed; built side by side in a second Vercel project from the `go-stack` branch (B-10, B-20), shipped when ready. First ticket: the rule-cases package ([D-2026-11-13-02](../decisions/2026-11-13.md#d-2026-11-13-02)). Ticket: needed.

## Related decisions

- [D-2026-11-07-03](../decisions/2026-11-07.md#d-2026-11-07-03) — offline boundaries (sync design, #246).
- [D-2026-11-07-04](../decisions/2026-11-07.md#d-2026-11-07-04) — offline mandatory; online-only launch not approved.
- [D-2026-11-11-01](../decisions/2026-11-11.md#d-2026-11-11-01) — OpenTelemetry traces to Grafana Cloud ([observability](../../observability.md)).
- [D-2026-11-13-02](../decisions/2026-11-13.md#d-2026-11-13-02) — **approved 2026-11-13**: shared rule-cases package `@rotra/rule-cases`.
- [D-2026-11-13-08](../decisions/2026-11-13.md#d-2026-11-13-08) — **approved 2026-11-13**: only queue and matchmaking rules are shared; money and every other rule move to Go; TypeScript copies deleted and the UI updated on the `go-stack` branch (B-20).
- [D-2026-11-14-01](../decisions/2026-11-14.md#d-2026-11-14-01) — **approved 2026-11-14**: the shared queue rules get one Go copy, run on the device as WebAssembly, after a spike (fallback: two copies with guards). Tool and hosting decided in B-21 (standard Go if it passes, else TinyGo; ships with the apps on Vercel); versioned per Queue Session in B-22; types generated with `tygo` in B-23.
- [D-2026-11-13-01](../decisions/2026-11-13.md#d-2026-11-13-01) — **approved 2026-11-13**: Go API on Railway, Go-owned sign-in, Railway Buckets, live updates ([proposal](../../backend/decisions/2026-11-13-go-railway-backend/01-proposal.md), [backend open decisions](../../backend/open-decisions.md)).
- [D-2026-12-20-01](../decisions/2026-12-20.md#d-2026-12-20-01) — **approved 2026-12-20**: Go API query spans through `github.com/exaring/otelpgx` (the one new dependency) and four lock-scheme signals ([observability](../../observability.md#go-api-what-it-emits-now)).
- [D-2026-12-22-01](../decisions/2026-12-22.md#d-2026-12-22-01) — **approved 2026-12-22**: the Go API refuses a claim from a record link when the record's shared entry changed while the claim waited; a deliberate difference from the TypeScript (BL-49, closed December 23: Go only).
- [D-2026-12-23-01](../decisions/2026-12-23.md#d-2026-12-23-01) — **approved 2026-12-23**: the wider On court hold at the match step stays a Go-only difference from the TypeScript (BL-56).
- [D-2026-12-23-02](../decisions/2026-12-23.md#d-2026-12-23-02) — **approved 2026-12-23**: three registration answers stay as Go has them (weak password 422, the rate limit, a bad `clubId` 422; BL-58).
- [D-2026-12-23-03](../decisions/2026-12-23.md#d-2026-12-23-03) — **approved 2026-12-23**: Go API: its live-update event kinds are the intended ones.
- [D-2026-12-23-04](../decisions/2026-12-23.md#d-2026-12-23-04) — **approved 2026-12-23**: Go API: audit rows keep a target id in lower case.
- [D-2026-12-23-05](../decisions/2026-12-23.md#d-2026-12-23-05) — **approved 2026-12-23**: Go API: two public reads also answer the Queue app.
- [D-2026-12-23-06](../decisions/2026-12-23.md#d-2026-12-23-06) — **approved 2026-12-23**: Go API: three claim and Google sign-in answers stay as Go has them.
- [D-2026-12-23-07](../decisions/2026-12-23.md#d-2026-12-23-07) — **approved 2026-12-23**: Go API: only a plain-text path is accepted as a Google sign-in return path.
- [D-2026-12-23-08](../decisions/2026-12-23.md#d-2026-12-23-08) — **approved 2026-12-23**: Go API: the registration link read sits behind the public-read limiter.
- [D-2026-12-23-09](../decisions/2026-12-23.md#d-2026-12-23-09) — **approved 2026-12-23**: Go API: a registration session value with a null character answers 404.
- [D-2026-12-24-01](../decisions/2026-12-24.md#d-2026-12-24-01) — **approved 2026-12-24**: Go API: a Same person move leaves ended Queue Sessions alone.
- [D-2026-12-24-02](../decisions/2026-12-24.md#d-2026-12-24-02) — **approved 2026-12-24**: Go API: the picture store, its S3 client library and plan A (Cloudflare R2).
- [D-2026-12-24-03](../decisions/2026-12-24.md#d-2026-12-24-03) — **approved 2026-12-24**: Photo upload: the image work stays in Next.js; Go checks and stores the finished picture.
- [D-2026-12-24-04](../decisions/2026-12-24.md#d-2026-12-24-04) — **approved 2026-12-24**: Go API: Delete saved player locks its sessions first; a move leaves join requests of ended sessions alone.
- [D-2026-12-24-05](../decisions/2026-12-24.md#d-2026-12-24-05) — **approved 2026-12-24**: Admin and Player uploads: the picture travels in the same request; no separate upload route.
- [D-2026-12-24-06](../decisions/2026-12-24.md#d-2026-12-24-06) — **approved 2026-12-24**: Go API: Rename, Delete saved player and the Same person move of one record run one after the other.
- [D-2026-12-24-07](../decisions/2026-12-24.md#d-2026-12-24-07) — **approved 2026-12-24**: Go API: Edit details and adds from the saved list wait for other commands on the same saved player.
- [D-2026-12-24-08](../decisions/2026-12-24.md#d-2026-12-24-08) — **approved 2026-12-24**: Club logo upload in Go: the picture travels in the same request; old logos are kept.
- [D-2026-12-24-09](../decisions/2026-12-24.md#d-2026-12-24-09) — **approved 2026-12-24**: Go tests fail, and do not skip, when their database or picture store cannot start.

## Blocking open decisions

- [Database open decisions](../../database_design/product/open-decisions.md): auth provider configuration for club username login, email verification on claim, password policy, interrupted-device conflicts, `match_no` allocation, finalization with active games, and the F07.34 / #396 gap tables.
- None since November 11, 2026: #381 (club username identity), #380, #382 and #377 are decided ([D-2026-11-11-06](../decisions/2026-11-11.md#d-2026-11-11-06), [D-07](../decisions/2026-11-11.md#d-2026-11-11-07)); #244, #245, #247, #248 carry implementation items only.
- [Backend open decisions](../../backend/open-decisions.md) (none open since November 13, 2026).
- [Business open decisions](../../business_logic/product/open-decisions.md) · [screen open decisions](../../screens/product/open-decisions.md).
- Hub open questions 1, 13, 14.

## Exit criteria

**Proposed — owner to confirm.**

- [ ] The environment used for the regression handoff and launch runs in real mode, confirmed by the owner.
- [ ] Every open decision that blocks an MVP ticket is decided and recorded in its source doc.
- [ ] Jobs the owner keeps in MVP scope have a runner.
