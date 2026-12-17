# Admin Archive (#1214) in the Queue reads, run last by gen-signedin-queue-cases.py (so no earlier case moves): Saved
# players leaves out an archived person (a registered player, an unclaimed person's shared entry, an older club-only
# record, or a club record archived itself), and Player lookup does not find one this club has not saved. A person the club
# already saved still answers savedName: the saved check comes first.
archived = scenario(
    "archived_people",
    "UPDATE players SET archived_at = TIMESTAMPTZ '2026-11-18 00:00:00+00' WHERE id IN ('d4000000-0000-4000-8000-000000000001', 'd4000000-0000-4000-8000-000000000002')",
    f"UPDATE shared_player_entries SET archived_at = TIMESTAMPTZ '2026-11-18 00:00:00+00' WHERE id IN ('{ENTRY(7)}', '{ENTRY(8)}')",
    f"UPDATE club_players SET archived_at = TIMESTAMPTZ '2026-11-18 00:00:00+00' WHERE id IN ('{CP(21)}', '{CP(4)}')",
)
for n in (1, 2, 3):
    case(f"players-club{n}-archived-people", "/api/club/players", club=n, scenario=archived)
for q, label in [("bob@example.test", "bob-email-saved"), ("RTR-PH-CEB-102926-0002", "bob-rtr-saved"), ("una@example.test", "una-email-saved"),
                 ("uri@example.test", "uri-email"), ("RTR-PH-MNL-103026-0008", "uri-rtr"), ("Uri", "name-uri"), ("Una", "name-una")]:
    case(f"lookup-club1-archived-{label}", LQ(q), club=1, scenario=archived)
for q, label in [("RTR-PH-CEB-102926-0001", "alice-rtr"), ("alice@example.test", "alice-email"), ("una@example.test", "una-email"),
                 ("RTR-PH-CEB-102926-0007", "una-rtr"), ("Alice", "name-alice")]:
    case(f"lookup-club3-archived-{label}", LQ(q), club=3, scenario=archived)
archived_links = scenario("archived_people_with_links", *scenarios[links], *scenarios[archived])
for q, label in [("facebook.com/uri.b", "uri-link"), ("instagram.com/una_a", "una-link-saved")]:
    case(f"lookup-club1-archived-{label}", LQ(q), club=1, scenario=archived_links)
