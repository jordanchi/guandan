"use strict";

const {
  isJoker,
  isWild,
  rankStrength,
  levelLabel,
  RANK_LABEL,
} = require("./cards");
const { choosePlay, chooseReturnCard: pickSmartReturn } = require("./ai");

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

function faceRanks(card) {
  if (isJoker(card)) return [];
  if (card.rank === 14) return [1, 14];
  return [card.rank];
}

function splitCards(cards, level) {
  const wilds = [];
  const jokers = [];
  const naturals = [];
  for (const card of cards) {
    if (isJoker(card)) jokers.push(card);
    else if (isWild(card, level)) wilds.push(card);
    else naturals.push(card);
  }
  return { wilds, jokers, naturals };
}

function combo(type, strength, extra = {}) {
  return { type, strength, bomb: isBombType(type), ...extra };
}

function isBombType(type) {
  return type === "bomb" || type === "straightFlush" || type === "jokerBomb";
}

function bombPower(play) {
  if (play.type === "jokerBomb") return 100000;
  if (play.type === "straightFlush") return 5000 + play.strength;
  if (play.type === "bomb") {
    const n = play.size;
    if (n <= 4) return 1000 + play.strength;
    if (n === 5) return 2000 + play.strength;
    return 1000 * n + play.strength;
  }
  return 0;
}

function labelFor(play, level) {
  const rankName = (r) => {
    if (r === 1) return "A";
    if (r === 20) return levelLabel(level);
    if (r === 99) return "Black Joker";
    if (r === 100) return "Red Joker";
    return RANK_LABEL[r] || String(r);
  };
  switch (play.type) {
    case "single":
      return `Single ${rankName(play.strength)}`;
    case "pair":
      return `Pair of ${rankName(play.strength)}s`;
    case "triple":
      return `Triple ${rankName(play.strength)}s`;
    case "fullHouse":
      return `Full house ${rankName(play.strength)}s`;
    case "straight":
      return `Straight to ${rankName(play.strength)}`;
    case "tube":
      return `Tube to ${rankName(play.strength)}`;
    case "plate":
      return `Plate to ${rankName(play.strength)}`;
    case "bomb":
      return `${play.size}-card bomb of ${rankName(play.strength)}s`;
    case "straightFlush":
      return `Straight flush to ${rankName(play.strength)}`;
    case "jokerBomb":
      return "Joker bomb";
    default:
      return play.type;
  }
}

