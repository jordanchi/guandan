"use strict";

const { isJoker, isWild, rankStrength } = require("./cards");

const BOT_DIFFICULTIES = ["easy", "medium", "hard"];

function normalizeDifficulty(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "easy" || raw === "hard") return raw;
  return "medium";
}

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

// =========================================================================
// Public Card Counting & Boss-Card Tracking (100% public info, zero peeking)
// =========================================================================

function buildPublicTracker(hand, level, options = {}) {
  const {
    playedCards = [],
    seatCounts = null,
    mySeat = null,
    publicTribute = [],
  } = options;

  // Full double-deck counts: 2 RJ, 2 BJ, 8 of each rank 2..14 (with 2 wild heart level cards).
  const unseenByRank = new Map();
  for (let r = 2; r <= 14; r++) {
    unseenByRank.set(r, r === level ? 6 : 8);
  }
  let unseenWilds = 2;
  let unseenBJ = 2;
  let unseenRJ = 2;

  const seenIds = new Set();
  const markSeen = (card) => {
    if (!card) return;
    if (card.id) {
      if (seenIds.has(card.id)) return;
      seenIds.add(card.id);
    }
    if (card.rank === "RJ") unseenRJ = Math.max(0, unseenRJ - 1);
    else if (card.rank === "BJ") unseenBJ = Math.max(0, unseenBJ - 1);
    else if (isWild(card, level)) unseenWilds = Math.max(0, unseenWilds - 1);
    else if (typeof card.rank === "number" && unseenByRank.has(card.rank)) {
      unseenByRank.set(card.rank, Math.max(0, unseenByRank.get(card.rank) - 1));
    }
  };

  for (const c of playedCards) markSeen(c);
  for (const c of hand) markSeen(c);

  // Track publicly revealed tribute/return cards that haven't been played yet.
  const playedIds = new Set(playedCards.map((c) => c && c.id).filter(Boolean));
  const knownSeatCards = new Map();
  for (const ex of publicTribute || []) {
    if (ex.tribute && ex.to != null && (!ex.tribute.id || !playedIds.has(ex.tribute.id))) {
      if (!knownSeatCards.has(ex.to)) knownSeatCards.set(ex.to, []);
      knownSeatCards.get(ex.to).push(ex.tribute);
    }
    if (ex.returned && ex.from != null && (!ex.returned.id || !playedIds.has(ex.returned.id))) {
      if (!knownSeatCards.has(ex.from)) knownSeatCards.set(ex.from, []);
      knownSeatCards.get(ex.from).push(ex.returned);
    }
  }

  let maxOppCount = 27;
  let totalUnseen = unseenBJ + unseenRJ + unseenWilds;
  for (let r = 2; r <= 14; r++) totalUnseen += unseenByRank.get(r);

  if (Array.isArray(seatCounts) && mySeat != null) {
    const myTeam = mySeat % 2;
    let m = 0;
    for (let s = 0; s < 4; s++) {
      if (s % 2 !== myTeam) m = Math.max(m, seatCounts[s] || 0);
    }
    maxOppCount = m;
  }

  // Estimate opponent bomb threat (0..1) purely from unseen card density & opponent hand sizes.
  let oppBombThreat = 0;
  if (maxOppCount >= 4) {
    let fourClusters = 0;
    for (let r = 2; r <= 14; r++) {
      const avail = unseenByRank.get(r) + unseenWilds;
      if (avail >= 4) fourClusters += avail >= 6 ? 1.5 : 0.5;
    }
    if (unseenBJ === 2 && unseenRJ === 2) fourClusters += 2;
    oppBombThreat = Math.min(1, (fourClusters / 10) * Math.min(1, maxOppCount / 14));
  }

  // Highest unseen single strength (used for fast boss checks).
  let highestUnseenSingle = 0;
  if (unseenRJ > 0) highestUnseenSingle = 100;
  else if (unseenBJ > 0) highestUnseenSingle = 99;
  else if (unseenByRank.get(level) + unseenWilds > 0) highestUnseenSingle = 20;
  else {
    for (let r = 14; r >= 2; r--) {
      if (r !== level && unseenByRank.get(r) > 0) {
        highestUnseenSingle = r;
        break;
      }
    }
  }

  // Highest unseen pair strength.
  let highestUnseenPair = 0;
  if (unseenRJ >= 2) highestUnseenPair = 100;
  else if (unseenBJ >= 2) highestUnseenPair = 99;
  else if (unseenByRank.get(level) + unseenWilds >= 2) highestUnseenPair = 20;
  else {
    for (let r = 14; r >= 2; r--) {
      if (r !== level && unseenByRank.get(r) + unseenWilds >= 2) {
        highestUnseenPair = r;
        break;
      }
    }
  }

  // Highest unseen triple strength.
  let highestUnseenTriple = 0;
  if (unseenByRank.get(level) + unseenWilds >= 3) highestUnseenTriple = 20;
  else {
    for (let r = 14; r >= 2; r--) {
      if (r !== level && unseenByRank.get(r) + unseenWilds >= 3) {
        highestUnseenTriple = r;
        break;
      }
    }
  }

  // Check if opponents can possibly beat a given bomb power.
  const canUnseenJokerBomb = unseenBJ === 2 && unseenRJ === 2 && maxOppCount >= 4;
  let maxUnseenBombSize = 0;
  if (maxOppCount >= 4) {
    for (let r = 2; r <= 14; r++) {
      const possible = Math.min(maxOppCount, unseenByRank.get(r) + unseenWilds);
      if (possible > maxUnseenBombSize) maxUnseenBombSize = possible;
    }
  }

  return {
    level,
    unseenByRank,
    unseenWilds,
    unseenBJ,
    unseenRJ,
    totalUnseen,
    maxOppCount,
    oppBombThreat,
    knownSeatCards,
    highestUnseenSingle,
    highestUnseenPair,
    highestUnseenTriple,
    canUnseenJokerBomb,
    maxUnseenBombSize,
  };
}

