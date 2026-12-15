import type { ComponentMeta } from '@rotra/ui/meta'
export const podiumShareCardMeta = {
  name: 'PodiumShareCard',
  description:
    'Share podium: pick 1st, 2nd or 3rd place of a session’s published leaderboard (and the player when several share the place), then the Story, Facebook post and Square images of that player, then OR and the Link.',
  usage: [
    'Put it inside ShareDialog titled “Share podium”. Finished session page › Leaderboard only, so only once the club shared the Standings.',
    'Pass every published standings row: the first place somebody holds is selected, a place nobody holds is disabled. Renders nothing without a player in places 1 to 3.',
    'Names and pictures are full for everyone, Private and Always private players too (D-2026-12-15-02); pass them as the podium shows them.',
    'Pass `link` with ?tab=leaderboard, so it opens the published leaderboard. Share sends the images with “NAME finished 1st at SESSION · CLUB. Played on ROTRA.” and the link.',
    'The medal colours are the fixed share-gold / share-silver / share-bronze tokens, so the image never changes with the theme.',
  ],
  prototype: {
    file: 'apps/mockup/player-app/rotra-player.html',
    screen: 'P-SESSION › Leaderboard › Share podium (podShareModel, .sh-place)',
  },
  docs: [
    'docs/mockup-changes/2026-12-15-player-share-podium.md',
    'docs/screens/product/modules/queue/public-session.md',
  ],
  variants: ['Default', 'SharedPlace', 'EmptyPlaces', 'NoPhoto', 'LongNames'],
  related: ['ShareDialog', 'ShareImagePicker', 'ShareImage', 'TopThreePodium'],
} satisfies ComponentMeta
