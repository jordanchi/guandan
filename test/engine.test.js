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

    // During start of playing (trick 1), tribute card remains visible to everyone, return stays private
    const adaViewPlay = engine.viewFor(room, "p0");
    const danViewPlay = engine.viewFor(room, "p3");
    const bobViewPlay = engine.viewFor(room, "p1");
    assert.equal(adaViewPlay.tribute.exchanges[0].tribute.id, "dan-rj");
    assert.equal(adaViewPlay.tribute.exchanges[0].returned.id, "ada-6d");
    assert.equal(danViewPlay.tribute.exchanges[0].returned.id, "ada-6d");
    assert.equal(bobViewPlay.tribute.exchanges[0].tribute.id, "dan-rj");
    assert.deepEqual(bobViewPlay.tribute.exchanges[0].returned, { hidden: true });

    // Completing trick 1 (lead + 3 passes) clears the tribute graphic cleanly
    assert.equal(room.turn, 3);
    assert.equal(engine.playCards(room, 3, ["dan-5c"]).ok, true);
    assert.equal(engine.passTurn(room, 0).ok, true);
    assert.equal(engine.passTurn(room, 1).ok, true);
    assert.equal(engine.passTurn(room, 2).ok, true);
    assert.equal(engine.viewFor(room, "p1").tribute, null);
  });

  it("uses 过牌 in Simplified Chinese with no 不出 remaining and localizes Ace/tribute keys in all 5 languages", () => {
    const i18n = require("../public/i18n");
    const zh = i18n.DICT["zh-CN"];
    assert.equal(zh.passBtn, "过牌");
    assert.equal(zh.passChip, "过牌");
    assert.match(zh.logPassed, /过牌/);
    assert.match(zh.noBeatingPlay, /过牌/);
    assert.match(zh.rulesBody, /过牌/);
    assert.match(zh.errors["You cannot pass when leading a trick."], /过牌/);
    assert.equal(JSON.stringify(zh).includes("不出"), false);

    const requiredKeys = [
      "tributeGivenTitle",
      "tributeDoubleTitle",
      "tributeResistedTitle",
      "tributeResistedDetail",
      "tributeReturnedLabel",
      "tributeReturnedHidden",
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
    ];
    for (const lang of ["en", "zh-CN", "fr", "de", "es"]) {
      i18n.setLang(lang);
      for (const key of requiredKeys) {
        assert.ok(i18n.DICT[lang][key], `Missing ${key} in ${lang}`);
      }
      const stayed = i18n.tLog(
        { key: "stayedOnAce", params: { team: 0, from: "A1", level: "A2" } },
        14
      );
      assert.match(stayed, /A1/);
      assert.match(stayed, /A2/);
      const won = i18n.tLog({ key: "teamWonMatch", params: { team: 0, level: "A3" } }, 14);
      assert.match(won, /A3/);
    }
    i18n.setLang("en");
  });
});
