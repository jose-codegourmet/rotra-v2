import type { ComponentMeta } from '@rotra/ui/meta'

export const clubMemberGridMeta = {
  name: 'ClubMemberGrid',
  description:
    "The public club page's Members card: a four-across grid of round avatars with names and levels, Show more (12 at a time) and See all N.",
  usage: [
    'Registered members only; the container applies the masking rules. A masked member (Private or Always private for a visitor, Always private for a signed-in player) is shown without a button; a visitor can open Public members (D-2026-12-15-01).',
    'showMaskedHint shows “Some names are masked. Sign in with ROTRA to see them.”: signed out, and only when a member is masked (showsMaskedNamesHint in @rotra/data).',
    'A tap reports onOpen(key); the container opens ClubMemberProfileSheet.',
  ],
  prototype: {
    file: 'apps/mockup/player-app/rotra-player.html',
    screen: 'P-CLUB-PAGE › Members (.mgrid, .mcell)',
  },
  docs: ['docs/screens/product/modules/player-information/club-page.md'],
  variants: ['signed-in', 'signed-out', 'show-more', 'empty'],
  related: ['ClubMemberList', 'ClubMemberProfileSheet', 'Avatar'],
} satisfies ComponentMeta