function isBossPlay(interp, tracker) {
  if (!interp || !tracker) return false;
  if (interp.type === "jokerBomb") return true;
  if (interp.type === "straightFlush") {
    if (tracker.maxOppCount < 5) return true;
    return !tracker.canUnseenJokerBomb && tracker.maxUnseenBombSize < 6 && interp.strength >= 12;
  }
  if (interp.type === "bomb") {
    const size = interp.size || 4;
    if (tracker.maxOppCount < 4) return true;
    if (size >= 6 && !tracker.canUnseenJokerBomb && tracker.maxUnseenBombSize <= size) return true;
    if (size >= 5 && tracker.maxOppCount < 5 && !tracker.canUnseenJokerBomb) return true;
    return size >= 6 && !tracker.canUnseenJokerBomb;
  }
  // For non-bomb plays, boss means unbeatable by any non-bomb of the same shape.
  switch (interp.type) {
    case "single":
      return interp.strength >= tracker.highestUnseenSingle;
    case "pair":
      return tracker.maxOppCount < 2 || interp.strength >= tracker.highestUnseenPair;
    case "triple":
    case "fullHouse":
      return tracker.maxOppCount < (interp.type === "fullHouse" ? 5 : 3) || interp.strength >= tracker.highestUnseenTriple;
    case "straight":
      return tracker.maxOppCount < 5 || interp.strength >= 14;
    case "tube":
    case "plate":
      return tracker.maxOppCount < 6 || interp.strength >= 14;
    default:
      return false;
  }
}

function normStrength(strength) {
  if (strength >= 100) return 17;
  if (strength >= 99) return 16;
  if (strength >= 20) return 15;
  return strength;
}

function holdLeadProb(interp, tracker) {
  if (!interp || !tracker) return 0;
  if (interp.bomb) {
    if (isBossPlay(interp, tracker)) return 0.99;
    return Math.max(0.55, 0.96 - tracker.oppBombThreat * 0.35);
  }
  if (isBossPlay(interp, tracker)) {
    return Math.max(0.65, 0.98 - tracker.oppBombThreat * 0.25);
  }
  const s = interp.strength;
  let higherUnits = 0;
  if (interp.type === "single") {
    if (s < 100) higherUnits += tracker.unseenRJ;
    if (s < 99) higherUnits += tracker.unseenBJ;
    if (s < 20) higherUnits += (tracker.unseenByRank.get(tracker.level) || 0) + tracker.unseenWilds;
    for (let r = 14; r >= 2; r--) {
      if (r !== tracker.level && r > s) higherUnits += tracker.unseenByRank.get(r) || 0;
    }
    return Math.max(0, Math.exp(-higherUnits * 0.28) * (1 - tracker.oppBombThreat * 0.2));
  }
  if (interp.type === "pair") {
    if (s < 100 && tracker.unseenRJ >= 2) higherUnits += 1;
    if (s < 99 && tracker.unseenBJ >= 2) higherUnits += 1;
    if (s < 20) {
      const cnt = (tracker.unseenByRank.get(tracker.level) || 0) + tracker.unseenWilds;
      if (cnt >= 2) higherUnits += Math.floor(cnt / 2);
    }
    for (let r = 14; r >= 2; r--) {
      if (r !== tracker.level && r > s) {
        const cnt = tracker.unseenByRank.get(r) || 0;
        if (cnt >= 2) higherUnits += Math.floor(cnt / 2);
      }
    }
    return Math.max(0, Math.exp(-higherUnits * 0.38) * (1 - tracker.oppBombThreat * 0.2));
  }
  if (interp.type === "triple" || interp.type === "fullHouse") {
    if (s < 20 && (tracker.unseenByRank.get(tracker.level) || 0) + tracker.unseenWilds >= 3) {
      higherUnits += 1.5;
    }
    for (let r = 14; r >= 2; r--) {
      if (r !== tracker.level && r > s) {
        const cnt = tracker.unseenByRank.get(r) || 0;
        if (cnt >= 3) higherUnits += 1;
      }
    }
    const baseProb = Math.exp(-higherUnits * 0.45);
    return Math.max(0, (interp.type === "fullHouse" ? Math.min(0.95, baseProb + 0.15) : baseProb) * (1 - tracker.oppBombThreat * 0.2));
  }
  if (interp.type === "straight" || interp.type === "tube" || interp.type === "plate") {
    const gap = Math.max(0, 14 - s);
    return Math.max(0.1, Math.exp(-gap * 0.28) * (1 - tracker.oppBombThreat * 0.22));
  }
  return 0.1;
}

// =========================================================================
// Shared Hand Decomposition Helpers
// =========================================================================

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
            bomb: true,
            cards: used,
          });
          found = true;
          break;
        }
      }
    }
  }
}

function extractWildStraightFlushes(byRank, wilds, bombs, { allowTwoWilds = false } = {}) {
  if (!wilds.length) return;
  let improved = true;
  while (improved && wilds.length) {
    improved = false;
    let best = null;
    const maxMiss = allowTwoWilds ? Math.min(2, wilds.length) : 1;
    for (const suit of ["S", "H", "D", "C"]) {
      for (const window of STRAIGHT_WINDOWS) {
        const ranks = windowRanks(window);
        const missing = ranks.filter((r) => !byRank.get(r).some((c) => c.suit === suit));
        if (missing.length >= 1 && missing.length <= maxMiss) {
          const high = windowHigh(window);
          const quality = high - missing.length * 15;
          if (!best || quality > best.quality) best = { suit, ranks, missing, high, quality };
        }
      }
    }
    if (best) {
      const missSet = new Set(best.missing);
      const used = [];
      for (const r of best.ranks) {
        if (missSet.has(r)) used.push(wilds.pop());
        else used.push(popOneOfRank(byRank, r, best.suit));
      }
      bombs.push({
        type: "straightFlush",
        strength: best.high,
        size: 5,
        bomb: true,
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
        bomb: true,
        cards,
      });
    }
  }
}

