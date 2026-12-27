"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { analyze, chooseInterpretation, beats, hasAnyLegalPlay } = require("../game/combos");

function C(id, suit, rank, deck = 0) {
  return { id, suit, rank, deck };
}

describe("combination rules", () => {
  it("ranks a level-2 single above an ace and below jokers", () => {
    const two = analyze([C("a", "S", 2)], 2)[0];
    const ace = analyze([C("b", "S", 14)], 2)[0];
    const bj = analyze([C("c", "J", "BJ")], 2)[0];
    assert.equal(two.strength > ace.strength, true);
    assert.equal(bj.strength > two.strength, true);
  });

  it("accepts a pair and rejects mixed jokers", () => {
    assert.equal(analyze([C("a", "S", 9), C("b", "H", 9, 1)], 2)[0].type, "pair");
    assert.equal(analyze([C("a", "J", "BJ"), C("b", "J", "RJ")], 2).length, 0);
    assert.equal(analyze([C("a", "J", "RJ"), C("b", "J", "RJ", 1)], 2)[0].type, "pair");
  });

  it("lets a wild heart complete a bomb", () => {
    const cards = [C("1", "S", 8), C("2", "D", 8), C("3", "C", 8), C("4", "H", 2)];
    const bomb = analyze(cards, 2).find((p) => p.type === "bomb");
    assert.ok(bomb);
    assert.equal(bomb.size, 4);
    assert.equal(bomb.strength, 8);
  });

  it("treats a lone wild as a level card, not a wild single", () => {
    const play = analyze([C("w", "H", 7)], 7)[0];
    assert.equal(play.type, "single");
    assert.equal(play.strength, 20);
  });

  it("allows A-2-3-4-5 and 10-J-Q-K-A straights", () => {
    const low = [
      C("1", "S", 14),
      C("2", "H", 2),
      C("3", "D", 3),
      C("4", "C", 4),
      C("5", "S", 5),
    ];
    const high = [
      C("1", "S", 10),
      C("2", "H", 11),
      C("3", "D", 12),
      C("4", "C", 13),
      C("5", "S", 14),
    ];
    assert.ok(analyze(low, 7).some((p) => p.type === "straight" && p.strength === 5));
    assert.ok(analyze(high, 7).some((p) => p.type === "straight" && p.strength === 14));
  });

  it("allows level cards at their natural rank in straights, straight flushes, tubes, and steel plates across levels 2, 5, and A", () => {
    const { generateCandidates, suggestPlay } = require("../game/combos");

    // Level 2: A-2-3-4-5, 2-3-4-5-6 straights & straight flushes, A-A-2-2-3-3 & 2-2-3-3-4-4 tubes, A-A-A-2-2-2 & 2-2-2-3-3-3 plates
    const strLowL2 = [C("1", "S", 14), C("2", "D", 2), C("3", "C", 3), C("4", "S", 4), C("5", "D", 5)];
    const str26L2 = [C("1", "S", 2), C("2", "D", 3), C("3", "C", 4), C("4", "S", 5), C("5", "D", 6)];
    const sfLowL2 = [C("1", "S", 14), C("2", "S", 2), C("3", "S", 3), C("4", "S", 4), C("5", "S", 5)];
    const tubeA23L2 = [C("1", "S", 14), C("2", "D", 14), C("3", "S", 2), C("4", "D", 2), C("5", "S", 3), C("6", "D", 3)];
    const tube234L2 = [C("1", "S", 2), C("2", "D", 2), C("3", "S", 3), C("4", "D", 3), C("5", "S", 4), C("6", "D", 4)];
    const plateA2L2 = [C("1", "S", 14), C("2", "D", 14), C("3", "C", 14), C("4", "S", 2), C("5", "D", 2), C("6", "C", 2)];
    const plate23L2 = [C("1", "S", 2), C("2", "D", 2), C("3", "C", 2), C("4", "S", 3), C("5", "D", 3), C("6", "C", 3)];

    const pStrLowL2 = chooseInterpretation(strLowL2, 2, null);
    const pStr26L2 = chooseInterpretation(str26L2, 2, null);
    const pSfLowL2 = chooseInterpretation(sfLowL2, 2, null);
    const pTubeA23L2 = chooseInterpretation(tubeA23L2, 2, null);
    const pTube234L2 = chooseInterpretation(tube234L2, 2, null);
    const pPlateA2L2 = chooseInterpretation(plateA2L2, 2, null);
    const pPlate23L2 = chooseInterpretation(plate23L2, 2, null);

    assert.equal(pStrLowL2.type, "straight");
    assert.equal(pStrLowL2.strength, 5);
    assert.equal(pStr26L2.type, "straight");
    assert.equal(pStr26L2.strength, 6);
    assert.equal(beats(pStr26L2, pStrLowL2), true);
    assert.equal(pSfLowL2.type, "straightFlush");
    assert.equal(pSfLowL2.strength, 5);
    assert.equal(pTubeA23L2.type, "tube");
    assert.equal(pTubeA23L2.strength, 3);
    assert.equal(pTube234L2.type, "tube");
    assert.equal(pTube234L2.strength, 4);
    assert.equal(beats(pTube234L2, pTubeA23L2), true);
    assert.equal(pPlateA2L2.type, "plate");
    assert.equal(pPlateA2L2.strength, 2);
    assert.equal(pPlate23L2.type, "plate");
    assert.equal(pPlate23L2.strength, 3);
    assert.equal(beats(pPlate23L2, pPlateA2L2), true);

    // Mid-level 5: natural 5♠ AND wild 5♥ used naturally or as wild
    const strMidL5 = [C("1", "S", 3), C("2", "D", 4), C("3", "S", 5), C("4", "C", 6), C("5", "D", 7)];
    const sfNatWildL5 = [C("1", "H", 3), C("2", "H", 4), C("3", "H", 5), C("4", "H", 6), C("5", "H", 7)];
    const sfSubWildL5 = [C("1", "S", 3), C("2", "S", 4), C("3", "S", 5), C("4", "S", 6), C("5", "H", 5)];
    const tubeMidL5 = [C("1", "S", 4), C("2", "D", 4), C("3", "S", 5), C("4", "H", 5), C("5", "S", 6), C("6", "D", 6)];
    const plateMidL5 = [C("1", "S", 4), C("2", "D", 4), C("3", "C", 4), C("4", "S", 5), C("5", "D", 5), C("6", "H", 5)];

    assert.equal(chooseInterpretation(strMidL5, 5, null).type, "straight");
    assert.equal(chooseInterpretation(strMidL5, 5, null).strength, 7);
    assert.equal(chooseInterpretation(sfNatWildL5, 5, null).type, "straightFlush");
    assert.equal(chooseInterpretation(sfNatWildL5, 5, null).strength, 7);
    assert.equal(chooseInterpretation(sfSubWildL5, 5, null).type, "straightFlush");
    assert.equal(chooseInterpretation(sfSubWildL5, 5, null).strength, 7);
    assert.equal(chooseInterpretation(tubeMidL5, 5, null).type, "tube");
    assert.equal(chooseInterpretation(tubeMidL5, 5, null).strength, 6);
    assert.equal(chooseInterpretation(plateMidL5, 5, null).type, "plate");
    assert.equal(chooseInterpretation(plateMidL5, 5, null).strength, 5);

    // Level A (14): A-2-3-4-5, 10-J-Q-K-A, A-A-2-2-3-3, Q-Q-K-K-A-A, A-A-A-2-2-2, K-K-K-A-A-A
    const strHighLA = [C("1", "S", 10), C("2", "D", 11), C("3", "C", 12), C("4", "S", 13), C("5", "S", 14)];
    const sfHighLA = [C("1", "D", 10), C("2", "D", 11), C("3", "D", 12), C("4", "D", 13), C("5", "D", 14)];
    const tubeLowLA = [C("1", "S", 14), C("2", "D", 14), C("3", "S", 2), C("4", "D", 2), C("5", "S", 3), C("6", "D", 3)];
    const tubeHighLA = [C("1", "S", 12), C("2", "D", 12), C("3", "S", 13), C("4", "D", 13), C("5", "S", 14), C("6", "H", 14)];
    const plateHighLA = [C("1", "S", 13), C("2", "D", 13), C("3", "C", 13), C("4", "S", 14), C("5", "D", 14), C("6", "C", 14)];

    assert.equal(chooseInterpretation(strLowL2, 14, null).strength, 5);
    assert.equal(chooseInterpretation(strHighLA, 14, null).strength, 14);
    assert.equal(beats(chooseInterpretation(strHighLA, 14, null), chooseInterpretation(strLowL2, 14, null)), true);
    assert.equal(chooseInterpretation(sfHighLA, 14, null).type, "straightFlush");
    assert.equal(chooseInterpretation(sfHighLA, 14, null).strength, 14);
    assert.equal(chooseInterpretation(tubeLowLA, 14, null).type, "tube");
    assert.equal(chooseInterpretation(tubeLowLA, 14, null).strength, 3);
    assert.equal(chooseInterpretation(tubeHighLA, 14, null).type, "tube");
    assert.equal(chooseInterpretation(tubeHighLA, 14, null).strength, 14);
    assert.equal(beats(chooseInterpretation(tubeHighLA, 14, null), chooseInterpretation(tubeLowLA, 14, null)), true);
    assert.equal(chooseInterpretation(plateHighLA, 14, null).type, "plate");
    assert.equal(chooseInterpretation(plateHighLA, 14, null).strength, 14);

    // generateCandidates, hasAnyLegalPlay, and bots (easy/medium/hard) all support these level-rank sequences
    assert.equal(
      generateCandidates(tubeMidL5, 5).some((cards) => chooseInterpretation(cards, 5, null)?.type === "tube"),
      true
    );
    assert.equal(
      generateCandidates(plateMidL5, 5).some((cards) => chooseInterpretation(cards, 5, null)?.type === "plate"),
      true
    );
    const lowTubeL5 = chooseInterpretation(
      [C("t1", "S", 3), C("t2", "D", 3), C("t3", "S", 4), C("t4", "D", 4), C("t5", "S", 5), C("t6", "D", 5)],
      5,
      null
    );
    assert.equal(hasAnyLegalPlay(tubeMidL5, 5, lowTubeL5), true);
    for (const difficulty of ["easy", "medium", "hard"]) {
      const pick = suggestPlay(tubeMidL5, 5, lowTubeL5, { difficulty, mySeat: 1 });
      assert.ok(
        pick && pick.cards && pick.cards.length === 6 && pick.interpretation.type === "tube",
        `${difficulty} bot should beat 3-4-5 tube with 4-5-6 level tube`
      );
    }
  });

  it("compares full houses by the triple only", () => {
    const low = chooseInterpretation(
      [C("1", "S", 6), C("2", "D", 6), C("3", "C", 6), C("4", "S", 14), C("5", "D", 14)],
      7,
      null
    );
    const high = chooseInterpretation(
      [C("1", "S", 8), C("2", "D", 8), C("3", "C", 8), C("4", "S", 3), C("5", "D", 3)],
      7,
      null
    );
    assert.equal(beats(high, low), true);
    assert.equal(beats(low, high), false);
  });

  it("lets a bomb beat a straight and a straight flush beat a five-bomb", () => {
    const straight = chooseInterpretation(
      [C("1", "S", 4), C("2", "H", 5), C("3", "D", 6), C("4", "C", 7), C("5", "S", 8)],
      7,
      null
    );
    const bomb4 = chooseInterpretation(
      [C("1", "S", 9), C("2", "H", 9), C("3", "D", 9), C("4", "C", 9)],
      7,
      null
    );
    const bomb5 = chooseInterpretation(
      [
        C("1", "S", 3),
        C("2", "H", 3),
        C("3", "D", 3),
        C("4", "C", 3),
        C("5", "S", 3, 1),
      ],
      7,
      null
    );
    const flush = chooseInterpretation(
      [C("1", "S", 4), C("2", "S", 5), C("3", "S", 6), C("4", "S", 7), C("5", "S", 8)],
      7,
      null
    );
    assert.equal(beats(bomb4, straight), true);
    assert.equal(beats(flush, bomb5), true);
    assert.equal(beats(bomb5, flush), false);
  });

  it("recognizes the four-joker bomb as the highest bomb", () => {
    const jokers = chooseInterpretation(
      [C("1", "J", "BJ"), C("2", "J", "RJ"), C("3", "J", "BJ", 1), C("4", "J", "RJ", 1)],
      2,
      null
    );
    const big = chooseInterpretation(
      [
        C("1", "S", 9),
        C("2", "H", 9),
        C("3", "D", 9),
        C("4", "C", 9),
        C("5", "S", 9, 1),
        C("6", "H", 9, 1),
      ],
      2,
      null
    );
    assert.equal(jokers.type, "jokerBomb");
    assert.equal(beats(jokers, big), true);
  });

  it("accurately detects hasAnyLegalPlay across singles, pairs, wilds, bombs, straight flushes, and 4-joker bombs", () => {
    const level = 5;
    const highSingle = chooseInterpretation([C("hs", "J", "RJ")], level, null);
    const midSingle = chooseInterpretation([C("ms", "S", 9)], level, null);
    const highPair = chooseInterpretation([C("hp1", "S", 13), C("hp2", "D", 13)], level, null);
    const fiveBomb = chooseInterpretation(
      [
        C("b1", "S", 6),
        C("b2", "H", 6),
        C("b3", "D", 6),
        C("b4", "C", 6),
        C("b5", "S", 6, 1),
      ],
      level,
      null
    );
    const eightBomb = chooseInterpretation(
      [
        C("e1", "S", 7),
        C("e2", "H", 7),
        C("e3", "D", 7),
        C("e4", "C", 7),
        C("e5", "S", 7, 1),
        C("e6", "H", 7, 1),
        C("e7", "D", 7, 1),
        C("e8", "C", 7, 1),
      ],
      level,
      null
    );
    const jokerBomb = chooseInterpretation(
      [C("j1", "J", "BJ"), C("j2", "J", "RJ"), C("j3", "J", "BJ", 1), C("j4", "J", "RJ", 1)],
      level,
      null
    );

    // Leading a fresh trick is always playable for a non-empty hand, never for empty
    assert.equal(hasAnyLegalPlay([C("1", "S", 3)], level, null), true);
    assert.equal(hasAnyLegalPlay([], level, null), false);

    // No legal play against Red Joker when holding only low singles/pairs
    const weakHand = [C("w1", "S", 3), C("w2", "D", 3), C("w3", "C", 8), C("w4", "S", 10)];
    assert.equal(hasAnyLegalPlay(weakHand, level, highSingle), false);
    // Legal higher single (10 > 9)
    assert.equal(hasAnyLegalPlay(weakHand, level, midSingle), true);

    // Legal higher pair (A-A > K-K)
    assert.equal(
      hasAnyLegalPlay([C("a1", "S", 14), C("a2", "D", 14)], level, highPair),
      true
    );
    assert.equal(
      hasAnyLegalPlay([C("q1", "S", 12), C("q2", "D", 12)], level, highPair),
      false
    );

    // Legal wild-heart play: A + heart-5 beats K-K pair
    assert.equal(
      hasAnyLegalPlay([C("a1", "S", 14), C("wh", "H", 5)], level, highPair),
      true
    );

    // Legal 4-bomb beats Red Joker single
    const fourBombHand = [
      C("f1", "S", 4),
      C("f2", "D", 4),
      C("f3", "C", 4),
      C("wh", "H", 5),
    ];
    assert.equal(hasAnyLegalPlay(fourBombHand, level, highSingle), true);

    // Legal straight flush (using wild heart) beats 5-bomb
    const flushHand = [
      C("sf1", "S", 6),
      C("sf2", "S", 7),
      C("sf3", "S", 8),
      C("sf4", "S", 10),
      C("wh", "H", 5),
    ];
    assert.equal(hasAnyLegalPlay(flushHand, level, fiveBomb), true);

    // Legal 9-card bomb (8 naturals + 1 wild heart) beats 8-card bomb
    const nineBombHand = [
      C("n1", "S", 3),
      C("n2", "H", 3),
      C("n3", "D", 3),
      C("n4", "C", 3),
      C("n5", "S", 3, 1),
      C("n6", "H", 3, 1),
      C("n7", "D", 3, 1),
      C("n8", "C", 3, 1),
      C("wh", "H", 5),
    ];
    assert.equal(hasAnyLegalPlay(nineBombHand, level, eightBomb), true);

    // Legal 4-joker bomb beats 8-card bomb, while nothing beats 4-joker bomb
    const tianWangHand = [
      C("tw1", "J", "BJ"),
      C("tw2", "J", "RJ"),
      C("tw3", "J", "BJ", 1),
      C("tw4", "J", "RJ", 1),
    ];
    assert.equal(hasAnyLegalPlay(tianWangHand, level, eightBomb), true);
    assert.equal(hasAnyLegalPlay(nineBombHand, level, jokerBomb), false);
  });
});
