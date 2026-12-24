package queuewrites_test

import (
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Edit details with an email and a Same person move of the same record (BL-75). The edit writes the record and then takes the email's lock, the move the
// other way round: without the record's own lock before both, Postgres ended one of them as a deadlock (a 500), or, with two emails, the move hid a
// record that had just got an email of its own.

func editWithEmail(email string) func(*writetest.Env, *testing.T) writetest.Request {
	return func(e *writetest.Env, t *testing.T) writetest.Request {
		return clubRequest(e, t, "PATCH", "/api/club/players/"+halSaved, `{"fullName":"Edited Name","nickname":"Eddy","level":"advanced_low","email":"`+email+`"}`)
	}
}

func editMovePairs() []recordPair {
	pair := func(name, email, moveSecond string) recordPair {
		return recordPair{name: name, setup: halEverywhere, aSecond: removed404, bSecond: moveSecond,
			aName: "edit", a: editWithEmail(email), gateA: [2]string{gateEmail, email},
			bName: "move", b: func(e *writetest.Env, t *testing.T) writetest.Request { return moveRequest(e, t, halSaved) }, gateB: [2]string{gateSlot, moveHalLive}}
	}
	return []recordPair{
		// The usual flow: the edit finds that the email is Una's, and asks for the move.
		pair("Edit details with Una's email and Same person move into her", "una@example.test", answers200),
		pair("Edit details with a new email and Same person move", freshEmail,
			`409 {"error":{"code":"conflict","fields":{"player":"This player already has an email on file."}`),
	}
}

func TestRaceEditDetailsAndMoveOfOneRecord(t *testing.T) {
	seed := writetest.ReadSeed(t, "testdata", "queue.seed.sql")
	for _, p := range editMovePairs() {
		t.Run(p.name, func(t *testing.T) { p.race(t, seed, p.overlap) })
	}
}

func TestEachOrderOfEditDetailsAndMoveOfOneRecord(t *testing.T) {
	seed := writetest.ReadSeed(t, "testdata", "queue.seed.sql")
	for _, p := range editMovePairs() {
		p.eachOrder(t, seed)
	}
}
