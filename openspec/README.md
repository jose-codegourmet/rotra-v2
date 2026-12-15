# OpenSpec implementation records

OpenSpec was cleared during the October 2026 v1 reset. At the product owner's
request, this directory now records the Player implementation and its remaining
scope, and also the Queue work of epics Q18 and Q19. It does not restore old product requirements or replace the source-of-truth
rules in `AGENTS.md` and `docs/ways-of-working.md`.

- [Player Information specification](specs/player-information/spec.md)
- [Player implementation and verification](changes/player-ranking-prototype/tasks.md)
- [Queue specification](specs/queue/spec.md)
- [Queue live console implementation and verification](changes/queue-live-console/tasks.md)
- [Queue club settings and saved players implementation and verification](changes/queue-club-settings-saved-players/tasks.md)
- [Admin player edit and profile characters implementation](changes/admin-player-edit-and-characters/tasks.md)
- [Queue reserved session slots implementation and verification](changes/ticket-1216/tasks.md)
- [Queue Tutorials and FAQ, Phase 1: mockup, content and pictures](changes/Q32/tasks.md)
- [Queue Tutorials and FAQ, Phase 2: components, data, routes and states](changes/Q32-phase-2/tasks.md)
- [Batch 2026-12-15 (Queue and Player) implementation and verification](changes/batch-2026-12-15/tasks.md)

These Markdown records introduce no CLI dependency. Unchecked verification tasks
mean the check has not passed; implemented behavior is separate from verification.
