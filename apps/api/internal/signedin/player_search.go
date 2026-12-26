package signedin

import (
	"context"
	"sort"
	"strings"
	"unicode"

	"github.com/jackc/pgx/v5/pgtype"
	"golang.org/x/text/unicode/norm"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/publicreads"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/collate"
)

// Player Information name search (owner, December 9, 2026; D-2026-12-09-01). A port of
// packages/data/src/session-roster/playerSearch.rules.ts (the ranking; it has no shared rule cases, so it is plain Go here) and of
// searchPlayersByName in packages/db/src/queue/club-players.ts (the candidates).

// searchablePerson is SearchablePerson: the name, nickname (empty for none) and RTR ID a candidate is matched on.
type searchablePerson struct {
	fullName, nickname, rtrID string
}

// foldSearchText is foldSearchText: NFD, combining marks removed, lowercased and trimmed, so "José" matches "jose".
func foldSearchText(text string) string {
	decomposed := norm.NFD.String(text)
	stripped := strings.Map(func(r rune) rune {
		if unicode.Is(unicode.M, r) {
			return -1
		}
		return r
	}, decomposed)
	return publicreads.JSTrim(publicreads.JSToLower(stripped))
}

// splitSearchWords is text.split(/\s+/).filter(Boolean).
func splitSearchWords(text string) []string {
	return strings.FieldsFunc(text, publicreads.IsJSSpace)
}

// playerSearchTerms is playerSearchTerms: the typed query as the words every candidate must match; empty for a blank query.
func playerSearchTerms(query string) []string {
	return splitSearchWords(foldSearchText(query))
}

const (
	searchExact     = 100
	searchWordStart = 10
	searchAnywhere  = 3
	searchRtrID     = 1
)

// playerSearchScore is playerSearchScore: the relevance of one person for the query's words; false when a word matches nothing.
func playerSearchScore(person searchablePerson, terms []string) (int, bool) {
	if len(terms) == 0 {
		return 0, false
	}
	name := foldSearchText(person.fullName)
	nickname := foldSearchText(person.nickname)
	rtrID := foldSearchText(person.rtrID)
	words := append(splitSearchWords(name), splitSearchWords(nickname)...)
	whole := strings.Join(terms, " ")
	score := 0
	for _, term := range terms {
		startsWord := false
		for _, w := range words {
			if strings.HasPrefix(w, term) {
				startsWord = true
				break
			}
		}
		switch {
		case startsWord:
			score += searchWordStart
		case strings.Contains(name, term) || strings.Contains(nickname, term):
			score += searchAnywhere
		case strings.Contains(rtrID, term):
			score += searchRtrID
		default:
			return 0, false
		}
	}
	if whole == name || (nickname != "" && whole == nickname) {
		score += searchExact
	} else if strings.HasPrefix(name, whole) || strings.HasPrefix(nickname, whole) {
		score += searchWordStart
	}
	return score, true
}

// rankPlayerSearch is rankPlayerSearch: the candidates that match the query, best first, ties by folded name (localeCompare), the
// order given kept otherwise, at most limit.
func rankPlayerSearch[T any](candidates []T, query string, person func(T) searchablePerson, limit int) []T {
	terms := playerSearchTerms(query)
	if len(terms) == 0 {
		return nil
	}
	type scored struct {
		candidate T
		score     int
		name      string
	}
	var found []scored
	for _, c := range candidates {
		if s, ok := playerSearchScore(person(c), terms); ok {
			found = append(found, scored{c, s, foldSearchText(person(c).fullName)})
		}
	}
	sort.SliceStable(found, func(i, j int) bool {
		if found[i].score != found[j].score {
			return found[i].score > found[j].score
		}
		return collate.Compare(found[i].name, found[j].name) < 0
	})
	if len(found) > limit {
		found = found[:limit]
	}
	out := make([]T, len(found))
	for i, f := range found {
		out[i] = f.candidate
	}
	return out
}

