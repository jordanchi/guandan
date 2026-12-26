"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const engine = require("../game/engine");
const { actBots } = require("../game/bot");
const { analyze } = require("../game/combos");

function seatedRoom() {
  const room = engine.createRoom("TEST");
  engine.sit(room, { id: "p1", name: "Ada" }, 0);
  engine.startMatch(room, "p1", { fillEmpty: true });
  return room;
}

describe("match engine", () => {
  it("deals 27 cards to each seat and hides other hands", () => {
    const room = seatedRoom();
    assert.equal(room.hands.every((h) => h.length === 27), true);
    const view = engine.viewFor(room, "p1");
    assert.equal(view.hand.length, 27);
    assert.equal(view.seats[1].count, 27);
    assert.equal("hand" in view.seats[1], false);
    const dumped = JSON.stringify(view);
    for (const card of room.hands[1]) {
      assert.equal(dumped.includes(card.id), false);
    }
  });

  it("rejects an illegal combination and a play out of turn", () => {
    const room = seatedRoom();
    const turn = room.turn;
    const other = (turn + 1) % 4;
    const bad = engine.playCards(room, other, [room.hands[other][0].id]);
    assert.ok(bad.error);
    const trio = room.hands[turn].slice(0, 3);
    const junk = engine.playCards(room, turn, trio.map((c) => c.id));
    if (!analyze(trio, room.handLevel).length) {
      assert.ok(junk.error);
    }
  });

  it("plays a full bot hand without leaking or stalling", () => {
    const room = engine.createRoom("BOTS");
    engine.sit(room, { id: "host", name: "Host" }, 0);
    // Make every seat a bot by starting, then forcing seat 0 to bot for this sim.
    engine.startMatch(room, "host", { fillEmpty: true });
    room.seats[0].bot = true;
    actBots(room, engine);
    if (room.phase === "playing" || room.phase === "tributeReturn") {
      assert.fail(`hand stalled on seat ${room.turn} with phase ${room.phase}`);
    }
    assert.equal(room.finishOrder.length, 4);
    assert.ok(room.lastResult);
  });

  it("lets players choose Team 1 or Team 2 when joining and switch teams in the lobby", () => {
    const room = engine.createRoom("TEAM");
    const r1 = engine.sit(room, { id: "p1", name: "Ada" }, null, 0);
    assert.equal(r1.seat, 0);
    const r2 = engine.sit(room, { id: "p2", name: "Bob" }, null, 0);
    assert.equal(r2.seat, 2); // partner seat opposite seat 0

    // Team 1 is now full
    const full = engine.sit(room, { id: "p3", name: "Cara" }, null, 0);
    assert.equal(full.error, "Team 1 is full.");

    // Cara joins Team 2
    const r3 = engine.sit(room, { id: "p3", name: "Cara" }, null, 1);
    assert.equal(r3.seat, 1);

    // Host Ada switches to Team 2 and remains host
    const sw = engine.switchTeam(room, "p1", 1);
    assert.equal(sw.ok, true);
    assert.equal(sw.seat, 3);
    assert.equal(room.hostId, "p1");
    assert.equal(room.seats[0], null);

    // Team 2 is now full, so Bob cannot switch to Team 2
    const swFull = engine.switchTeam(room, "p2", 1);
    assert.equal(swFull.error, "Team 2 is full.");

    // Cannot switch teams once playing
    engine.startMatch(room, "p1", { fillEmpty: true });
    const midHand = engine.switchTeam(room, "p2", 1);
    assert.match(midHand.error, /before a hand starts/i);
  });
});
