// Generated from docs/tutorials by tutorial/generate.ts; do not edit.
// Regenerate: pnpm --filter @rotra/data tutorials:generate (make check runs tutorials:check).
import type { TutorialContent } from './tutorial.types'

// biome-ignore format: generated literal, laid out by generate.ts
export const TUTORIAL_CONTENT: TutorialContent = {
  "groups": [
    {
      "id": "players",
      "title": "Players and your club",
      "description": "Saved players, guests, unclaimed and registered players, profiles."
    },
    {
      "id": "sessions",
      "title": "Sessions",
      "description": "Setting up, filling and running a session."
    },
    {
      "id": "queues",
      "title": "Queues and matches",
      "description": "Main Queue, Generate matches, Bagging, exclusions and match requests."
    },
    {
      "id": "skill",
      "title": "Skill, balance and standings",
      "description": "Skill levels, handicaps, balance and leaderboards."
    },
    {
      "id": "money",
      "title": "Money and inventory",
      "description": "Payments and the club's inventory."
    }
  ],
  "tutorials": [
    {
      "slug": "add-saved-players",
      "group": "players",
      "title": "Adding players to your club",
      "summary": "Add a ROTRA player or a new person to your club's Saved players without putting them in a session.",
      "status": "published",
      "next": "player-kinds",
      "hasFaq": false,
      "steps": [
        {
          "number": 1,
          "title": "Open Saved players",
          "tap": "Tap Saved players in the sidebar.",
          "happens": "The Saved players list opens with the line \"N players this club has played with\".",
          "check": "The header reads Saved players and the statistics cards start with Total players."
        },
        {
          "number": 2,
          "title": "Tap Add player",
          "tap": "Tap Add player in the page header.",
          "happens": "The Add player sheet opens with \"Adding to your saved players. They won't be added to a session.\"",
          "check": "The sheet has two tabs, Player Information and New player; there is no Saved players tab, because everyone there is already saved."
        },
        {
          "number": 3,
          "title": "Find a ROTRA player by RTR ID or email",
          "tap": "On the Player Information tab, type the player's full RTR ID or full email in Search Player Information.",
          "happens": "ROTRA lists the one player with that RTR ID or email, with their name, RTR ID and rank. Part of a name or nickname also finds players, except an Always private player, who is found only by their exact RTR ID or exact email. A player with Hide me from Player Information on is never found.",
          "check": "The row shows the player you expect. If it says \"NAME is already in your saved players.\", they are saved already."
        },
        {
          "number": 4,
          "title": "Save the player",
          "tap": "Tap the player's row, keep or set Level for this club (optional), then tap Save player.",
          "happens": "The player is saved to your club with that level, the toast reads \"NAME saved · LEVEL\", and the sheet stays open and cleared for the next one.",
          "check": "The header count and the statistics cards go up, and the footer button now reads Done."
        },
        {
          "number": 5,
          "title": "Add someone new",
          "tap": "Open the New player tab, type their Full or display name (required), add a nickname, email, social link, phone, gender and Level for this club (optional) if you have them, then tap Save player.",
          "happens": "With an email or a social link they are saved as an unclaimed player and get an RTR ID (toast \"NAME saved · unclaimed · RTR-…\"); with neither they are saved as a guest (toast \"NAME saved as a guest\").",
          "check": "An email that already belongs to one of your saved players is refused with \"That email is already NAME in your saved players.\"; same-name guests are kept separate."
        },
        {
          "number": 6,
          "title": "Tap Done",
          "tap": "Tap Done to close the sheet.",
          "happens": "The new players appear in the A–Z list under their letter.",
          "check": "Each card carries an identity chip, Registered, Unclaimed or Guest, and \"Added by the club\" under the name."
        }
      ]
    },
    {
      "slug": "player-kinds",
      "group": "players",
      "title": "Guest, unclaimed and registered: the difference",
      "summary": "Tell a guest, an unclaimed player and a registered player apart on Saved players, and know what each one can do.",
      "status": "published",
      "next": "set-player-unclaimed",
      "hasFaq": true,
      "steps": [
        {
          "number": 1,
          "title": "Filter Saved players by Account",
          "tap": "Tap the Account filter and pick Guest.",
          "happens": "The list shows only guests and the results line reads \"Showing N of M\".",
          "check": "Every card has a grey status dot and the Guest chip in its footer."
        },
        {
          "number": 2,
          "title": "Read a guest's profile",
          "tap": "Tap a guest's card.",
          "happens": "The profile dialog opens with the line \"Guest, no ROTRA profile\", and under In your club the Email row reads \"None on file\".",
          "check": "A guest has no email, no social link, no phone and no RTR ID; their games stay with your club and never join an account by name."
        },
        {
          "number": 3,
          "title": "Pick Unclaimed",
          "tap": "Pick Unclaimed in the Account filter and tap a card.",
          "happens": "The cards show an amber dot and the Unclaimed chip; the profile reads \"Saved by your club with their email. Not registered with ROTRA yet\" (or \"with a social link\").",
          "check": "The card shows your club's own name, nickname, picture and level for them, and the profile has an RTR ID copy button. Each club keeps its own details for an unclaimed player; for another club's unclaimed player, Player Information shows you the name and picture of the club that saved them first, never a level, and you still enter your own name for them."
        },
        {
          "number": 4,
          "title": "Pick Registered",
          "tap": "Pick Registered in the Account filter and tap a card.",
          "happens": "The cards show a green dot and the Registered chip; the profile reads \"Registered ROTRA player\" with their registered city.",
          "check": "The card shows the player's own name and nickname from their ROTRA profile, not a copy you typed, and the footer has Club nickname instead of Edit details: registered players own their details."
        },
        {
          "number": 5,
          "title": "Watch for Details required and Lookup pending",
          "tap": "Pick Details required in the Account filter.",
          "happens": "The list shows older unclaimed records saved with a phone and no email; their profile carries the notice \"Details required. An unclaimed player needs an email. Add their email in Edit details, or delete the player.\"",
          "check": "A card reading \"Lookup after sync\" is a Lookup pending player: you added them with an email while offline, and ROTRA links them or gives them an RTR ID when this device syncs."
        }
      ]
    },
    {
      "slug": "set-player-unclaimed",
      "group": "players",
      "title": "Setting a player as unclaimed",
      "summary": "Turn a guest into an unclaimed player by adding their email in Edit details, so they get an RTR ID and their games follow them.",
      "status": "published",
      "next": "invite-to-claim",
      "hasFaq": false,
      "steps": [
        {
          "number": 1,
          "title": "Open the guest's profile",
          "tap": "Filter Account to Guest, then tap the guest's card.",
          "happens": "The profile dialog opens with \"Guest, no ROTRA profile\".",
          "check": "The footer shows Edit details and Invite."
        },
        {
          "number": 2,
          "title": "Tap Edit details",
          "tap": "Tap Edit details.",
          "happens": "The Edit details sheet opens with Profile picture, Full or display name, Nickname, Level for this club, Gender and Email (optional).",
          "check": "The email hint reads \"Add an email to save them as an unclaimed player. They get an RTR ID, and their games here follow them when they register. It can't be changed after you save. Never shown publicly.\" A guest has no Phone field."
        },
        {
          "number": 3,
          "title": "Type their email",
          "tap": "Type the player's email in Email (optional).",
          "happens": "Nothing is saved yet; a badly formed email shows \"Enter an email address, like name@example.com.\"",
          "check": "The address is exactly what the player gave you. A mistyped email can only be fixed by deleting the player and adding them again."
        },
        {
          "number": 4,
          "title": "Tap Save details",
          "tap": "Tap Save details.",
          "happens": "The toast says what happened: \"Details saved · NAME · unclaimed · RTR-…\" (a new RTR ID), \"· already on ROTRA · RTR-…\" (another club saved that email too), \"· linked to their ROTRA account\" (a registered player has it) or, offline, \"· profile lookup after sync\".",
          "check": "The profile now reads \"Saved by your club with their email. Not registered with ROTRA yet\", the chip is Unclaimed, and the Email row reads \"On file and kept private\"."
        },
        {
          "number": 5,
          "title": "Same person as NAME?",
          "tap": "If the email already belongs to another of your saved players, the sheet Same person as NAME? opens instead; tap Move to NAME only when it is the same person, otherwise Back.",
          "happens": "Move to NAME moves the guest's slots, games and payments here into that player's record, removes the guest from Saved players and opens that player's profile with the toast \"Moved to NAME\".",
          "check": "Only the email decides this; two records with the same name are never combined on their own."
        }
      ]
    },
    {
      "slug": "invite-to-claim",
      "group": "players",
      "title": "Inviting players to claim their ROTRA profile",
      "summary": "Make an invite link for a guest or an unclaimed player and share it yourself, so they register and the record becomes theirs.",
      "status": "published",
      "next": "edit-player-profile",
      "hasFaq": true,
      "steps": [
        {
          "number": 1,
          "title": "Find the player",
          "tap": "Filter Account to Unclaimed (or Guest).",
          "happens": "The list shows the players who have not registered yet.",
          "check": "Their cards end with an Invite button; registered players have none."
        },
        {
          "number": 2,
          "title": "Tap Invite",
          "tap": "Tap Invite on the card (or in the profile dialog's footer).",
          "happens": "The dialog Invite NAME to claim their profile opens for an unclaimed player (\"Your club saved them with their email. This link lets them turn that record into a ROTRA account\"), or Invite NAME to ROTRA for a guest, and shows the invite link.",
          "check": "The hint reads \"Works once and lasts 7 days. Opening Invite again makes a new link and cancels this one.\" Offline it says \"Making an invite link needs an internet connection.\""
        },
        {
          "number": 3,
          "title": "Tap Copy link",
          "tap": "Tap Copy link.",
          "happens": "The link is on your clipboard and the toast reads \"Invite link copied\".",
          "check": "Paste it to the player yourself; the link registers them for ROTRA Player and does not book a session."
        },
        {
          "number": 4,
          "title": "Invite a guest from their profile",
          "tap": "On a guest's profile dialog, under Invite to ROTRA, tap Copy invite link (or Share where the browser offers it).",
          "happens": "The guest's own registration link is made on the first press and reused while the dialog stays open; the toast reads \"Invite link copied\".",
          "check": "The section says \"This record becomes theirs when they register: their games here stay with them.\" Nothing is merged by name; the link is the proof."
        },
        {
          "number": 5,
          "title": "After they register",
          "tap": "Filter Account to Registered on your next visit.",
          "happens": "The player's card now carries the Registered chip and shows the name and nickname they chose when registering; the name and nickname you saved prefilled their form.",
          "check": "Edit details is gone for them (registered players own their details); their earlier valid games here count toward their history under the existing eligibility rules."
        }
      ]
    },
    {
      "slug": "edit-player-profile",
      "group": "players",
      "title": "Editing player profiles",
      "summary": "Change the name, nickname, picture, level and contact details your club keeps for a guest or an unclaimed player, and set a club nickname for a registered one.",
      "status": "published",
      "next": "manage-players",
      "hasFaq": false,
      "steps": [
        {
          "number": 1,
          "title": "Open the player's profile",
          "tap": "Tap a guest's or an unclaimed player's card.",
          "happens": "The profile dialog opens with their picture, name, identity chip and level badge.",
          "check": "The footer shows Edit details."
        },
        {
          "number": 2,
          "title": "Tap Edit details",
          "tap": "Tap Edit details.",
          "happens": "The sheet opens with Profile picture, Full or display name, Nickname, Level for this club, Email and Gender (optional); an unclaimed player also has Phone, Playing style, Experience and Links.",
          "check": "An email already on file is read-only (\"On file and kept private. It can't be changed here. Wrong email? Delete this player and add them again.\"), and a phone on file reads \"Not their number? Ask ROTRA to change it.\""
        },
        {
          "number": 3,
          "title": "Change the picture",
          "tap": "Tap Upload photo (any image up to 4 MB), or Choose a character, or Remove to go back to initials; Use previous picture swaps the current and the previous photo.",
          "happens": "The picture changes at once, before you save, with the toast \"Picture updated · NAME\" (or \"Using initials · NAME\", \"Previous picture restored · NAME\").",
          "check": "The new picture shows wherever this player appears in your club, the public session page included under its masking rules; only the current and the previous photo are kept."
        },
        {
          "number": 4,
          "title": "Edit the details and tap Save details",
          "tap": "Change the name, nickname, Level for this club or Gender (optional), then tap Save details.",
          "happens": "The toast reads \"Details saved · NAME\" and the profile dialog returns.",
          "check": "The card shows the new level; a level set later in a session wins when it is newer. These details fill in the player's registration, where they can change them."
        },
        {
          "number": 5,
          "title": "Give a registered player a club nickname",
          "tap": "On a registered player's profile, tap Club nickname, type it in Club nickname (optional) and tap Save nickname.",
          "happens": "The toast reads \"Club nickname saved · NAME\" (saving it empty: \"Club nickname removed · NAME\"); the console, roster and Saved players now name the player by it.",
          "check": "Only your club sees it; the public session page, Match history, finished-session results, leaderboards and share images keep the nickname on the player's ROTRA account. It never changes their account."
        }
      ]
    },
    {
      "slug": "manage-players",
      "group": "players",
      "title": "Managing players: status, merge, archive, gender",
      "summary": "See each saved player's status, move a duplicate guest into the right record, set a gender, and remove a player from your club.",
      "status": "published",
      "next": "set-up-session",
      "hasFaq": false,
      "steps": [
        {
          "number": 1,
          "title": "Check a player's status",
          "tap": "Use the Account filter (Everyone, Registered, Unclaimed, Details required, Guest) and the Right now filter (Anyone, Playing now, At the session, not playing, In the live session).",
          "happens": "The results line reads \"Showing N of M · SESSION is live\" (or \"· No session is live right now\", with the live options disabled).",
          "check": "Each card's footer chip gives the identity (Registered, Unclaimed, Details required, Guest, Lookup pending), and cards of players in the live session read \"● Playing · Court 1\" or \"● At the session\"."
        },
        {
          "number": 2,
          "title": "Merge a duplicate guest: add the email",
          "tap": "Open the duplicate guest's profile, tap Edit details, type the email that already belongs to the other saved player and tap Save details.",
          "happens": "Because that email is already one of your saved players, the sheet Same person as NAME? opens: \"That email is already NAME in your saved players.\" and \"GUEST's slots, games and payments here move to that record, and GUEST is removed from your saved players.\"",
          "check": "This is the only way to combine two records; there is no Link or merge-by-name button."
        },
        {
          "number": 3,
          "title": "Tap Move to NAME",
          "tap": "Tap Move to NAME (or Back to keep both records).",
          "happens": "The guest's slots in live and upcoming sessions, their waitlist spots, games and payments move into that player's record; the guest leaves Saved players and the other player's profile opens with the toast \"Moved to NAME\".",
          "check": "Finished history stays on the hidden record, and a slot both held in one live session is refused."
        },
        {
          "number": 4,
          "title": "Set a gender",
          "tap": "In Edit details, pick Male, Female or Not given under Gender (optional), then tap Save details.",
          "happens": "The profile's Gender row shows your pick; the hint explains \"Sets the match category: Men's, Women's, Mixed or Genderless. Matches with a player whose gender isn't given count as Genderless.\"",
          "check": "A registered player's gender comes from their account and can't be changed here; their row reads \"Not given yet · ROTRA reminds them to add it\" until they add it."
        },
        {
          "number": 5,
          "title": "Remove a player from your club",
          "tap": "In the profile dialog's footer, tap Delete player.",
          "happens": "Outside the Active Session the player is deleted at once with the toast \"NAME deleted\"; in the Active Session the dialog Delete NAME? asks first (Keep player / Delete player), and a player on court or playing gets \"Can't delete NAME yet\" until that match is finished or substituted.",
          "check": "They leave Saved players, its counts and Add player, and their slots in prepared and upcoming sessions are released. Finished sessions, results and their ROTRA profile and rank are untouched, and adding a linked player again restores the same saved player."
        }
      ]
    },
    {
      "slug": "set-up-session",
      "group": "sessions",
      "title": "Setting up a session",
      "summary": "Create a session in three pages: details and venue, courts and time, formats, mode and scoring, then review and save.",
      "status": "published",
      "next": "manage-roster",
      "hasFaq": false,
      "steps": [
        {
          "number": 1,
          "title": "Tap Create session",
          "tap": "Tap Create session in the club header on Home (or on a calendar day).",
          "happens": "The Create session wizard opens on page 1 of 3, Date, venue and courts, with the hint \"Only page 1 is required; the rest uses sensible defaults you can change later. Create session is on page 3.\"",
          "check": "The step bar shows three pages; you can tap any page at any time."
        },
        {
          "number": 2,
          "title": "Fill in the details",
          "tap": "Type the Session title, tap the Venue field to pick one of your saved venues in Choose a venue (or + Add a new venue), then set the Date, Starts and Ends.",
          "happens": "Picking a venue fills its name, address and any saved court fee or entrance fee; the Total duration box shows the length, and the end can run into the next day with Ends the next day in the Ends dialog.",
          "check": "A session that overlaps another of your club's sessions can't be saved: \"Venue clash: …\" at the same venue, \"Time clash: …\" at another one, because a club runs one session at a time."
        },
        {
          "number": 3,
          "title": "Set the courts",
          "tap": "Set Courts booked (at least 1), Players per court (the club default, usually 8) and, if you are holding slots back, Reserved slots; press a court picture to edit its label and planned times in Edit Court N, and add Hosts if you have any.",
          "happens": "The slot budget follows the courts: \"24 slots: 3 courts × 8 players. Anyone added after that goes on the waitlist.\"",
          "check": "A court's times are empty by default and follow the session; a court can open later or close earlier, never outside the session."
        },
        {
          "number": 4,
          "title": "Choose formats, mode and scoring",
          "tap": "Tap Next, then set the Singles and Doubles switches, tick the formats under Players can request, pick a Restrictions card, a Mode card (Chill, Fair or Hard), the Scoring (31 points, 21 points or 21 × 3, plus the Deuce switch) and leave Record games on unless tonight should not count toward the leaderboards.",
          "happens": "Generate matches uses only the formats that are on; a standard format that is off can't be added by hand either, while fun formats stay available. With both switches off the page warns \"With both formats off, Generate matches has nothing to generate. Only manual fun games would be possible.\"",
          "check": "The scoring summary line reads the chosen mode, \"16/31 · One game to 31. Change sides at 16. Deuce at 30–30.\" by default. Mode, formats, scoring and Record games are fixed once the session starts."
        },
        {
          "number": 5,
          "title": "Check the minimum games",
          "tap": "Keep the Calculated minimum, or tap Set it yourself and type a whole number (0 or more); Use the estimate switches back.",
          "happens": "ROTRA estimates \"low–high games each\" from your courts, duration and formats at 15–20 minutes a game and uses the low end as the minimum; Expected players follows your slot budget until you type a number.",
          "check": "The minimum is a target, not a closing rule: full fun games count toward it, partial and invalid games don't, and it updates with the roster until the session starts."
        },
        {
          "number": 6,
          "title": "Review and tap Create session",
          "tap": "Tap Next to Costs and review, add a cost estimate and Notes if you want (notes show on the public session page), read the review list, then tap Create session.",
          "happens": "The session is saved as Prepared and its Preparation page opens with the toast \"Session created\"; with Repeats set, one prepared session is created per free date (\"4 sessions created · 1 clashing date skipped\").",
          "check": "Each review row has an Edit link back to its page. A page with an error shows \"Fix the highlighted fields to continue.\" and saving jumps to the first page with an error."
        }
      ]
    },
    {
      "slug": "manage-roster",
      "group": "sessions",
      "title": "Managing the roster",
      "summary": "Confirm slots and levels, act on join requests, drop-out notices and slot transfers, and run the waitlist before the session starts.",
      "status": "published",
      "next": "reserve-slots",
      "hasFaq": false,
      "steps": [
        {
          "number": 1,
          "title": "Open Roster and levels",
          "tap": "Open the Roster and levels tab and set each player's level in the row's level select.",
          "happens": "A level saves at once with the toast \"NAME: LEVEL\"; under it the roster says \"▲ May be too high\", \"▼ May be too low\" or \"✓ Matches suggestion\" against the Player Information suggestion, and your choice stands.",
          "check": "The summary box reads \"N/M slots · K left before the waitlist\" and the warning \"N players need a level before the session can start.\" disappears once everyone has one. You can still change a level during play."
        },
        {
          "number": 2,
          "title": "Open the Requests card",
          "tap": "On the Overview tab, tap Requests · N.",
          "happens": "The Requests sheet opens with Can't make it · N on top, then Slot transfers · N, then Join requests · N, oldest first. \"Nothing changes until you act on one.\"",
          "check": "N counts all three kinds. After Start the card is gone: join requests close at Start and the live console shows match requests only."
        },
        {
          "number": 3,
          "title": "Confirm or decline a join request",
          "tap": "On a request, check it is a real person you expect, set the level for this club (preset to the middle of the level they said, or a ROTRA player's shared rank), then tap Confirm guest (or Confirm for a ROTRA player, Confirm to waitlist when they asked to be waitlisted or every slot is taken, Give slot for a waitlisted player who asks for a slot) or Decline.",
          "happens": "Confirming saves them as a club player and gives them a slot, or a waitlist place in request order; the toast names their level. A ROTRA player new to your club is saved as \"Joined via session link\".",
          "check": "The request shows the player's own choice in bold, Asks for a slot or Asks to be waitlisted, and the roster count goes up. A request is never a booking."
        },
        {
          "number": 4,
          "title": "Handle a drop-out notice",
          "tap": "Under Can't make it · N (\"Says they can't make it · TIME\"), tap Remove from roster or Keep.",
          "happens": "Remove from roster frees the slot with the toast \"NAME removed from the roster\"; Keep closes the notice with \"NAME stays on the roster\".",
          "check": "The slot never frees by itself: the line reads \"The slot stays until you remove the player.\""
        },
        {
          "number": 5,
          "title": "Decide a slot transfer",
          "tap": "Under Slot transfers · N, read who the slot goes to, set the recipient's level, then tap Approve, Reject or, when cash was collected for the slot, Reject and refund.",
          "happens": "Approve takes the sender off the roster and gives the recipient the slot in the sender's place; the slot count stays the same, the recipient is Paid in Full and whatever the slot still owed is recorded as a waiver (toast \"SENDER's slot now belongs to RECIPIENT · ₱400 waived\"). Reject changes nothing: the sender keeps the slot and every payment.",
          "check": "The row states what approval records, like \"₱500 paid · ₱400 will be waived.\", before you tap. ROTRA moves no money; Start expires every pending transfer."
        },
        {
          "number": 6,
          "title": "Run the waitlist",
          "tap": "On the Waitlist tab, tap Give slot on one player, Fill N open slots to admit from the front of the line, or × to remove someone; on the roster, Move to waitlist sends a player to the end of the waitlist (before Start only).",
          "happens": "The waitlist is first come, first served: \"Slots: 14 of 24 used (3 courts × 8 players) · 10 open.\" When the roster is full, Give slot anyway asks first with Add NAME anyway? and the count then reads over capacity (25/24).",
          "check": "A moved player keeps their level and paid mark and gets them back with a slot; a player in a waiting, On court or Playing match can't step down (\"Finish or remove NAME's match first.\")."
        }
      ]
    },
    {
      "slug": "reserve-slots",
      "group": "sessions",
      "title": "Reserving slots",
      "summary": "Hold part of the slot budget back for players you expect, hand those slots out yourself, and release the rest before or at Start.",
      "status": "published",
      "next": "run-session",
      "hasFaq": false,
      "steps": [
        {
          "number": 1,
          "title": "Set Reserved slots in setup",
          "tap": "On page 1, Courts, press + on the Reserved slots stepper (0 by default), then save with Save changes on page 3.",
          "happens": "The count can go up to the slots your confirmed roster leaves free and is clamped when the budget shrinks; the helper line reads \"Reserved slots are held back for players you expect. They count toward your N slots; the public page shows them as reserved until you assign or release them.\"",
          "check": "With Slots per level, the three band counts add up to the budget minus the reserved slots. The Setup card on Preparation now reads \"Slots · 8 a court · 4 reserved\"."
        },
        {
          "number": 2,
          "title": "See the reserved count on Roster and levels",
          "tap": "Open the Roster and levels tab.",
          "happens": "The summary reads \"12/16 slots · 4 reserved · 0 left before the waitlist\" (\"left\" counts ordinary open slots, so it is not Full) and a row under it reads Reserved · 4 · held by you with Release one and Release all.",
          "check": "The public page shows the same slots as Reserved tiles and \"All open slots taken · 4 reserved\", so a visitor sees they are held, not simply full."
        },
        {
          "number": 3,
          "title": "Use a reserved slot from Add player",
          "tap": "Tap Add player, pick the player you held the slot for, then tap Use a reserved slot instead of Add to waitlist.",
          "happens": "The sheet warns \"All 12 ordinary slots are taken · 4 reserved. Use a reserved slot, or add to the waitlist as #N.\"; the player joins the roster, the reserved count drops by one and the level bands are skipped (toast \"NAME added · LEVEL · reserved slot · 3 reserved left\").",
          "check": "A saved player with a level, normally added in one tap, shows the confirmation card first in this state so the waitlist stays a choice. With no reserved slot left the sheet offers the waitlist or Add anyway as usual."
        },
        {
          "number": 4,
          "title": "Give a reserved slot from the waitlist",
          "tap": "On the Waitlist tab, tap Give a reserved slot on the player who should have it.",
          "happens": "They take one reserved slot with no confirmation and no overfill question; the toast reads \"NAME got a reserved slot · 2 reserved left\".",
          "check": "The waitlist header reads \"Slots: 13 of 16 used (2 courts × 8 players) · 3 reserved · 0 open. First come, first served.\" and the player is gone from the list."
        },
        {
          "number": 5,
          "title": "Release one or all",
          "tap": "Tap Release one or Release all on the Reserved row, read Release N reserved slots? (\"They become open slots. The first N on the waitlist get them.\" or \"… Nobody is waiting.\"), then tap Release (or Keep reserved).",
          "happens": "The freed slots become ordinary open slots and fill from the front of the waitlist, first come, first served, skipping waiters without a level; the toast reads \"N reserved slot(s) released · M filled from the waitlist\".",
          "check": "Only unassigned reserved slots are released, so the roster never goes over the budget; the Reserved row shrinks or disappears."
        },
        {
          "number": 6,
          "title": "Start releases the rest",
          "tap": "When the night comes, tap Start session and confirm.",
          "happens": "Every reserved slot still unassigned becomes an open slot in the same step and the front of the waitlist fills them; the Start toast adds \"· N reserved slots released, M filled from the waitlist\".",
          "check": "A live session has no reserved slots: the Reserved row and the public page's Reserved tiles are gone, and late players are added by you through Add late player."
        }
      ]
    },
    {
      "slug": "run-session",
      "group": "sessions",
      "title": "Running a session",
      "summary": "Download the session, start it, put matches on courts and start them, record each Match done, then close the night with Session done.",
      "status": "published",
      "next": "manage-queues",
      "hasFaq": true,
      "steps": [
        {
          "number": 1,
          "title": "Download the session to this device",
          "tap": "On the This device card, tap Download for offline use.",
          "happens": "The chip goes from Not downloaded on this device through Downloading… to Ready on this device, with the toast \"Ready on this device\"; the button then reads Update download.",
          "check": "A download on one device doesn't prepare any other device. Downloading needs an internet connection."
        },
        {
          "number": 2,
          "title": "Tap Start session",
          "tap": "In the bar at the bottom, tap Start session.",
          "happens": "The dialog Start session? lists Session, Courts, Formats, Mode, Scoring, Minimum and Roster (\"N confirmed · M present\") and says \"Every player has a level now. You can still change a player's level during play from Edit player.\"",
          "check": "The button is disabled, with the reason in the bar, while a roster player has no level, another of your sessions is running, the device is offline or the license has ended. An empty roster does not block the start."
        },
        {
          "number": 3,
          "title": "Confirm the start",
          "tap": "Tap Start session in the dialog (set a New end first if the session was planned for another day).",
          "happens": "No match starts by itself, pending join requests close and unassigned reserved slots are released; the console opens on Courts with the toast \"Session started\".",
          "check": "The header reads Live session with chips for the mode, scoring, formats and \"Min N games\", and the footer bar reads \"0 games recorded · 0 in play · 0 waiting\" with Session done."
        },
        {
          "number": 4,
          "title": "Put a match on a free court",
          "tap": "On a free court card showing \"Next eligible: #P · FORMAT\", tap Put on court (or Pick another when more than one match is waiting). With the Auto Queue switch on, free courts get the next ready match by themselves.",
          "happens": "The match lands on that court as Waiting (On court), not Playing; its players are now busy and can't be put on another court.",
          "check": "The court's status chip reads Waiting and the card shows Start match. Every session starts on Manual Queue, and \"A match never starts by itself when a court frees up. You start each one.\""
        },
        {
          "number": 5,
          "title": "Tap Start match",
          "tap": "Tap Start match on the Waiting court.",
          "happens": "ROTRA rechecks presence and busy players, then starts the timer with the toast \"Match N started on Court X\"; if something changed it refuses with \"Something changed. Review the match again.\"",
          "check": "The card now has the accent glow, the Playing chip and the minutes, and offers Pause match (back to Waiting, for a match started by mistake) and Match done."
        },
        {
          "number": 6,
          "title": "Tap Match done",
          "tap": "Tap Match done on the Playing court, pick the winner (or type the scores) in Match N result, and confirm.",
          "happens": "The game is recorded, the court frees for the next match, and the standings update; Match done ends this one game only.",
          "check": "The footer count \"G games recorded\" goes up, the Match History tab reads \"N played\", and the Leaderboard chip names who leads."
        },
        {
          "number": 7,
          "title": "Tap Session done",
          "tap": "When the night is over, tap Session done in the footer bar.",
          "happens": "The review lists Session, Games recorded, Participants and Sync; any Playing match blocks it (\"N games are still in play … Finish or invalidate them first.\"), On court matches never started and waiting matches are dropped, and players below the minimum are listed.",
          "check": "The button is disabled offline with \"Connect to finish and sync this session.\" The session never closes by itself: after the planned end the console only reminds you with \"Planned end passed N ago\"."
        },
        {
          "number": 8,
          "title": "Confirm Session done",
          "tap": "Tap Continue (or Review shortfalls, then Continue to finish session), read Finish this session?, then tap Confirm Session done.",
          "happens": "ROTRA checks the records, finishes the session, updates player records and prepares the result slides, then opens the results with \"Session finished · player records updated\". Nothing is published until you choose to.",
          "check": "Confirm Session done stays disabled while \"N changes are still syncing.\" or the device is offline; it needs \"All records on this device are synced.\""
        }
      ]
    },
    {
      "slug": "manage-queues",
      "group": "queues",
      "title": "Managing queues",
      "summary": "Add a match to the Main Queue, put a ready match on a court, reorder or remove waiting matches, and choose between Manual Queue and Auto Queue.",
      "status": "published",
      "next": "main-queue-vs-generate",
      "hasFaq": false,
      "steps": [
        {
          "number": 1,
          "title": "Open the Main Queue",
          "tap": "Tap the Main Queue tab on the live console.",
          "happens": "ROTRA shows the Main Queue: every waiting match in queue order, with Add match, Suggest, Generate Queue and Clear queue above the cards.",
          "check": "The tab reads \"N waiting\", and each card shows its position \"#P\", its format and its status line."
        },
        {
          "number": 2,
          "title": "Add a match by hand",
          "tap": "Tap Add match.",
          "happens": "The Add match sheet opens with the session's formats and empty Team A and Team B slots.",
          "check": "Every slot reads \"+ Choose player\", and the format buttons show the enabled standard formats, then the fun formats."
        },
        {
          "number": 3,
          "title": "Fill the slots and add it to the queue",
          "tap": "Tap + Choose player for each slot, pick a player, then tap Add to queue.",
          "happens": "The match goes to the end of the Main Queue as a manual match, protected from regeneration; saving takes no court.",
          "check": "A new card appears with the lock icon, and \"N waiting\" goes up by one."
        },
        {
          "number": 4,
          "title": "Put a ready match on court",
          "tap": "On a card marked READY FOR COURT, tap Put on court.",
          "happens": "The sheet Put match N on court opens with one large tile per free court (\"Free now\"); a 5v5 needs two courts.",
          "check": "Only free, open courts are offered; the match is still waiting until you confirm."
        },
        {
          "number": 5,
          "title": "Confirm the court",
          "tap": "Tap a court tile, then Put on court.",
          "happens": "The match becomes On court on that court; its players are busy, but nothing starts and the timer does not run.",
          "check": "The Courts tab shows the match on the court with the status Waiting and a Start match button."
        },
        {
          "number": 6,
          "title": "Reorder or remove a waiting match",
          "tap": "Drag a card by its ⠿ handle to a new place (arrow keys on the handle do the same), or tap × to remove it.",
          "happens": "Reordering changes queue positions; removing a waiting match records no game.",
          "check": "The toast reads \"Queue order changed\" or \"Waiting match N removed\", and the \"#P\" positions update."
        },
        {
          "number": 7,
          "title": "Choose Manual Queue or Auto Queue",
          "tap": "On the Courts header, tap the Auto Queue switch (off is Manual Queue, the default for every session).",
          "happens": "With Auto Queue on, every free open court gets the next ready match On court at once, in court order, and keeps getting one whenever a court frees; with Manual Queue, a free court only proposes the next eligible match and waits for your Put on court.",
          "check": "The helper reads \"Free courts get the next ready match. You still start each one.\", and free courts show Waiting matches with Start match."
        }
      ]
    },
    {
      "slug": "main-queue-vs-generate",
      "group": "queues",
      "title": "Main Queue vs Generate matches",
      "summary": "Tell the Main Queue apart from Generate matches, make drafts, and add only the ones you want to the Main Queue.",
      "status": "published",
      "next": "bagging-mode",
      "hasFaq": true,
      "steps": [
        {
          "number": 1,
          "title": "Look at the Main Queue",
          "tap": "Tap the Main Queue tab.",
          "happens": "ROTRA shows the one waiting list for every court, in queue order; any card marked ready can be put on court from here.",
          "check": "Each card shows its position \"#P\" and its origin: Generated, Suggested or a lock for a protected manual match."
        },
        {
          "number": 2,
          "title": "Open Generate Queue",
          "tap": "Tap the Generate Queue tab.",
          "happens": "The workspace opens with the strategy tabs Available Players, Plan Ahead, Longest Wait, Fewest Games and Catch Up, and nothing in the Main Queue changes.",
          "check": "The hint reads \"Drafts are suggestions. Nothing joins the Main Queue until you add it.\""
        },
        {
          "number": 3,
          "title": "Generate drafts",
          "tap": "Under How many matches? pick 2, 3, 4 or 6, then tap Generate N matches.",
          "happens": "ROTRA drafts matches from present players who are not in play and not already in any waiting match, using the match making factors in order: Whose turn, Fresh faces, Even game.",
          "check": "Each draft tile carries a Draft chip, a dashed border and a reason line such as \"Rested 2 matches · Avoided repeat partners\"; the result reads \"Made N of N matches.\" and the Main Queue count is unchanged."
        },
        {
          "number": 4,
          "title": "Pick the drafts you want",
          "tap": "Tap a draft tile to pick it; tap it again to unpick it.",
          "happens": "Picked drafts get the accent border and a pick-order badge; picks are kept across the five tabs in the order you made them.",
          "check": "The selection bar reads \"N selected · added in the order you picked\"."
        },
        {
          "number": 5,
          "title": "Add the picks to the Main Queue",
          "tap": "Tap Add N to Main Queue (or Add all N for this tab), review the order in Add selected to Main Queue?, then tap Add to Main Queue.",
          "happens": "ROTRA checks each draft again, adds them as unprotected waiting matches at the end of the Main Queue in pick order, and returns to the Main Queue tab; a draft can never be added twice.",
          "check": "\"N waiting\" has gone up by the number added, and the new cards are marked Generated."
        }
      ]
    },
    {
      "slug": "bagging-mode",
      "group": "queues",
      "title": "Using Bagging mode",
      "summary": "Turn on Bagging mode, keep two players together as partners in generated doubles, and choose which of their games the pair applies to.",
      "status": "published",
      "next": "exclude-and-free-player",
      "hasFaq": false,
      "steps": [
        {
          "number": 1,
          "title": "Turn on Bagging mode",
          "tap": "Tap the Bagging mode switch in the Generate Queue header.",
          "happens": "The toast reads \"Bagging mode on\" and the Bagging pairs card appears.",
          "check": "The card reads \"Bagging pairs · 0\" with \"No pairs yet. Add a pair to keep two players as partners.\" and an Add pair button."
        },
        {
          "number": 2,
          "title": "Add a pair",
          "tap": "Tap Add pair.",
          "happens": "The Add bagging pair sheet opens with two slots, Selection 1 and Selection 2, the games row and a grid of every present player.",
          "check": "The slots read \"Tap a player below\" and \"Then their partner\", and Add pair stays disabled until both are filled."
        },
        {
          "number": 3,
          "title": "Pick the two players",
          "tap": "Tap two present players, then Add pair.",
          "happens": "The pair is added to the list; a player is in one pair at a time, so picking someone already paired offers Replace pair instead.",
          "check": "The toast reads \"Bagging pair added · A and B\" and the card shows one row for the pair with its games row."
        },
        {
          "number": 4,
          "title": "Choose which games they play together",
          "tap": "On the pair's row, leave ALL or tap game numbers from 1 up to the session minimum.",
          "happens": "The pair applies to those games, counted as games actually played together (the lower of the two players' games played plus 1); picking every number or none means ALL, and games past the minimum count only under ALL.",
          "check": "The picked numbers are highlighted on the row."
        },
        {
          "number": 5,
          "title": "Generate with the pair",
          "tap": "Pick a count under How many matches? and tap Generate N matches.",
          "happens": "In every tab, Catch Up included, an applicable pair keeps both players on the same team; when both are free the pair leads the next doubles draft, and the pair wins over fairness and level balance but never over court capacity.",
          "check": "The draft's reason line reads \"Bagging pair: A and B are partners\"."
        },
        {
          "number": 6,
          "title": "Remove a pair or switch the mode off",
          "tap": "Tap Remove on the pair's row, or tap the Bagging mode switch off.",
          "happens": "Removing drops that pair (toast \"Pair removed · A and B\"); switching the mode off keeps the list, and Generate matches then ignores it.",
          "check": "The card count changes, or the toast reads \"Bagging mode off\" and the Bagging pairs card is hidden."
        }
      ]
    },
    {
      "slug": "exclude-and-free-player",
      "group": "queues",
      "title": "Excluding a player from dispatch and setting them free",
      "summary": "Keep a player out of every generated match with the Exemption list, and take them off it when they can play again.",
      "status": "published",
      "next": "match-requests",
      "hasFaq": false,
      "steps": [
        {
          "number": 1,
          "title": "Open the Exemption list",
          "tap": "On the Exemption list · N card, tap Choose players (it reads Edit list once someone is on it).",
          "happens": "The Exemption list picker opens with a search box, a level filter and a tile per roster player.",
          "check": "The card's line reads \"Generate Queue leaves these players out. They stay on the roster, and you can still put them in a match yourself.\""
        },
        {
          "number": 2,
          "title": "Pick the player to leave out",
          "tap": "Tap the player's tile.",
          "happens": "The tile is selected with the accent border and a check badge; tapping it again unselects it.",
          "check": "The footer reads \"N exempt · Clear all\"."
        },
        {
          "number": 3,
          "title": "Save the list",
          "tap": "Tap Save list · N.",
          "happens": "The player is exempt: Generate Queue leaves them out of every generated match, while their roster place, games and presence are untouched.",
          "check": "The toast reads \"NAME added to the exemption list\" and a chip with their picture sits on the card."
        },
        {
          "number": 4,
          "title": "Generate and confirm they are left out",
          "tap": "Pick a count and tap Generate N matches.",
          "happens": "ROTRA drafts matches from the other available players only.",
          "check": "No draft tile shows the exempt player; they can still be added by hand from Add match, Make match or Suggest."
        },
        {
          "number": 5,
          "title": "Set the player free again",
          "tap": "Tap the × on the player's chip (or open Edit list and unselect them, then Save list).",
          "happens": "The player comes off the list and is available to Generate Queue again from the next generation.",
          "check": "The toast reads \"NAME taken off the exemption list\" and the card count goes down."
        }
      ]
    },
    {
      "slug": "match-requests",
      "group": "queues",
      "title": "Managing player-requested matches",
      "summary": "Open the match requests players sent from the session page, add one to the Main Queue or decline it, and see which formats players may request.",
      "status": "published",
      "next": "skill-levels",
      "hasFaq": false,
      "steps": [
        {
          "number": 1,
          "title": "Open the match requests",
          "tap": "Tap Match requests · N at the upper right of the console (it turns the warning colour while any request is waiting).",
          "happens": "The Requests sheet opens with the open match requests, oldest first.",
          "check": "The sheet reads \"Match requests from players on the session page. Nothing changes until you act on one.\", and each request starts \"NAME asks for a doubles match\" with one line per spot showing games against the minimum, level and \"On Court 2\" or \"In queue #3\"; an unnamed spot reads \"Anyone\"."
        },
        {
          "number": 2,
          "title": "Add a request to the queue",
          "tap": "Tap Add to queue on the request.",
          "happens": "ROTRA makes a waiting match at the end of the Main Queue, protected like a manual match: the requester and partners on one side, the opponents on the other, and each \"Anyone\" spot filled from present players not already named, fewest games first; if not enough present players remain, nothing is added and you are told.",
          "check": "The request leaves the sheet, and the Main Queue's \"N waiting\" goes up by one."
        },
        {
          "number": 3,
          "title": "Decline a request",
          "tap": "Tap Decline on a request you do not want to queue.",
          "happens": "The request closes as declined; nothing tells the other players, and you judge fairness yourself.",
          "check": "The request leaves the sheet and the Match requests · N count goes down."
        },
        {
          "number": 4,
          "title": "See which formats players may request",
          "tap": "Tap the Settings tab and look at the Players card.",
          "happens": "The card shows the match request formats the session allows under Players can request, with its own Match requests · N button.",
          "check": "A new session allows 2 v 2, and 1 v 1 when Singles is on; a fun format is offered only once you turned it on."
        }
      ]
    },
    {
      "slug": "skill-levels",
      "group": "skill",
      "title": "Skill levels: what they are and how to set them",
      "summary": "Understand the nine playing levels, set or reassess a player's level for this club while preparing the roster or during play, and read the level ring and its games number on the console.",
      "status": "published",
      "next": "set-handicaps",
      "hasFaq": true,
      "steps": [
        {
          "number": 1,
          "title": "Open Roster and levels",
          "tap": "Tap the Roster and levels tab on the preparation page.",
          "happens": "ROTRA lists every confirmed player with a level select and, under it, how the level compares with the Player Information suggestion.",
          "check": "The header reads \"Confirm each player's slot and set their level for this club. You can still change a level during play.\", and the skill mix bar splits the roster into Beginner, Intermediate, Advanced and No level."
        },
        {
          "number": 2,
          "title": "Open a player's level select",
          "tap": "Tap the level select on a player's row (it is named \"Level for NAME at this club\").",
          "happens": "The nine options open, grouped Beginner, Intermediate and Advanced, each with Low, Mid and High; with no level yet it reads \"Choose a level…\".",
          "check": "When Player Information has a suggestion, the select starts at that suggestion."
        },
        {
          "number": 3,
          "title": "Pick the level for this club",
          "tap": "Tap a level, for example Intermediate Mid.",
          "happens": "The level is saved for this club; you may choose any level, even one far below the shared rank, and your choice stands, while the saved assessment influences the shared rank as soon as it syncs.",
          "check": "Under the select the indicator reads \"Matches suggestion\", \"May be too high · N levels above suggestion\" or \"May be too low · N levels below suggestion\"."
        },
        {
          "number": 4,
          "title": "Set a level when adding a player",
          "tap": "Tap Add player, pick a saved player, a Player Information profile or a new player, and choose a level when the sheet asks for one.",
          "happens": "A player who already has a level is added in one tap; a level step appears only when they have none yet, and the slot cannot be confirmed without it.",
          "check": "The sheet refuses to add a player without a level with \"Choose a level for this club before adding.\""
        },
        {
          "number": 5,
          "title": "Change a level during play",
          "tap": "After the start, tap the pencil on the player's card in the Players tab, then pick a new level in the Level line under Tonight and tap Save changes.",
          "happens": "The level changes from now on: matches on court or in the queue keep their teams, and Make match, Arrange and Generate use the new level. The toast reads \"NAME: LEVEL\". A level outside the session's levels warns first, and Change anyway saves it.",
          "check": "The Start session? dialog reads \"Every player has a level now. You can still change a player's level during play from Edit player.\", and after the start each roster card reads \"LEVEL · Change it in Edit player\"."
        }
      ]
    },
    {
      "slug": "set-handicaps",
      "group": "skill",
      "title": "Setting handicaps",
      "summary": "Mark where a player has a handicap tonight so Generate matches rests them sooner, and clear it again.",
      "status": "published",
      "next": "leaderboards",
      "hasFaq": true,
      "steps": [
        {
          "number": 1,
          "title": "Open the Players tab",
          "tap": "Tap the Players tab on the live console.",
          "happens": "ROTRA shows a card per roster player with the pencil Edit player on its top-right corner.",
          "check": "A player who already has a handicap shows a small warning-colour icon after their name, titled \"Handicap: left knee, lower back\"."
        },
        {
          "number": 2,
          "title": "Open Edit player",
          "tap": "Tap the pencil on the player's card.",
          "happens": "The Edit NAME sheet opens with Club nickname, Tonight (Level, Games played, Availability) and Handicap · tonight; tapping the pencil never selects the card.",
          "check": "The Handicap · tonight section shows a front-facing figure with eleven spots and the chip No handicap."
        },
        {
          "number": 3,
          "title": "Mark the spots",
          "tap": "Tap a spot on the figure, for example Left knee; tap it again to clear it.",
          "happens": "The spot fills with the warning colour and a chip appears under the figure; any number of the eleven spots (shoulders, elbows, wrists, lower back, knees, ankles) can be marked.",
          "check": "The hint reads \"Tap a spot to mark it, tap again to clear. Generate matches rests NAME after 1 game in a row (Hard mode: 2). Only you see it, and it clears when the session ends.\""
        },
        {
          "number": 4,
          "title": "Save the handicap",
          "tap": "Tap Save changes.",
          "happens": "The handicap is saved for tonight; presence, games played, level, results and Make match are untouched.",
          "check": "The toast reads \"Changes saved · NAME\" and the player's card shows the handicap icon next to their name."
        },
        {
          "number": 5,
          "title": "Clear it when they are fine",
          "tap": "Open Edit player again, tap the × on each handicap chip (or the spot itself), then Save changes.",
          "happens": "With no spot marked the player has No handicap and is rested after the usual 2 games in a row (Hard mode: 3).",
          "check": "The handicap icon is gone from the card."
        }
      ]
    },
    {
      "slug": "leaderboards",
      "group": "skill",
      "title": "Generating leaderboards",
      "summary": "Read tonight's live Leaderboard on the console, then open the club's Leaderboards page and the ROTRA board for Top annual, quarterly, monthly and weekly.",
      "status": "published",
      "next": "financials",
      "hasFaq": false,
      "steps": [
        {
          "number": 1,
          "title": "Open tonight's Leaderboard",
          "tap": "Tap the Leaderboard tab on the live console (its chip reads \"NAME leads\" or \"N tied\" once a game is done).",
          "happens": "ROTRA lists tonight's standings from completed games, most wins first, then fewest losses; players with the same wins and losses share a position, and it updates each time you confirm a result.",
          "check": "The copy reads \"Tonight's standings from completed games: most wins, then fewest losses. …\", the podium shows the top three with \"W W · L L\", and before the first result the table reads \"No completed games yet. Standings appear after the first confirmed result.\""
        },
        {
          "number": 2,
          "title": "Open the Leaderboards page",
          "tap": "Tap Leaderboards in the left nav; it opens on the Club tab.",
          "happens": "ROTRA shows the top 50 in your club's sessions by standard-match wins for the period, with the podium above the list from place 4; same wins and the same win rate share a place, numbered without gaps.",
          "check": "The heading copy reads \"The top 50 in CLUB's sessions. Most wins in standard matches this year comes first. Singles and doubles count together.\""
        },
        {
          "number": 3,
          "title": "Switch the period",
          "tap": "Under the tabs, tap Top annual, Top quarterly, Top monthly or Top weekly.",
          "happens": "The list changes to that calendar period in Manila time (a quarter is January to March and so on, a week runs Monday to Sunday); Top annual replaces the overall list.",
          "check": "The period line reads, for example, \"November 2026 · compared with last month\", and each row shows \"N wins\", the win rate and a movement mark or New."
        },
        {
          "number": 4,
          "title": "Open the ROTRA board",
          "tap": "Tap the ROTRA tab (the page's `?tab=rotra` link opens it directly).",
          "happens": "The board counts standard-match wins across every club on ROTRA for the same four periods; players from other clubs show their club under their name.",
          "check": "The copy reads \"The top 50 across every club on ROTRA. …\", and only your club's players open a profile when tapped."
        },
        {
          "number": 5,
          "title": "See who shares a podium place",
          "tap": "Tap a podium step with stacked pictures.",
          "happens": "The Podium place dialog lists every player in that place with their wins, games and win rate.",
          "check": "The title reads, for example, \"2nd place · 3 players\", and the line under it says what they share: \"Same wins and win rate: 6 wins and 67% each this month.\""
        }
      ]
    },
    {
      "slug": "financials",
      "group": "money",
      "title": "Managing financials",
      "summary": "Set the payment per player from the cost estimate, tick or record what each player paid on the Payments checklist, and share the payment status as text.",
      "status": "published",
      "next": "inventory",
      "hasFaq": false,
      "steps": [
        {
          "number": 1,
          "title": "Open the costs of the session",
          "tap": "On the Settings tab, tap Edit on the Costs card.",
          "happens": "The session editor opens on Costs and review with the court fee, the entrance fee per head, the shuttlecock lines and the estimate card.",
          "check": "The intro reads \"All optional. These are estimates to help you set a fair fee. ROTRA doesn't collect money. You can tick who has paid on the session's Payments list.\""
        },
        {
          "number": 2,
          "title": "Set the payment per player",
          "tap": "Under Payment per player, keep Break-even · ₱X or tap Custom amount and type the amount per head, then save the session.",
          "happens": "Break-even is the total cost (entrance fees included) divided by the player count, rounded up to a whole peso; a custom amount shows whether the session makes a profit or a loss against the costs.",
          "check": "The estimate card's Result reads \"₱N profit\", \"₱N loss\", \"Breaks even · ₱N extra from rounding up\" or \"No costs entered\"."
        },
        {
          "number": 3,
          "title": "Open the Payments checklist",
          "tap": "Tap the Payments tab.",
          "happens": "ROTRA lists every roster player (never the waitlist) with a paid switch, a status chip and the amount due, plus the totals Paid, Collected, Still due and Against costs.",
          "check": "The intro reads \"₱X per player (break-even share).\" or \"₱X per player (custom amount …)\", then \"Tick players as they pay, or tap a card to record a partial amount. ROTRA only records it; money is collected outside the app.\""
        },
        {
          "number": 4,
          "title": "Tick a player as paid",
          "tap": "Tap the paid switch on a player's card (or Mark all paid); tap it again to mark them not paid.",
          "happens": "The tick records the time and the amount due as the amount received; switches save together after a short pause, with one toast per batch.",
          "check": "The card's chip reads Paid, and the Paid tile count (for example \"15/18\") and Collected go up."
        },
        {
          "number": 5,
          "title": "Record a partial amount",
          "tap": "Tap a player's card body (not the switch) to open Payment from NAME, type the Amount received (or use Full ₱X / Clear), then tap Save.",
          "happens": "The status compares the amount received with the current amount due: equal is Paid, less is Partial with \"₱X left\", more is Reimburse with \"₱X to return\" (a reminder only, never a refund), and 0 is Unpaid; Plays free in the same sheet makes the player owe ₱0 and leaves them out of the break-even split.",
          "check": "The toast reads \"NAME paid ₱200\" or \"NAME marked not paid\", and the card's chip and the totals follow."
        },
        {
          "number": 6,
          "title": "Share the payment status",
          "tap": "Tap Share status beside Mark all paid, pick All, Paid, Partial or Unpaid, then tap Copy text (or Share where the device has a share sheet).",
          "happens": "ROTRA writes a numbered text of the confirmed roster's Paid, Partial and Unpaid lists with each person's amount paid and balance, ending in \"Collected: ₱X · Balance: ₱Y\"; a waived amount from a slot transfer is listed as \"₱X waived\" and is never counted as cash.",
          "check": "The toast reads \"Payment status copied\", and the preview's header shows the session title, the date and \"₱X per player\"."
        }
      ]
    },
    {
      "slug": "inventory",
      "group": "money",
      "title": "Managing inventory",
      "summary": "Add shuttlecocks, equipment and other items to the club inventory, keep their stock counts right, and see which ones are running low.",
      "status": "published",
      "next": null,
      "hasFaq": false,
      "steps": [
        {
          "number": 1,
          "title": "Open the inventory",
          "tap": "Tap Inventory in the left nav (it shows the item count).",
          "happens": "ROTRA lists the items in three sections, Shuttlecocks, Equipment and Other, each card with its cost per unit and stock.",
          "check": "The header reads \"N items · stock worth ₱X\", the sum of stock × cost per unit."
        },
        {
          "number": 2,
          "title": "Add an item",
          "tap": "Tap Add item.",
          "happens": "The Add item sheet opens with Name, Category (Shuttlecocks, Equipment or Other; new items start on Shuttlecocks), Unit, In stock and Cost per unit (₱).",
          "check": "The name is required (\"Give the item a name.\"); a blank unit saves as \"piece\", and blank stock or cost save as 0."
        },
        {
          "number": 3,
          "title": "Fill it in and save",
          "tap": "Type the name, the unit (for example \"tube\"), the stock and the cost per unit, then tap Add item.",
          "happens": "The item joins its section; a cost of 0 shows as \"No cost\".",
          "check": "The toast reads \"NAME added to inventory\" and the header's item count and stock worth update."
        },
        {
          "number": 4,
          "title": "Step the stock up or down",
          "tap": "Tap + or − on an item's card.",
          "happens": "The shown stock changes at once and saves after a short pause as a whole count; stock never goes below zero, so − is disabled at 0.",
          "check": "The count beside the buttons and \"stock worth\" follow, and an item with 2 or fewer left reads Running low with a highlighted card."
        },
        {
          "number": 5,
          "title": "Edit or remove an item",
          "tap": "Tap Edit on a card to change its name, category, unit, stock or cost (then Save item), or × to remove it.",
          "happens": "A changed shuttlecock price fills the estimate the next time a session's setup or preparation opens; a saved estimate keeps the price it was saved with. Removing is immediate.",
          "check": "The toast reads \"Item saved\", or the card is gone after a remove."
        },
        {
          "number": 6,
          "title": "Correct stock after a session",
          "tap": "After Session done, tap − or + when the night used a different number of tubes than planned.",
          "happens": "Session done already took each shuttle plan line's planned tubes off that item's stock, once, stopping at zero; the planned count is the only number ROTRA has, so you adjust the rest by hand.",
          "check": "The footer copy says that shuttlecock prices here fill in the session cost estimate and that Session done takes the planned tubes off the stock."
        }
      ]
    }
  ],
  "faq": [
    {
      "group": "players",
      "question": "Guest, unclaimed and registered: what is the difference?",
      "answer": "A guest is a name only: no email, no social link, no phone and no RTR ID. Their games stay with your club for return visits and local awards and never join an account by name. An unclaimed player was saved with an email or a social link: they have an RTR ID, your club keeps its own name, nickname, picture and level for them, and they are not registered yet. A registered player has claimed their ROTRA profile, owns their own details and is added to a session in one tap at their Player Information level.",
      "tutorial": "player-kinds"
    },
    {
      "group": "players",
      "question": "Why does ROTRA keep unclaimed players and set up accounts for them?",
      "answer": "One email is one person and one RTR ID, so saving a player's email lets ROTRA give them an RTR ID right away and link the same person across clubs, without waiting for them to register. The record you make is meant for them: when they register through the invite link you share, that record becomes theirs and their earlier valid games here count toward their history and ranking under the existing eligibility rules. Nothing is merged by name alone; the link, or the email, is the proof. A guest's games can only join an account the same two ways: the guest registers through their own invite link, or you add their email and they register.",
      "tutorial": "invite-to-claim"
    },
    {
      "group": "sessions",
      "question": "Offline mode is beta: what should I expect?",
      "answer": "Offline mode is beta and can misbehave: durable offline sync is not finished yet (see the MVP status board), so download the session before the night and keep the device you ran it on. Starting and Session done always need internet; in between, a downloaded session keeps working offline and every offline action's toast ends \"Saved on this device, waiting to sync\", with the top bar reading \"Offline · N waiting to sync\" until you reconnect, when ROTRA syncs by itself and reports \"Synced N changes\". When it misbehaves: do not refresh the page, sign out or clear data to fix it, because unsynced records live on that device; keep it, reconnect, and open the top-bar Sync status to see what is still waiting. If the device dies or the session must move, use Club settings › This device › Export play history and Import play history… on the other device. A match the server disagrees about goes to a review the Queue Master decides, and a disputed match can be marked invalid; a session whose original records cannot be recovered becomes invalid, with no official results.",
      "tutorial": "run-session"
    },
    {
      "group": "queues",
      "question": "Main Queue or Generate matches: which one do I use?",
      "answer": "The Main Queue is the one waiting list for the whole session: every match that is ready to go on a court is in it, in an order you can drag, and free courts take their next eligible match from it. Generate matches is where ROTRA drafts lineups for you in five tabs (Available Players, Plan Ahead, Longest Wait, Fewest Games, Catch Up); a draft is not queued or played until you select it and add it to the Main Queue. Use the Main Queue to see, reorder, edit or put on court what is already waiting, and use Generate matches when you want ROTRA to propose the next batch; Add match, Make match and Suggest also add straight to the Main Queue. Nothing ever starts by itself: you still tap Start match.",
      "tutorial": "main-queue-vs-generate"
    },
    {
      "group": "skill",
      "question": "What is a win rate, and what does the match win chance mean?",
      "answer": "A player's win rate is their wins divided by their decided games in valid standard matches (singles or doubles) in valid finished sessions; fun games, games from a not-ranked session, a slot on either side of a mid-game substitution, and invalid matches or sessions do not count. The win chance on your match cards is each pair's chance to win in percent, the two adding up to 100, from each player's form rating: level, club win rate, best day, leaderboard place and direction, tonight's results and Upsets, games in a row and any handicap tonight. A pair at 65% or more is Favored, and a completed match the Favored pair lost is an Upset. The win chance on your match cards is for the Queue Master only; players see one on finished games in ROTRA Player, worked out without tonight's results, games in a row or handicap, and it reads Hidden, with no Upset mark, when another player in the game is Always private. It is never on the public page, in results or in exports.",
      "tutorial": "skill-levels"
    },
    {
      "group": "skill",
      "question": "How are matches balanced?",
      "answer": "Generate matches picks each draft with three checks in a fixed order, a ladder, not a points score: Whose turn (fewest games, longest rest, and a player who has played 2 games in a row sits one out, 3 in Hard mode, one game sooner with a handicap tonight), then Fresh faces (nobody from the player's last 2 games as partner or opponent, unless no match is possible otherwise), then Even game (teams split by win chance so the split is the one closest to 50%). The session mode shifts the balance on purpose: Chill aims for about 30% easy games, Fair about 10%, Hard allows demanding runs. A bagging pair stays together over fairness, and Make match › Arrange to balance splits the players you picked by their assigned level.",
      "tutorial": "set-handicaps"
    },
    {
      "group": "skill",
      "question": "What is the skill border, and the number in it?",
      "answer": "The coloured ring around a player's picture is their level band for this club: blue for Beginner, yellow for Intermediate, red for Advanced, and grey while they have no level. It shows on courts, queue cards, player tiles and the public page, so the colour is the one level the public ever sees. The small badge on the ring is the player's completed games this session: the same count as \"G/MIN games\", so a credited substitute counts and the match being played does not until Match done. Tapping the badge opens that player's games tonight.",
      "tutorial": "skill-levels"
    }
  ]
}
