"use strict";

const { isJoker, isWild, rankStrength } = require("./cards");

const STRAIGHT_WINDOWS = [];
for (let low = 1; low <= 10; low++) {
  STRAIGHT_WINDOWS.push([low, low + 1, low + 2, low + 3, low + 4]);
}

const TUBE_WINDOWS = [];
for (let low = 1; low <= 12; low++) {
  TUBE_WINDOWS.push([low, low + 1, low + 2]);
}

const PLATE_WINDOWS = [];
for (let low = 1; low <= 13; low++) {
  PLATE_WINDOWS.push([low, low + 1]);
}

function windowRanks(window) {
  return window.map((seq) => (seq === 1 ? 14 : seq));
}

function windowHigh(window) {
  const high = window[window.length - 1];
  return high === 1 ? 14 : high;
}

function cloneBuckets(cards, level) {
  const byRank = new Map();
  for (let r = 2; r <= 14; r++) byRank.set(r, []);
  const wilds = [];
  const bj = [];
  const rj = [];
  for (const card of cards) {
    if (card.rank === "BJ") bj.push(card);
    else if (card.rank === "RJ") rj.push(card);
    else if (isWild(card, level)) wilds.push(card);
    else byRank.get(card.rank).push(card);
  }
  return { byRank, wilds, bj, rj };
}

function popOneOfRank(byRank, rank, preferredSuit = null) {
  const list = byRank.get(rank);
  if (!list || !list.length) return null;
  if (preferredSuit) {
    const idx = list.findIndex((c) => c.suit === preferredSuit);
    if (idx >= 0) return list.splice(idx, 1)[0];
  }
  return list.pop();
}

function extractNaturalStraightFlushes(byRank, bombs) {
  for (const suit of ["S", "H", "D", "C"]) {
    let found = true;
    while (found) {
      found = false;
      for (const window of STRAIGHT_WINDOWS) {
        const ranks = windowRanks(window);
        if (ranks.every((r) => byRank.get(r).some((c) => c.suit === suit))) {
          const used = ranks.map((r) => popOneOfRank(byRank, r, suit));
          bombs.push({
            type: "straightFlush",
            strength: windowHigh(window),
            size: 5,
            cards: used,
          });
          found = true;
          break;
        }
      }
    }
  }
}

function extractWildStraightFlushes(byRank, wilds, bombs) {
  if (!wilds.length) return;
  let improved = true;
  while (improved && wilds.length) {
    improved = false;
    let best = null;
    for (const suit of ["S", "H", "D", "C"]) {
      for (const window of STRAIGHT_WINDOWS) {
        const ranks = windowRanks(window);
        const missing = ranks.filter((r) => !byRank.get(r).some((c) => c.suit === suit));
        if (missing.length === 1) {
          const high = windowHigh(window);
          if (!best || high > best.high) best = { suit, ranks, missing: missing[0], high };
        }
      }
    }
    if (best) {
      const used = [];
      for (const r of best.ranks) {
        if (r === best.missing) used.push(wilds.pop());
        else used.push(popOneOfRank(byRank, r, best.suit));
      }
      bombs.push({
        type: "straightFlush",
        strength: best.high,
        size: 5,
        cards: used,
      });
      improved = true;
    }
  }
}

function extractNaturalBombs(byRank, level, bombs) {
  for (let r = 2; r <= 14; r++) {
    const list = byRank.get(r);
    if (list.length >= 4) {
      const cards = list.splice(0, list.length);
      bombs.push({
        type: "bomb",
        strength: rankStrength(r, level),
        size: cards.length,
        cards,
      });
    }
  }
}

function upgradeBombsWithWilds(byRank, wilds, level, bombs) {
  if (!wilds.length) return;
  // First promote the strongest natural triple into a 4-card bomb.
  const triples = [];
  for (let r = 2; r <= 14; r++) {
    if (byRank.get(r).length === 3) {
      triples.push({ rank: r, strength: rankStrength(r, level) });
    }
  }
  triples.sort((a, b) => b.strength - a.strength);
  for (const t of triples) {
    if (!wilds.length) break;
    const cards = byRank.get(t.rank).splice(0, 3);
    cards.push(wilds.pop());
    bombs.push({
      type: "bomb",
      strength: t.strength,
      size: 4,
      cards,
    });
  }
  // If a wild still remains and we have a 4-bomb, turning it into a 5-bomb is strong.
  if (wilds.length && bombs.length) {
    const naturalBombs = bombs.filter((b) => b.type === "bomb");
    naturalBombs.sort((a, b) => b.size - a.size || b.strength - a.strength);
    if (naturalBombs.length && naturalBombs[0].size >= 4) {
      naturalBombs[0].cards.push(wilds.pop());
      naturalBombs[0].size += 1;
    }
  }
}

