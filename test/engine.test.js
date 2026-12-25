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
    const junk = engine.playCards(room, turn, [
      room.hands[turn][0].id,
      room.hands[turn][1].id,
      room.hands[turn][2].id,
    ]);
    if (!analyze([room.hands[turn][0], room.hands[turn][1], room.hands[turn][2]], room.handLevel).length) {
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
});
