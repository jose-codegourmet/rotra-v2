import type { ComponentMeta } from '@rotra/ui/meta'

export const addPlayerSheetMeta = {
  name: 'AddPlayerSheet',
  description:
    'The Add player sheet (Q-ADD-PLAYER) that stays open while adding: Saved players, Player Information and New player tabs, the "All N slots are taken" waitlist warning, the status line after each add, and the level card for a pick with no level. The title is always "Add player".',
  usage: [
    'Open it from Add player (preparation) or Add late player (live console, live=true). The container owns the add mutations: pass isPending, serverError, and after each success a new lastAdded and addedCount so the tab clears and focus returns to its first field.',
    'savedPlayers is the whole club list; inSessionIds (roster + waitlist) are left out of it and counted in "N saved players are already in this session and not listed."',
    'Under the search (applied SAVED_SEARCH_DEBOUNCE_MS, 0.5 s, after the last keystroke; four skeleton rows, aria-busy and a "Searching saved players…" status meanwhile) sit the account filter "All · N / Registered · N / Unclaimed · N / Guest · N" and the Skill dropdown ("Skill: All levels · N", Beginner, Intermediate, Advanced, "No level · N") (owner, November 25, 2026, docs/mockup-changes/2026-11-25-queue-add-player-saved-filters.md). Each count applies the other filter and the search; both are All every time the sheet opens; a lookup-pending player shows under All only. Filters with nobody in them read "No saved players to add with these filters." (or "No saved player matches these filters." while searching) with Show all, which resets both.',
    'Each saved row shows its RTR ID (or Guest / Details required) and the club\'s level for the player as a LevelPill ("Intermediate High", or "No level yet") from candidate.suggestion.',
    'Player Information is an exact lookup (D-2026-11-16-04): the placeholder reads "Full RTR ID or email" and the list is empty until one matches. Report the query with onDirectorySearch, pass directoryResults and directoryLoading (Skeleton rows; end it yourself, it never spins forever). directorySavedName says "NAME is already in your saved players." when the exact RTR ID or email is a saved player; otherwise a query with no result reads "No ROTRA player has that RTR ID or email." offline swaps the tab for the reconnect notice (add them as a new player with their email).',
    'Another club\'s unclaimed player comes back with ownNameRequired: the row shows the name and picture of the club that saved them first (D-2026-11-23-01) with the RTR ID and no level, or "Not registered yet" when the name is empty. Picking it always opens the card with a required "Full or display name" (this club\'s own name, prefilled with the name shown); onConfirm then carries it as input.name. A candidate with detailsRequired (an older unclaimed record with no email) shows the warn "Details required" chip and line.',
    'New player has Email (optional) in place of Phone. newPlayerEmailSavedAs shows "That email is already NAME in your saved players." under the field.',
    'Reserved slots (D-2026-12-03-01, #1216): pass reservedSlots with openSlots as the ordinary open count. Prepared, with openSlots 0 and reserved slots left, the sheet warns "All 20 ordinary slots are taken · 4 reserved. Use a reserved slot, or add to the waitlist as #N." and the card and the New player tab end in Add to waitlist and the primary Use a reserved slot; onConfirm and onSubmitNewPlayer then carry { useReservedSlot: true } or { toWaitlist: true } (a reserved slot skips the level bands, lowers the count; toast "NAME added · LEVEL · reserved slot · 3 reserved left"). A saved player with a level shows the card first in this state. With no reserved slot the sheet is unchanged.',
    'onConfirm receives the picked candidate, its source and the level. Any pick with a level (its suggestion) is added in one tap at that level; a pick without one opens PlayerConfirmCard for the level. There is no identity check (withdrawn November 11, 2026, D-2026-11-11-03); onSubmitNewPlayer receives the New player form values.',
    'Saved players rows show the RTR ID, "Details required" for an unclaimed record without one, or "Guest".',
    'Candidates never carry a phone number or an email; phoneHidden only shows the hidden-phone line.',
    'context="club" is Saved players › Add player with no session: no session props, Player Information (default) and New player tabs only, "Adding to your saved players. They won\'t be added to a session.", an optional level (onConfirm and onSubmitNewPlayer may get level null) and the primary Save player.',
    'serverError keeps the card or form with what was typed (a failed save); with serverErrorReturnsToList (a duplicate, refused as a conflict) the sheet drops the card and shows the error above the list, so nobody is ever replaced.',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen:
      'SHEETS.add (Saved players / Player Information / New player tabs, pick state), afterAdd()',
  },
  docs: [
    'docs/screens/product/modules/queue/players-roster.md#q-add-player--searchadd-to-roster',
    'docs/mockup-changes/2026-11-11-queue-club-only-unclaimed.md',
    'docs/mockup-changes/2026-11-16-queue-unclaimed-email-lookup.md',
    'docs/business_logic/product/queue/modules/players/README.md#entry-and-identity',
    'docs/business_logic/product/queue/modules/players/README.md#slots-and-waitlist',
  ],
  // Active sessions admit directly; the planning budget stays advisory.
  variants: ['prepared', 'active', 'full', 'reserved', 'over-plan', 'pending', 'error'],
  related: ['PlayerConfirmCard', 'NewPlayerForm', 'SegmentedControl', 'Sheet', 'SlotMeter'],
} satisfies ComponentMeta