function extractPlates(byRank, level, nonBombs) {
  let found = true;
  while (found) {
    found = false;
    let best = null;
    for (const window of PLATE_WINDOWS) {
      const ranks = windowRanks(window);
      if (ranks.includes(level)) continue;
      if (ranks.every((r) => byRank.get(r).length >= 3)) {
        const clean = ranks.reduce((acc, r) => acc + (byRank.get(r).length === 3 ? 2 : 0), 0);
        if (!best || clean > best.clean) best = { window, ranks, clean };
      }
    }
    if (best) {
      const used = [];
      for (const r of best.ranks) used.push(...byRank.get(r).splice(0, 3));
      nonBombs.push({
        type: "plate",
        strength: windowHigh(best.window),
        size: 6,
        cards: used,
      });
      found = true;
    }
  }
}

function extractTubes(byRank, level, nonBombs) {
  let found = true;
  while (found) {
    found = false;
    let best = null;
    for (const window of TUBE_WINDOWS) {
      const ranks = windowRanks(window);
      if (ranks.includes(level)) continue;
      if (ranks.every((r) => byRank.get(r).length >= 2)) {
        // Prefer consuming pure pairs over tearing apart triples.
        const score = ranks.reduce((acc, r) => {
          const len = byRank.get(r).length;
          return acc + (len === 2 ? 3 : -2);
        }, 0);
        if (score >= 1 && (!best || score > best.score)) {
          best = { window, ranks, score };
        }
      }
    }
    if (best) {
      const used = [];
      for (const r of best.ranks) used.push(...byRank.get(r).splice(0, 2));
      nonBombs.push({
        type: "tube",
        strength: windowHigh(best.window),
        size: 6,
        cards: used,
      });
      found = true;
    }
  }
}

function extractStraights(byRank, wilds, allowWild, level, nonBombs) {
  let found = true;
  while (found) {
    found = false;
    let best = null;
    for (const window of STRAIGHT_WINDOWS) {
      const ranks = windowRanks(window);
      const missing = ranks.filter((r) => byRank.get(r).length === 0);
      if (missing.length > (allowWild ? Math.min(1, wilds.length) : 0)) continue;
      let score = 0;
      for (const r of ranks) {
        const len = byRank.get(r).length;
        if (len === 0) score -= 5;
        else if (len === 1) score += r === level ? 1 : 4;
        else if (len === 2) score -= 2;
        else if (len === 3) score -= 4;
      }
      if (score >= 4 && (!best || score > best.score)) {
        best = { window, ranks, missing, score };
      }
    }
    if (best) {
      const used = [];
      for (const r of best.ranks) {
        if (byRank.get(r).length === 0) used.push(wilds.pop());
        else used.push(popOneOfRank(byRank, r));
      }
      nonBombs.push({
        type: "straight",
        strength: windowHigh(best.window),
        size: 5,
        cards: used,
      });
      found = true;
    }
  }
}

