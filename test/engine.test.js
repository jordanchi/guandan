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
  it("deals 27 cards to each seat, hides other hands, and hides opponent counts above 10", () => {
    const room = seatedRoom();
    assert.equal(room.hands.every((h) => h.length === 27), true);
    const view = engine.viewFor(room, "p1");
    assert.equal(view.hand.length, 27);
    assert.equal(view.seats[0].count, 27);
    assert.equal(view.seats[1].count, null);
    assert.equal(view.seats[2].count, null);
    assert.equal(view.seats[3].count, null);
    assert.equal("hand" in view.seats[1], false);
    const dumped = JSON.stringify(view);
    for (const card of room.hands[1]) {
      assert.equal(dumped.includes(card.id), false);
    }
  });

  it("reveals opponent card counts only when 10 or fewer cards remain", () => {
    const room = seatedRoom();
    room.hands[1] = room.hands[1].slice(0, 11);
    room.hands[2] = room.hands[2].slice(0, 10);
    room.hands[3] = room.hands[3].slice(0, 1);

    const view = engine.viewFor(room, "p1");
    assert.equal(view.seats[0].count, 27);
    assert.equal(view.seats[1].count, null);
    assert.equal(view.seats[2].count, 10);
    assert.equal(view.seats[3].count, 1);

    room.hands[3] = [];
    room.finishOrder = [3];
    const viewFinished = engine.viewFor(room, "p1");
    assert.equal(viewFinished.seats[3].count, 0);
    assert.equal(viewFinished.seats[3].finished, 0);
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

  it("lets players choose Red or Blue when joining and switch teams in the lobby", () => {
    const room = engine.createRoom("TEAM");
    const r1 = engine.sit(room, { id: "p1", name: "Ada" }, null, 0);
    assert.equal(r1.seat, 0);
    const r2 = engine.sit(room, { id: "p2", name: "Bob" }, null, 0);
    assert.equal(r2.seat, 2); // partner seat opposite seat 0

    // Red is now full
    const full = engine.sit(room, { id: "p3", name: "Cara" }, null, 0);
    assert.equal(full.error, "Red is full.");

    // Cara joins Blue
    const r3 = engine.sit(room, { id: "p3", name: "Cara" }, null, 1);
    assert.equal(r3.seat, 1);

    // Host Ada switches to Blue and remains host
    const sw = engine.switchTeam(room, "p1", 1);
    assert.equal(sw.ok, true);
    assert.equal(sw.seat, 3);
    assert.equal(room.hostId, "p1");
    assert.equal(room.seats[0], null);

    // Blue is now full, so Bob cannot switch to Blue
    const swFull = engine.switchTeam(room, "p2", 1);
    assert.equal(swFull.error, "Blue is full.");

    // Invalid team returns Red/Blue prompt
    const badTeam = engine.switchTeam(room, "p2", 9);
    assert.equal(badTeam.error, "Pick Red or Blue.");

    // Cannot switch teams once playing
    engine.startMatch(room, "p1", { fillEmpty: true });
    const midHand = engine.switchTeam(room, "p2", 1);
    assert.match(midHand.error, /before a hand starts/i);
  });

  it("lets any player leave in the lobby or mid-game with bot takeover and host transfer", () => {
    // Lobby leave: host leaves -> seat vacated, host transfers to remaining human; last human leaves -> room ended
    const lobbyRoom = engine.createRoom("LVLB");
    engine.sit(lobbyRoom, { id: "p1", name: "Ada" }, null, 0);
    engine.sit(lobbyRoom, { id: "p2", name: "Bob" }, null, 1);
    assert.equal(lobbyRoom.hostId, "p1");

    const hostLeft = engine.leaveGame(lobbyRoom, "p1");
    assert.equal(hostLeft.ok, true);
    assert.equal(lobbyRoom.seats[0], null);
    assert.equal(lobbyRoom.hostId, "p2");
    assert.equal(lobbyRoom.phase, "lobby");
    assert.equal(lobbyRoom.log[lobbyRoom.log.length - 1].key, "leftTable");

    const lastLeft = engine.leaveGame(lobbyRoom, "p2");
    assert.equal(lastLeft.ok, true);
    assert.equal(lastLeft.roomEnded, true);
    assert.equal(lobbyRoom.phase, "ended");

    // Active game leave: host leaves -> seat replaced by bot, host transfers to remaining human, bots can keep playing
    const playRoom = engine.createRoom("LVPL");
    engine.sit(playRoom, { id: "p1", name: "Ada" }, 0);
    engine.sit(playRoom, { id: "p2", name: "Bob" }, 1);
    engine.startMatch(playRoom, "p1", { fillEmpty: true });
    assert.equal(playRoom.phase, "playing");
    assert.equal(playRoom.hostId, "p1");

    const midLeft = engine.leaveGame(playRoom, "p1");
    assert.equal(midLeft.ok, true);
    assert.equal(playRoom.phase, "playing");
    assert.equal(playRoom.seats[0].bot, true);
    assert.equal(playRoom.seats[0].name, "Bot 1");
    assert.equal(playRoom.hostId, "p2");
    assert.equal(playRoom.log[playRoom.log.length - 1].key, "leftGameBot");

    // If Bob also leaves, no humans remain so the room ends cleanly
    const bobLeft = engine.leaveGame(playRoom, "p2");
    assert.equal(bobLeft.ok, true);
    assert.equal(playRoom.phase, "ended");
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

  function finishHandWithOrder(room, [first, second, third, fourth]) {
    room.phase = "playing";
    room.finishOrder = [];
    room.passesInRow = 0;
    room.trick = {
      leader: first,
      current: null,
      plays: [null, null, null, null],
      lastPlayer: null,
    };
    room.hands[first] = [{ id: `c-${first}-1`, rank: 3, suit: "S", deck: 0 }];
    room.hands[second] = [{ id: `c-${second}-1`, rank: 4, suit: "S", deck: 0 }];
    room.hands[third] = [{ id: `c-${third}-1`, rank: 5, suit: "S", deck: 0 }];
    room.hands[fourth] = [
      { id: `c-${fourth}-1`, rank: 6, suit: "S", deck: 0 },
      { id: `c-${fourth}-2`, rank: 7, suit: "S", deck: 0 },
    ];

    room.turn = first;
    assert.equal(engine.playCards(room, first, [`c-${first}-1`]).ok, true);
    room.trick.current = null;
    room.turn = second;
    assert.equal(engine.playCards(room, second, [`c-${second}-1`]).ok, true);

    if (room.phase === "playing") {
      room.trick.current = null;
      room.turn = third;
      assert.equal(engine.playCards(room, third, [`c-${third}-1`]).ok, true);
    }
    assert.deepEqual(room.finishOrder, [first, second, third, fourth]);
  }

  it("tracks A1 -> A2 -> A3 -> 2 reset and non-Ace hands while at Ace", () => {
    const room = seatedRoom();
    // Team 1 (seats 0, 2) at K (13) wins 1-2 -> lands on A1 (does not win match immediately)
    room.levels = [13, 5];
    room.aceAttempts = [0, 0];
    room.declaringTeam = 0;
    room.handLevel = 13;
    finishHandWithOrder(room, [0, 2, 1, 3]);
    assert.equal(room.phase, "handOver");
    assert.equal(room.lastResult.matchWon, false);
    assert.deepEqual(room.levels, [14, 5]);
    assert.deepEqual(room.aceAttempts, [1, 0]);
    assert.equal(room.declaringTeam, 0);
    assert.equal(room.handLevel, 14);
    let view = engine.viewFor(room, "p1");
    assert.deepEqual(view.levels, ["A1", "5"]);
    assert.equal(view.handLevelLabel, "A1");

    // A1 attempt: Team 1 finishes 1-4 -> stays on Ace, advances A1 -> A2
    finishHandWithOrder(room, [0, 1, 3, 2]);
    assert.equal(room.phase, "handOver");
    assert.equal(room.lastResult.matchWon, false);
    assert.equal(room.lastResult.stayedOnAce, true);
    assert.equal(room.lastResult.aceAdvancedFrom, "A1");
    assert.equal(room.lastResult.aceAdvancedTo, "A2");
    assert.deepEqual(room.aceAttempts, [2, 0]);
    view = engine.viewFor(room, "p1");
    assert.deepEqual(view.levels, ["A2", "5"]);
    assert.equal(view.handLevelLabel, "A2");

    // A2 attempt: Team 2 (seats 1, 3) wins 1-2 -> Team 1 advances A2 -> A3, Team 2 climbs 5 -> 8
    finishHandWithOrder(room, [1, 3, 0, 2]);
    assert.equal(room.phase, "handOver");
    assert.deepEqual(room.levels, [14, 8]);
    assert.deepEqual(room.aceAttempts, [3, 0]);
    assert.equal(room.declaringTeam, 1);
    assert.equal(room.handLevel, 8);
    assert.equal(room.lastResult.aceAdvancedTeam, 0);
    assert.equal(room.lastResult.aceAdvancedFrom, "A2");
    assert.equal(room.lastResult.aceAdvancedTo, "A3");
    view = engine.viewFor(room, "p1");
    assert.deepEqual(view.levels, ["A3", "8"]);
    assert.equal(view.handLevelLabel, "8");

    // Non-Ace hand (Team 2 declaring at 8): Team 2 wins again -> Team 1 stays at A3 (not burned!)
    finishHandWithOrder(room, [1, 0, 3, 2]);
    assert.deepEqual(room.levels, [14, 10]);
    assert.deepEqual(room.aceAttempts, [3, 0]);
    assert.equal(room.declaringTeam, 1);
    assert.equal(room.handLevel, 10);

    // Non-Ace hand (Team 2 declaring at 10): Team 1 wins 1-2 -> does NOT win match, keeps A3, takes Ace lead
    finishHandWithOrder(room, [0, 2, 1, 3]);
    assert.equal(room.phase, "handOver");
    assert.equal(room.lastResult.matchWon, false);
    assert.equal(room.lastResult.tookAceLead, true);
    assert.deepEqual(room.levels, [14, 10]);
    assert.deepEqual(room.aceAttempts, [3, 0]);
    assert.equal(room.declaringTeam, 0);
    assert.equal(room.handLevel, 14);
    view = engine.viewFor(room, "p1");
    assert.deepEqual(view.levels, ["A3", "10"]);
    assert.equal(view.handLevelLabel, "A3");

    // A3 attempt: Team 1 finishes 1-4 -> fails A3 and resets to level 2
    finishHandWithOrder(room, [0, 1, 3, 2]);
    assert.equal(room.phase, "handOver");
    assert.equal(room.lastResult.matchWon, false);
    assert.equal(room.lastResult.aceResetTeam, 0);
    assert.deepEqual(room.levels, [2, 10]);
    assert.deepEqual(room.aceAttempts, [0, 0]);
    assert.equal(room.declaringTeam, 0);
    assert.equal(room.handLevel, 2);
    view = engine.viewFor(room, "p1");
    assert.deepEqual(view.levels, ["2", "10"]);
    assert.equal(view.handLevelLabel, "2");
  });

  it("resets A3 back to 2 when opponents win the declaring Ace hand, and wins match on 1-2 or 1-3 at Ace", () => {
    const room = seatedRoom();
    // Team 1 on A3 loses hand to Team 2 -> Team 1 resets to 2, Team 2 climbs
    room.levels = [14, 6];
    room.aceAttempts = [3, 0];
    room.declaringTeam = 0;
    room.handLevel = 14;
    finishHandWithOrder(room, [1, 3, 0, 2]);
    assert.equal(room.phase, "handOver");
    assert.equal(room.lastResult.aceResetTeam, 0);
    assert.deepEqual(room.levels, [2, 9]);
    assert.deepEqual(room.aceAttempts, [0, 0]);
    assert.equal(room.handLevel, 9);

    // Team 1 on A2 wins 1-3 -> wins the match on A2!
    const roomWin = seatedRoom();
    roomWin.levels = [14, 7];
    roomWin.aceAttempts = [2, 0];
    roomWin.declaringTeam = 0;
    roomWin.handLevel = 14;
    finishHandWithOrder(room, [0, 1, 2, 3]); // sanity: non-Ace Team 1 at 2 just climbs
    assert.equal(room.phase, "handOver");

    finishHandWithOrder(roomWin, [0, 1, 2, 3]);
    assert.equal(roomWin.phase, "matchOver");
    assert.equal(roomWin.winnerTeam, 0);
    assert.equal(roomWin.lastResult.matchWon, true);
    assert.equal(roomWin.lastResult.wonOnAceAttempt, 2);
    const winView = engine.viewFor(roomWin, "p1");
    assert.deepEqual(winView.levels, ["A2", "7"]);
    assert.equal(winView.handLevelLabel, "A2");

    // Backwards compatibility for legacy saved room without aceAttempts or declaringTeam
    const legacy = seatedRoom();
    delete legacy.aceAttempts;
    delete legacy.declaringTeam;
    legacy.levels = [14, 4];
    legacy.handLevel = 14;
    legacy.lastResult = { winnerTeam: 0 };
    const legacyView = engine.viewFor(legacy, "p1");
    assert.deepEqual(legacyView.levels, ["A1", "4"]);
    assert.equal(legacyView.handLevelLabel, "A1");
    assert.deepEqual(legacyView.aceAttempts, [1, 0]);
  });

  it("exposes public tribute-given card graphics, keeps returns private, and clears after trick 1", () => {
    const room = engine.createRoom("TGFX");
    engine.sit(room, { id: "p0", name: "Ada" }, 0);
    engine.sit(room, { id: "p1", name: "Bob" }, 1);
    engine.sit(room, { id: "p2", name: "Cara" }, 2);
    engine.sit(room, { id: "p3", name: "Dan" }, 3);
    engine.startMatch(room, "p0", { fillEmpty: false });

    // Simulate single tribute: seat 3 pays seat 0 (banker), seats 1 and 2 are observers
    room.handLevel = 4;
    room.lastResult = {
      banker: 0,
      follower: 1,
      third: 2,
      last: 3,
      winnerTeam: 0,
      gain: 2,
      partnerPlace: 3,
      dwellers: [3],
      finishOrder: [0, 1, 2, 3],
      matchWon: false,
    };
    do {
      room.handNumber = 1;
      engine.startHand(room);
    } while (room.phase !== "tributePay");

    room.hands[3] = [
      { id: "dan-rj", rank: "RJ", suit: "J", deck: 0 },
      { id: "dan-5c", rank: 5, suit: "C", deck: 0 },
    ];
    room.hands[0] = [
      { id: "ada-6d", rank: 6, suit: "D", deck: 0 },
      { id: "ada-as", rank: 14, suit: "S", deck: 0 },
    ];
    room.hands[1] = [{ id: "bob-7s", rank: 7, suit: "S", deck: 0 }];
    room.hands[2] = [{ id: "cara-8h", rank: 8, suit: "H", deck: 0 }];

    // Dan pays Red Joker as tribute to Ada
    assert.equal(engine.applyTribute(room, 3, "dan-rj").ok, true);
    assert.equal(room.phase, "tributeReturn");

    // All players (including non-participant Bob) see the public tribute card graphic
    const bobViewReturn = engine.viewFor(room, "p1");
    assert.ok(bobViewReturn.tribute);
    assert.equal(bobViewReturn.tribute.exchanges.length, 1);
    assert.equal(bobViewReturn.tribute.exchanges[0].from, 3);
    assert.equal(bobViewReturn.tribute.exchanges[0].to, 0);
    assert.equal(bobViewReturn.tribute.exchanges[0].tribute.id, "dan-rj");
    assert.equal(bobViewReturn.tribute.exchanges[0].tribute.rank, "RJ");

    // Ada returns 6♦ to Dan -> moves to playing (trick 1)
    assert.equal(engine.applyReturn(room, 0, "ada-6d").ok, true);
    assert.equal(room.phase, "playing");

    // During trick 1, BOTH tribute-given and return-tribute cards are shown face-up to ALL 4 seats (including bystanders)
    for (const pid of ["p0", "p1", "p2", "p3"]) {
      const v = engine.viewFor(room, pid);
      assert.equal(v.tribute.exchanges[0].tribute.id, "dan-rj");
      assert.equal(v.tribute.exchanges[0].returned.id, "ada-6d");
      assert.equal(v.tribute.exchanges[0].returned.rank, 6);
      assert.equal(v.tribute.exchanges[0].returned.suit, "D");
      assert.equal("hidden" in v.tribute.exchanges[0].returned, false);
      const retLog = v.log.find((e) => e.key === "returnedTribute");
      assert.ok(retLog);
      assert.equal(retLog.params.card, "6♦");
      assert.match(retLog.text, /6♦/);
    }

    // Completing trick 1 (lead + 3 passes) clears the tribute graphic cleanly
    assert.equal(room.turn, 3);
    assert.equal(engine.playCards(room, 3, ["dan-5c"]).ok, true);
    assert.equal(engine.passTurn(room, 0).ok, true);
    assert.equal(engine.passTurn(room, 1).ok, true);
    assert.equal(engine.passTurn(room, 2).ok, true);
    assert.equal(engine.viewFor(room, "p1").tribute, null);

    // Double tribute: both tribute-given AND both return-tribute cards are face-up to all 4 seats
    const dbl = engine.createRoom("DBLT");
    engine.sit(dbl, { id: "p0", name: "Ada" }, 0);
    engine.sit(dbl, { id: "p1", name: "Bob" }, 1);
    engine.sit(dbl, { id: "p2", name: "Cara" }, 2);
    engine.sit(dbl, { id: "p3", name: "Dan" }, 3);
    engine.startMatch(dbl, "p0", { fillEmpty: false });
    dbl.handLevel = 4;
    dbl.lastResult = {
      banker: 0,
      follower: 2,
      third: 1,
      last: 3,
      winnerTeam: 0,
      gain: 3,
      partnerPlace: 2,
      dwellers: [1, 3],
      finishOrder: [0, 2, 1, 3],
      matchWon: false,
    };
    do {
      dbl.handNumber = 1;
      engine.startHand(dbl);
    } while (dbl.phase !== "tributePay");

    dbl.hands[1] = [
      { id: "bob-bj", rank: "BJ", suit: "J", deck: 0 },
      { id: "bob-5s", rank: 5, suit: "S", deck: 0 },
    ];
    dbl.hands[3] = [
      { id: "dan-rj", rank: "RJ", suit: "J", deck: 0 },
      { id: "dan-6c", rank: 6, suit: "C", deck: 0 },
    ];
    dbl.hands[0] = [
      { id: "ada-7d", rank: 7, suit: "D", deck: 0 },
      { id: "ada-ks", rank: 13, suit: "S", deck: 0 },
    ];
    dbl.hands[2] = [
      { id: "cara-8h", rank: 8, suit: "H", deck: 0 },
      { id: "cara-qs", rank: 12, suit: "S", deck: 0 },
    ];

    assert.equal(engine.applyTribute(dbl, 1, "bob-bj").ok, true);
    assert.equal(engine.applyTribute(dbl, 3, "dan-rj").ok, true);
    assert.equal(dbl.phase, "tributeReturn");

    // First return (Ada returns 7♦ to Dan) -> already face-up to all 4 seats while Cara still returns
    assert.equal(engine.applyReturn(dbl, 0, "ada-7d").ok, true);
    for (const pid of ["p0", "p1", "p2", "p3"]) {
      const v = engine.viewFor(dbl, pid);
      assert.equal(v.tribute.exchanges.length, 2);
      assert.equal(v.tribute.exchanges[0].tribute.id, "dan-rj");
      assert.equal(v.tribute.exchanges[0].returned.id, "ada-7d");
      assert.equal(v.tribute.exchanges[1].tribute.id, "bob-bj");
      assert.equal(v.tribute.exchanges[1].returned, null);
    }

    // Second return (Cara returns 8♥ to Bob) -> all 4 cards face-up to all 4 seats + in game log
    assert.equal(engine.applyReturn(dbl, 2, "cara-8h").ok, true);
    assert.equal(dbl.phase, "playing");
    for (const pid of ["p0", "p1", "p2", "p3"]) {
      const v = engine.viewFor(dbl, pid);
      assert.equal(v.tribute.exchanges[0].tribute.id, "dan-rj");
      assert.equal(v.tribute.exchanges[0].returned.id, "ada-7d");
      assert.equal(v.tribute.exchanges[1].tribute.id, "bob-bj");
      assert.equal(v.tribute.exchanges[1].returned.id, "cara-8h");
      const retCards = v.log
        .filter((e) => e.key === "returnedTribute")
        .map((e) => e.params.card);
      assert.deepEqual(retCards, ["7♦", "8♥"]);
    }
  });

  it("uses 过牌 in Simplified Chinese, Red/Blue teams, Leave game, Last play, and removes Hint across all 5 languages", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const i18n = require("../public/i18n");
    const zh = i18n.DICT["zh-CN"];
    assert.equal(zh.passBtn, "过牌");
    assert.equal(zh.passChip, "过牌");
    assert.match(zh.logPassed, /过牌/);
    assert.match(zh.rulesBody, /过牌/);
    assert.match(zh.errors["You cannot pass when leading a trick."], /过牌/);
    assert.equal(JSON.stringify(zh).includes("不出"), false);

    // Verify Red/Blue team labels in all 5 languages
    assert.deepEqual([i18n.DICT.en.team1, i18n.DICT.en.team2], ["Red", "Blue"]);
    assert.deepEqual([i18n.DICT["zh-CN"].team1, i18n.DICT["zh-CN"].team2], ["红队", "蓝队"]);
    assert.deepEqual([i18n.DICT.fr.team1, i18n.DICT.fr.team2], ["Rouge", "Bleu"]);
    assert.deepEqual([i18n.DICT.de.team1, i18n.DICT.de.team2], ["Rot", "Blau"]);
    assert.deepEqual([i18n.DICT.es.team1, i18n.DICT.es.team2], ["Rojo", "Azul"]);

    // Verify HTML removes Hint button and adds Leave game button
    const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
    assert.equal(html.includes('id="hint"'), false);
    assert.equal(html.includes('id="leave-game"'), true);

    const requiredKeys = [
      "leaveGame",
      "leftGameNotice",
      "logLeftGameBot",
      "lastPlayBadge",
      "tributeGivenTitle",
      "tributeDoubleTitle",
      "tributeResistedTitle",
      "tributeResistedDetail",
      "tributeReturnedLabel",
      "logTeamWonMatchOn",
      "logStayedOnAce",
      "logAceFailedAttempt",
      "logAceResetPartnerLast",
      "logAceResetLost",
      "logTookAceLead",
      "statusHandOverTo",
      "statusHandOverStayedAce",
      "statusHandOverAceReset",
      "statusHandOverAceLead",
      "statusMatchWonOn",
      "statusMatchLostOn",
      "autoSkippingNotice",
      "autoSkippedNotice",
      "logAutoPassed",
      "layoutLabel",
      "modeStandard",
      "modeMobile",
      "menuBtn",
      "closeMenu",
      "languageLabel",
      "gameLogTitle",
      "logEmpty",
    ];
    for (const lang of ["en", "zh-CN", "fr", "de", "es"]) {
      i18n.setLang(lang);
      assert.equal("hintBtn" in i18n.DICT[lang], false, `hintBtn should be removed from ${lang}`);
      assert.equal("noBeatingPlay" in i18n.DICT[lang], false, `noBeatingPlay should be removed from ${lang}`);
      assert.equal("lastPlayLabel" in i18n.DICT[lang], false, `lastPlayLabel should be removed from ${lang}`);
      assert.equal("tributeReturnedHidden" in i18n.DICT[lang], false, `tributeReturnedHidden should be removed from ${lang}`);
      for (const key of requiredKeys) {
        assert.ok(i18n.DICT[lang][key], `Missing ${key} in ${lang}`);
      }
      const retLog = i18n.tLog(
        { key: "returnedTribute", params: { from: "Ada", card: "6♦", to: "Dan" } },
        4
      );
      assert.match(retLog, /Ada/);
      assert.match(retLog, /6♦/);
      assert.match(retLog, /Dan/);
      const autoLog = i18n.tLog({ key: "autoPassed", params: { name: "Ada" } }, 2);
      assert.match(autoLog, /Ada/);
      const stayed = i18n.tLog(
        { key: "stayedOnAce", params: { team: 0, from: "A1", level: "A2" } },
        14
      );
      assert.match(stayed, /A1/);
      assert.match(stayed, /A2/);
      const won = i18n.tLog({ key: "teamWonMatch", params: { team: 0, level: "A3" } }, 14);
      assert.match(won, /A3/);
      const leftLog = i18n.tLog({ key: "leftGameBot", params: { name: "Ada", botName: "Bot 1" } }, 2);
      assert.match(leftLog, /Ada/);
      assert.match(leftLog, /Bot 1/);
    }
    i18n.setLang("zh-CN");
  });

  it("defaults unconditionally to zh-CN when localStorage is empty, respects saved language overrides, and removes the Last play pill", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const vm = require("node:vm");
    const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
    const css = fs.readFileSync(path.join(__dirname, "..", "public", "style.css"), "utf8");
    const appJs = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
    const i18nSrc = fs.readFileSync(path.join(__dirname, "..", "public", "i18n.js"), "utf8");

    // HTML declares zh-CN default
    assert.match(html, /<html\s+lang="zh-CN">/);

    // Last play text box (.last-play-pill / lastPlayLabel) is removed while card highlight & badge remain
    assert.equal(css.includes(".last-play-pill"), false);
    assert.equal(appJs.includes("last-play-pill"), false);
    assert.equal(appJs.includes("lastPlayLabel"), false);
    assert.equal(css.includes(".center-play.last-play"), true);
    assert.equal(css.includes(".last-play-badge"), true);

    // Run i18n.js inside a simulated English-browser environment with empty localStorage -> must still default to zh-CN
    const runI18nInEnv = ({ savedLang = null, search = "", navLang = "en-US" } = {}) => {
      const store = new Map();
      if (savedLang) store.set("guandan-lang", savedLang);
      const sandbox = {
        window: { location: { search } },
        navigator: { language: navLang },
        document: { documentElement: { lang: "" }, title: "" },
        localStorage: {
          getItem: (k) => (store.has(k) ? store.get(k) : null),
          setItem: (k, v) => store.set(k, String(v)),
        },
        URLSearchParams,
        module: { exports: {} },
      };
      sandbox.exports = sandbox.module.exports;
      vm.runInNewContext(i18nSrc, sandbox);
      return { exp: sandbox.module.exports, store, doc: sandbox.document };
    };

    const freshEnBrowser = runI18nInEnv({ navLang: "en-US" });
    assert.equal(freshEnBrowser.exp.getLang(), "zh-CN");
    assert.equal(freshEnBrowser.exp.LANGUAGES[0].code, "zh-CN");
    assert.equal(freshEnBrowser.doc.documentElement.lang, "zh-CN");
    assert.equal(freshEnBrowser.exp.t("brand"), "掼蛋");

    // Switching languages persists to localStorage and overrides default on reload
    freshEnBrowser.exp.setLang("en");
    assert.equal(freshEnBrowser.store.get("guandan-lang"), "en");
    assert.equal(freshEnBrowser.exp.getLang(), "en");

    for (const saved of ["en", "fr", "de", "es"]) {
      const reloaded = runI18nInEnv({ savedLang: saved, navLang: "zh-CN" });
      assert.equal(reloaded.exp.getLang(), saved);
      assert.equal(reloaded.doc.documentElement.lang, saved);
    }
  });

  it("only auto-skips on publicly obvious zero-info situations (<4 cards & fewer than current, or 4-joker bomb) and preserves Jie Feng", () => {
    const room = engine.createRoom("SKIP");
    engine.sit(room, { id: "p0", name: "Ada" }, 0);
    engine.sit(room, { id: "p1", name: "Bob" }, 1);
    engine.sit(room, { id: "p2", name: "Cara" }, 2);
    engine.sit(room, { id: "p3", name: "Dan" }, 3);
    engine.startMatch(room, "p0", { fillEmpty: false });

    // Case A: NEVER auto-skip when hand.length >= 4 even without a bomb or beating card (no hand-info leak!)
    room.handLevel = 2;
    room.turn = 0;
    room.trick = { current: null, leader: 0, passesInRow: 0, plays: [] };
    room.hands = [
      [
        { id: "a-3s", suit: "S", rank: 3, deck: 0 },
        { id: "a-4d", suit: "D", rank: 4, deck: 0 },
        { id: "a-5c", suit: "C", rank: 5, deck: 0 },
        { id: "a-6s", suit: "S", rank: 6, deck: 0 },
        { id: "a-7h", suit: "H", rank: 7, deck: 0 },
        { id: "a-rj", suit: "J", rank: "RJ", deck: 0 },
      ],
      // Bob has 4 non-bomb cards vs 5-card straight -> must NOT auto-skip (4 >= 4)!
      [
        { id: "b-3c", suit: "C", rank: 3, deck: 0 },
        { id: "b-5d", suit: "D", rank: 5, deck: 0 },
        { id: "b-8s", suit: "S", rank: 8, deck: 0 },
        { id: "b-9h", suit: "H", rank: 9, deck: 0 },
      ],
      // Cara has 2 cards vs a pair later -> must NOT auto-skip (2 >= 2)
      [
        { id: "c-4s", suit: "S", rank: 4, deck: 0 },
        { id: "c-6d", suit: "D", rank: 6, deck: 0 },
      ],
      // Dan has 18 cards with no bomb/joker against Single 2 -> must NOT auto-skip!
      Array.from({ length: 18 }, (_, i) => ({
        id: `d-${i}`,
        suit: ["S", "D", "C", "H"][i % 4],
        rank: 3 + (i % 10),
        deck: i >= 10 ? 1 : 0,
      })),
    ];

    assert.equal(engine.isUnplayableHumanTurn(room), false);
    assert.equal(engine.playCards(room, 0, ["a-3s", "a-4d", "a-5c", "a-6s", "a-7h"]).ok, true);
    assert.equal(room.turn, 1);
    // Bob has 4 cards vs 5-card straight -> NEVER auto-skip!
    assert.equal(engine.isUnplayableHumanTurn(room), false);
    assert.equal(engine.viewFor(room, "p1").noPlayableMove, false);
    assert.equal(engine.autoPassTurn(room), false);

    // Bob passes manually -> Cara has 2 cards vs 5-card straight -> 2 < 5 && 2 < 4 -> AUTO-SKIPS!
    assert.equal(engine.passTurn(room, 1).ok, true);
    assert.equal(room.turn, 2);
    assert.equal(engine.isUnplayableHumanTurn(room), true);
    assert.equal(engine.viewFor(room, "p2").noPlayableMove, true);
    assert.equal(engine.viewFor(room, "p0").noPlayableMove, false);

    // Case B: 2 cards vs pair (size 2) -> NEVER auto-skip (could hold a higher pair!)
    room.turn = 0;
    room.trick = { current: null, leader: 0, passesInRow: 0, plays: [] };
    room.hands = [
      [
        { id: "p-as1", suit: "S", rank: 14, deck: 0 },
        { id: "p-ad1", suit: "D", rank: 14, deck: 0 },
        { id: "p-3c", suit: "C", rank: 3, deck: 0 },
      ],
      [
        { id: "b-3s", suit: "S", rank: 3, deck: 0 },
        { id: "b-4d", suit: "D", rank: 4, deck: 0 },
      ],
      [
        { id: "c-5s", suit: "S", rank: 5, deck: 0 },
        { id: "c-6d", suit: "D", rank: 6, deck: 0 },
      ],
      [
        { id: "d-7s", suit: "S", rank: 7, deck: 0 },
        { id: "d-8d", suit: "D", rank: 8, deck: 0 },
      ],
    ];
    assert.equal(engine.playCards(room, 0, ["p-as1", "p-ad1"]).ok, true);
    assert.equal(room.turn, 1);
    assert.equal(engine.isUnplayableHumanTurn(room), false);

    // Case C: 4-joker bomb (jokerBomb) ALWAYS auto-skips regardless of hand size!
    room.turn = 0;
    room.trick = { current: null, leader: 0, passesInRow: 0, plays: [] };
    room.hands = [
      [
        { id: "j1", suit: "J", rank: "BJ", deck: 0 },
        { id: "j2", suit: "J", rank: "BJ", deck: 1 },
        { id: "j3", suit: "J", rank: "RJ", deck: 0 },
        { id: "j4", suit: "J", rank: "RJ", deck: 1 },
        { id: "a-k", suit: "S", rank: 13, deck: 0 },
      ],
      [
        { id: "b1", suit: "S", rank: 9, deck: 0 },
        { id: "b2", suit: "D", rank: 9, deck: 0 },
        { id: "b3", suit: "C", rank: 9, deck: 0 },
        { id: "b4", suit: "H", rank: 9, deck: 0 },
        { id: "b5", suit: "S", rank: 10, deck: 0 },
      ],
      [{ id: "c1", suit: "S", rank: 6, deck: 0 }],
      [{ id: "d1", suit: "S", rank: 7, deck: 0 }],
    ];
    assert.equal(engine.playCards(room, 0, ["j1", "j2", "j3", "j4"]).ok, true);
    assert.equal(room.turn, 1);
    assert.equal(engine.isUnplayableHumanTurn(room), true);

    // Case D: 2 cards vs triple (size 3) -> auto-skips cleanly AND preserves Jie Feng handoff
    room.turn = 0;
    room.finishOrder = [];
    room.trick = { current: null, leader: 0, passesInRow: 0, plays: [] };
    room.hands = [
      [
        { id: "t1", suit: "S", rank: 9, deck: 0 },
        { id: "t2", suit: "D", rank: 9, deck: 0 },
        { id: "t3", suit: "C", rank: 9, deck: 0 },
      ],
      [
        { id: "bob-3s", suit: "S", rank: 3, deck: 0 },
        { id: "bob-4d", suit: "D", rank: 4, deck: 0 },
      ],
      [
        { id: "cara-6s", suit: "S", rank: 6, deck: 0 },
        { id: "cara-7d", suit: "D", rank: 7, deck: 0 },
      ],
      [
        { id: "dan-8s", suit: "S", rank: 8, deck: 0 },
        { id: "dan-9d", suit: "D", rank: 9, deck: 0 },
      ],
    ];
    assert.equal(engine.playCards(room, 0, ["t1", "t2", "t3"]).ok, true);
    assert.equal(room.turn, 1);
    assert.equal(engine.isUnplayableHumanTurn(room), true);
    assert.equal(engine.viewFor(room, "p1").noPlayableMove, true);
    assert.equal(engine.viewFor(room, "p0").noPlayableMove, false);
    assert.equal(engine.viewFor(room, "p2").noPlayableMove, false);
    assert.equal(engine.viewFor(room, "p3").noPlayableMove, false);

    assert.equal(engine.autoPassTurn(room), true);
    assert.equal(room.turn, 2);

    const bobView = engine.viewFor(room, "p1");
    const adaView = engine.viewFor(room, "p0");
    assert.ok(bobView.autoSkipped);
    assert.equal(bobView.autoSkipped.seq, 1);
    assert.equal(adaView.autoSkipped, null);
    assert.equal(bobView.log[bobView.log.length - 1].key, "autoPassed");
    assert.equal(adaView.log[adaView.log.length - 1].key, "passed");
    assert.equal("privateAutoSkipSeat" in adaView.log[adaView.log.length - 1], false);

    assert.equal(engine.passTurn(room, 2).ok, true);
    assert.equal(room.turn, 3);

    assert.equal(engine.autoPassTurn(room), true);
    assert.equal(room.trick.current, null);
    assert.equal(room.turn, 2);
    assert.equal(engine.isUnplayableHumanTurn(room), false);
    assert.equal(engine.autoPassTurn(room), false);
  });

  it("supports Spectator mode across all phases with strict hand privacy, lobby team join, and clean Leave", () => {
    const room = engine.createRoom("SPEC");
    engine.sit(room, { id: "p0", name: "Ada" }, 0);
    engine.sit(room, { id: "p1", name: "Bob" }, 1);

    // Join as spectator in lobby
    assert.equal(engine.spectate(room, { id: "s1", name: "Watcher 1" }).spectator, true);
    assert.equal(engine.isSpectator(room, "s1"), true);
    assert.equal(engine.isParticipant(room, "s1"), true);
    const lobbySpecView = engine.viewFor(room, "s1");
    assert.equal(lobbySpecView.isSpectator, true);
    assert.equal(lobbySpecView.mySeat, null);
    assert.equal(lobbySpecView.you, null);
    assert.equal(lobbySpecView.isHost, false);
    assert.deepEqual(lobbySpecView.hand, []);
    assert.equal(lobbySpecView.spectatorCount, 1);
    assert.equal(engine.viewFor(room, "p0").spectatorCount, 1);

    // Spectator in lobby can optionally take an open seat on Blue via switchTeam
    assert.equal(engine.switchTeam(room, "s1", 1).ok, true);
    assert.equal(engine.isSpectator(room, "s1"), false);
    assert.equal(engine.findPlayerSeat(room, "s1"), 3);
    assert.equal(engine.viewFor(room, "s1").spectatorCount, 0);

    // Fill all 4 seats and start match -> new spectator can STILL join mid-game!
    engine.sit(room, { id: "p2", name: "Cara" }, 2);
    assert.equal(engine.startMatch(room, "p0", { fillEmpty: false }).ok, true);
    assert.equal(engine.spectate(room, { id: "s2", name: "Watcher 2" }).spectator, true);
    const liveView = engine.viewFor(room, "s2");
    assert.equal(liveView.phase, "playing");
    assert.equal(liveView.isSpectator, true);
    assert.equal(liveView.mySeat, null);
    assert.deepEqual(liveView.hand, []);
    assert.equal(liveView.spectatorCount, 1);
    // Low-card privacy: all 4 seats have 27 cards -> counts hidden (null)
    for (const s of liveView.seats) assert.equal(s.count, null);

    // Spectators cannot start, change difficulty, end game, or play
    assert.ok(engine.setBotDifficulty(room, "s2", "hard").error);
    assert.ok(engine.endGame(room, "s2").error);
    assert.ok(engine.nextHand(room, "s2").error);
    assert.ok(engine.switchTeam(room, "s2", 0).error);

    // Spectator leaving does not touch any player seat, bots, or host
    const left = engine.leaveGame(room, "s2");
    assert.equal(left.ok, true);
    assert.equal(left.spectator, true);
    assert.equal(left.roomEnded, false);
    assert.equal(room.phase, "playing");
    assert.equal(room.hostId, "p0");
    assert.equal(room.seats.every((s) => s && !s.bot), true);
    assert.equal(engine.viewFor(room, "p0").spectatorCount, 0);
  });

  it("supports Solitaire stacked hand layout grouping, custom column drag/split, persistence, and all-5-language strings", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const HandStacks = require("../public/hand-stacks");
    const i18n = require("../public/i18n");

    // Initial grouping by rank (RJ, BJ, level, A..2)
    const hand = [
      { id: "rj1", rank: "RJ", suit: "J" },
      { id: "bj1", rank: "BJ", suit: "J" },
      { id: "5h", rank: 5, suit: "H" },
      { id: "5s", rank: 5, suit: "S" },
      { id: "as", rank: 14, suit: "S" },
      { id: "ad", rank: 14, suit: "D" },
      { id: "9s", rank: 9, suit: "S" },
      { id: "8d", rank: 8, suit: "D" },
      { id: "7c", rank: 7, suit: "C" },
      { id: "6s", rank: 6, suit: "S" },
    ];
    let stacks = HandStacks.initDefaultStacks(hand, 5);
    assert.deepEqual(stacks, [["rj1"], ["bj1"], ["5h", "5s"], ["as", "ad"], ["9s"], ["8d"], ["7c"], ["6s"]]);

    // Drag cards into a custom straight column (5s + 6s + 7c + 8d + 9s)
    stacks = HandStacks.moveCardInStacks(stacks, "6s", { kind: "column", colIndex: 4, rowIndex: 1 });
    stacks = HandStacks.moveCardInStacks(stacks, "7c", { kind: "column", colIndex: 4, rowIndex: 1 });
    stacks = HandStacks.moveCardInStacks(stacks, "8d", { kind: "column", colIndex: 4, rowIndex: 1 });
    stacks = HandStacks.moveCardInStacks(stacks, "5s", { kind: "column", colIndex: 4, rowIndex: 4 });
    assert.deepEqual(stacks[4], ["9s", "8d", "7c", "6s", "5s"]);

    // Split a card out onto a gap to create a new column
    stacks = HandStacks.moveCardInStacks(stacks, "ad", { kind: "newColumn", insertCol: 4 });
    assert.deepEqual(stacks[3], ["as"]);
    assert.deepEqual(stacks[4], ["ad"]);

    // Preserve custom columns across card plays & slot newly received tribute card cleanly
    const afterPlayAndTribute = hand
      .filter((c) => c.id !== "rj1" && c.id !== "6s")
      .concat([{ id: "5c", rank: 5, suit: "C" }]);
    const synced = HandStacks.syncStacksWithHand(stacks, afterPlayAndTribute, 5);
    // rj1 column pruned, 6s removed from custom stack, new 5c slotted into existing 5h column
    assert.equal(synced.some((col) => col.includes("rj1")), false);
    assert.deepEqual(synced[1], ["5h", "5c"]);
    assert.equal(synced.some((col) => JSON.stringify(col) === JSON.stringify(["9s", "8d", "7c", "5s"])), true);

    // Verify UI wiring and all 5 languages for Spectator + Solitaire Stacked strings
    const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
    const appJs = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
    const css = fs.readFileSync(path.join(__dirname, "..", "public", "style.css"), "utf8");
    assert.equal(html.includes('id="watch"'), true);
    assert.equal(html.includes('id="spectator-bar"'), true);
    assert.equal(html.includes('id="spectator-count"'), true);
    assert.equal(html.includes('id="hand-layout-toggle"'), true);
    assert.equal(html.includes('id="hand-layout-toggle-drawer"'), true);
    assert.match(appJs, /HAND_LAYOUT_STORAGE_KEY\s*=\s*"guandan-hand-layout"/);
    assert.match(css, /\.hand\.stacked-mode/);

    const newKeys = [
      "watchTable",
      "spectatingBadge",
      "spectatorCount",
      "spectatorStatus",
      "spectatorLobbyStatus",
      "statusMatchTeamWon",
      "statusMatchTeamWonOn",
      "handLayoutLabel",
      "handLayoutRow",
      "handLayoutStacked",
      "logSpectatorJoined",
      "logSpectatorLeft",
    ];
    for (const lang of ["zh-CN", "en", "fr", "de", "es"]) {
      for (const k of newKeys) {
        assert.ok(i18n.DICT[lang][k], `Missing ${k} in ${lang}`);
      }
    }
  });

  it("exposes optional Mobile gameplay mode alongside Standard mode with persistence, drawer, and corner indices", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
    const css = fs.readFileSync(path.join(__dirname, "..", "public", "style.css"), "utf8");
    const appJs = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
    const cardFaceJs = fs.readFileSync(path.join(__dirname, "..", "public", "card-face.js"), "utf8");

    // Viewport safe area support + mode toggles on both home screen and in-game UI + mobile drawer
    assert.match(html, /viewport-fit=cover/);
    assert.equal(html.includes('id="mode-toggle-lobby"'), true);
    assert.equal(html.includes('id="mode-toggle-table"'), true);
    assert.equal(html.includes('id="mode-toggle-drawer"'), true);
    assert.equal(html.includes('id="mobile-menu-btn"'), true);
    assert.equal(html.includes('id="mobile-drawer"'), true);
    assert.equal(html.includes('id="mobile-log"'), true);
    assert.equal(html.includes('id="mobile-leave-game"'), true);
    assert.equal(html.includes('id="mobile-end-game"'), true);

    // Persistence key, 2-row hand splitting, and safe-area / 100dvh mobile CSS strictly scoped to body.mobile-mode
    assert.match(appJs, /UI_MODE_STORAGE_KEY\s*=\s*"guandan-ui-mode"/);
    assert.match(appJs, /document\.body\.classList\.toggle\("mobile-mode"/);
    assert.match(appJs, /hand-row/);
    assert.match(css, /body\.mobile-mode\s+#table:not\(\[hidden\]\)/);
    assert.match(css, /height:\s*100dvh/);
    assert.match(css, /safe-area-inset-top/);
    assert.match(css, /safe-area-inset-bottom/);
    assert.match(css, /body\.mobile-mode\s+\.log\s*\{\s*display:\s*none;/);

    // Card corner markup preserves Standard mode while enabling crisp overlapped indices in Mobile mode
    assert.match(cardFaceJs, /class="card-corner"/);
    assert.match(cardFaceJs, /class="suit-mini"/);
  });

  it("supports host-only botDifficulty in lobby, exposes it in viewFor, applies to Leave-game bots, and localizes all 5 languages", () => {
    const room = engine.createRoom("DIFF");
    assert.equal(room.botDifficulty, "medium");

    const host = { id: "p0", name: "Host" };
    const guest = { id: "p1", name: "Guest" };
    engine.sit(room, host, 0);
    engine.sit(room, guest, 1);

    assert.equal(engine.viewFor(room, host.id).botDifficulty, "medium");
    assert.equal(engine.viewFor(room, guest.id).botDifficulty, "medium");

    // Non-host cannot change difficulty
    const guestErr = engine.setBotDifficulty(room, guest.id, "hard");
    assert.equal(guestErr.error, "Only the host can change bot difficulty.");
    assert.equal(room.botDifficulty, "medium");

    // Invalid value rejected
    const badErr = engine.setBotDifficulty(room, host.id, "impossible");
    assert.equal(badErr.error, "Choose Easy, Medium, or Hard.");

    // Host updates difficulty to hard
    assert.equal(engine.setBotDifficulty(room, host.id, "hard").ok, true);
    assert.equal(room.botDifficulty, "hard");
    assert.equal(engine.viewFor(room, host.id).botDifficulty, "hard");
    assert.equal(engine.viewFor(room, guest.id).botDifficulty, "hard");

    // Start match -> changing difficulty mid-match is rejected
    assert.equal(engine.startMatch(room, host.id, { fillEmpty: true }).ok, true);
    const midErr = engine.setBotDifficulty(room, host.id, "easy");
    assert.equal(midErr.error, "You can only change bot difficulty before a match starts.");
    assert.equal(room.botDifficulty, "hard");

    // Human leaving mid-match becomes a bot inheriting room.botDifficulty ("hard")
    assert.equal(engine.leaveGame(room, guest.id).ok, true);
    assert.equal(room.seats[1].bot, true);
    const { tableContext } = require("../game/bot");
    assert.equal(tableContext(room, 1).difficulty, "hard");
    assert.equal(tableContext(room, 2).difficulty, "hard");

    // Verify all 5 languages have bot difficulty labels and localized error messages
    const i18n = require("../public/i18n");
    const prevLang = i18n.getLang();
    const expected = {
      "zh-CN": ["简单", "普通", "困难"],
      en: ["Easy", "Medium", "Hard"],
      fr: ["Facile", "Moyen", "Difficile"],
      de: ["Leicht", "Mittel", "Schwer"],
      es: ["Fácil", "Medio", "Difícil"],
    };
    try {
      for (const [lang, [e, m, h]] of Object.entries(expected)) {
        i18n.setLang(lang);
        assert.ok(i18n.t("botDifficultyLabel").length > 0);
        assert.equal(i18n.t("botDiffEasy"), e);
        assert.equal(i18n.t("botDiffMedium"), m);
        assert.equal(i18n.t("botDiffHard"), h);
        assert.ok(i18n.tError("Only the host can change bot difficulty.").length > 0);
        assert.ok(
          i18n.tError("You can only change bot difficulty before a match starts.").length > 0
        );
        assert.ok(i18n.tError("Choose Easy, Medium, or Hard.").length > 0);
      }
    } finally {
      i18n.setLang(prevLang);
    }
  });
});