type searchCandidate struct {
	person searchablePerson
	result func() (directoryPlayerDTO, error)
}

// searchPlayersByName is searchPlayersByName: registered and unclaimed people whose name or nickname matches any part of the query,
// best first, leaving out anyone this club already saved. A registered player matches on their account name, nickname or RTR ID and is
// never found when they chose Hide me from Player Information or are Always private (D-2026-12-26-02: lookupPlayer finds those by exact
// RTR ID or email only); an unclaimed person matches on any club's name or nickname for them and is shown with the first club's. Guests
// are never found.
func searchPlayersByName(ctx context.Context, q *sqlcgen.Queries, club pgtype.UUID, query string) ([]directoryPlayerDTO, error) {
	out := []directoryPlayerDTO{}
	terms := playerSearchTerms(query)
	if len(terms) == 0 {
		return out, nil
	}
	registered, err := q.SearchRegisteredPlayersByName(ctx, terms)
	if err != nil {
		return nil, err
	}
	rows, err := q.SearchUnclaimedRecordsByName(ctx, terms)
	if err != nil {
		return nil, err
	}
	type unclaimedEntry struct {
		id               pgtype.UUID
		rtrID            string
		names, nicknames []string
	}
	var order []pgtype.UUID
	entries := map[pgtype.UUID]*unclaimedEntry{}
	for _, row := range rows {
		e, ok := entries[row.EntryID]
		if !ok {
			e = &unclaimedEntry{id: row.EntryID, rtrID: row.RtrID}
			entries[row.EntryID] = e
			order = append(order, row.EntryID)
		}
		e.names = append(e.names, row.DisplayName)
		if row.Nickname.Valid && row.Nickname.String != "" {
			e.nicknames = append(e.nicknames, row.Nickname.String)
		}
	}
	playerIDs := make([]pgtype.UUID, len(registered))
	for i, p := range registered {
		playerIDs[i] = p.ID
	}
	mine, err := q.ListClubSavedAmong(ctx, sqlcgen.ListClubSavedAmongParams{ClubID: club, PlayerIds: playerIDs, EntryIds: order})
	if err != nil {
		return nil, err
	}
	savedPlayers, savedEntries := map[pgtype.UUID]bool{}, map[pgtype.UUID]bool{}
	for _, m := range mine {
		if m.PlayerID.Valid {
			savedPlayers[m.PlayerID] = true
		}
		if m.SharedEntryID.Valid {
			savedEntries[m.SharedEntryID] = true
		}
	}
	var candidates []searchCandidate
	for _, p := range registered {
		if savedPlayers[p.ID] {
			continue
		}
		d := directoryPlayerDTO{
			ID: p.ID.String(), FullName: p.FullName, Nickname: textPtr(p.Nickname), RtrID: p.RtrID, Identity: "registered",
			Picture: textPtr(p.AvatarRef), Suggestion: publicreads.LevelCode(p.SkillLevelID), PhoneHidden: p.HidePhoneFromClubs,
		}
		candidates = append(candidates, searchCandidate{
			person: searchablePerson{fullName: p.FullName, nickname: p.Nickname.String, rtrID: p.RtrID},
			result: func() (directoryPlayerDTO, error) { return d, nil },
		})
	}
	for _, id := range order {
		if savedEntries[id] {
			continue
		}
		e := entries[id]
		candidates = append(candidates, searchCandidate{
			// Any club's name or nickname finds them; joined so every typed word can match one of them.
			person: searchablePerson{fullName: strings.Join(e.names, " "), nickname: strings.Join(e.nicknames, " "), rtrID: e.rtrID},
			result: func() (directoryPlayerDTO, error) { return unclaimedResult(ctx, q, e.id, e.rtrID) },
		})
	}
	for _, c := range rankPlayerSearch(candidates, query, func(c searchCandidate) searchablePerson { return c.person }, 20) {
		d, err := c.result()
		if err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, nil
}
