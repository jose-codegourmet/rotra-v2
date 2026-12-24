# Plan: Pictures on Cloudflare R2 (Railway Buckets as the fallback)

**Track ID:** pictures-buckets_20261113 · **Spec:** [spec.md](./spec.md)

Ticket: #880 (one issue for the whole track, under epic #869).

Plan A (Cloudflare R2) was chosen on 2026-12-24 ([D-2026-12-24-02](../../../docs/mvp/decisions/2026-12-24.md#d-2026-12-24-02)). The Go code is built and checked on a local store first; the hosted bucket and the copy wait for staging verification.

## Phase 1: Store (R0)

- [x] **1.1** Pick the store: plan A, R2 (owner, 2026-12-24)
- [ ] **1.2** Owner: move `rotra.club` nameservers to Cloudflare (Vercel records DNS only), make the R2 bucket and its keys; confirm the subdomain (`img.rotra.club`) and the region (Asia-Pacific). Stop and ask: the region is permanent
- [ ] **1.3** Set the `ROTRA_PICTURES_*` values in Railway; a test picture loads from the subdomain with CORS for the apps' origins

## Phase 2: Uploads (R1)

- [x] **2.1** Picture store package in Go (`apps/api/internal/pictures`): put without overwrite, delete, public address; off when its settings are unset
- [x] **2.2** Club player picture routes (BL-48): Use previous picture, Remove, Choose a character; keep current + previous; cleanup of a dropped photo
- [x] **2.3** Club player photo upload: the image work stays in the Queue app, Go checks and stores the finished picture ([D-2026-12-24-03](../../../docs/mvp/decisions/2026-12-24.md#d-2026-12-24-03)). Checked on a local store only
- [x] **2.4** Admin and Player uploads (BL-11), with the picture in the same request ([D-2026-12-24-05](../../../docs/mvp/decisions/2026-12-24.md#d-2026-12-24-05), which replaces the upload-route design). Checked on a local store only
- [x] **2.5** Club logo upload: `PATCH /api/club` with `logoUrl` in Go (`queuewrites/club_logo.go`), the picture in the same request, old logos kept ([D-2026-12-24-08](../../../docs/mvp/decisions/2026-12-24.md#d-2026-12-24-08)). Checked on a local store only. Keep-two for logos is BL-77

## Phase 3: Copy (R3)

- [ ] **3.1** Copy files from Supabase Storage; rewrite stored addresses; verify references (owner sign-off)

## Deviations log

| Date | Task | Deviation | Reason | Resolution |
|---|---|---|---|---|
| 2026-12-24 | 2.1 | Presigned read URLs (the old task 2.2) are dropped | Plan A serves public addresses; presigned URLs belong to plan B only | Back in the plan only if plan B is taken |
| 2026-12-24 | 2.2 | Go deletes a dropped photo only when it is in the new store; files at old Supabase addresses are left | Those files are not in the new store | Handled by the copy (3.1) |
| 2026-12-24 | 2.2 | A cleanup failure after the row is saved answers 200 and is logged; the TypeScript answers 503 or 500 | The row is already saved | Recorded in D-2026-12-24-02 |
