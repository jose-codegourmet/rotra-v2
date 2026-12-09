import type { ComponentMeta } from '@rotra/ui/meta'

export const publicParticipantsMeta = {
  name: 'PublicParticipants',
  description:
    'Public participant tiles (PublicParticipantTile) with skill-group rings and open slots: three columns on phones and four wider, capped at three rows with a join prompt. Any signed-in viewer gets an uncapped list; visitors stay capped. The numbered waitlist is always uncapped.',
  usage: [
    'uncapped is true for any signed-in viewer (fullRoster is a deprecated alias); participantCount is the total before the server cap and the tab count always shows it in full.',
    'Each entry may carry nickname, masked (default true), isViewer and profile; they pass straight to PublicParticipantTile. Registered, unclaimed and guest tiles for a signed-in viewer pass masked false, the full name and nickname; always-private and visitor tiles stay masked. href is kept for the profile card’s Open ROTRA profile; tiles never link.',
    'Signed-in viewers (#731): pass onOpenParticipant. Every entry with a profile kind (registered, private or guest) in the Participants grid and the Waitlist becomes a button that calls it, and “Tap a player to see their profile and stats.” shows above the grid. The container opens ParticipantProfileSheet or PrivateProfileCard. Visitors pass nothing.',
    'Use for the public session Participants tab and its operator preview; pass only the public-safe projection in roster order.',
    'Reserved slots (D-2026-12-03-01, #1216): pass reservedSlots for one Reserved tile (PublicPlaceholderTile kind "reserved": the dashed ring with a lock glyph) per slot the Queue Master holds back, drawn after the Open tiles and under the same 12-tile visitor cap (Open tiles first); openSlots is the ordinary open count. Finished sessions show neither.',
    'Pass openSlots, finished, acceptJoinRequests and onRequestToJoin from the public page. The callback opens Request to join; it never grants a slot or expands the roster.',
    'The cap hides entries after nine at widths up to 640 px and twelve above that. The fade and join prompt appear only when confirmed participants exceed that width’s cap.',
    'Finished sessions have no open placeholders or Request to join button. Without uncapped they retain the roster cap and explain that full roster is for confirmed participants. Waitlist tiles remain uncapped and keep admission order.',
    'Hosts (#1006): pass hosts to show the compact Hosts section (PublicHosts) above Players and Waitlisted. A host who plays is also in participants and counts once in participantCount and openSlots, which come from the roster. Zero hosts hides the section. Hosts use the same name and picture rule as the tiles.',
    'Skill mix belongs to the Want to play? card; the deprecated skillMix and hasProfile props are ignored during consumer migration.',
    'Use existing roster components for the operator post-session roster with levels and payments.',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Public page › viewPublic() › Participants tab (.pgrid.pub, .pub-cap, .pub-more, .wl)',
  },
  docs: ['docs/screens/product/modules/queue/public-session.md'],
  related: [
    'PublicHosts',
    'PublicParticipantTile',
    'ParticipantCard',
    'Avatar',
    'JoinRequestCard',
    'PublicSessionHero',
  ],
} satisfies ComponentMeta
