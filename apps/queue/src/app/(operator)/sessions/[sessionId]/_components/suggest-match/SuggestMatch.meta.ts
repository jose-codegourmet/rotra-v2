import type { ComponentMeta } from '@rotra/ui/meta'

export const suggestMatchMeta = {
  name: 'SuggestMatch',
  description:
    'The Suggested match sheet container (Q-SUGGEST): SuggestedMatchSheet on one lineup from generateMatches(…, 1) over useQueueSession, useSessionRoster and useSessionMatches, added with useAddSuggestedMatch.',
  usage: [
    'In Preparation (#1218) every confirmed player can be picked, present or not, with their level in place of a rest time.',
    'Mounted once by SessionConsole and opened by Suggest in the Queue view (no back level: Back closes) or by Generate a match in Court N is free (Back, ×, Escape and the scrim return to it). Each open draws a fresh suggestion; Generate again draws again up to 8 times until the four change (the faces deal back in), fills every spot and clears the edited flag; tapping a player card opens "Replace a player in the suggested match" (ReplacePlayerSheet) on the shown lineup only: Replace toasts "NAME in for NAME", Swap from match toasts "A and B swapped places", both mark it edited and write nothing, and its ×, Escape, scrim and Back return to the suggestion. When nothing can be suggested (both formats off, too few present) the reason from the rules shows with Close.',
    'Clear empties every spot and keeps the format (team sizes); tapping an empty spot opens PlayerPickerSheet (lineup variant) for that spot with the roster in pickerOrder and the other lineup players taken, and choosing fills it and returns to the suggestion. The lineup is held as spots (string | null) per team; while any spot is empty there are no win chance chips, no Why this lineup card and Add to queue is disabled. A cleared or hand-filled lineup counts as edited (added protected); Generate again resets it.',
    'Switching two players (drag or ← / →) changes only the shown lineup, toasts "Mikee and Dexter switched sides" and marks it switched (a player dropped onto an empty spot on the other team moves there and toasts "Mikee moved to Team B"), so Add to queue then adds it protected; accepting without switching leaves it unprotected (no lock on the card).',
    'Add to queue (protected when edited or switched) toasts "Suggestion added to the queue" and calls onAdded: the shell closes the whole stack and switches to the Queue tab; a refusal is an error toast with the sheet kept.',
    'A player card opens PlayerProfile with Back to suggestion; closing it returns to the same lineup.',
  ],
  docs: [
    'docs/screens/product/modules/queue/match-queue.md#q-suggest--one-suggested-lineup',
    'docs/business_logic/product/queue/modules/queueing/README.md#suggest',
    'docs/business_logic/product/queue/modules/queueing/README.md#ways-to-add-waiting-matches',
  ],
  related: [
    'SuggestedMatchSheet',
    'TeamLineup',
    'MatchLineup',
    'AutoQueue',
    'PlayerProfile',
    'PlayerPickerSheet',
    'QueueView',
    'SessionConsole',
  ],
} satisfies ComponentMeta
