"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const engine = require("../game/engine");
const { stepBot } = require("../game/bot");
const { suggestPlay, chooseReturnCard, chooseInterpretation } = require("../game/combos");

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
});