function extractSetsAndFullHouses(byRank, bj, rj, wilds, level, nonBombs) {
  const triples = [];
  const pairs = [];
  const singles = [];

  for (let r = 2; r <= 14; r++) {
    const list = byRank.get(r);
    const strength = rankStrength(r, level);
    if (list.length === 3) {
      triples.push({ rank: r, strength, cards: list.splice(0, 3) });
    } else if (list.length === 2) {
      pairs.push({ rank: r, strength, cards: list.splice(0, 2) });
    } else if (list.length === 1) {
      singles.push({ rank: r, strength, cards: list.splice(0, 1) });
    }
  }

  if (bj.length === 2) pairs.push({ rank: "BJ", strength: 99, cards: bj.splice(0, 2) });
  else if (bj.length === 1) singles.push({ rank: "BJ", strength: 99, cards: bj.splice(0, 1) });

  if (rj.length === 2) pairs.push({ rank: "RJ", strength: 100, cards: rj.splice(0, 2) });
  else if (rj.length === 1) singles.push({ rank: "RJ", strength: 100, cards: rj.splice(0, 1) });

  // Pair triples with lowest weak/medium pairs to form full houses.
  triples.sort((a, b) => a.strength - b.strength);
  pairs.sort((a, b) => a.strength - b.strength);
  const usedPairs = new Set();
  for (const t of triples) {
    const pairIdx = pairs.findIndex((p, idx) => !usedPairs.has(idx) && p.strength <= 13);
    if (pairIdx >= 0) {
      usedPairs.add(pairIdx);
      const p = pairs[pairIdx];
      nonBombs.push({
        type: "fullHouse",
        strength: t.strength,
        size: 5,
        cards: [...t.cards, ...p.cards],
      });
    } else {
      nonBombs.push({
        type: "triple",
        strength: t.strength,
        size: 3,
        cards: t.cards,
      });
    }
  }

  pairs.forEach((p, idx) => {
    if (!usedPairs.has(idx)) {
      nonBombs.push({ type: "pair", strength: p.strength, size: 2, cards: p.cards });
    }
  });

  for (const s of singles) {
    nonBombs.push({ type: "single", strength: s.strength, size: 1, cards: s.cards });
  }

  // Remaining wilds act as flexible high level cards.
  if (wilds.length === 2) {
    nonBombs.push({ type: "pair", strength: 20, size: 2, cards: wilds.slice(), pureWild: true });
  } else if (wilds.length === 1) {
    nonBombs.push({ type: "single", strength: 20, size: 1, cards: wilds.slice(), pureWild: true });
  }
}

function scoreDecomposition(bombs, nonBombs, wildsLeft) {
  if (!bombs.length && !nonBombs.length) return -10000;
  let score = 0;

  for (const b of bombs) {
    score += 4;
    if (b.type === "jokerBomb") score -= 60;
    else if (b.type === "straightFlush") score -= 42 + b.strength * 0.25;
    else if (b.size <= 4) score -= 24 + b.strength * 0.25;
    else if (b.size === 5) score -= 34 + b.strength * 0.25;
    else score -= 46 + (b.size - 5) * 8 + b.strength * 0.25;
  }

  for (const g of nonBombs) {
    score += 16;
    if (g.type === "single") {
      if (g.strength >= 100) score -= 10;
      else if (g.strength >= 99) score -= 7;
      else if (g.strength >= 20) score -= 5;
      else if (g.strength >= 14) score -= 2;
      else if (g.strength < 13) score += (13 - g.strength) * 1.4;
    } else if (g.type === "pair") {
      if (g.strength >= 20) score -= 7;
      else if (g.strength >= 13) score -= 3;
      else if (g.strength < 12) score += (12 - g.strength) * 0.6;
    } else if (g.type === "triple") {
      if (g.strength >= 13) score -= 3;
      else if (g.strength < 12) score += (12 - g.strength) * 0.35;
    } else {
      // Straight, fullHouse, tube, plate shed 5-6 cards in 1 turn.
      score += Math.max(0, 12 - g.strength) * 0.2;
    }
  }

  score -= wildsLeft * 12;
  return score;
}

function runDecompositionVariant(cards, level, { sfFirst, useWildForBomb, useWildForStraight, sequenceFirst }) {
  const { byRank, wilds, bj, rj } = cloneBuckets(cards, level);
  const bombs = [];
  const nonBombs = [];

  if (bj.length === 2 && rj.length === 2) {
    bombs.push({
      type: "jokerBomb",
      strength: 100000,
      size: 4,
      cards: [...bj.splice(0, 2), ...rj.splice(0, 2)],
    });
  }

  if (sfFirst) {
    extractNaturalStraightFlushes(byRank, bombs);
    extractNaturalBombs(byRank, level, bombs);
  } else {
    extractNaturalBombs(byRank, level, bombs);
    extractNaturalStraightFlushes(byRank, bombs);
  }

  if (useWildForBomb) {
    extractWildStraightFlushes(byRank, wilds, bombs);
    upgradeBombsWithWilds(byRank, wilds, level, bombs);
  }

  if (sequenceFirst) {
    extractPlates(byRank, level, nonBombs);
    extractTubes(byRank, level, nonBombs);
    extractStraights(byRank, wilds, useWildForStraight, level, nonBombs);
    extractSetsAndFullHouses(byRank, bj, rj, wilds, level, nonBombs);
  } else {
    extractPlates(byRank, level, nonBombs);
    extractSetsAndFullHouses(byRank, bj, rj, wilds, level, nonBombs);
  }

  const wildsLeft = wilds.length;
  const score = scoreDecomposition(bombs, nonBombs, wildsLeft);
  return {
    bombs,
    nonBombs,
    wildsLeft,
    turns: bombs.length + nonBombs.length,
    score,
  };
}

