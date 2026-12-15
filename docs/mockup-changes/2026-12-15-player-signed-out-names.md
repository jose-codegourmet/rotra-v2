# Signed-out visitors get one name and link rule on every Player page

Status: IN MOCK APP — #937
Date: 2026-12-15
App: player
Mockup: apps/mockup/player-app/rotra-player.html › Profile (Recent games, Recent sessions), Games, Game page, Club page › Members, Members page, Privacy and contact › Profile visibility
Route: /player/clubs/c1 (signed out); also /player/clubs/c1/members, /player/players/u1, /player/matches/m1-1, and signed in /player/profile/privacy-and-contact
Screen ID: P-PUBLIC-PROFILE, P-MATCH-HISTORY, P-SESSIONS, P-MATCH-PAGE, P-CLUB-PAGE, P-CLUB-MEMBERS, P-PROFILE-PRIVACY
Artifact: none
Components: game-row, match-page, player-stats-card, club-member-grid, club-member-list, profile-visibility-control
Supersedes: none
Superseded by: none

## What changed
- **Game rows** (Recent games, Games, a session's matches): a signed-out visitor saw every player by name and could open them → a Private or Always private player shows a masked name, keeps their picture, and the face is not a button. A Public player is unchanged.
- Signed in, an Always private player's name on those rows is masked for everyone but the player, as the app already does.
- **Game page:** a masked player opened a private card for a visitor → the face opens nothing and their stats card has no **Profile** button. Tapping them on the VS card still shows the stats card.
- **Club page Members card and Members page:** the hint showed to every visitor → it shows only when at least one member is masked for them, with new copy. Public members already showed by name in the mockup; the app masked everyone.
- **Privacy and contact:** new helper line under **Public**.
- **Sample data:** more Private players, so every club's first rows have Public and masked members, and Migs' games include two Private players (Rafa Aquino, Kat Lim).
- Not changed: leaderboards, the public session page, guests, pictures and banners.

## Why
- #937, Jose, November 18, 2026: "in the profile page of a user they can click through the avatars but when they go to club page they start becoming private".
- [D-2026-12-15-01](../mvp/decisions/2026-12-15.md#d-2026-12-15-01), December 15, 2026: one rule on every Player surface; "Keep photos showing".

## Like for like
- Compare at: 375 px and 1280 px, dark and light.
- States: signed out with Public, Private and Always private players; signed out with no masked member (no hint); signed in (names, Always private masked); a masked face has no hover or focus ring.
- Copy: “Some names are masked. Sign in with ROTRA to see them.”; **Public**: “Let anyone see my name and profile, even when they're not signed in.”
- Tokens: none
- Known differences: the app's game page still shows a Private player's skill-group ring to a visitor, where the mockup draws none. This was already so and is not part of #937.

## Reuse plan
- Reuses as is: club-member-list, profile-visibility-control (copy only)
- Extends: game-row, match-page, player-stats-card — a face can carry `opensProfile: false`; club-member-grid — `showMaskedHint` replaces `signedIn`
- New: none
- Shares work with: none

## Docs updated
- Business logic: player-information/README.md and modules/identity/README.md — the one name and link rule
- Database design: player-information/modules/identity.md — the club read's masking per viewer (no table change)
- Screen docs: player-information club-page.md, match-page.md, ranking-history.md, identity-privacy.md; navigation.md

## Real app work
- The rule once in `@rotra/data` (`playerNameAccess`, `projectPlayerName`), used by the mock reads and `@rotra/db` (games, game page, club page); viewer-aware, uncached games and rank reads; the copy above.
