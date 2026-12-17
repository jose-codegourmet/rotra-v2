# Batch 2026-12-15: discounts, matches before Start, one session at a time, podium sharing, names for visitors

## Implemented

- [x] #1221: the saved-player summary cards filter the list, in step with the filters under them.
- [x] #937: one name and link rule for signed-out visitors on the club, members, profile, games and rank pages. Photos keep showing. The public games and rank routes are viewer-aware and uncached; the rank route no longer returns a Private player's full name.
- [x] #1219: Share podium on a finished session: any player in places 1 to 3, with full name and photo.
- [x] #1215: a discount per player and session (amount or percent, rounded up to a whole peso), saved with Apply discount apart from the payment. The public payment text shows status only, no amounts. Migration `20261215000100_session_player_discount`.
- [x] #1218: the Main Queue tab in Preparation: Add match, Suggest, Generate Queue. Start keeps the matches; one that is not valid waits as Needs attention.
- [x] #1222: adding a player who is in another club's session at an overlapping time warns the Queue Master, who can Add anyway.
- [x] #1223: a signed-in Player's own join is declined when it overlaps a session they are in, waitlisted for or asked to join, with a link to that session.
- [x] Decisions in `docs/mvp/decisions/2026-12-15.md` and `2026-11-29.md`; seven logs in `docs/mockup-changes/`.

## Verification

- [x] `make check`: `check: OK` on 2026-12-15 on the last code commit.
- [x] All `packages/data` tests on 2026-12-15: 1174 of 1181 pass. The 7 failures also fail on `main` without this batch; `make check` does not run those files.
- [x] Screenshots of the apps in mock mode at 375 and 1280 px, dark and light, for one main state per ticket (two for #1215, #1218 and #1219).
- [x] Compared with the prototype at 375 and 1280 px, light only: Payment from a player, the Preparation Main Queue, Saved players, the declined join and the members page.
- [ ] Not compared with the prototype: the Share podium sheet, the Add anyway dialog, and the prototypes in dark.
- [ ] Real mode and its SQL against a database (not run), Storybook (not run), the e2e suite (not run).

## Not done

- The Go API does not have these rules yet: its masking differs (#937) and it lacks the one-session rule (#1222, #1223).
- #1222 does not warn for guests, offline adds, Give slot, Join from waitlist, slot transfers or trusted hosts. #1223 does not check transfer links or transfers by RTR ID.
- A Queue Master's add and the player's own join at the same instant can both succeed.
- The podium image shows no nickname: the published read has none.
