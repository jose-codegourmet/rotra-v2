import type { ComponentMeta } from '@rotra/ui/meta'

export const joinRequestCardMeta = {
  name: 'JoinRequestCard',
  description:
    "Q-PUBLIC-JOIN › the public session page's Want to play? card: how many slots are open (or that confirmed guests join the waitlist) with Request to join, the off state when the club is not taking requests online, and the visitor's own request status afterwards.",
  usage: [
    'Show under the hero on prepared and live public sessions. variant="open" with the actual openSlots and capacity (shown as “1 slot left” or “N slots left”), "full" when every slot is taken, or "active" during play (superseded: use "started" once the session is live); all call onRequestToJoin, which opens JoinRequestForm.',
    'Reserved slots (D-2026-12-03-01, #1216): pass reservedSlots on "open" ("6 slots left · 4 reserved") and on "full" ("All open slots taken · 4 reserved" in the warning color; the join behaves as full: Be waitlisted). openSlots is the ordinary open count (budget − roster − reserved).',
    'variant="started" once the session has started: "The session has started, so online join requests are closed. Ask the Queue Master at the venue to add you." for visitors and signed-in players alike (owner, November 11, 2026). No Request to join.',
    'Pass skillMix with confirmed player counts to show the SkillDistributionBar; omit it or pass zero counts when there are no players. Pass disabled on "open", "full" or "active" while the visitor is offline: sending a request needs internet, so Request to join is disabled.',
    'variant="off" when the session\'s Accept join requests is turned off: the card says to contact the Queue Master.',
    'After this visitor sent a request, pass their status instead: "sent" (with the name they typed), "confirmed-slot", "confirmed-waitlist" (with waitlistPosition) or "declined".',
    'Signed-in ROTRA player not in the session: pass signedInName on "open", "full" or "active" for the one-tap "Request to join as NAME" (no form; onRequestToJoin sends). After sending, pass variant="sent" with name and onCancelRequest to show Cancel request; pass signedIn on "confirmed-waitlist". The sheet with its three choices is app code, not this component.',
    'Guest (not signed in): pass registerNudge on "sent", "confirmed-slot", "confirmed-waitlist" and "declined" to add "Register to check in and see your matches." under the status notice; a guest has no My night card (D-2026-11-09-03). Leave it off for a signed-in ROTRA Player.',
    'D-2026-11-11-02: on the signed-in "open", "full" or "active" variants pass placement and onPlacementChange for the "How do you want to join?" choice (Join a slot / Be waitlisted) above the one tap; Join a slot is disabled on "full" (before start, every slot taken); during play the Queue Master can admit additional players, so "active" never disables it. Pass placement on "sent" so a waitlist request reads "You asked to be waitlisted." On "confirmed-waitlist" with signedIn pass openSlots and onJoinFromWaitlist for the primary Join from waitlist button (shown while a slot is open), or slotRequestPending with onCancelRequest while that request waits. A guest picks on JoinRequestForm instead and never joins from the waitlist here.',
    'D-2026-11-12-02 (#764): a signed-in club member on a prepared session with Accept join requests on and Always require a request off passes member and clubName on "open" or "full": the line reads "You\'re a member of CLUB, so you get your place right away." and the button "Join as NAME" (Join a slot) or "Join the waitlist as NAME" (Be waitlisted, or every slot taken); onRequestToJoin joins directly (toast "You\'re in" / "You\'re on the waitlist"). Non-members, members with the setting on, and everyone once the session started keep the request flow and copy.',
    'D-2026-11-19-12: variant="not-open-to-level" (reason, levelLabel) for a signed-in Player whose level here is outside the session\'s restriction, or whose band\'s slots are full: "Not open to your level", the reason, "Your level here is LEVEL." and "You can\'t send a join request for this session. Ask the Queue Master if you think this is wrong." No request button. A Player with no level at the club is never blocked and keeps the open / full card.',
    'D-2026-11-29-02 (#1223): when a signed-in player\'s tap is declined because another session holds them at this time, pass heldJoin (the refusal\'s text as it is, and sessionHref when that session has a page) on "open" or "full". A warning notice with Open that session shows above the button, which stays so they can try again after cancelling or leaving the other session. Clear it on the next tap. A guest never has one.',
    "A request is never a booking (a member's direct join is a place, not a request): never show a held slot. The Queue Master's review of requests is JoinRequestsPanel.",
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Public session (guest) › joinCard (.join-card)',
  },
  docs: [
    'docs/screens/product/modules/queue/public-session.md#q-public-join--guest-join-request',
    'docs/business_logic/product/queue/modules/players/README.md#join-requests-from-the-session-link',
  ],
  variants: [
    'open',
    'full',
    'active',
    'started',
    'off',
    'sent',
    'confirmed-slot',
    'confirmed-waitlist',
    'declined',
    'not-open-to-level',
  ],
  related: ['JoinRequestForm', 'JoinRequestsPanel', 'SkillDistributionBar', 'Notice', 'Card'],
} satisfies ComponentMeta