function decomposeHand(hand, level) {
  if (!hand.length) {
    return { bombs: [], nonBombs: [], wildsLeft: 0, turns: 0, score: -10000 };
  }
  const hasWild = hand.some((c) => isWild(c, level));
  const variants = [
    { sfFirst: false, useWildForBomb: false, useWildForStraight: false, sequenceFirst: true },
    { sfFirst: true, useWildForBomb: false, useWildForStraight: false, sequenceFirst: true },
    { sfFirst: false, useWildForBomb: false, useWildForStraight: false, sequenceFirst: false },
  ];
  if (hasWild) {
    variants.push(
      { sfFirst: false, useWildForBomb: true, useWildForStraight: false, sequenceFirst: true },
      { sfFirst: true, useWildForBomb: true, useWildForStraight: false, sequenceFirst: true },
      { sfFirst: false, useWildForBomb: false, useWildForStraight: true, sequenceFirst: true }
    );
  }
  let best = null;
  for (const variant of variants) {
    const result = runDecompositionVariant(hand, level, variant);
    if (!best || result.score < best.score) best = result;
  }
  return best;
}

function deduplicatePlays(plays, level) {
  const seen = new Set();
  const out = [];
  for (const play of plays) {
    const sig = play.cards
      .map((c) => (isWild(c, level) ? "W" : `${c.rank}${c.suit || ""}`))
      .sort()
      .join(".");
    const key = `${play.interpretation.type}:${play.interpretation.strength}:${play.cards.length}:${sig}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(play);
  }
  return out;
}

function remainingAfter(hand, playedCards) {
  const ids = new Set(playedCards.map((c) => c.id));
  return hand.filter((c) => !ids.has(c.id));
}

function wildsIn(cards, level) {
  let count = 0;
  for (const c of cards) {
    if (isWild(c, level)) count += 1;
  }
  return count;
}

function choosePlay(hand, level, current, legalPlaysFn, analyzeFn, options = {}) {
  const {
    partnerWinning = false,
    leading = !current,
    partnerCount = 27,
    partnerFinished = false,
    lastPlayerCount = 27,
    minOpponentCount = 27,
    nextOpponentCount = 27,
    allowSmartPass = false,
  } = options;

  const rawPlays = legalPlaysFn(hand, level, leading ? null : current);
  if (!rawPlays.length) return null;

  // Always play a move that empties our hand immediately.
  const finish = rawPlays.find((p) => p.cards.length === hand.length);
  if (finish) return finish;

  // Respect partner's winning trick unless an opponent behind us is about to win on a very weak play.
  if (partnerWinning && !leading && current) {
    if (partnerFinished || partnerCount === 0) return null;
    if (!allowSmartPass) return null;
    const danger = nextOpponentCount <= 3 && !current.bomb && current.strength <= 10;
    if (!danger) return null;
  }

  const plays = deduplicatePlays(rawPlays, level);
  const base = decomposeHand(hand, level);

  const critical = lastPlayerCount <= 2 || minOpponentCount <= 2;
  const urgent = lastPlayerCount <= 5 || minOpponentCount <= 4;
  const lateGame = hand.length <= 8;

  let best = null;

  for (const play of plays) {
    const interp = play.interpretation;
    const rem = remainingAfter(hand, play.cards);
    const remDecomp = decomposeHand(rem, level);
    const delta = remDecomp.score - base.score;
    const wildsUsed = wildsIn(play.cards, level);
    const oneTurnLeft = rem.length > 0 && remDecomp.turns === 1 && analyzeFn(rem, level).length > 0;

    let score = delta;

    if (leading) {
      if (oneTurnLeft && (interp.bomb || interp.strength >= 20)) {
        score -= 500;
      }

      if (interp.bomb) {
        score += 45 + (interp.bombPower || 0) * 0.002;
      } else {
        if (play.cards.length >= 6) score -= 18;
        else if (play.cards.length === 5) score -= 15;
        else if (play.cards.length === 3) score -= 9;
        else if (play.cards.length === 2) score -= 6;

        const strengthWeight = play.cards.length >= 5 ? 0.55 : 0.85;
        score += interp.strength * strengthWeight;
      }

      if (!interp.bomb) {
        score += wildsUsed * (lateGame ? 8 : 28);
      }

      // Feed a partner who is close to going out.
      if (!partnerFinished && partnerCount > 0 && partnerCount <= 5 && !interp.bomb) {
        if (partnerCount === 1 && interp.type === "single" && interp.strength <= 11) score -= 35;
        else if (partnerCount === 2 && interp.type === "pair" && interp.strength <= 11) score -= 30;
        else if (partnerCount === 3 && interp.type === "triple" && interp.strength <= 11) score -= 25;
        else if (partnerCount === 5 && play.cards.length === 5 && interp.strength <= 11) score -= 20;
      }

      // Guard against an opponent who is almost out.
      if (!interp.bomb) {
        if (nextOpponentCount === 1 || minOpponentCount === 1) {
          if (interp.type === "single" && interp.strength < 14) score += 45;
          else if (play.cards.length >= 2) score -= 12;
          else if (interp.type === "single" && interp.strength >= 14) score -= 8;
        } else if (nextOpponentCount === 2 || minOpponentCount === 2) {
          if (interp.type === "pair" && interp.strength < 13) score += 25;
        }
      }
    } else {
      // Following an existing trick.
      if (partnerWinning) {
        // Only reached when partner's weak play is threatened by a <=3 card opponent behind us.
        if (interp.bomb || wildsUsed > 0 || interp.strength < 13) continue;
        if (remDecomp.bombs.length < base.bombs.length) continue;
      }

      if (oneTurnLeft) {
        score -= 400;
      }

      if (interp.bomb) {
        score += 36 + (interp.bombPower || 0) * 0.004;
      } else {
        const strengthWeight = critical && play.cards.length <= 2 ? 0.25 : 0.75;
        score += interp.strength * strengthWeight;
        if (critical && play.cards.length <= 2 && interp.strength >= 14) score -= 10;
      }

      if (!interp.bomb) {
        score += wildsUsed * (urgent || lateGame ? 8 : 26);
      }
    }

    if (!best || score < best.score) {
      best = { play, score, delta, remDecomp, wildsUsed, oneTurnLeft };
    }
  }

  if (!best) return null;

  if (!leading && allowSmartPass && !best.oneTurnLeft) {
    const interp = best.play.interpretation;
    if (interp.bomb) {
      const bigTrick = (current?.size || 0) >= 5 || current?.bomb;
      const midOrLateOpp = lastPlayerCount <= 10 || minOpponentCount <= 8;
      const worthBombing =
        critical ||
        (urgent && interp.type !== "jokerBomb") ||
        (bigTrick && midOrLateOpp && (base.bombs.length >= 2 || lateGame)) ||
        (lateGame && base.turns <= 3);
      if (!worthBombing) return null;
    } else {
      // Don't break a bomb just to make a non-bomb follow unless critical.
      if (best.remDecomp.bombs.length < base.bombs.length && !critical) return null;
      // Don't tear apart a straight/plate or burn a wild early on a cheap trick.
      if (best.delta > 28 && !urgent && !lateGame) return null;
      if (best.wildsUsed > 0 && best.delta > 12 && !urgent && !lateGame) return null;
      if (interp.strength >= 99 && (current?.strength || 0) <= 10 && !urgent && hand.length > 10) {
        return null;
      }
    }
  }

  return best.play;
}

function chooseReturnCard(hand, level, canReturnFn) {
  const legal = hand.filter((c) => canReturnFn(c, level));
  const pool = legal.length ? legal : [...hand];
  if (!pool.length) return null;
  let best = null;
  for (const card of pool) {
    const rem = hand.filter((c) => c.id !== card.id);
    const score = decomposeHand(rem, level).score + rankStrength(card.rank, level) * 0.8;
    if (!best || score < best.score) best = { card, score };
  }
  return best.card;
}

module.exports = {
  decomposeHand,
  choosePlay,
  chooseReturnCard,
};
