import type { ComponentMeta } from '@rotra/ui/meta'

export const sessionLeaderboardMeta = {
  name: 'SessionLeaderboard',
  description:
    'Finished session page container for the Leaderboard tab: SessionStandings from the published standings, Your position › Share, Share leaderboard, and Share podium.',
  usage: [
    'Rendered by PublicSession only when the club shared the Standings (the tab does not exist before).',
    'Your position › Share opens the system share sheet with “I finished #N of M at SESSION · CLUB (NW NL). Played on ROTRA.” and the session link; without one it copies them (“Copied to share” / “Couldn’t copy. Try again.”).',
    'SessionPodium (D-2026-11-25-04) sits between the players count and the table; names and pictures are full for everyone. A shared place opens Podium place for anyone; faces there and one-player places open the profile card only for a signed-in viewer (onOpenParticipant); visitors get plain pictures.',
    'Share podium (D-2026-12-15-02) opens ShareDialog with PodiumShareCard for anyone, signed in or not, with the names and pictures of the published rows. Its link is the session link with ?tab=leaderboard. No button without a published row.',
    'Share leaderboard opens ShareDialog with LeaderboardShareCard; the viewer’s row is highlighted. Its images show a row’s `shareName` (the masked name of a Private or Always private player or a guest) when there is one; the table, the podium and Share podium show the full name.',
  ],
  docs: [
    'docs/mockup-changes/2026-11-13-queue-finished-session-page.md',
    'docs/mockup-changes/2026-11-13-share-leaderboard.md',
    'docs/mockup-changes/2026-12-15-player-share-podium.md',
  ],
  related: [
    'SessionStandings',
    'SessionPodium',
    'LeaderboardShareCard',
    'PodiumShareCard',
    'PublicSession',
  ],
} satisfies ComponentMeta
