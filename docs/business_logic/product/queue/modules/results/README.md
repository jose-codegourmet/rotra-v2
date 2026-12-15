# Session results and sharing

**Last verified:** 2026-11-06 for substitution game credit; 2026-10-28 for profile sync timing and confirmed guest-history linkage.

**Status:** Confirmed v1 target rules. Updated October 26, 2026 to match the [ROTRA Queue prototype](../../../../../../apps/mockup/queue-app/rotra-queue.html).

## Live leaderboard

During an active session the console has a **Leaderboard** view of tonight's standings. It updates each time a result is confirmed and uses the same order as the standings slide. It lists players with at least one counted game: rank, name and level, wins, losses, games against the minimum, and win %. The top three are highlighted, and the view's tab names the current leader.

Partial (substituted) games and invalid matches do not count, except that a partial player the operator gave the game to counts as a full participant of that match (owner decision, November 6, 2026; see [substitutions](../matches/README.md#substitutions)). The live leaderboard is a working view for the operator, not official history; official results exist only after a valid Session done.

## Finalization versus publishing

Session done requires internet and complete, reconciled records. Unclaimed players (saved with an email, [D-2026-11-16-04](../../../../../mvp/decisions/2026-11-16.md#d-2026-11-16-04)) and their RTR IDs are already matched/created as soon as their entries successfully sync; they do not wait for Session done (owner decision, October 28, 2026). A valid finalization automatically contributes eligible session performance to Player Information, whether or not the club publishes anything.

While finishing, the operator sees four stages: checking session records, finishing the session, updating player records, preparing result slides. The results view then opens.

Result slides are initially private to the Queue Master. Publishing is an optional club-culture action. An invalid session contributes no official player match history, games played, wins, losses, or performance, and has no leaderboard or result slides.

The results view shows three separate statuses: player records and ranks updated; club results private or published; Off Day private or shared. Results are read-only.

## Three-slide wrap-up

Every slide carries the club name and logo, the slide title, the session title and date, the venue, and the footer **“powered by rotra”**.

| Slide | Contents |
|---|---|
| 1 — Standings | Ordered standings: rank, player, wins, losses, games |
| 2 — Awards | MVP and Most Improved; either can be empty |
| 3 — Off Day | Eligible below-baseline performances; can be empty; private by default |

### Session standings

Order by:

1. Most wins.
2. Fewest losses.

**Shared positions (owner, November 18, 2026, [D-2026-11-18-05](../../../../../mvp/decisions/2026-11-18.md#d-2026-11-18-05); [log](../../../../../mockup-changes/2026-11-18-queue-shared-standings-positions.md); mockup only).** Players with the same wins and the same losses share one position. Positions run on without gaps: two players at 1 are followed by 2 (1, 1, 2), so the standings table's rows read 1, 2, 3 … (owner artifact comment, November 19, 2026, [log](../../../../../mockup-changes/2026-11-19-queue-standings-no-gaps.md); this replaces the November 18 answer “1, 1, 3”). Head-to-head no longer separates anyone, and the name only orders the players inside a shared position. On the standings tables, the Standings slide and the downloaded images a shared position is one row with the players' pictures stacked and their names listed, “A & B” for two and “A, B, C” for three or more (owner, November 25, 2026, [log](../../../../../mockup-changes/2026-11-25-queue-standings-image-shared-rows.md); before, images kept one row per player).

Only players with at least one counted game are listed; players who never completed a counted game are left out. Games do not provide an independent tiebreaker. Do not substitute opposition strength as a tiebreaker. The standings rule (`computeStandings`, in TypeScript and Go) returns this order and each row's shared position (Q23.4, #972); the Queue screens group them into one row per position. Stored standings are never rewritten, but every screen shows them with shared positions without gaps (owner, November 20, 2026: results saved before November 19 had one position per player, and results saved since had gaps; both now show 1, 1, 2). The rule numbers without gaps in TypeScript and Go since November 20, 2026.

A session with **Record games** off has standings, result slides and awards like any other, and its games go to player records, but their wins don't count toward the leaderboards, win rate or rank ([D-2026-11-20-02](../../../../../mvp/decisions/2026-11-20.md#d-2026-11-20-02), replacing the November 18 “no standings, result slides or awards”; [sessions](../sessions/README.md#record-games); mockup only). A Record games session short of 2 courts or 16 players present at Finish (marked present, or played in any match) finishes with Record games off and is not ranked ([D-2026-12-14-02](../../../../../mvp/decisions/2026-12-14.md#d-2026-12-14-02); mockup only).

Guests participate in standings. Fun-game wins/losses count. A partial game counts for neither substituted player unless the operator gave the game to one of them; that player gets the game, the win or loss, and minimum credit for the session. Invalid matches count for no one.

**Credited substitutes (owner decision, November 6, 2026).** A credited partial player's game is a counted game for the session: live leaderboard, standings, minimum progress and session awards. It is **never** part of long-term performance or rank.

If no counted games were recorded, the slide says so instead of showing an empty table.

### MVP

MVP rewards performance relative to the player's assigned level, partners, and opponents, rather than simply the most wins. Newcomers and guests may qualify. Fun games count locally but not toward long-term performance. A credited substitute's game counts here as a counted game. A player needs **at least two counted games** to be considered. If no one qualifies, the slide says there were not enough counted games.

### Most Improved and Off Day

- Require **five previous completed sessions at the same club within the preceding three months**.
- Compare tonight with that club-specific history; exclude the current session from the baseline.
- Returning guests can qualify from the club's saved history.
- A lack of qualifying history may leave these sections empty. Most Improved then reads "Not enough recent club-session history."
- Off Day is a session observation, not a permanent profile label. The private preview shows **Private · not included in sharing**.

The five-session award threshold is distinct from the overall leaderboard's ten-standard-match threshold. No Admin configurability for the five-session threshold has been agreed.

### Reference award formula

The prototype uses this formula and labels it "Prototype formula". The final award math is still [open](../../../open-decisions.md).

- Level is the index of the nine-level list (Beginner Low = 0 … Advanced High = 8).
- For each counted game, expected win chance = 1 ÷ (1 + 10^((opponents' average level − own team's average level) ÷ 2)). (Rescaled from ÷ 8 when the 36-step list became nine levels.)
- Performance score = sum over games of (1 if won, else 0) − expected chance. **MVP** is the highest score.
- For players with five or more prior club sessions and a baseline win rate: tonight's win rate − baseline. **Most Improved** is the largest rise of at least +0.15. **Off Day** lists everyone with a drop of 0.30 or more.

## Publishing

The operator chooses when to publish, online only. The publish review states the audience — **anyone with the session link** — and offers:

- **Standings** and **Awards**, both selected by default the first time, or the previously published selection when updating.
- **Include Off Day**, always **off** each time the review opens, even if Off Day was shared before. It names who would appear.

Publishing needs at least one selection. The operator can publish again later to change the selection (**Update publication**). There is **no Unpublish**: republishing with a new selection is the only change after publication (decided November 11, 2026, [D-2026-11-11-09](../../../../../mvp/decisions/2026-11-11.md#d-2026-11-11-09)).

Published slides appear on the public session page: Standings on the **Leaderboard** tab (with the viewer's position), Awards and Off Day under Details, which also lists the session's **Match history** in place of the Queue (owner, November 13, 2026, [D-2026-11-13-05](../../../../../mvp/decisions/2026-11-13.md#d-2026-11-13-05)). Until publication a signed-in player sees only their own record and matches. Before publication the page says "Results for this session have not been shared."

**Sharing a podium place** ([D-2026-12-15-02](../../../../../mvp/decisions/2026-12-15.md#d-2026-12-15-02), #1219). Once Standings are published, anyone who opens the public page can share any player in 1st, 2nd or 3rd place, not only themselves: an image with the player's full name and picture, the session, date, club, place and win–loss record, and the link to that published leaderboard. When players share a place, the sharer picks one of them, and the image says the place is shared. Private and Always private players appear with their full name and picture, exactly as on the published podium. Nothing can be shared before publication, or when only Awards were published.

Publishing does not delay profile, performance, or global leaderboard updates after valid finalization. Public session-page lifetime follows [license retention rules](../../../admin/modules/clubs-licenses/README.md): no time limit while the club is licensed. Public pages are **never indexed and never static**: served per request with `noindex, nofollow`, disallowed in `robots.txt`, no static generation or ISR ([D-2026-11-11-09](../../../../../mvp/decisions/2026-11-11.md#d-2026-11-11-09)).

## Image downloads

- Two formats: **Story** (tall) and **Feed post** (4:5).
- Choose Standings, Awards, and Include Off Day (off by default for every download).
- Long standings continue onto extra images so every name stays readable: **14 rows per Story image, 9 per Feed image**, one row per position. A position with more than three names counts one row per three names, and a position is never split across images.
- Each image shows the club name, slide title, rows, and "powered by rotra". The preview shows every image, scaled down, and the count before download.
- Images are files for the operator to share. There is no automatic posting or social login.

Downloads do not require publishing first.

## Session record

Any completed, invalid or cancelled session opens as a **read-only session record** from the home screen or calendar.

- Tabs: Public page, Results, How the night ran (replay timeline and matches by court), Players, Financials (estimate and payments checklist).
- Valid session: status chips (Completed; results published or private), totals (games, with the invalid count; players; courts; length), **How the night ran** — every match by court in the order played, with time range, winners highlighted, score or "no score", Fun and Invalid markers, and substitution notes — and each player's rank, level, W–L, and games against the minimum. Links to the result slides and public page.
- Invalid session: the reason, a statement that it has no official result and counts toward nothing, no match history, standings, or slides, and players marked "Not counted".
- Cancelled session (owner decision, November 6, 2026): a **Cancelled** chip with when it was cancelled; the reason (or "No reason given."); a statement that it was cancelled before it started, has no games, standings or result slides, and doesn't count toward player records or rankings; when any were marked paid, how many, with "refunds happen outside ROTRA". Totals: Joined (of slots), Waitlist, Marked paid, Courts. The roster with each player's level and Paid amount or Not paid, the waitlist in order, and **Open public page**. No tabs.

See [finalization and publication flow](flow/finalize-and-publish.md).
