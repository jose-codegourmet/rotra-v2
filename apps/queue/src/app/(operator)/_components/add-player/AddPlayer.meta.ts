import type { ComponentMeta } from '@rotra/ui/meta'

export const addPlayerMeta = {
  name: 'AddPlayer',
  description:
    'The Add player sheet container (Q-ADD-PLAYER / Q-ASSESS): AddPlayerSheet on useAddSavedPlayerToSession, useAddDirectoryPlayerToSession and useAddNewPlayerToSession, saved players from useClubPlayers, the Player Information match (exact RTR ID or email, with the already-saved name) from usePlayerLookup. A pick with a level is added in one tap (the sheet decides); no identity check.',
  usage: [
    'Opened from Add player in preparation and Add late player in the live console (live follows the session state) with a sessionId, and from Saved players › Add player without one; keep one instance per page.',
    "Without a sessionId it uses the sheet's club context on useAddNewSavedPlayer and useAddDirectoryPlayerToClub: it saves to the saved players only and never touches a session; an already-saved player returns the sheet to the list.",
    'Owns the add mutations, success and failure toasts, and the status line: every add toasts the mutation message, bumps addedCount so the sheet clears its tab and refocuses, and the footer turns to Done.',
    'With a session whose roster is at the slot budget, every add first opens OverfillConfirm (D-OVERFILL, #735): Add anyway sends allowOverfill, Add to waitlist sends toWaitlist, Cancel keeps the Add player sheet as it was.',
    'Before every session add it asks checkOtherSession whether the player is already in another session at this time (D-2026-11-29-02; guests and offline adds are never asked). If so, OverfillConfirm shows that warning, with the full roster and the level restriction when they apply too, and Add anyway sends allowOtherSession plus the flags for the other lines shown.',
    "Another club's unclaimed player comes back with ownNameRequired: the sheet asks for this club's own name and the add carries it as name. A new player's email already saved in the club shows under the email field, not as a toast.",
    'Refused adds show the mutation message on the card or form; nothing is claimed as added.',
  ],
  docs: [
    'docs/screens/product/modules/queue/players-roster.md#q-add-player--searchadd-to-roster',
    'docs/business_logic/product/queue/modules/players/README.md#entry-and-identity',
  ],
  related: ['AddPlayerSheet', 'PlayerConfirmCard', 'NewPlayerForm', 'PreparationRoster'],
} satisfies ComponentMeta
