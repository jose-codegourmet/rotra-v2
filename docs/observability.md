# Observability

**Last verified:** 2026-12-20 (Go API section) · 2026-11-13 (planned Railway section) · Decisions: [D-2026-11-11-01](mvp/decisions/2026-11-11.md#d-2026-11-11-01), [D-2026-12-20-01](mvp/decisions/2026-12-20.md#d-2026-12-20-01)

The Queue, Player and Admin apps send **OpenTelemetry traces** over OTLP: to **Grafana Cloud** in
production and to a **local Grafana stack** during development. Telemetry is off unless
`OTEL_EXPORTER_OTLP_ENDPOINT` is set.

## What is instrumented

| App | File | Service name |
|---|---|---|
| Queue | `apps/queue/src/instrumentation.ts` | `rotra-queue` |
| Player Information | `apps/player/src/instrumentation.ts` | `rotra-player` |
| Admin | `apps/admin/src/instrumentation.ts` | `rotra-admin` |

Each file is the Next.js 16 `instrumentation.ts` convention: `register()` runs once per server
instance. It returns early when `OTEL_EXPORTER_OTLP_ENDPOINT` is empty, so nothing is loaded or
exported; otherwise it calls `registerOTel({ serviceName })` from `@vercel/otel`.

With it on, traces include what Next.js and `@vercel/otel` emit on the server:

- incoming requests (pages, Route Handlers, `proxy.ts`) and Next.js render spans;
- outgoing `fetch` calls, such as Supabase Auth requests, with trace context propagated.

Not instrumented: browser-side code, Prisma queries (no `@prisma/instrumentation`), metrics and logs.
Only traces are exported. The mockup service is static and has no telemetry.

## Environment variables

Standard OpenTelemetry variables, read by `@vercel/otel`'s OTLP exporter:

| Variable | Local | Production (Grafana Cloud) |
|---|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | `http://localhost:4318` | `https://otlp-gateway-<region>.grafana.net/otlp` |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/protobuf` | `http/protobuf` |
| `OTEL_EXPORTER_OTLP_HEADERS` | not needed | `Authorization=Basic%20<base64(instanceId:token)>` |

- `%20` is a URL-encoded space; `Authorization=Basic <base64>` with a plain space is parsed the same.
- Do not set `OTEL_SERVICE_NAME`: the Vercel project's env vars are shared by all services, and the
  service name comes from each app's `instrumentation.ts`.
- Placeholders are in [`packages/db/.env.example`](../packages/db/.env.example). Never commit a real token.
- `turbo.json` passes `OTEL_*` through to tasks (`globalPassThroughEnv`) without affecting the cache.

## Local stack

Needs Docker. [`docker-compose.observability.yml`](../docker-compose.observability.yml) runs
`grafana/otel-lgtm` (Grafana, Tempo, Loki, Prometheus and an OpenTelemetry Collector in one container).

1. `make observability-up` (ports: Grafana 3000, OTLP gRPC 4317, OTLP HTTP 4318).
2. In the app's own `.env.local` (for example `apps/queue/.env.local`), add:

   ```bash
   OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
   OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
   ```

3. Restart the app (`make dev-queue`) and open a few pages.
4. Open <http://localhost:3000> (sign in `admin` / `admin` if asked) → **Explore** → data source
   **Tempo** → **Search**, Service Name `rotra-queue` (or `rotra-player`, `rotra-admin`) → **Run query**.
5. `make observability-down` stops it. Data is not kept between runs.

Remove the variables (or leave the endpoint empty) to turn telemetry off again.

## Grafana Cloud (production)

For an owner without an account yet:

1. **Create a free account** at <https://grafana.com> → **Create free account**. Choose a stack name
   (for example `rotra`) and a region close to the Vercel functions. This creates a Grafana Cloud stack.
2. **Open the OTLP setup.** In the Grafana Cloud portal (**My Account**), on the stack, find the
   **OpenTelemetry** tile and click **Configure**. Inside the stack's Grafana you can also go to
   **Connections → Add new connection → OpenTelemetry (OTLP)**.
3. **Copy the endpoint and instance ID.** The page shows the **OTLP endpoint**
   (`https://otlp-gateway-<region>.grafana.net/otlp`) and the **Instance ID** (a number).
4. **Generate a token.** On the same page, **Generate now** (or **Create token**) under
   *Password / API Token*. Give it a name such as `rotra-vercel`. Copy it now; it is shown once.
5. **Build the header.** The page shows the ready `OTEL_EXPORTER_OTLP_HEADERS` line. By hand it is
   `Authorization=Basic%20` followed by the base64 of `<instanceId>:<token>`:

   ```bash
   printf '%s' '<instanceId>:<token>' | base64
   ```

6. **Set the variables in Vercel.** Vercel → the Services project (`rotra-v2-queue`) → **Settings →
   Environment Variables**, environment **Production**. Add `OTEL_EXPORTER_OTLP_ENDPOINT`,
   `OTEL_EXPORTER_OTLP_HEADERS` (mark it **Sensitive**) and `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`.
   All four services share them.
7. **Redeploy.** GitHub **Actions → Deploy production → Run workflow** on `main` (see
   [Production deployments](../README.md#production-deployments)); new env values apply only to a new
   deployment.
8. **Check.** Open queue.rotra.club, then in Grafana Cloud **Explore → Tempo** (the
   `grafanacloud-<stack>-traces` data source) search for Service Name `rotra-queue`.

**Vercel Hobby:** the apps export over OTLP directly from the functions, so no Vercel trace drain or
paid observability add-on is needed. If a Vercel tracing integration were ever configured,
`@vercel/otel` would send to it instead. Grafana Cloud's free tier has monthly trace volume and
retention limits; check the current ones on the stack's billing page.

To turn production telemetry off, delete `OTEL_EXPORTER_OTLP_ENDPOINT` in Vercel and redeploy.

## Go API: what it emits now

Built in `apps/api` ([D-2026-12-20-01](mvp/decisions/2026-12-20.md#d-2026-12-20-01)). Tracing is on only when
`OTEL_EXPORTER_OTLP_ENDPOINT` (or `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`) is set and `OTEL_SDK_DISABLED` is not `true`;
service name `rotra-api` (`OTEL_SERVICE_NAME` overrides it). Export is OTLP over HTTP, batched.

| What | Where | Notes |
|---|---|---|
| Request spans | `internal/telemetry/telemetry.go` (`otelhttp`) | One server span per request, named `METHOD /path`, continuing the caller's `traceparent`. `/healthz` and `/readyz` are not traced. |
| Query spans | `internal/db/db.go` (`github.com/exaring/otelpgx`) | Every statement, prepare, batch, connect and pool acquire of the pool from `db.Open` is a child of the request span. Spans carry the SQL text and connection details (host, port, database, user), **never parameter values**; a database error is recorded as its SQLSTATE only (the message can quote a value). With tracing off the pool has no tracer. The `internal/testpg` pools have none either. |
| Request log | `internal/http` | One JSON line per request, with `request_id`. |
| Lock-scheme signals | `internal/telemetry/concurrency.go`, counted from `internal/queuewrites` and `internal/writes` | Below. |
| Claim and refresh signals | `internal/telemetry/auth.go`, counted from `internal/auth/claim` and `internal/auth/session` | Below. |

**Lock-scheme signals** (the lock order of [transactions](database_design/product/transactions.md), D-2026-11-29-02). Each is an
event on the request span when tracing is on, and an in-process counter (`telemetry.QueueLocks().Snapshot()`), written to the
OpenTelemetry metric API under the same name. They record only the kind of lock, the run number and counts: never a player,
club player, shared entry, club or session ID, a name or a lock key.

| Signal (event and counter) | Counted | Attributes |
|---|---|---|
| `rotra.queue.command_rerun` | Once per extra run of a Queue command that needed join locks (`rosterCommandAfter`) or hold locks (`lockedSessionAfter`) it did not hold. A command that completes on its first run counts none. | `rotra.lock` = `player` \| `hold`, `rotra.run` (the run that starts, 2–5) |
| `rotra.queue.command_reruns_exhausted` | Once when a command stops at its last run (5) with locks still missing: the join-lock refusal (a 500, as before), or an Auto Queue fill that met a hold lock it could neither take nor ask for and left the match waiting. Also an error-level log line, `queue command ran out of runs with locks still missing`. | `rotra.lock`, `rotra.runs` |
| `rotra.queue.auto_queue_left_waiting` | Once per match, per committed command, that an Auto Queue fill would have given a free court but left waiting because a player is On court at another club (the pre-check; a match that would have had a court only once one ahead of it was left out counts too) or being placed there at the same instant (the placement's savepoint). A fill undone to take a busy hold lock first (`fillRelock`) keeps nothing of its undone run; a command that rolls back or runs again counts none. | `rotra.matches` (count) |
| `rotra.queue.one_session_refusal` | Once per request answered 409 with `playingElsewhere`, where the answer is written (`writes.Write`). Auto Queue's own refusal, caught at its savepoint, is not one. | none |

**Claim and refresh signals.** The same way (`telemetry.Auth().Snapshot()`), they count what a claim (POST `/api/claim/{token}`)
and a refresh decide under concurrency. Counting changes no answer, cookie, rate limit, event row or statement. They record only a
fixed word, a SQLSTATE, the outcome and counts: never a constraint name, an ID, a digest, a pass, an email, a phone, a name, an IP
or a login key.

| Signal (event and counter) | Counted | Attributes |
|---|---|---|
| `rotra.auth.claim_rerun` | Once when a claim's first pass meets a conflict and runs again from the link lookup: a field conflict of the checks or of the transaction's own re-checks, or a transaction error answered as a conflict. A claim that completes on its first pass counts none. | `rotra.cause` = `field_taken` (the email or phone is taken) \| `login_key_taken` (the identity insert, no Postgres error) \| the SQLSTATE (`23505`, `40P01`, `40001`) |
| `rotra.auth.claim_conflict_answered` | Once when a claim is answered as a conflict (409) on its second pass, after the rerun was used. A rerun that signs in counts none. Counted where the refusal is written, so also when guest registration answers it in its own words. | none |
| `rotra.auth.refresh_outcome` | Once per committed refresh decision: `rotated` (the current pass), `grace` (the previous pass inside the window), `reused` (the previous pass after it; the session is revoked) or `refused` (a revoked or expired session, or an account that cannot sign in). A rate-limited refresh, a pass that matches nothing or is older than the previous one, and a database error count none. The counter has every outcome; a `rotated` refresh, the routine one, adds no span event. | `rotra.outcome` (span event); `outcome` (counter) |

**Not built yet:** metric export (no meter provider or OTLP metric exporter, so the counters and otelpgx's own query metrics go
nowhere outside the process; no route reads the snapshot yet), the Postgres exporter (Alloy), Grafana panels and alerts for the
signals, a lock-wait signal, and the rest of the planned list below.

## Planned: Go API, Postgres and pictures on Railway

**Decided, not built** ([D-2026-11-13-01](mvp/decisions/2026-11-13.md#d-2026-11-13-01); setup in
[backend infrastructure](backend/infrastructure.md)). Everything goes to the **same Grafana Cloud
stack** as the apps, so there's one place to look.

| What | How | Gives |
|---|---|---|
| Go API | OpenTelemetry SDK, OTLP straight to Grafana Cloud (same variables as above); service name `rotra-api` | Traces (joined to the apps' traces through the `proxy.ts` forwarding), request rate, errors, latency, DB pool use, open live-update connections, live-update listener lag (newest event id vs last published), snapshot cache size and API memory (B-25), sign-in and rate-limit counts, visitor-limit refusals per limit (B-43) |
| Postgres | A small **Grafana Alloy** service on Railway, on the private network, running Alloy's Postgres exporter and sending metrics to Grafana Cloud | Connections, transactions, locks, cache hit rate, table and index sizes, the 5 GB Hobby volume (B-14), slow queries from `pg_stat_statements` (opt-in on Railway: Database › Stats › Query Statistics › Enable; B-19) |
| Pictures bucket | The Go API counts uploads, deletes and bytes added/removed per kind (avatar, club logo, court picture) | Upload volume and growth. The bucket's true total size and request counts come from Cloudflare's R2 dashboard (plan A, B-31; watch the free tier: 10 GB, 1 million writes, 10 million reads a month) or Railway's usage page (plan B); no scheduled job lists it (B-07) |
| Railway itself | Railway's dashboard: service CPU/memory, database query and vacuum statistics, usage and spend | Railway doesn't export these; its own trace receiver takes traces only, so ROTRA sends to Grafana instead |

- **Alerts** live in Grafana Cloud. Starting thresholds (B-16), tuned after the first weeks of real
  data:

  | Alert | Fires when |
  |---|---|
  | API errors | 5xx above 2% of requests for 5 minutes |
  | API latency | p95 above 1 s for 10 minutes (live-update streams excluded) |
  | API down | `/healthz` failing for 2 minutes |
  | Postgres connections | above 80% of `max_connections` (400 of the 500 shown on an existing Railway Postgres) for 5 minutes |
  | Postgres volume | above 4 GB (80% of the 5 GB Hobby cap) |
  | Cache hit rate | below 95% for 15 minutes |
  | Sign-in abuse | more than 50 rate-limited sign-ins in 10 minutes |
  | Stream cap | total open live-update streams reach the cap (3,000, B-43) |
  | Picture growth | more than 500 MB uploaded in a day |
- **Deploy timing (B-26).** A Grafana panel shows, now and by hour of the week over recent weeks:
  Queue Sessions running, open live-update streams and API request rate. Production deploys go out
  in quiet hours; a deploy restarts the single API instance and every stream reconnects.
- **Spend** is watched with Railway's usage limits and alerts on the Hobby plan (B-09).
- **Local:** the existing `grafana/otel-lgtm` stack takes the Go API's OTLP output unchanged.
- Alloy is one more Railway service (a small cost), kept as approved (B-16).
