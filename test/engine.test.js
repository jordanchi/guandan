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

  it("keeps the tribute-giving step even for a single Red Joker and exposes only eligible cards", () => {
    const room = engine.createRoom("TRIB");
    engine.sit(room, { id: "p1", name: "Ada" }, 0);
    engine.startMatch(room, "p1", { fillEmpty: true });
    // Simulate Hand 1 ending with human seat 0 finishing last (single dweller)
    room.lastResult = {
      banker: 1,
      follower: 2,
      third: 3,
      last: 0,
      winnerTeam: 1,
      gain: 1,
      partnerPlace: 3,
      dwellers: [0],
      finishOrder: [1, 2, 3, 0],
      matchWon: false,
      stayedOnAce: false,
    };
    room.handLevel = 3;
    room.phase = "handOver";

    // Start hand 2 and control seat 0's hand to have exactly one Red Joker + wild heart + low cards
    engine.startHand(room);
    if (room.phase === "playing") {
      // In the rare event seat 0 was dealt both red jokers (resisted), re-setup with controlled hand
      room.hands[0] = [
        { id: "rj-1", rank: "RJ", suit: "J", deck: 0 },
        { id: "h3-1", rank: 3, suit: "H", deck: 0 },
        { id: "s3-1", rank: 3, suit: "S", deck: 0 },
        { id: "c4-1", rank: 4, suit: "C", deck: 0 },
      ];
      room.phase = "handOver";
      room.handNumber = 1;
      // Trigger tribute cleanly by dealing then overriding via another helper hand
    }

    // Build a deterministic tributePay room directly
    const r2 = engine.createRoom("TRB2");
    engine.sit(r2, { id: "p1", name: "Ada" }, 0);
    engine.startMatch(r2, "p1", { fillEmpty: true });
    r2.handLevel = 3;
    r2.lastResult = {
      banker: 1,
      follower: 3,
      third: 2,
      last: 0,
      winnerTeam: 1,
      gain: 2,
      partnerPlace: 3,
      dwellers: [0],
      finishOrder: [1, 3, 2, 0],
      matchWon: false,
      stayedOnAce: false,
    };
    // Retry deal until seat 0 does not hold both red jokers (tribute not resisted)
    do {
      r2.handNumber = 1;
      engine.startHand(r2);
    } while (r2.phase !== "tributePay");

    // Replace seat 0's hand with exactly 1 Red Joker + other cards
    r2.hands[0] = [
      { id: "rj-only", rank: "RJ", suit: "J", deck: 0 },
      { id: "wild-h3", rank: 3, suit: "H", deck: 0 },
      { id: "lvl-s3", rank: 3, suit: "S", deck: 0 },
      { id: "low-5", rank: 5, suit: "C", deck: 0 },
    ];

    const view1 = engine.viewFor(r2, "p1");
    assert.equal(view1.phase, "tributePay");
    assert.deepEqual(view1.tributeEligibleIds, ["rj-only"]);

    // Giving a non-eligible card fails
    const bad = engine.applyTribute(r2, 0, "low-5");
    assert.ok(bad.error);

    // Wild heart is excluded when non-wild level cards tie as highest
    r2.hands[0] = [
      { id: "wild-h3", rank: 3, suit: "H", deck: 0 },
      { id: "lvl-s3", rank: 3, suit: "S", deck: 0 },
      { id: "lvl-d3", rank: 3, suit: "D", deck: 0 },
      { id: "ace-c", rank: 14, suit: "C", deck: 0 },
    ];
    const view2 = engine.viewFor(r2, "p1");
    assert.deepEqual(view2.tributeEligibleIds.sort(), ["lvl-d3", "lvl-s3"]);
    assert.ok(engine.applyTribute(r2, 0, "wild-h3").error);

    // Paying one of the eligible non-wild level cards completes tribute and moves to playing (bot returns immediately)
    const ok = engine.applyTribute(r2, 0, "lvl-s3");
    assert.equal(ok.ok, true);
    assert.equal(r2.phase, "playing");
  });
});