function upgradeBombsWithWilds(byRank, wilds, level, bombs, { preferBigBomb = false } = {}) {
  if (!wilds.length) return;
  if (preferBigBomb && bombs.length) {
    const naturalBombs = bombs.filter((b) => b.type === "bomb");
    naturalBombs.sort((a, b) => b.size - a.size || b.strength - a.strength);
    while (wilds.length && naturalBombs.length) {
      naturalBombs[0].cards.push(wilds.pop());
      naturalBombs[0].size += 1;
    }
  }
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
      bomb: true,
      cards,
    });
  }
  if (wilds.length && bombs.length) {
    const naturalBombs = bombs.filter((b) => b.type === "bomb");
    naturalBombs.sort((a, b) => b.size - a.size || b.strength - a.strength);
    if (naturalBombs.length && naturalBombs[0].size >= 4) {
      naturalBombs[0].cards.push(wilds.pop());
      naturalBombs[0].size += 1;
    }
  }
}

function extractPlates(byRank, wilds, allowWild, level, nonBombs) {
  let found = true;
  while (found) {
    found = false;
    let best = null;
    for (const window of PLATE_WINDOWS) {
      const ranks = windowRanks(window);
      if (ranks.includes(level)) continue;
      let missing = 0;
      for (const r of ranks) missing += Math.max(0, 3 - byRank.get(r).length);
      if (missing > (allowWild ? Math.min(1, wilds.length) : 0)) continue;
      const clean = ranks.reduce((acc, r) => acc + (byRank.get(r).length === 3 ? 3 : 0), 0) - missing * 3;
      if (!best || clean > best.clean) best = { window, ranks, clean };
    }
    if (best) {
      const used = [];
      for (const r of best.ranks) {
        const take = Math.min(3, byRank.get(r).length);
        used.push(...byRank.get(r).splice(0, take));
        for (let k = take; k < 3; k++) used.push(wilds.pop());
      }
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

function extractTubes(byRank, wilds, allowWild, level, nonBombs) {
  let found = true;
  while (found) {
    found = false;
    let best = null;
    for (const window of TUBE_WINDOWS) {
      const ranks = windowRanks(window);
      if (ranks.includes(level)) continue;
      let missing = 0;
      for (const r of ranks) missing += Math.max(0, 2 - byRank.get(r).length);
      if (missing > (allowWild ? Math.min(1, wilds.length) : 0)) continue;
      const score =
        ranks.reduce((acc, r) => {
          const len = byRank.get(r).length;
          return acc + (len === 2 ? 3 : len === 1 ? 1 : len === 0 ? -3 : -2);
        }, 0) - missing * 3;
      if (score >= 1 && (!best || score > best.score)) {
        best = { window, ranks, score };
      }
    }
    if (best) {
      const used = [];
      for (const r of best.ranks) {
        const take = Math.min(2, byRank.get(r).length);
        used.push(...byRank.get(r).splice(0, take));
        for (let k = take; k < 2; k++) used.push(wilds.pop());
      }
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

function extractStraights(byRank, wilds, allowWild, level, nonBombs, { minScore = 4 } = {}) {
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
      if (score >= minScore && (!best || score > best.score)) {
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

function extractSetsAndFullHouses(
  byRank,
  bj,
  rj,
  wilds,
  level,
  nonBombs,
  { pairWildForFullHouse = false, maxFullHousePair = 13 } = {}
) {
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

  // Hard AI option: promote a strong pair + wild into a triple when we have weak pairs to dump in a full house.
  if (pairWildForFullHouse && wilds.length > 0 && pairs.length >= 2) {
    const nonJokerPairs = pairs
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => typeof p.rank === "number" && p.rank !== level && p.strength <= 14);
    if (nonJokerPairs.length >= 2) {
      nonJokerPairs.sort((a, b) => b.p.strength - a.p.strength);
      const chosen = nonJokerPairs[0];
      pairs.splice(chosen.idx, 1);
      triples.push({
        rank: chosen.p.rank,
        strength: chosen.p.strength,
        cards: [...chosen.p.cards, wilds.pop()],
      });
    }
  }

  triples.sort((a, b) => a.strength - b.strength);
  pairs.sort((a, b) => a.strength - b.strength);
  const usedPairs = new Set();
  for (const t of triples) {
    const pairIdx = pairs.findIndex((p, idx) => !usedPairs.has(idx) && p.strength <= maxFullHousePair);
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
      score += Math.max(0, 12 - g.strength) * 0.2;
    }
  }

  score -= wildsLeft * 12;
  return score;
}

function scoreDecompositionHard(bombs, nonBombs, wildsLeft, tracker) {
  if (!bombs.length && !nonBombs.length) return { score: -10000, losingTurns: 0, bossCount: 0, bigCombos: 0 };
  let score = 0;
  let bossCount = 0;
  let nonBossTurns = 0;
  let bigCombos = 0;

  for (const b of bombs) {
    bossCount += 1;
    score += 3;
    if (b.type === "jokerBomb") score -= 68;
    else if (b.type === "straightFlush") score -= 48 + b.strength * 0.3;
    else if (b.size <= 4) score -= 26 + b.strength * 0.28;
    else if (b.size === 5) score -= 38 + b.strength * 0.28;
    else score -= 50 + (b.size - 5) * 9 + b.strength * 0.28;
  }

  for (const g of nonBombs) {
    const boss = isBossPlay(g, tracker);
    if (g.size >= 5) bigCombos += 1;
    if (boss) {
      bossCount += 1;
      score += 8;
      if (g.type === "single") score -= 11;
      else if (g.type === "pair") score -= 12;
      else score -= 14;
    } else {
      nonBossTurns += 1;
      score += 17;
      if (g.type === "single") {
        if (g.strength >= 99) score -= 8;
        else if (g.strength >= 20) score -= 5.5;
        else if (g.strength >= 14) score -= 2.5;
        else if (g.strength < 13) score += (13 - g.strength) * 1.45;
      } else if (g.type === "pair") {
        if (g.strength >= 20) score -= 7.5;
        else if (g.strength >= 13) score -= 3.5;
        else if (g.strength < 12) score += (12 - g.strength) * 0.65;
      } else if (g.type === "triple") {
        if (g.strength >= 13) score -= 3.5;
        else if (g.strength < 12) score += (12 - g.strength) * 0.4;
      } else {
        score -= 2;
        score += Math.max(0, 12 - g.strength) * 0.18;
      }
    }
  }

  const losingTurns = Math.max(0, nonBossTurns - bossCount);
  score += losingTurns * 3.5;
  score -= wildsLeft * 13;
  return { score, losingTurns, bossCount, bigCombos };
}

function runDecompositionVariant(cards, level, variant, tracker = null) {
  const {
    sfFirst = false,
    useWildForBomb = false,
    preferBigBomb = false,
    allowTwoWildsSF = false,
    useWildForStraight = false,
    useWildForTubePlate = false,
    pairWildForFullHouse = false,
    maxFullHousePair = 13,
    straightMinScore = 4,
    sequenceFirst = true,
  } = variant;

  const { byRank, wilds, bj, rj } = cloneBuckets(cards, level);
  const bombs = [];
  const nonBombs = [];

  if (bj.length === 2 && rj.length === 2) {
    bombs.push({
      type: "jokerBomb",
      strength: 100000,
      size: 4,
      bomb: true,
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
    extractWildStraightFlushes(byRank, wilds, bombs, { allowTwoWilds: allowTwoWildsSF });
    upgradeBombsWithWilds(byRank, wilds, level, bombs, { preferBigBomb });
  }

  if (sequenceFirst) {
    extractPlates(byRank, wilds, useWildForTubePlate, level, nonBombs);
    extractTubes(byRank, wilds, useWildForTubePlate, level, nonBombs);
    extractStraights(byRank, wilds, useWildForStraight, level, nonBombs, { minScore: straightMinScore });
    extractSetsAndFullHouses(byRank, bj, rj, wilds, level, nonBombs, {
      pairWildForFullHouse,
      maxFullHousePair,
    });
  } else {
    extractPlates(byRank, wilds, useWildForTubePlate, level, nonBombs);
    extractSetsAndFullHouses(byRank, bj, rj, wilds, level, nonBombs, {
      pairWildForFullHouse,
      maxFullHousePair,
    });
  }

  const wildsLeft = wilds.length;
  if (tracker) {
    const hard = scoreDecompositionHard(bombs, nonBombs, wildsLeft, tracker);
    return {
      bombs,
      nonBombs,
      wildsLeft,
      turns: bombs.length + nonBombs.length,
      losingTurns: hard.losingTurns,
      bossCount: hard.bossCount,
      bigCombos: hard.bigCombos,
      score: hard.score,
    };
  }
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

function decomposeHandHard(hand, level, tracker) {
  if (!hand.length) {
    return { bombs: [], nonBombs: [], wildsLeft: 0, turns: 0, losingTurns: 0, bossCount: 0, bigCombos: 0, score: -10000 };
  }
  let wildCount = 0;
  for (const c of hand) if (isWild(c, level)) wildCount += 1;
  const variants = [
    { sfFirst: false, sequenceFirst: true, maxFullHousePair: 13, straightMinScore: 4 },
    { sfFirst: false, sequenceFirst: true, maxFullHousePair: 11, straightMinScore: 10 },
    { sfFirst: true, sequenceFirst: true, maxFullHousePair: 13, straightMinScore: 4 },
    { sfFirst: false, sequenceFirst: false, maxFullHousePair: 13 },
    { sfFirst: false, sequenceFirst: true, maxFullHousePair: 20, straightMinScore: 10 },
  ];
  if (wildCount > 0) {
    variants.push(
      { sfFirst: false, useWildForBomb: true, sequenceFirst: true, maxFullHousePair: 13 },
      { sfFirst: true, useWildForBomb: true, preferBigBomb: true, allowTwoWildsSF: wildCount >= 2, sequenceFirst: true, maxFullHousePair: 13 },
      { sfFirst: false, useWildForStraight: true, sequenceFirst: true, maxFullHousePair: 13 },
      { sfFirst: false, useWildForTubePlate: true, sequenceFirst: true, maxFullHousePair: 13 },
      { sfFirst: false, pairWildForFullHouse: true, sequenceFirst: true, maxFullHousePair: 11 }
    );
  }
  let best = null;
  for (const variant of variants) {
    const result = runDecompositionVariant(hand, level, variant, tracker);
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

function cardsIdSig(cards) {
  return cards
    .map((c) => c.id)
    .sort()
    .join(",");
}

// =========================================================================
// EASY Bot (Casual, beatable, straightforward greedy moves)
// =========================================================================

function chooseEasyPlay(hand, level, current, rawPlays, options = {}) {
  const {
    partnerWinning = false,
    leading = !current,
    partnerCount = 27,
    partnerFinished = false,
  } = options;

  // Always finish if we can shed the entire hand in one move.
  const finish = rawPlays.find((p) => p.cards.length === hand.length);
  if (finish) return finish;

  if (partnerWinning && !leading && current) {
    if (partnerFinished || partnerCount === 0) return null;
    // Easy bots respect high partner plays, but sometimes unnecessarily overtake weak ones.
    if (current.bomb || current.strength >= 11) return null;
  }

  const plays = deduplicatePlays(rawPlays, level);

  if (leading) {
    // Casual greedy lead: prefers low singles/pairs without protecting combos.
    const nonBombs = plays.filter((p) => !p.interpretation.bomb);
    const pool = nonBombs.length ? nonBombs : plays;
    pool.sort((a, b) => {
      const aSmall = a.cards.length <= 2 ? 0 : 1;
      const bSmall = b.cards.length <= 2 ? 0 : 1;
      if (aSmall !== bSmall) return aSmall - bSmall;
      if (a.interpretation.strength !== b.interpretation.strength) {
        return a.interpretation.strength - b.interpretation.strength;
      }
      return a.cards.length - b.cards.length;
    });
    return pool[0];
  }

  // Following: pick lowest-strength non-bomb beat blindly (breaks combos / uses wilds casually).
  const nonBombs = plays.filter((p) => !p.interpretation.bomb);
  if (nonBombs.length) {
    nonBombs.sort((a, b) => {
      if (a.interpretation.strength !== b.interpretation.strength) {
        return a.interpretation.strength - b.interpretation.strength;
      }
      return a.cards.length - b.cards.length;
    });
    // Occasionally pass on very high singles/pairs early, otherwise greedily follow.
    const pick = nonBombs[0];
    if (partnerWinning && pick.interpretation.strength >= 14) return null;
    if (pick.interpretation.strength >= 99 && hand.length > 16 && (current?.strength || 0) <= 10) {
      return null;
    }
    return pick;
  }

  // Only bombs available: crude bomb usage (uses 4-bombs freely on >=12 or when hand is mid-sized).
  const bombs = plays.filter((p) => p.interpretation.bomb);
  if (bombs.length && !partnerWinning) {
    bombs.sort((a, b) => (a.interpretation.bombPower || 0) - (b.interpretation.bombPower || 0));
    const smallBomb = bombs[0];
    if (
      (smallBomb.interpretation.size <= 4 && (current?.strength >= 12 || (current?.size || 0) >= 5)) ||
      hand.length <= 8
    ) {
      return smallBomb;
    }
  }
  return null;
}

function chooseEasyReturnCard(hand, level, canReturnFn) {
  const legal = hand.filter((c) => canReturnFn(c, level));
  const pool = legal.length ? legal : [...hand];
  if (!pool.length) return null;
  pool.sort((a, b) => rankStrength(a.rank, level) - rankStrength(b.rank, level));
  return pool[0];
}

// =========================================================================
// HARD Bot: Exact Endgame Win-Out Planner + Public Card-Counting Strategy
// =========================================================================

function findGuaranteedWinOut(hand, level, current, leading, plays, legalPlaysFn, analyzeFn, tracker) {
  if (hand.length > 20) return null;

  // 1-turn finish already handled by caller. Check 2-turn guaranteed win-out first:
  // Play a boss or bomb now -> remaining cards form a single valid play -> unstoppable out!
  let bestTwoTurn = null;
  const controlCandidates = [];

  for (const play of plays) {
    const interp = play.interpretation;
    const rem = remainingAfter(hand, play.cards);
    if (!rem.length) return play;
    const isControl =
      interp.bomb ||
      (isBossPlay(interp, tracker) &&
        (tracker.oppBombThreat < 0.35 || (rem.length <= 2 && play.cards.length <= 2)));
    if (!isControl) continue;

    if (analyzeFn(rem, level).length > 0) {
      // Prefer non-bomb boss over bomb (saves bomb power / beats cleanly), or smallest bomb.
      // When leading with 2 groups where one is a 5+ card combo and the other is a single boss, only lead the single boss if bomb threat is low.
      if (leading && !interp.bomb && play.cards.length === 1 && rem.length >= 5 && tracker.oppBombThreat >= 0.25) {
        continue;
      }
      const cost = interp.bomb ? 100 + (interp.bombPower || 0) * 0.001 : normStrength(interp.strength);
      if (!bestTwoTurn || cost < bestTwoTurn.cost) {
        bestTwoTurn = { play, cost };
      }
    } else if (hand.length <= 14) {
      controlCandidates.push({ play, rem, interp });
    }
  }
  if (bestTwoTurn) return bestTwoTurn.play;

  // Multi-turn boss/bomb chain from decomposition (handles 3- and 4-turn guaranteed win-outs):
  // Requires AT MOST ONE non-boss group left AND low bomb risk (or all remaining control moves are bombs).
  if (hand.length <= 14) {
    let bestChain = null;
    for (const cand of controlCandidates) {
      const remDecomp = decomposeHandHard(cand.rem, level, tracker);
      const nonBossCount = remDecomp.turns - remDecomp.bossCount;
      if (remDecomp.turns <= 4 && nonBossCount <= 1) {
        const allSafe =
          tracker.oppBombThreat < 0.25 ||
          remDecomp.bombs.length >= Math.max(0, remDecomp.turns - 1);
        if (allSafe) {
          const cost =
            remDecomp.turns * 100 +
            (cand.interp.bomb ? 40 + (cand.interp.bombPower || 0) * 0.001 : normStrength(cand.interp.strength));
          if (!bestChain || cost < bestChain.cost) bestChain = { play: cand.play, cost };
        }
      }
    }
    if (bestChain) return bestChain.play;
  }

  // Exact 3-turn guaranteed win-out via legalPlaysFn (catches non-standard decompositions like splitting a pair/triple into a boss + straight).
  controlCandidates.sort((a, b) => {
    const aBomb = a.interp.bomb ? 1 : 0;
    const bBomb = b.interp.bomb ? 1 : 0;
    if (aBomb !== bBomb) return aBomb - bBomb;
    return b.play.cards.length - a.play.cards.length;
  });
  const bounded = controlCandidates.slice(0, 10);
  for (const step1 of bounded) {
    const nextLeads = deduplicatePlays(legalPlaysFn(step1.rem, level, null), level);
    for (const p2 of nextLeads) {
      const i2 = p2.interpretation;
      const isControl2 = i2.bomb || isBossPlay(i2, tracker);
      if (!isControl2) continue;
      const rem2 = remainingAfter(step1.rem, p2.cards);
      if (rem2.length > 0 && analyzeFn(rem2, level).length > 0) {
        return step1.play;
      }
    }
  }

  return null;
}

function pruneHardCandidates(plays, baseDecomp, tracker) {
  if (plays.length <= 55) return plays;
  const nativeSigs = new Set();
  for (const g of [...baseDecomp.bombs, ...baseDecomp.nonBombs]) {
    nativeSigs.add(cardsIdSig(g.cards));
  }

  const kept = new Map();
  const add = (p) => {
    const k = `${p.interpretation.type}:${p.interpretation.strength}:${cardsIdSig(p.cards)}`;
    if (!kept.has(k)) kept.set(k, p);
  };

  const byType = new Map();
  for (const p of plays) {
    if (nativeSigs.has(cardsIdSig(p.cards)) || p.interpretation.bomb || isBossPlay(p.interpretation, tracker)) {
      add(p);
    }
    const tKey = `${p.interpretation.type}:${p.cards.length}`;
    if (!byType.has(tKey)) byType.set(tKey, []);
    byType.get(tKey).push(p);
  }

  for (const list of byType.values()) {
    list.sort((a, b) => a.interpretation.strength - b.interpretation.strength);
    // Keep lowest 4 and highest 3 of each combo shape for both cheap leads and high blocks.
    for (let i = 0; i < Math.min(4, list.length); i++) add(list[i]);
    for (let i = Math.max(0, list.length - 3); i < list.length; i++) add(list[i]);
  }

  return [...kept.values()].slice(0, 70);
}

function chooseHardPlay(hand, level, current, rawPlays, legalPlaysFn, analyzeFn, options = {}) {
  const {
    partnerWinning = false,
    leading = !current,
    partnerCount = 27,
    partnerFinished = false,
    lastPlayer = null,
    mySeat = null,
    lastPlayerCount = 27,
    minOpponentCount = 27,
    nextOpponentCount = 27,
    prevOpponentCount = 27,
    finishOrder = [],
    allowSmartPass = true,
  } = options;

  // Immediate 1-turn finish always wins.
  const finish = rawPlays.find((p) => p.cards.length === hand.length);
  if (finish) return finish;

  const tracker = buildPublicTracker(hand, level, options);
  const playsAll = deduplicatePlays(rawPlays, level);

  // Check exact multi-turn forced win-out before anything else.
  const forcedWin = findGuaranteedWinOut(
    hand,
    level,
    current,
    leading,
    playsAll,
    legalPlaysFn,
    analyzeFn,
    tracker
  );
  if (forcedWin) {
    // Respect partner if partner is winning and about to finish on their own (1-2 cards) or already finished (Jie Feng),
    // unless downwind opponent can stop them.
    if (
      !partnerWinning ||
      (partnerCount > 2 && !partnerFinished) ||
      nextOpponentCount <= 2
    ) {
      return forcedWin;
    }
  }

  // Seating geometry relative to me: prevSeat = 上家 (upwind opp), nextSeat = 下家 (downwind opp), partner = 对家.
  const prevOppSeat = mySeat != null ? (mySeat + 3) % 4 : null;
  const nextOppSeat = mySeat != null ? (mySeat + 1) % 4 : null;
  const downwindWinning = !leading && nextOppSeat != null && lastPlayer === nextOppSeat;
  const upwindWinning = !leading && prevOppSeat != null && lastPlayer === prevOppSeat;

  // Partnership discipline when partner holds the current winning trick.
  if (partnerWinning && !leading && current) {
    if (partnerFinished || partnerCount === 0) return null; // Free Jie Feng!
    if (partnerCount <= 4 && (current.strength >= 10 || current.size >= 2 || current.bomb)) return null;
    if (!allowSmartPass) return null;
    const oppThreatBehind =
      nextOpponentCount <= 4 &&
      !current.bomb &&
      !isBossPlay(current, tracker) &&
      current.strength <= 10;
    if (!oppThreatBehind) return null;
  }

  const base = decomposeHandHard(hand, level, tracker);
  const plays = pruneHardCandidates(playsAll, base, tracker);

  const nativeSigs = new Set();
  for (const g of [...base.bombs, ...base.nonBombs]) {
    nativeSigs.add(cardsIdSig(g.cards));
  }

  const noOneFinished = finishOrder.length === 0;
  const partnerGotFirst = finishOrder.length > 0 && mySeat != null && finishOrder[0] === (mySeat + 2) % 4;
  const oppGotFirst = finishOrder.length > 0 && mySeat != null && finishOrder[0] % 2 !== mySeat % 2;
  const supportRole = !partnerFinished && partnerCount > 0 && partnerCount <= Math.min(8, hand.length - 5);
  const attackerRole = partnerGotFirst || (!supportRole && (partnerFinished || hand.length <= partnerCount - 2));
  const critical = lastPlayerCount <= 2 || minOpponentCount <= 2;
  const urgent = lastPlayerCount <= 5 || minOpponentCount <= 4;
  const lateGame = hand.length <= 7 || base.turns <= 3;
  const partnerVeryLow = !partnerFinished && partnerCount > 0 && partnerCount <= 5;
  const downwindDangerous = nextOpponentCount <= 4;

  const scoredCandidates = [];

  for (const play of plays) {
    const interp = play.interpretation;
    const rem = remainingAfter(hand, play.cards);
    const remDecomp = decomposeHandHard(rem, level, tracker);
    const delta = remDecomp.score - base.score;
    const losingTurnDelta = remDecomp.losingTurns - base.losingTurns;
    const turnsReduced = base.turns - remDecomp.turns;
    const wildsUsed = wildsIn(play.cards, level);
    const isNative = nativeSigs.has(cardsIdSig(play.cards));
    const isBoss = isBossPlay(interp, tracker);
    const holdProb = holdLeadProb(interp, tracker);
    const nStr = normStrength(interp.strength);
    const oneTurnLeft = rem.length > 0 && remDecomp.turns === 1 && analyzeFn(rem, level).length > 0;
    const remNonBossCount = remDecomp.turns - remDecomp.bossCount;
    const hasBigFollowLead = (remDecomp.bigCombos || 0) > 0;

    // Core hand-value change: reward plays that cut turns cleanly & preserve intact groups.
    let score = leading
      ? delta - turnsReduced * 2.5
      : delta + losingTurnDelta * 5.0 - turnsReduced * 3.5;
    if (isNative) score -= leading ? 5 : 7;

    if (leading) {
      if (oneTurnLeft) {
        if (interp.bomb || isBoss) score -= 720;
        else if (holdProb >= 0.72) score -= 220;
        else score -= 60;
      }

      if (interp.bomb) {
        // Never lead a bomb onto an empty table unless it literally guarantees a 2-turn win-out.
        score += 56 + (interp.bombPower || 0) * 0.002;
        if (oneTurnLeft) score -= 200;
      } else {
        // Shed weak multi-card combos first (plates/tubes/straights/full houses), keeping high bosses/Jokers for control!
        if (play.cards.length >= 6) score -= 21;
        else if (play.cards.length === 5) score -= 18;
        else if (play.cards.length === 3) score -= 10;
        else if (play.cards.length === 2) score -= 6.5;

        // Preserve Jokers, Level cards, and boss singles/pairs when leading unless going out next turn.
        if (!oneTurnLeft) {
          if (interp.strength >= 100) score += 52;
          else if (interp.strength >= 99) score += 46;
          else if (interp.strength >= 20 && play.cards.length <= 2) score += 16;
          else if (isBoss && play.cards.length <= 2 && remNonBossCount > 1) score += 10;
        }

        const strengthWeight = play.cards.length >= 5 ? 0.55 : 0.85;
        score += nStr * strengthWeight;
      }

      if (!interp.bomb) {
        score += wildsUsed * (lateGame ? 8 : 30);
      }

      // Smart Partner Feeding (送牌): feed partner's exact remaining shape when downwind opponent won't snatch it first.
      if (partnerVeryLow && !interp.bomb) {
        const safeFromDownwind = nextOpponentCount > partnerCount || nextOpponentCount > 2;
        if (safeFromDownwind) {
          if (partnerCount === 1 && interp.type === "single" && interp.strength <= 11) score -= 42;
          else if (partnerCount === 2 && interp.type === "pair" && interp.strength <= 11) score -= 36;
          else if (partnerCount === 3 && interp.type === "triple" && interp.strength <= 11) score -= 28;
          else if (partnerCount === 5 && play.cards.length === 5 && interp.strength <= 11) score -= 24;
        }
      }

      // Downwind Blocking (顶牌): choke 下家 when they are low!
      if (!interp.bomb) {
        if (nextOpponentCount === 1 || minOpponentCount === 1) {
          if (interp.type === "single") {
            if (interp.strength < 13) score += 62;
            else if (isBoss || interp.strength >= 20) score -= 14;
            else if (interp.strength >= 14) score -= 10;
          } else if (play.cards.length >= 2) {
            score -= 18;
          }
        } else if (nextOpponentCount === 2 || minOpponentCount === 2) {
          if (interp.type === "pair" && interp.strength < 13) score += 36;
          else if (play.cards.length >= 3) score -= 12;
        }
      }
    } else {
      // Following an existing trick.
      if (partnerWinning) {
        if (interp.bomb || wildsUsed > 0 || interp.strength < 13) continue;
        if (remDecomp.bombs.length < base.bombs.length) continue;
        if (!isBoss && interp.strength < 14) continue;
      }

      if (oneTurnLeft) {
        score -= 600;
      }

      if (interp.bomb) {
        score += 36 + (interp.bombPower || 0) * 0.004;
        if (critical) score -= 46;
        else if (urgent && (noOneFinished || partnerGotFirst || oppGotFirst)) score -= 26;
        if (remNonBossCount <= 1 && remDecomp.turns <= 3) score -= 155;
        else if (remDecomp.losingTurns <= 1 && remDecomp.turns <= 3 && (urgent || (current?.size || 0) >= 5)) {
          score -= 40;
        }
        if ((current?.size || 0) >= 5 && hasBigFollowLead && base.bombs.length >= 2) score -= 16;
      } else {
        const strengthWeight = critical && play.cards.length <= 2 ? 0.35 : 1.15;
        score += nStr * strengthWeight;

        if (holdProb >= 0.75 && (hasBigFollowLead || lateGame || downwindWinning)) {
          score -= holdProb * 10;
        }

        if (downwindWinning && !partnerWinning && isNative && play.cards.length <= 2) {
          score -= lastPlayerCount <= 12 ? 10 : 5;
        }
        if (upwindWinning && (downwindDangerous || supportRole) && play.cards.length <= 2 && isNative) {
          if (interp.strength >= 13 && interp.strength <= 20) score -= 14;
          else if (interp.strength <= 10 && nextOpponentCount <= 5) score += 16;
        }
        if (critical && play.cards.length <= 2 && (isBoss || interp.strength >= 14)) {
          score -= 22;
        }
        if (play.cards.length >= 5 && !isNative) score += 10;
        if (isBoss && !critical && !lateGame && !downwindWinning && (current?.strength || 0) <= 10) {
          score += 14;
        }
      }

      if (!interp.bomb) {
        score += wildsUsed * (urgent || lateGame ? 10 : 34);
      }
    }

    scoredCandidates.push({
      play,
      score,
      delta,
      losingTurnDelta,
      turnsReduced,
      remDecomp,
      remNonBossCount,
      wildsUsed,
      oneTurnLeft,
      isNative,
      isBoss,
      holdProb,
      hasBigFollowLead,
    });
  }

  if (!scoredCandidates.length) return null;
  scoredCandidates.sort((a, b) => a.score - b.score);
  const best = scoredCandidates[0];

  if (best.oneTurnLeft) return best.play;

  // Disciplined Smart Pass when following: protect intact combos (pairs/triples/straights/bombs) cleanly!
  if (!leading && allowSmartPass && !best.oneTurnLeft) {
    const interp = best.play.interpretation;
    if (interp.bomb) {
      const bigTrick = (current?.size || 0) >= 5 || current?.bomb;
      const oppNearFirst = noOneFinished && (lastPlayerCount <= 5 || minOpponentCount <= 4);
      const raceForSweep = partnerGotFirst && minOpponentCount <= 6;
      const stopDoubleDown = oppGotFirst && lastPlayerCount <= 5;
      const unstoppableAfterBomb = best.remNonBossCount <= 1 && best.remDecomp.turns <= 3;
      const canRunOutSoon =
        best.remDecomp.losingTurns <= 1 &&
        best.remDecomp.turns <= 3 &&
        (bigTrick || lastPlayerCount <= 8 || downwindWinning);
      const midOrLateOpp = lastPlayerCount <= 10 || minOpponentCount <= 7;
      const worthBombing =
        critical ||
        unstoppableAfterBomb ||
        canRunOutSoon ||
        raceForSweep ||
        stopDoubleDown ||
        (oppNearFirst && interp.type !== "jokerBomb") ||
        (urgent && interp.type !== "jokerBomb") ||
        (bigTrick && midOrLateOpp && (base.bombs.length >= 2 || lateGame || best.hasBigFollowLead));
      if (!worthBombing) return null;
    } else {
      // Never break a bomb for a non-bomb follow unless critical.
      if (best.remDecomp.bombs.length < base.bombs.length && !critical) return null;
      // Combo Integrity early/mid game (>12 cards): never shatter intact pairs/triples/straights on cheap tricks;
      // in endgame (<=12 cards), fight actively for tempo (e.g. splitting AA to beat K and seize lead)!
      if (hand.length > 12 && !urgent) {
        const increasesTurns = best.remDecomp.turns > base.turns;
        const keepsSameTurns = best.remDecomp.turns >= base.turns;
        if (!best.isNative && increasesTurns) return null;
        if (!best.isNative && keepsSameTurns && best.delta > 1 && !downwindWinning) return null;
      }
      const maxDamage = hand.length <= 12 ? 26 : downwindWinning && lastPlayerCount <= 12 ? 22 : 16;
      if (best.delta > maxDamage && !urgent && !lateGame) return null;
      if (hand.length > 12 && best.losingTurnDelta >= 2 && !urgent && !downwindWinning) return null;
      if (best.wildsUsed > 0 && best.delta > 8 && !urgent && !lateGame) return null;
      if (
        interp.strength >= 99 &&
        (current?.strength || 0) <= 10 &&
        !urgent &&
        hand.length > 9 &&
        !(downwindWinning && lastPlayerCount <= 8)
      ) {
        return null;
      }
      if (
        best.isBoss &&
        interp.type === "single" &&
        (current?.strength || 0) <= 9 &&
        minOpponentCount > 11 &&
        hand.length > 13 &&
        best.losingTurnDelta > 0 &&
        !downwindWinning
      ) {
        return null;
      }
    }
  }

  return best.play;
}

// =========================================================================
// MEDIUM Bot (Default: solid GUA-6 tactical player)
// =========================================================================

function chooseMediumPlay(hand, level, current, rawPlays, analyzeFn, options = {}) {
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

  const finish = rawPlays.find((p) => p.cards.length === hand.length);
  if (finish) return finish;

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

      if (!partnerFinished && partnerCount > 0 && partnerCount <= 5 && !interp.bomb) {
        if (partnerCount === 1 && interp.type === "single" && interp.strength <= 11) score -= 35;
        else if (partnerCount === 2 && interp.type === "pair" && interp.strength <= 11) score -= 30;
        else if (partnerCount === 3 && interp.type === "triple" && interp.strength <= 11) score -= 25;
        else if (partnerCount === 5 && play.cards.length === 5 && interp.strength <= 11) score -= 20;
      }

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
      if (partnerWinning) {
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
      if (best.remDecomp.bombs.length < base.bombs.length && !critical) return null;
      if (best.delta > 28 && !urgent && !lateGame) return null;
      if (best.wildsUsed > 0 && best.delta > 12 && !urgent && !lateGame) return null;
      if (interp.strength >= 99 && (current?.strength || 0) <= 10 && !urgent && hand.length > 10) {
        return null;
      }
    }
  }

  return best.play;
}

// =========================================================================
// Unified Entry Points
// =========================================================================

function choosePlay(hand, level, current, legalPlaysFn, analyzeFn, options = {}) {
  const leading = options.leading ?? !current;
  const rawPlays = legalPlaysFn(hand, level, leading ? null : current);
  if (!rawPlays.length) return null;

  const difficulty = normalizeDifficulty(options.difficulty);
  if (difficulty === "easy") {
    return chooseEasyPlay(hand, level, current, rawPlays, { ...options, leading });
  }
  if (difficulty === "hard") {
    return chooseHardPlay(hand, level, current, rawPlays, legalPlaysFn, analyzeFn, {
      ...options,
      leading,
    });
  }
  return chooseMediumPlay(hand, level, current, rawPlays, analyzeFn, { ...options, leading });
}

function chooseHardReturnCard(hand, level, canReturnFn, options = {}) {
  const legal = hand.filter((c) => canReturnFn(c, level));
  const pool = legal.length ? legal : [...hand];
  if (!pool.length) return null;

  const tracker = buildPublicTracker(hand, level, options);
  const seenKey = new Set();
  let best = null;

  for (const card of pool) {
    const key = `${card.rank}:${card.suit}`;
    if (seenKey.has(key)) continue;
    seenKey.add(key);

    const rem = hand.filter((c) => c.id !== card.id);
    const decomp = decomposeHandHard(rem, level, tracker);
    // Prefer returning dead isolated cards; mildly avoid giving opponents middle straight connectors (6-8) or high 10s.
    const connectorPenalty = card.rank >= 6 && card.rank <= 8 ? 1.1 : 0;
    const score =
      decomp.score +
      decomp.losingTurns * 4 +
      rankStrength(card.rank, level) * 0.7 +
      connectorPenalty;
    if (!best || score < best.score) best = { card, score };
  }
  return best.card;
}

function chooseReturnCard(hand, level, canReturnFn, options = {}) {
  const difficulty = normalizeDifficulty(options.difficulty);
  if (difficulty === "easy") return chooseEasyReturnCard(hand, level, canReturnFn);
  if (difficulty === "hard") return chooseHardReturnCard(hand, level, canReturnFn, options);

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
  BOT_DIFFICULTIES,
  normalizeDifficulty,
  buildPublicTracker,
  isBossPlay,
  decomposeHand,
  decomposeHandHard,
  findGuaranteedWinOut,
  choosePlay,
  chooseReturnCard,
};
