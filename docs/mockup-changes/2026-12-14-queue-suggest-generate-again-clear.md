# Queue app: Suggested match gets Generate again (was Reshuffle) and Clear, so players can be picked by hand

Status: NEW
Date: 2026-12-14
App: queue
Mockup: apps/mockup/queue-app/rotra-queue.html › SHEETS `suggest`, `sgPick`; `faceTeam` (empty slot), `pickerSheet`, `closeSheet`; actions `generateAgainSuggest` (was `reshuffleSuggest`), `clearSuggest`, `pickSlot`, `choosePick`, `pickBack`, `addSuggest`
Route: /sessions/[id] (live, Courts › free court › Generate a match, or Queue › Suggest)
Screen ID: Q-SUGGEST (Suggested match), Q-MANUAL picker reused
Artifact: https://claude.ai/artifact/Xb3bpD4iWeWbnoXh7MpaEh
Components: Suggested match, lineup editor empty slot, lineup player picker
Supersedes: none (renames the Reshuffle button from 2026-11-26-queue-free-court-flow.md)
Superseded by: none

## What changed
- **Reshuffle → Generate again**: same button (small, swap icon), same behavior (a different fair lineup, faces deal back
  in with the staggered flip, reduced motion shows it without moving), and it clears the edited flag.
- **Clear** (new, small button with an × icon, right of Generate again): empties every slot of the shown lineup and keeps
  the format (doubles 2 + 2, singles 1 + 1, fun formats their own sizes). Disabled when every slot is already empty.
- **Empty slots** render as the lineup editor's dashed slot, “+ Choose player”. Tapping one opens the lineup editor's
  player picker (“Choose Team A · player 1”: search, Available now / All present / Everyone, players already in the
  lineup disabled with “Already in this match”, footer **Back to lineup**). Choosing a player fills the slot and returns
  to Suggested match; Back to lineup, ×, Escape and the scrim also return to Suggested match.
- Filled slots keep their behavior: tap = Replace a player (empty slots are left out of that dialog), drag or Left/Right
  arrow switches sides; a filled player can be dragged onto an empty slot on the other team.
- **While any slot is empty**: win-chance chips hidden, **Why this lineup** card hidden, **Add to queue** disabled, hint
  reads “Tap an empty spot to choose a player.”, and the format chip shows only the format (e.g. “Doubles”, no
  Men's / Women's / Mixed / Genderless, since the lineup is not complete).
- A lineup filled by hand counts as edited: **Add to queue** adds it protected, same as after a Replace.

## Why
- Owner chat, December 14, 2026: “add another button called generate again” and “add also another button called clear so
  the user can manually pick players”.

## Like for like
- Compare at: 375 px and 1280 px, dark and light. Flows: Suggest › Clear › tap empty slot › choose › repeat until full ›
  Add to queue (protected); Suggest › Clear › Generate again (full lineup, unprotected if added as is); Clear › tap empty
  slot › × (back to Suggested match, slot still empty).
- States: full lineup (default); partly empty; all empty (Clear disabled); Add to queue disabled while any slot is empty;
  picker open; no valid lineup (unchanged: reason + Close).
- Copy: “Generate again”, “Clear”, “+ Choose player”, “Tap an empty spot to choose a player.”, picker title
  “Choose Team A · player N” / “Choose Team B · player N”, “Back to lineup”, “Already in this match” (all but the first two
  and the hint are existing editor strings).
- Tokens: none
- Known differences: none

## Reuse plan
- Reuses as is: lineup editor empty slot (`slot-btn empty`) and its player picker (Add match / Edit lineup) — inside
  Suggested match.
- Extends: Suggested match — Generate again label, Clear button, empty-slot state, Add to queue disabled state; the
  lineup picker gains a target that can be the suggestion's lineup.
- New: none
- Shares work with: 2026-11-26-queue-free-court-flow.md (Suggested match)

## Docs updated
- Business logic: business_logic/product/queue/modules/queueing/README.md — Suggest row and Suggest section (Generate
  again, Clear, filled by hand = edited/protected).
- Database design: none needed (a suggestion is not stored until Add to queue; protection already exists).
- Screen docs: screens/product/modules/queue/session-console.md — Suggested match · Generate again, new Suggested match ·
  Clear paragraph; screens/product/modules/queue/match-queue.md — Q-SUGGEST actions and hint made true.

## Real app work
- Rename the Suggested match Reshuffle button to Generate again; add Clear; render empty slots with the lineup editor's
  empty slot and open the lineup player picker for them; hide win chance and Why this lineup and disable Add to queue
  while any slot is empty; a hand-filled lineup is added protected.
