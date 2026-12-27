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

  it("rejects a tube that uses level cards as their face rank", () => {
    const cards = [
      C("1", "S", 2),
      C("2", "D", 2),
      C("3", "S", 3),
      C("4", "D", 3),
      C("5", "S", 4),
      C("6", "D", 4),
    ];
    assert.equal(analyze(cards, 2).some((p) => p.type === "tube"), false);
    assert.equal(analyze(cards, 7).some((p) => p.type === "tube"), true);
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