function uniqueByKey(plays) {
  const seen = new Set();
  const out = [];
  for (const play of plays) {
    const key = `${play.type}:${play.strength}:${play.size || play.cards?.length || 0}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(play);
  }
  return out;
}

function nOfKindPlays(cards, level) {
  const n = cards.length;
  if (n < 2 || n > 10) return [];
  const { wilds, jokers, naturals } = splitCards(cards, level);
  if (jokers.length) {
    if (n === 2 && jokers.length === 2 && wilds.length === 0 && naturals.length === 0) {
      if (jokers[0].rank === jokers[1].rank) {
        const strength = rankStrength(jokers[0].rank, level);
        return [combo("pair", strength, { size: 2 })];
      }
    }
    if (n === 4 && jokers.length === 4 && wilds.length === 0 && naturals.length === 0) {
      return [combo("jokerBomb", 100000, { size: 4 })];
    }
    return [];
  }
  if (naturals.length === 0) {
    // All wilds: they may stand for any non-joker rank, or remain level cards.
    const plays = [];
    for (let rank = 2; rank <= 14; rank++) {
      const strength = rankStrength(rank, level);
      if (n === 2) plays.push(combo("pair", strength, { size: 2, asRank: rank }));
      else if (n === 3) plays.push(combo("triple", strength, { size: 3, asRank: rank }));
      else plays.push(combo("bomb", strength, { size: n, asRank: rank }));
    }
    return plays;
  }
  const rank = naturals[0].rank;
  if (!naturals.every((c) => c.rank === rank)) return [];
  const strength = rankStrength(rank, level);
  if (n === 2) return [combo("pair", strength, { size: 2, asRank: rank })];
  if (n === 3) return [combo("triple", strength, { size: 3, asRank: rank })];
  return [combo("bomb", strength, { size: n, asRank: rank })];
}

function canFillGroups(cards, level, groups) {
  const { wilds, jokers, naturals } = splitCards(cards, level);
  if (jokers.length) return false;
  const need = groups.reduce((sum, g) => sum + g.count, 0);
  if (need !== cards.length) return false;
  const remaining = groups.map((g) => ({ rank: g.rank, left: g.count }));
  const used = new Array(naturals.length).fill(false);

  function assign(i) {
    if (i === naturals.length) {
      const missing = remaining.reduce((sum, g) => sum + g.left, 0);
      return missing === wilds.length;
    }
    const options = faceRanks(naturals[i]);
    for (const rank of options) {
      const group = remaining.find((g) => g.rank === rank && g.left > 0);
      if (!group) continue;
      group.left -= 1;
      used[i] = true;
      if (assign(i + 1)) return true;
      group.left += 1;
      used[i] = false;
    }
    return false;
  }

  return assign(0);
}

function sequenceStrength(window) {
  const high = window[window.length - 1];
  return high === 1 ? 14 : high;
}

function straightPlays(cards, level, flush) {
  if (cards.length !== 5) return [];
  if (cards.some(isJoker)) return [];
  const { naturals, wilds } = splitCards(cards, level);
  if (flush) {
    const suits = new Set(naturals.map((c) => c.suit));
    if (suits.size > 1) return [];
    if (suits.size === 0 && wilds.length !== 5) {
      // two wilds cannot make a five-card flush by themselves
    }
    if (naturals.length === 0) return [];
  }
  const plays = [];
  for (const window of STRAIGHT_WINDOWS) {
    const groups = window.map((rank) => ({ rank: rank === 1 ? 14 : rank, count: 1, seq: rank }));
    // Ace-low window uses rank 14 physically for the ace, sequence value 1.
    const physicalGroups = window.map((seq) => ({
      rank: seq === 1 ? 14 : seq,
      count: 1,
    }));
    if (canFillGroups(cards, level, physicalGroups)) {
      plays.push(
        combo(flush ? "straightFlush" : "straight", sequenceStrength(window), {
          size: 5,
          window,
        })
      );
    }
    void groups;
  }
  return uniqueByKey(plays);
}

function fullHousePlays(cards, level) {
  if (cards.length !== 5) return [];
  const plays = [];
  const jokers = cards.filter(isJoker);
  const nonJokers = cards.filter((c) => !isJoker(c));

  for (let triple = 2; triple <= 14; triple++) {
    for (let pair = 2; pair <= 14; pair++) {
      if (pair === triple) continue;
      if (
        canFillGroups(nonJokers, level, [
          { rank: triple, count: 3 },
          { rank: pair, count: 2 },
        ]) &&
        jokers.length === 0
      ) {
        plays.push(
          combo("fullHouse", rankStrength(triple, level), {
            size: 5,
            triple,
            pair,
          })
        );
      }
    }
    if (jokers.length === 2 && jokers[0].rank === jokers[1].rank) {
      if (canFillGroups(nonJokers, level, [{ rank: triple, count: 3 }])) {
        plays.push(
          combo("fullHouse", rankStrength(triple, level), {
            size: 5,
            triple,
            pair: jokers[0].rank,
          })
        );
      }
    }
  }
  return uniqueByKey(plays);
}

function tubePlays(cards, level) {
  if (cards.length !== 6) return [];
  const plays = [];
  for (const window of TUBE_WINDOWS) {
    const ranks = window.map((seq) => (seq === 1 ? 14 : seq));
    if (ranks.includes(level)) continue;
    const groups = ranks.map((rank) => ({ rank, count: 2 }));
    if (canFillGroups(cards, level, groups)) {
      plays.push(combo("tube", sequenceStrength(window), { size: 6, window }));
    }
  }
  return uniqueByKey(plays);
}

function platePlays(cards, level) {
  if (cards.length !== 6) return [];
  const plays = [];
  for (const window of PLATE_WINDOWS) {
    const ranks = window.map((seq) => (seq === 1 ? 14 : seq));
    if (ranks.includes(level)) continue;
    const groups = ranks.map((rank) => ({ rank, count: 3 }));
    if (canFillGroups(cards, level, groups)) {
      plays.push(combo("plate", sequenceStrength(window), { size: 6, window }));
    }
  }
  return uniqueByKey(plays);
}

function analyze(cards, level) {
  if (!cards.length) return [];
  const plays = [];
  if (cards.length === 1) {
    const card = cards[0];
    plays.push(
      combo("single", rankStrength(card.rank, level), {
        size: 1,
        asRank: card.rank,
      })
    );
  }
  plays.push(...nOfKindPlays(cards, level));
  plays.push(...fullHousePlays(cards, level));
  plays.push(...straightPlays(cards, level, false));
  plays.push(...straightPlays(cards, level, true));
  plays.push(...tubePlays(cards, level));
  plays.push(...platePlays(cards, level));
  return uniqueByKey(plays).map((play) => ({
    ...play,
    label: labelFor(play, level),
    bombPower: bombPower(play),
  }));
}

function beats(challenger, current) {
  if (!current) return true;
  if (challenger.type === "jokerBomb") return current.type !== "jokerBomb";
  if (current.type === "jokerBomb") return false;
  if (challenger.bomb && !current.bomb) return true;
  if (!challenger.bomb && current.bomb) return false;
  if (challenger.bomb && current.bomb) return challenger.bombPower > current.bombPower;
  if (challenger.type !== current.type) return false;
  if ((challenger.size || 0) !== (current.size || 0)) return false;
  return challenger.strength > current.strength;
}

function chooseInterpretation(cards, level, current) {
  const options = analyze(cards, level).filter((play) => beats(play, current));
  if (!options.length) return null;
  options.sort((a, b) => {
    if (!current) {
      if (a.bomb !== b.bomb) return a.bomb ? -1 : 1;
      if (a.bomb && b.bomb) return b.bombPower - a.bombPower;
      return b.strength - a.strength;
    }
    const aSame = a.type === current.type && !a.bomb ? 0 : 1;
    const bSame = b.type === current.type && !b.bomb ? 0 : 1;
    if (aSame !== bSame) return aSame - bSame;
    if (a.bomb !== b.bomb) return a.bomb ? 1 : -1;
    if (a.bomb && b.bomb) return a.bombPower - b.bombPower;
    return a.strength - b.strength;
  });
  return options[0];
}

function cardsKey(cards) {
  return cards
    .map((c) => c.id)
    .sort()
    .join(",");
}

function combinations(list, k, start = 0, prefix = [], out = []) {
  if (prefix.length === k) {
    out.push(prefix.slice());
    return out;
  }
  for (let i = start; i < list.length; i++) {
    prefix.push(list[i]);
    combinations(list, k, i + 1, prefix, out);
    prefix.pop();
  }
  return out;
}

function collectRankCards(hand, level, rank) {
  const naturals = [];
  const wilds = [];
  for (const card of hand) {
    if (isWild(card, level)) wilds.push(card);
    else if (!isJoker(card) && card.rank === rank) naturals.push(card);
  }
  return { naturals, wilds };
}

function takeForRank(hand, level, rank, count, used) {
  const { naturals, wilds } = collectRankCards(hand, level, rank);
  const availableNaturals = naturals.filter((c) => !used.has(c.id));
  const availableWilds = wilds.filter((c) => !used.has(c.id));
  const chosen = [];
  for (const card of availableNaturals) {
    if (chosen.length === count) break;
    chosen.push(card);
  }
  for (const card of availableWilds) {
    if (chosen.length === count) break;
    chosen.push(card);
  }
  return chosen.length === count ? chosen : null;
}

function generateCandidates(hand, level) {
  const found = new Map();
  const add = (cards) => {
    if (!cards || !cards.length) return;
    const key = cardsKey(cards);
    if (!found.has(key)) found.set(key, cards);
  };

  for (const card of hand) add([card]);

  const jokersBJ = hand.filter((c) => c.rank === "BJ");
  const jokersRJ = hand.filter((c) => c.rank === "RJ");
  if (jokersBJ.length >= 2) add(jokersBJ.slice(0, 2));
  if (jokersRJ.length >= 2) add(jokersRJ.slice(0, 2));
  if (jokersBJ.length + jokersRJ.length === 4) add([...jokersBJ, ...jokersRJ]);

  for (let rank = 2; rank <= 14; rank++) {
    for (let n = 2; n <= 10; n++) {
      const taken = takeForRank(hand, level, rank, n, new Set());
      if (taken) add(taken);
    }
  }

  // Straights and straight flushes
  for (const window of STRAIGHT_WINDOWS) {
    const ranks = window.map((seq) => (seq === 1 ? 14 : seq));
    const attempt = (flushSuit) => {
      const used = new Set();
      const picked = [];
      for (const rank of ranks) {
        const pool = hand.filter((c) => {
          if (used.has(c.id) || isJoker(c)) return false;
          if (flushSuit && !isWild(c, level) && c.suit !== flushSuit) return false;
          if (isWild(c, level)) return true;
          return c.rank === rank;
        });
        const natural = pool.find((c) => !isWild(c, level));
        const wild = pool.find((c) => isWild(c, level));
        const card = natural || wild;
        if (!card) return;
        used.add(card.id);
        picked.push(card);
      }
      add(picked);
    };
    attempt(null);
    for (const suit of ["S", "H", "D", "C"]) attempt(suit);
  }

  // Tubes and plates
  for (const window of TUBE_WINDOWS) {
    const ranks = window.map((seq) => (seq === 1 ? 14 : seq));
    if (ranks.includes(level)) continue;
    const used = new Set();
    const picked = [];
    let ok = true;
    for (const rank of ranks) {
      const taken = takeForRank(hand, level, rank, 2, used);
      if (!taken) {
        ok = false;
        break;
      }
      taken.forEach((c) => used.add(c.id));
      picked.push(...taken);
    }
    if (ok) add(picked);
  }
  for (const window of PLATE_WINDOWS) {
    const ranks = window.map((seq) => (seq === 1 ? 14 : seq));
    if (ranks.includes(level)) continue;
    const used = new Set();
    const picked = [];
    let ok = true;
    for (const rank of ranks) {
      const taken = takeForRank(hand, level, rank, 3, used);
      if (!taken) {
        ok = false;
        break;
      }
      taken.forEach((c) => used.add(c.id));
      picked.push(...taken);
    }
    if (ok) add(picked);
  }

  // Full houses
  for (let triple = 2; triple <= 14; triple++) {
    const trips = takeForRank(hand, level, triple, 3, new Set());
    if (!trips) continue;
    const used = new Set(trips.map((c) => c.id));
    for (let pair = 2; pair <= 14; pair++) {
      if (pair === triple) continue;
      const pairCards = takeForRank(hand, level, pair, 2, used);
      if (pairCards) add([...trips, ...pairCards]);
    }
    if (jokersBJ.length >= 2) add([...trips, ...jokersBJ.slice(0, 2)]);
    if (jokersRJ.length >= 2) add([...trips, ...jokersRJ.slice(0, 2)]);
  }

  return [...found.values()];
}

function legalPlays(hand, level, current) {
  const plays = [];
  for (const cards of generateCandidates(hand, level)) {
    const interpretation = chooseInterpretation(cards, level, current);
    if (interpretation) {
      plays.push({ cards, interpretation });
    }
  }
  return plays;
}

function hasAnyLegalPlay(hand, level, current) {
  if (!Array.isArray(hand) || hand.length === 0) return false;
  if (!current) return true;
  if (current.type === "jokerBomb") return false;
  for (const cards of generateCandidates(hand, level)) {
    if (chooseInterpretation(cards, level, current)) return true;
  }
  return false;
}

function suggestPlay(hand, level, current, options = {}) {
  return choosePlay(hand, level, current, legalPlays, analyze, options);
}

function tributeValue(card, level) {
  return rankStrength(card.rank, level);
}

function highestTributeCard(hand, level) {
  const eligible = hand.filter((c) => !isWild(c, level));
  if (!eligible.length) return null;
  eligible.sort((a, b) => tributeValue(b, level) - tributeValue(a, level));
  return eligible[0];
}

function legalTributeCards(hand, level) {
  const nonWild = hand.filter((c) => !isWild(c, level));
  const pool = nonWild.length ? nonWild : [...hand];
  if (!pool.length) return [];
  let best = -Infinity;
  for (const c of pool) {
    const val = tributeValue(c, level);
    if (val > best) best = val;
  }
  return pool.filter((c) => tributeValue(c, level) === best);
}

function canReturnTribute(card, level) {
  if (isJoker(card)) return false;
  if (card.rank === level) return false;
  return card.rank <= 10;
}

function legalReturnCards(hand, level) {
  const legal = hand.filter((c) => canReturnTribute(c, level));
  return legal.length ? legal : [...hand];
}

function lowestReturnCard(hand, level) {
  const legal = hand.filter((c) => canReturnTribute(c, level));
  const pool = legal.length ? legal : [...hand];
  pool.sort((a, b) => rankStrength(a.rank, level) - rankStrength(b.rank, level));
  return pool[0] || null;
}

function chooseReturnCard(hand, level, options = {}) {
  return pickSmartReturn(hand, level, canReturnTribute, options);
}

function holdsBothRedJokers(hand) {
  return hand.filter((c) => c.rank === "RJ").length >= 2;
}

module.exports = {
  analyze,
  beats,
  chooseInterpretation,
  legalPlays,
  hasAnyLegalPlay,
  suggestPlay,
  bombPower,
  isBombType,
  highestTributeCard,
  legalTributeCards,
  canReturnTribute,
  legalReturnCards,
  lowestReturnCard,
  chooseReturnCard,
  holdsBothRedJokers,
  tributeValue,
  generateCandidates,
};
