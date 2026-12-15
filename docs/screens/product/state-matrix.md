# Cross-product states and permissions

**Last verified:** 2026-11-07; the Match and participant counting table 2026-11-24 (Record games off, not ranked).

**Status:** Screen behavior contract. A proposed screen cannot weaken these agreed access/result boundaries.

## Connectivity and persistence

| Action | Online | Downloaded Queue session offline | Reconnected with missing original records |
|---|---|---|---|
| Club sign-in | Allowed | Unavailable (“Signing in needs an internet connection.”) | — |
| Create new session / save setup edits | Allowed with license | Form can be filled; Save disabled; draft cannot run | Requires online creation, not a reconstructed local event |
| View active Session settings | Read-only preparation summary with existing live controls | Same summary from the downloaded session; existing offline guards still apply | Reconcile status; completed/invalid/cancelled sessions go to their record, finalizing sessions to finishing |
| Start session | Allowed with levels set, license, no other active session; after the planned end or on another day, a new end after now is required first | Unavailable: start is online only ([D-2026-11-07-03](../../mvp/decisions/2026-11-07.md#d-2026-11-07-03)) | — |
| Add/remove free court, set end time (any time after now; Extend 30/60 min shortcuts) | Allowed | Allowed locally | Sync; public end time changes after sync |
| Planned end passed (overdue) | Header “Planned end passed N ago” in warning; banner with **Set end time** and **Session done**; dashboard live card says the same; never closes by itself | Same reminder; Session done disabled | Same reminder |
| Download session to this device | Allowed. Real mode (#399): not connected until #246 and Q11 | Unavailable | Refresh from server while preserving local pending work |
| Search club saved players | Server/current data | Downloaded subset | Reconcile local additions/links |
| Search uncached global profile | Allowed | Unavailable; pending local entry permitted | Resolve without duplicate creation |
| Tutorials and FAQ | Allowed | Readable through in-app navigation (static content); a step picture not yet cached shows its text fallback; a full reload needs the network (no service worker, [architecture §9](../../architecture.md)) | — |
| Add player/assign late-entry level | Allowed | Allowed locally in downloaded session | Sync/reconcile; no mid-session reassessment |
| Toggle presence | Allowed | Allowed locally | Flag conflicts/affected waiting lineups |
| Manual/Suggest/Generate matches (formerly called Auto Queue) | Allowed, also in Preparation (prepared matches, #1218) | Supported using available downloaded inputs. Real mode (#396) is online only: nothing is sent and the error says you're offline; Generate matches drafts are kept on the device (lost on reload) and Add to Main Queue is online only | Revalidate before accepting conflicting work |
| Edit/reorder/regenerate waiting queue | Allowed; in Preparation all but regenerate (#1218) | Allowed locally. Real mode (#396) is online only | Preserve healthy protected manual edits; no silent overwrite. Real mode sends the shown queue revision; a stale one is a conflict |
| Put on court (by hand, or by the Auto Queue switch) | Allowed for a ready match on a free court (two for 5v5); players become busy; nothing starts. Refused with the player's name when they are on court at another club; Auto Queue skips that match ([D-2026-11-29-02](../../mvp/decisions/2026-11-29.md#d-2026-11-29-02)) | Same as Start match: local placement on downloaded state; cannot prove unseen remote state. Collision-free placement across offline devices is open | Conflicting occupancy requires review |
| Send back to queue / Move to another court / Swap with the queue | Allowed for an On court match; send back goes to the top of the queue; swap puts the next ready match on the court and this match in its queue place | Same as Put on court | Conflicting occupancy requires review |
| Manual Queue \| Auto Queue switch | Per session, starts Manual, change any time | Not specified (open) | — |
| Start match | Operator one tap on an On court match plus a presence/busy recheck | Local confirmation plus downloaded authorization; cannot prove unseen remote state. Real mode (#396) is online only | Conflicting occupancy requires review |
| Substitute | Playing match only, with an available replacement and the game-credit choice | Allowed and durable locally | Retain outgoing/incoming evidence and the credit choice |
| Confirm winner/invalid match | Permanent after confirmation | Permanent locally, pending sync. Real mode (#396) is online only: nothing is sent offline | No ordinary edit/undo path |
| Session done | Only after complete reconciliation, no pending changes, and no Playing match; On court matches never started are dropped like waiting matches. Real mode (#396): connected online with the proposed #246 barriers (no active game, completeness proven, ranking policy in effect); result slides are prepared in the same request or on the next status read (interim, #243); Mark session invalid is connected | Unavailable | Blocked until required originals and conflicts are resolved |
| Cost estimate (setup step) | Saved with the session | Editable in the unsaved draft only | — |
| Inventory edits | Allowed | Not specified (open decision). Real mode (#375) is online only: nothing is sent and the error says you're offline | — |
| Payments checklist (tick paid / not paid) | Allowed. Real mode (#397): a tick with no fee set is refused (#245) | Allowed locally. Real mode (#397) is online only until sync is wired (#399): nothing is sent and the error says you're offline | Sync as pending changes |
| Guest sends a join request (public page) | Allowed while requests are on and the session is prepared or live | Not possible offline for the guest; the request goes straight to the server | — |
| Signed-in player joins or asks to join while another session holds them at this time (#1223) | Declined, nothing saved: a warning notice on the join card names the club, with **Open that session**; the button stays to try again | Not possible offline, as any join | — |
| Confirm or decline a join request | Allowed | Allowed locally on a downloaded session (requests received before going offline) | Sync as pending roster changes |
| Add player, remove roster player, confirm or decline a join request in a burst (#718) | Debounced background batch, optimistic: each tap applies at once and the burst saves 800 ms after the last tap as one request; one error toast rolls the whole burst back and keeps later taps. Real mode is online only | Mock: the burst saves locally on a downloaded session like other roster writes; without one it is refused and rolled back. Real mode: refused before sending, rolled back with the offline error | Sync as pending roster changes (mock) |
| Club settings (club details, name-change request, password, license page) | Allowed | Unavailable (“Club settings need an internet connection.”) | — |
| Cancel session (prepared only, before Start session) | Allowed after [D-CANCEL-SESSION](dialogs.md#d-cancel-session--cancel-session); final; pending join requests close; opens the cancelled record | Not specified (open); the prototype doesn't check the connection | Re-check the session is still prepared; if it started elsewhere, nothing is cancelled |
| Open a cancelled session (calendar, day dialog, preparation URL) | Read-only cancelled session record: chip, reason, joined / waitlist / marked paid, roster, waitlist | Same, from what this device has | — |
| Payments on a cancelled session | Marks shown read-only; changes refused: “Payments are not available for this session.” | Same | — |
| Public page of a cancelled session | **Cancelled** chip and “This session is cancelled. REASON.”; no Request to join | Last synced copy | — |
| Short on players (live) | Banner “N players present: enough for … X sit out each game.”; a free court that can't get a match says “Not enough free players.” | Same (derived from local state) | Same |
| Reduce or add courts / players per court in a prepared session | Saved with setup; roster over budget moves to the end of the waitlist, new slots fill from it | Save disabled | — |
| Generate final result slides | After valid finalization | Unavailable for an unfinished session | Wait for valid finalization |
| Publish/download new results | From available valid finalized output and allowed access | No offline finalization workaround | Do not publish unverified provisional results |
| Claim player/login/reset | Requires server-backed flow. Real mode (#400): not connected yet. Account mapping and claim-link rules are decided (2026-11-07, #244); the routes and staged claim provisioning are not built | Not a Queue offline feature | Resume the same account flow safely |
| Change player personal fields | Requires accepted server save. Real mode (#400): saved under the last-read account revision, online only | Do not claim a local draft is saved remotely | Validate current account revision |
| Admin activation/approval/configuration | Online | Unavailable | Recover request status before retrying |

## Player Information screen states

| Screen | Loading | Empty | Error | Signed out |
|---|---|---|---|---|
| [P-NOTIFICATIONS](modules/player-information/notifications.md) | Skeleton rows. The bell link remains available without a count while its query loads. | Bell icon and “No notifications yet” (All) or “No unread notifications” (Unread), followed by “Session updates, invites, club changes and messages from ROTRA show up here.” | “Couldn't load notifications.” with **Retry**. The bell link remains available without a count if its query fails. | Hide the bell. Redirect `/notifications` to P-LOGIN with `returnTo` and reopen Notifications after sign-in. |

## Club entitlement

| License/session condition | Allowed screen access |
|---|---|
| Active license, no active session | Normal permitted club preparation/history/player access |
| Active license, one active session | Normal access; continue that session; another session cannot start |
| Expired license, no active exception | Access gate; no saved-player list, inventory, club settings, or past reports |
| Expired license, already-active authorized session | Bounded continuation, finishing and sync of that session only |
| Status cannot be verified offline | Apply approved cached-authorization policy; do not call it definitively expired or unrestricted |
| Expired public pages before deletion | Stale state; precise remaining visibility awaits policy |
| Renewed before deletion | Restore retained pages/cancel cycle; club access follows accepted renewal |
| Public pages deleted after continuous expiry | Unavailable page; retained player history/rank still separate |

## Player identity

| State | Session participation | Global profile/account | Allowed identification |
|---|---|---|---|
| Name-only guest | Operator confirms slot and full level | No profile, account or RTR ID; games join an account only after the club adds an email | Saved club entry; no invented RTR ID |
| Email supplied offline, Lookup pending | Can participate | Linked to the player with that email, or saved as unclaimed with a new RTR ID, on sync | Resolve online; no RTR ID offline |
| Unclaimed ([D-2026-11-16-04](../../mvp/decisions/2026-11-16.md#d-2026-11-16-04)) | Can participate | Email required; RTR ID from the day the club saved them; public; login not yet established | Exact RTR ID or exact email |
| Unclaimed, Details required | Can participate | Older record with a phone and no email; the Queue Master adds an email or deletes the record | The club's own Saved players |
| Registered, phone visible to club | Can participate | Email + password login | Confirm phone or ID/QR |
| Registered, phone hidden | Can participate | Same account; contacts absent publicly | ID/QR, no forced reveal |
| Contact-change requested | Participation unchanged | Existing contact remains until applied | Same RTR ID |

## Match and participant counting

| Situation | Court release | Paid minimum | Session W/L/awards | Long-term performance/eligibility |
|---|---|---|---|---|
| Waiting lineup removed | No court was occupied | None | None | None |
| Completed standard match, full participant | On permanent result | Counts | Counts, subject to award rules | Eligible after valid Session done |
| Completed fun match, full participant | On permanent result; one court, two for 5v5 | Counts | W/L count; may contribute to local MVP | Excluded |
| Pre-start replacement (Waiting or On court), completes full match | Normal completion | Counts | Normal full-participant rules | Standard game can qualify |
| On court match never started at Session done | Dropped; court freed | None | None | None |
| Mid-game outgoing/incoming substitute, game given to **Nobody** (or the partial player not chosen) | Only game completion/invalidation releases court | Does not count | No W/L, game, or award credit | Excluded |
| Mid-game substitute the Queue Master gave the game to | Only game completion/invalidation releases court | Counts | Counts as a full participant of that match for the session | Excluded |
| Invalid match | On confirmed invalidation | None | No recorded game/win/loss | None |
| Invalid session | Session-slot release policy unresolved | No official finalized credit | No official results/slides | None |
| Cancelled session (never started) | No court was occupied | None | None; no games, standings or slides | None |
| Match done in a session with Record games off ([D-2026-11-20-02](../../mvp/decisions/2026-11-20.md#d-2026-11-20-02); mock app #1079, real mode #1080) | On confirmation, with the winner and score as usual | Counts | W/L, standings, slides and awards as usual; the session shows **Not ranked** | Goes to player records; its wins and losses stay out of the leaderboards, win rate, rank and game counts |

## Rank and award gates

- Top annual, Top monthly and Top weekly: at least one qualifying standard match in the current calendar period. The top 50 are ordered by wins and tie-breaks.
- Real mode before #918: P-LEADERBOARD stays empty and has no own position. It never uses fixture positions.
- Needs reassessment after three months without play applies to the shared rank. Return requires a fresh assessment, a new completed session and the rolling count.
- Most Improved/Off Day: five **previous sessions at the same club** within three months, current session excluded. Returning guests can qualify.
- MVP: no five-session history requirement; relative performance rather than just wins. Exact formula still pending.
- No history or missing formula output is not zero performance; render an honest pending/insufficient-evidence state.

## Save failures and finality

Local durability failure is different from network failure. If the local confirmation was saved, show its permanent result with pending sync. If not saved, keep the original unresolved state. Repeated taps/retries recover the same action result.

A conflict is not permission to open a generic winner editor. Accepted unchanged records stay locked. Missing original-device records cannot be reconstructed through Admin or another device.

## Queue flexibility states

| State | Presentation | Action |
|---|---|---|
| Active session above slot budget | Show attendance and budget; additional admission remains available | Admit chosen player, present with their level |
| Court before planned start | Show planned window and not-started status | No placement on that court; Auto Queue skips it |
| Court past planned end | Show Booking ended | Placing continues (by hand, or by Auto Queue) until manually removed while free |
| Next-match picker, no ready match (`Q-NEXT-MATCH`) | Notice “No ready match for Court N right now.” and only **Close** | Close behaves as Skip; Auto Queue then tries that court as usual |
| Next-match picker, one ready match | One full-width card, no Left/Right label, no swipe hint | **Pick this** is the only pick control; **Skip for now** |
| Next-match picker, picked match no longer ready | Error notice “That match is not ready any more. Pick again.”; candidates refresh | Nothing is placed |
| Generate matches draft stale | “The Main Queue changed since these were made. Check them before adding, or generate again.” Keep cards and selections visible | Review and revalidate on transfer; conflicts need attention |
| Generate matches count missing | “Choose how many matches, then Generate.” Disabled actions explain “Choose how many matches first.” | Choose 2 / 3 / 4 / 6 explicitly |
| Catch Up target missing / invalid | “Choose a game target, then Generate.”; “Enter a whole number of games, 1 or more.” for invalid input | Enter a target explicitly; the session minimum is only a placeholder and comparison |
| Generate matches has no eligible players | “No one is free to play right now. Try Plan Ahead to include players whose court is finishing soon.” Plan Ahead with nobody present: “No present players. Mark arrivals present in Players.” Plan Ahead with players present, none free and no court finishing soon: “No one is free and no court is finishing soon. Try again in a few minutes.” | Change player presence or strategy |
| Generate matches full batch | “Made {n} of {n} matches.” Normal status text | Review before adding |
| Generate matches short batch | “Made {k} of {n}: not enough free players for another match.” Plan Ahead says “free or finishing-soon” | Change eligible players or strategy |
| Catch Up target met in plan | “Everyone available reaches {target} games with these matches.” | Review any drafts; no automatic transfer |
| Catch Up cannot progress | Keep drafts and show “Made {k} of {n}: no other match helps anyone reach {target} games.” Append “{s} more games are still needed to reach {target}.” when positive | Change target or eligible players, then Generate again |

### Flexible admission (mock)

Prepared overflow waits by default; active arrivals enter directly with their level. Waitlist and join-request actions disable while pending. A failed or conflicting write retains list membership and chosen levels; new-player inputs stay in the sheet. Saved/directory duplicate identities are rejected atomically. Finalized, invalid and cancelled sessions remain read-only. Offline writes still require the existing downloaded-copy mock guard; license expiry allows finishing an active session only. These are in-memory states, reset on reload.

### Court booking windows (mock)

The live clock refreshes eligibility every second, including while the Put on court sheet is open. Placing confirms against the current clock again. Future courts show Not open yet with Start anyway (and Open all courts now in the header); an early-opened court shows Free with “Opened early · planned …”; passed ends stay advisory. Booking edits and extensions preserve fields on save failure/conflict and block repeat submission. A used start is fixed. Occupied removal and last-court removal remain guarded. Overnight times explicitly show next day. This browser clock is not a durable scheduler or an offline clock guarantee.

### Presence batches (mock, #324)

Presence switches remain interactive while saving. A pending optimistic overlay survives query refetches and shows “Saving presence…”; no saved claim appears before acceptance. A failed batch removes only its unchanged revisions, leaving later taps intact, with one existing error toast. Offline without a downloaded copy, an expired prepared session, and finalizing/completed/invalid sessions reject the whole batch atomically. Active sessions keep the existing license-continuation exception. Before browser exit, initiate a flush and warn while it remains outstanding; destruction/reload still resets in-memory mock data.

### Roster burst batches (#718)

Add player, Remove and the join-request decisions stay interactive while a burst saves. Pending adds and accepted requests show as rows under temporary ids, removed rows and decided requests leave at once, and the overlay survives refetches until the server accepts the burst. One flush per burst, 800 ms after the last tap, in click order; add then remove of the same player cancels out, and the last decision on a request wins. A refused burst removes only its own rows from the overlay, leaves later taps intact, and shows one error toast with the server's reason. Before browser exit, a flush starts and the page warns while work remains outstanding. Remove keeps its per-item confirmation.

### Payment batches (mock, #300)

The Payments grid stays interactive during saves. A QueryClient/session-scoped optimistic overlay drives cards, totals, filter counts and paid tab counts across preparation, the console and session records. After 800 ms without a switch, one desired-state write creates one Payments sync entry. A return to the accepted state before sending creates none. Mark all paid flushes pending switches before its batch; panel unmount, page hide and page exit also initiate a flush. Browser exit warns while work remains outstanding; mock data is in memory and resets on reload.

Failed batches discard only their own unchanged revisions and preserve newer intent. The existing saveError and error toast show offline-without-download, invalid/finalizing-session, license and local-save failures. Existing accepted amounts/timestamps survive a paid-to-unpaid-to-paid cancellation. Active-session license continuation remains allowed. Success shows “N payment marks saved” / “1 payment mark saved”, including the existing offline suffix.
