# Share dialogs: the share images tilt toward the pointer

Status: IN MOCK APP — #1213
Date: 2026-11-30
App: queue, player, admin
Mockup: `shPick` and the share-carousel CSS/JS (`.sh-img`, `.sh-glare`, `SHTILT`) in apps/mockup/queue-app/rotra-queue.html, apps/mockup/player-app/rotra-player.html, apps/mockup/admin-app/rotra-admin.html
Route: every share dialog with picked images (Share profile, Share game, Share performance, Share result, Share leaderboard, and the rest)
Screen ID: every share dialog
Artifact: https://claude.ai/artifact/NYyDBY1G2Y8A4ozwGgP98z (Players, republished November 30, 2026); Queue and Admin artifacts not republished yet
Components: share-image-picker
Supersedes: none
Superseded by: none

## What changed
- Each share image in the carousel tilts in 3D as the mouse or pen moves over it. The edge under the pointer leans away, up to 12° on each axis (perspective 1200 px), and the image grows to 103%. It follows with a 0.2 s ease-out and eases back flat when the pointer leaves.
- A soft white spotlight (15% white fading out by 40% of the radius) follows the pointer over the image. It fades in over 0.3 s on hover and fades out on leave. The pick check mark stays above it.
- Touch: pressing an image tilts it toward the finger. It eases back on release or when the carousel starts scrolling. Swiping the carousel works as before.
- Dragging the carousel with the mouse turns the tilt off until the drag ends.
- With reduced motion on, nothing tilts and there is no spotlight.
- The image carousel has 8 px more room above and 6 px more below (padding 20 px top, 12 px bottom), so the tilted image and its check mark aren't clipped. The identity picker's carousel keeps its padding.
- The full-screen viewer (eye icon) does not tilt.

## Why
- Owner chat, November 30, 2026, with a screenshot of Share profile: "I want this kind of UX for the share cards", referencing https://spell.sh/docs/tilt-card. The mockup uses that component's default "evade" direction, perspective and spotlight. To fit the large images in the dialog it uses a smaller tilt (12° instead of 15°) and a smaller scale (1.03 instead of 1.05).

## Like for like
- Compare at: 1280 px with a mouse (hover across each corner, leave, drag the carousel) and 375 px with touch (press and hold, then swipe), both themes. The share images themselves are dark in both themes.
- States: idle (flat), hovered or pressed (tilted with the spotlight), carousel drag (flat), reduced motion (always flat).
- Copy: none.
- Tokens: none. The spotlight is a fixed white overlay on the always-dark share image, the same way the image's own colours are fixed.
- Known differences: none.

## Reuse plan
- Extends: `ShareImagePicker` in `@rotra/ui` (its image tile). New: none. Needs no new dependency. The spell.sh component has no dependencies; write a small pointer handler, don't install it.

## Docs updated
- None. This is interaction polish on the existing picker. Layout, copy, states and the business rules are unchanged.

## Real app work
- Done in `ShareImagePicker` (`@rotra/ui`), which every share dialog uses in mock and real mode; the spotlight colour is the `share-glare` token in `packages/config/theme.css`.
- Was: add the tilt, spotlight, touch press and reduced-motion handling to the `ShareImagePicker` image tiles, and give the carousel the extra padding.
