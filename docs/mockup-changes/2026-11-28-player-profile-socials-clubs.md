# Player profile: Socials icons on the card, Your clubs box, no About card

Status: NEW
Date: 2026-11-28
App: player
Mockup: apps/mockup/player-app/rotra-player.html › `viewProfile` (profile card, left column, About)
Route: /players/<id> (own profile and public profiles)
Screen ID: P-OWN-PROFILE, P-PUBLIC-PROFILE
Artifact: https://claude.ai/artifact/NYyDBY1G2Y8A4ozwGgP98z
Components: profile-hero-card, clubs-panel
Supersedes: none
Superseded by: none

## What changed
- Profile card: a **Socials** row under the Player ID with one 44 px round icon button per link the player added (Facebook, Instagram, YouTube, LinkedIn). Each opens the link in a new tab; no row when there are no links.
- About: the **Links** list is removed (the links moved to the Socials row).
- Follow-up the same day: the whole **About** card is removed (gender, where they play, shots, favorite player, experience). Those stay in Edit profile; the "Add your gender" and "Add details" prompts stay.
- Profile card: a small gender mark (Mars or Venus, in a 28 px grey circle) after the name when the player added their gender; nothing when they didn't. Its accessible name is "Male" or "Female".
- Profile card: a pill for where they play beside the name's chips: **Front court player**, **Back court player** or **All-round player** (from Where they play); none when it isn't set.
- Own profile: a **Your clubs** box (the clubs list public profiles show as **Clubs**, with the Host badge and how they joined) sits above the **Your account** panel.

## Why
- Owner artifact comments, November 28, 2026, on My profile as Migs: "there should be socials section here, it should just show icons for available social links"; on About: "remove links here", then on the whole About card: "remove this"; on Your account: "There should be a box here called YOUR CLUBS"; on the name: "add a gender icon if applicable"; on the card: add a pill saying "front court" player.

## Like for like
- Compare at: 375 px and 1280 px, dark and light; own profile (Migs: Facebook and Instagram) and a public profile with and without links.
- States: no links (no Socials row), hover and focus on an icon, a player in no club ("You're not in any club's saved players yet.").
- Copy: "Socials", "Your clubs"; icon names are the accessible labels.
- Tokens: none
- Known differences: none

## Reuse plan
- Reuses: `clubsPanel` (own variant, already used on Home). New: a social icon set and the Socials row.

## Docs updated
- Screen: `docs/screens/product/modules/player-information/README.md` (P-PUBLIC-PROFILE / P-OWN-PROFILE row). Business logic and database: none (layout only).

## Real app work
- Profile card Socials row, Your clubs box on the own profile, the About card removed.
