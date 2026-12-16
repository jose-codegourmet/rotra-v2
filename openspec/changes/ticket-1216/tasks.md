# Queue reserved session slots: slots the Queue Master holds back, shown on the public page

## Implemented

- [x] #1216: Mockup and docs (commit `docs(mockup): reserved session slots held by the Queue Master`): Reserved slots stepper in Queue setup and Edit preparation, the Reserved row and Release one / Release all in Roster and levels, D-RELEASE-RESERVED, Give a reserved slot on the waitlist, Use a reserved slot / Add to waitlist in Add player, and the Reserved tile and "· R reserved" status on the public page, in the Queue and Player prototypes. Log `docs/mockup-changes/2026-12-03-queue-reserved-slots.md`, decision D-2026-12-03-01, and the business logic, screen, database design and product-terms updates.
- [x] #1216: Mock mode (commit `feat(ui,data,queue,player): reserved session slots in mock mode`): `@rotra/ui` (SlotMeter, SessionSetupCard, SessionSetupForm, SetupCourtsSection, SetupRestrictionsField, RosterPanel, WaitlistPanel, AddPlayerSheet, JoinRequestCard, PublicParticipants, PublicParticipantTile), `@rotra/data` (`reservedSlots` on the Queue Session and the public session, roster and waitlist mutations, `useReleaseReservedSlots`, outbox commands, fixtures), `@rotra/session-page`, and the Queue and Player wiring. The new TypeScript-first shared rule `roster/ordinaryOpenSlots`, its case file `packages/rule-cases/cases/v1/roster/ordinaryOpenSlots.json`, and the Go-copy-pending entries (`GoCopyPending`, `GO_COPY_PENDING`).
- [x] #1216: Real mode (commit `feat(db,queue): reserved session slots in real mode`): Prisma column `queue_sessions.reserved_slots`, migration `20261203000100_session_reserved_slots` (applied to the shared database 2026-12-03 and deployed to production with #1234), the `packages/db` services, the new route `POST /api/sessions/{id}/reserved-slots/release`, and `useReservedSlot` on the roster add, roster batch and give-slot routes.
- [x] #1216: Screenshot helper takes a mock sign-in cookie (commit `chore(skills): screenshot helper takes a mock sign-in cookie`), used to shoot the signed-in Player tiles.

## Verification

- [x] `make check`: `check: OK` on 2026-12-03 (13:05) on the last code commit (lint, type-check, build, decided-math tests, rule cases).
- [x] Mockup comparison on 2026-12-03: Playwright screenshots of the Queue and Player apps in mock mode at 375 px and 1280 px, dark and light, compared with the prototype at the same widths for Q-SETUP step 1 (Reserved slots stepper and helper), the Q-PREPARE Roster and levels summary and Reserved row, the D-RELEASE-RESERVED dialog, the Waitlist header and "Give a reserved slot", the Add player sheet reserved state ("Use a reserved slot" / "Add to waitlist"), the public page join card ("All open slots taken · 4 reserved", "6 slots left · 4 reserved"), and the Reserved tiles on the Participants tab for a signed-in Player.
- Not compared: the light theme of the prototype side (the prototype was compared in dark only), the Start release toast, the band-restriction hint with reserved slots, real mode against a database (no local Supabase run), and the Storybook stories visually.
- [ ] Storybook stories for the changed components in both themes (not run).

## Not done

- The Go copy of `roster/ordinaryOpenSlots` is pending (`GoCopyPending` in `apps/api/internal/rulecases`, `GO_COPY_PENDING` in `packages/rules-wasm/test/rulesWasm.test.ts`). The `.wasm` build does not carry it yet.
- The migration `20261203000100_session_reserved_slots` was applied to the shared database on 2026-12-03 and the release deployed to production (Deploy production run 47042730944).
- No e2e spec for reserved slots.
- Sibling issue #1217 (skill-level quotas) is untouched. Its interaction with reserved slots is settled only as "the bands split what the reserved slots leave".
- A pre-existing hydration warning in the Player app's signed-in account bar (a Radix menu id), unrelated to this ticket, was observed while shooting.
