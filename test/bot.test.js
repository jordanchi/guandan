"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const engine = require("../game/engine");
const { stepBot, tableContext } = require("../game/bot");
const {
  buildPublicTracker,
  isBossPlay,
  findGuaranteedWinOut,
  normalizeDifficulty,
} = require("../game/ai");
const {
  suggestPlay,
  chooseReturnCard,
  chooseInterpretation,
  legalPlays,
  analyze,
} = require("../game/combos");

function C(id, suit, rank, deck = 0) {
  return { id, suit, rank, deck };
}

describe("bot strategy", () => {
  it("leads a straight instead of breaking it into a low single", () => {
    const hand = [
      C("1", "S", 3),
      C("2", "H", 4),
      C("3", "D", 5),
      C("4", "C", 6),
      C("5", "S", 7),
      C("6", "S", 13),
      C("7", "H", 14),
    ];
    const play = suggestPlay(hand, 2, null, { leading: true });
    assert.ok(play);
    assert.equal(play.interpretation.type, "straight");
  });

  it("leads a full house, tube, or plate instead of a low single", () => {
    const fullHouseHand = [
      C("1", "S", 4),
      C("2", "H", 4),
      C("3", "D", 4),
      C("4", "S", 5),
      C("5", "C", 5),
      C("6", "S", 14),
      C("7", "J", "RJ"),
    ];
    assert.equal(
      suggestPlay(fullHouseHand, 2, null, { leading: true }).interpretation.type,
      "fullHouse"
    );

    const tubeHand = [
      C("1", "S", 4),
      C("2", "D", 4),
      C("3", "S", 5),
      C("4", "H", 5),
      C("5", "C", 6),
      C("6", "D", 6),
      C("7", "S", 14),
      C("8", "J", "RJ"),
    ];
    assert.equal(
      suggestPlay(tubeHand, 2, null, { leading: true }).interpretation.type,
      "tube"
    );

    const plateHand = [
      C("1", "S", 5),
      C("2", "H", 5),
      C("3", "D", 5),
      C("4", "S", 6),
      C("5", "H", 6),
      C("6", "C", 6),
      C("7", "S", 14),
      C("8", "J", "BJ"),
    ];
    assert.equal(
      suggestPlay(plateHand, 2, null, { leading: true }).interpretation.type,
      "plate"
    );
  });

  it("follows a single with an isolated card rather than breaking a straight or pair", () => {
    const hand = [
      C("1", "S", 6),
      C("2", "D", 6),
      C("3", "H", 7),
      C("4", "C", 8),
      C("5", "D", 9),
      C("6", "S", 10),
      C("7", "H", 11),
      C("8", "C", 13),
      C("9", "S", 14),
      C("10", "D", 14),
    ];
    const current = chooseInterpretation([C("x", "S", 5)], 2, null);
    const play = suggestPlay(hand, 2, current, {
      leading: false,
      allowSmartPass: true,
      lastPlayerCount: 20,
      minOpponentCount: 20,
    });
    assert.ok(play);
    assert.equal(play.interpretation.type, "single");
    assert.equal(play.cards[0].rank, 13);
  });

  it("holds bombs early against cheap plays and bombs when an opponent is about to finish", () => {
    const hand = [
      C("1", "S", 7),
      C("2", "H", 7),
      C("3", "D", 7),
      C("4", "C", 7),
      C("5", "S", 3),
      C("6", "D", 4),
      C("7", "S", 5),
      C("8", "H", 5),
      C("9", "D", 6),
      C("10", "C", 6),
    ];
    const current = chooseInterpretation([C("x", "S", 13)], 2, null);

    const early = suggestPlay(hand, 2, current, {
      leading: false,
      allowSmartPass: true,
      lastPlayerCount: 20,
      minOpponentCount: 20,
    });
    assert.equal(early, null);

    const urgent = suggestPlay(hand, 2, current, {
      leading: false,
      allowSmartPass: true,
      lastPlayerCount: 2,
      minOpponentCount: 2,
    });
    assert.ok(urgent);
    assert.equal(urgent.interpretation.bomb, true);
  });

  it("respects partner lead unless it can finish immediately", () => {
    const current = chooseInterpretation([C("x", "S", 8)], 2, null);
    const multiHand = [C("1", "S", 10), C("2", "D", 14), C("3", "H", 5)];
    assert.equal(
      suggestPlay(multiHand, 2, current, {
        leading: false,
        partnerWinning: true,
        allowSmartPass: true,
        partnerCount: 10,
        nextOpponentCount: 12,
        minOpponentCount: 12,
      }),
      null
    );

    const winningPair = [C("1", "S", 10), C("2", "D", 10)];
    const pairTrick = chooseInterpretation([C("x", "S", 6), C("y", "H", 6)], 2, null);
    const finish = suggestPlay(winningPair, 2, pairTrick, {
      leading: false,
      partnerWinning: true,
      allowSmartPass: true,
      partnerCount: 8,
    });
    assert.ok(finish);
    assert.equal(finish.cards.length, 2);
  });

  it("feeds a 1-card partner with a low single and avoids low singles against a 1-card opponent", () => {
    const hand = [
      C("1", "S", 3),
      C("2", "S", 8),
      C("3", "D", 8),
      C("4", "S", 14),
    ];

    const feedPartner = suggestPlay(hand, 2, null, {
      leading: true,
      partnerCount: 1,
      partnerFinished: false,
      nextOpponentCount: 15,
      minOpponentCount: 15,
    });
    assert.equal(feedPartner.interpretation.type, "single");
    assert.equal(feedPartner.cards[0].rank, 3);

    const blockOpp = suggestPlay(hand, 2, null, {
      leading: true,
      partnerCount: 12,
      partnerFinished: false,
      nextOpponentCount: 1,
      minOpponentCount: 1,
    });
    assert.notEqual(
      blockOpp.interpretation.type === "single" && blockOpp.cards[0].rank === 3,
      true
    );
  });

  it("saves wild hearts on early non-bomb leads instead of burning them on weak full houses", () => {
    const hand = [
      C("1", "S", 3),
      C("2", "D", 3),
      C("3", "H", 4),
      C("4", "C", 4),
      C("5", "H", 2),
      C("6", "S", 9),
      C("7", "D", 9),
      C("8", "C", 9),
      C("9", "S", 13),
      C("10", "D", 14),
    ];
    const play = suggestPlay(hand, 2, null, { leading: true });
    assert.ok(play);
    assert.equal(play.cards.some((c) => c.id === "5"), false);
  });

  it("returns an isolated low card for tribute instead of breaking a pair", () => {
    const hand = [
      C("1", "S", 3),
      C("2", "D", 3),
      C("3", "C", 4),
      C("4", "S", 5),
      C("5", "D", 5),
      C("6", "S", 13),
    ];
    const returned = chooseReturnCard(hand, 2);
    assert.ok(returned);
    assert.equal(returned.rank, 4);
  });

  it("plays multi-card combinations across full 4-bot hands without stalling", () => {
    let leads = 0;
    let multiLeads = 0;
    const seenTypes = new Set();

    for (let i = 0; i < 15; i++) {
      const room = engine.createRoom(`BT${i}`);
      engine.sit(room, { id: "h", name: "Host" }, 0);
      engine.startMatch(room, "h", { fillEmpty: true });
      room.seats[0].bot = true;
      let guard = 0;
      while (room.phase === "playing" && guard++ < 1500) {
        const leading = !room.trick?.current;
        const seat = room.turn;
        const before = room.hands[seat].length;
        stepBot(room, engine);
        const after = room.hands[seat].length;
        if (after < before) {
          const type = room.trick?.plays?.[seat]?.interpretation?.type;
          if (type) seenTypes.add(type);
          if (leading) {
            leads++;
            if (before - after >= 2) multiLeads++;
          }
        }
      }
      assert.notEqual(room.phase, "playing");
      assert.equal(room.finishOrder.length, 4);
    }

    assert.ok(multiLeads / leads >= 0.4, `expected >=40% multi-card leads, got ${multiLeads}/${leads}`);
    assert.ok(seenTypes.has("pair"));
    assert.ok(seenTypes.has("straight"));
    assert.ok(seenTypes.has("fullHouse"));
  });

  it("tracks public played cards and detects boss singles, pairs, and bombs accurately", () => {
    const level = 2;
    const hand = [C("h1", "J", "BJ"), C("h2", "S", 2), C("h3", "S", 14)];

    // Before Red Jokers are played, Black Joker is NOT a boss single
    const before = buildPublicTracker(hand, level, {
      playedCards: [],
      seatCounts: [3, 10, 10, 10],
      mySeat: 0,
    });
    assert.equal(isBossPlay(chooseInterpretation([C("h1", "J", "BJ")], level), before), false);

    // Once both Red Jokers are publicly played, Black Joker becomes the unbeatable boss single
    const playedBothRJ = [C("p1", "J", "RJ", 0), C("p2", "J", "RJ", 1)];
    const afterRJ = buildPublicTracker(hand, level, {
      playedCards: playedBothRJ,
      seatCounts: [3, 10, 10, 10],
      mySeat: 0,
    });
    assert.equal(isBossPlay(chooseInterpretation([C("h1", "J", "BJ")], level), afterRJ), true);
    assert.equal(isBossPlay(chooseInterpretation([C("h2", "S", 2)], level), afterRJ), false);

    // Once all Jokers are gone (2 RJ + other BJ played, we hold 1 BJ), level card 2 becomes boss only after both BJs are accounted for too
    const playedAllJokers = [...playedBothRJ, C("p3", "J", "BJ", 1)];
    const handNoJokers = [C("h2", "S", 2), C("h3", "S", 14)];
    const afterAllJokers = buildPublicTracker(handNoJokers, level, {
      playedCards: [...playedAllJokers, C("p4", "J", "BJ", 0)],
      seatCounts: [2, 10, 10, 10],
      mySeat: 0,
    });
    assert.equal(isBossPlay(chooseInterpretation([C("h2", "S", 2)], level), afterAllJokers), true);
    assert.equal(isBossPlay(chooseInterpretation([C("h3", "S", 14)], level), afterAllJokers), false);
  });

  it("detects exact 2-turn and 3-turn guaranteed endgame win-out sequences on Hard", () => {
    const level = 2;
    // 2-turn forced finish: Red Joker (unbeatable boss) + weak single 4 -> must lead RJ first, never weak 4!
    const twoTurnHand = [C("rj", "J", "RJ"), C("s4", "S", 4)];
    const tracker2 = buildPublicTracker(twoTurnHand, level, {
      playedCards: [],
      seatCounts: [2, 3, 5, 3],
      mySeat: 0,
    });
    const win2 = findGuaranteedWinOut(
      twoTurnHand,
      level,
      null,
      true,
      legalPlays(twoTurnHand, level, null),
      legalPlays,
      analyze,
      tracker2
    );
    assert.ok(win2);
    assert.equal(win2.cards[0].rank, "RJ");

    // 3-turn forced finish: 4-bomb (8888) + Red Joker + weak pair (55) with 5-card opponents -> plays control (RJ or 8888) first!
    const threeTurnHand = [
      C("b1", "S", 8),
      C("b2", "H", 8),
      C("b3", "D", 8),
      C("b4", "C", 8),
      C("rj", "J", "RJ"),
      C("p1", "S", 5),
      C("p2", "D", 5),
    ];
    const play3 = suggestPlay(threeTurnHand, level, null, {
      difficulty: "hard",
      leading: true,
      mySeat: 0,
      seatCounts: [7, 5, 6, 5],
      playedCards: [],
    });
    assert.ok(play3);
    assert.equal(play3.interpretation.bomb || play3.cards[0].rank === "RJ", true);
  });

  it("differentiates Easy, Medium, and Hard on tribute return and partnership/blocking tactics", () => {
    assert.equal(normalizeDifficulty("HARD"), "hard");
    assert.equal(normalizeDifficulty("easy"), "easy");
    assert.equal(normalizeDifficulty("unknown"), "medium");

    // Tribute return: Easy greedily returns lowest card (3 from pair 33); Hard preserves pair 33 and returns isolated 4
    const returnHand = [
      C("1", "S", 3),
      C("2", "D", 3),
      C("3", "C", 4),
      C("4", "S", 6),
      C("5", "D", 6),
      C("6", "S", 14),
    ];
    assert.equal(chooseReturnCard(returnHand, 2, { difficulty: "easy" }).rank, 3);
    assert.equal(chooseReturnCard(returnHand, 2, { difficulty: "hard" }).rank, 4);

    // Hard partnership Jie Feng: when partner just finished with the winning trick, Hard passes for free Jie Feng
    const current = chooseInterpretation([C("x", "S", 9)], 2, null);
    const hardHand = [C("1", "S", 14), C("2", "S", 5), C("3", "D", 5)];
    const jieFeng = suggestPlay(hardHand, 2, current, {
      difficulty: "hard",
      leading: false,
      partnerWinning: true,
      partnerFinished: true,
      partnerCount: 0,
      mySeat: 0,
      seatCounts: [3, 6, 0, 6],
      allowSmartPass: true,
    });
    assert.equal(jieFeng, null);
  });

  it("guarantees Hard bot never peeks at opponents' hidden hands (strictly public info)", () => {
    const level = 5;
    const myHand = [
      C("m1", "S", 3),
      C("m2", "D", 3),
      C("m3", "S", 7),
      C("m4", "H", 8),
      C("m5", "D", 9),
      C("m6", "C", 10),
      C("m7", "S", 11),
      C("m8", "S", 13),
      C("m9", "H", 14),
      C("m10", "J", "BJ"),
    ];

    function makeScenario(otherHands) {
      const room = engine.createRoom("NOPEEK");
      engine.sit(room, { id: "p0", name: "H0" }, 0);
      engine.setBotDifficulty(room, "p0", "hard");
      engine.startMatch(room, "p0", { fillEmpty: true });
      room.seats[0].bot = true;
      room.handLevel = level;
      room.phase = "playing";
      room.turn = 0;
      room.playedCards = [C("pl1", "J", "RJ", 0), C("pl2", "J", "RJ", 1), C("pl3", "S", 12, 0)];
      room.trick = {
        current: chooseInterpretation([C("t1", "D", 9, 1)], level, null),
        lastPlayer: 3,
        plays: [null, null, null, { type: "play", cards: [C("t1", "D", 9, 1)] }],
      };
      room.hands = [myHand.map((c) => ({ ...c })), ...otherHands];
      return room;
    }

    const roomA = makeScenario([
      [C("a1", "S", 2), C("a2", "D", 2), C("a3", "C", 2), C("a4", "S", 4), C("a5", "D", 4)],
      [C("b1", "S", 6), C("b2", "D", 6), C("b3", "C", 6), C("b4", "H", 6), C("b5", "S", 14)],
      [C("c1", "S", 13), C("c2", "D", 13), C("c3", "C", 13), C("c4", "H", 13), C("c5", "J", "BJ", 1)],
    ]);

    // Completely different hidden cards in seats 1, 2, 3 — exact same seat counts (5, 5, 5) and public state!
    const roomB = makeScenario([
      [C("x1", "S", 3, 1), C("x2", "H", 4, 1), C("x3", "C", 7, 1), C("x4", "D", 8, 1), C("x5", "S", 10, 1)],
      [C("y1", "H", 11, 1), C("y2", "D", 12, 1), C("y3", "C", 14, 1), C("y4", "S", 2, 1), C("y5", "H", 2, 1)],
      [C("z1", "C", 3, 1), C("z2", "S", 6, 1), C("z3", "D", 9, 1), C("z4", "C", 11, 1), C("z5", "H", 12, 1)],
    ]);

    // Public context must be strictly identical despite completely different hidden hands
    assert.deepEqual(tableContext(roomA, 0), tableContext(roomB, 0));

    stepBot(roomA, engine);
    stepBot(roomB, engine);

    assert.deepEqual(
      roomA.hands[0].map((c) => c.id),
      roomB.hands[0].map((c) => c.id)
    );
    assert.equal(roomA.turn, roomB.turn);
  });
});
