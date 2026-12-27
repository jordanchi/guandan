"use strict";

const SUITS = ["S", "H", "D", "C"];
const SUIT_SYMBOL = { S: "♠", H: "♥", D: "♦", C: "♣" };
const RANK_LABEL = {
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "J",
  12: "Q",
  13: "K",
  14: "A",
};

const LEVELS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

function isJoker(card) {
  return card.rank === "BJ" || card.rank === "RJ";
}

function isWild(card, level) {
  return card.suit === "H" && card.rank === level;
}

function isRed(card) {
  return card.suit === "H" || card.suit === "D" || card.rank === "RJ";
}

function cardLabel(card) {
  if (card.rank === "BJ") return "Black Joker";
  if (card.rank === "RJ") return "Red Joker";
  return `${RANK_LABEL[card.rank]}${SUIT_SYMBOL[card.suit]}`;
}

function levelLabel(level) {
  return RANK_LABEL[level] || String(level);
}

function teamLevelLabel(level, aceAttempt = 0) {
  if (level === 14) {
    const attempt = aceAttempt >= 1 && aceAttempt <= 3 ? aceAttempt : 1;
    return `A${attempt}`;
  }
  return levelLabel(level);
}

/** Strength used for singles, pairs, triples, and n-of-a-kind bombs. */
function rankStrength(rank, level) {
  if (rank === "RJ") return 100;
  if (rank === "BJ") return 99;
  if (rank === level) return 20;
  return rank;
}

function compareCards(a, b, level) {
  const sa = rankStrength(a.rank, level);
  const sb = rankStrength(b.rank, level);
  if (sa !== sb) return sa - sb;
  const suitOrder = { J: 0, S: 1, H: 2, D: 3, C: 4 };
  const as = a.rank === "BJ" || a.rank === "RJ" ? "J" : a.suit;
  const bs = b.rank === "BJ" || b.rank === "RJ" ? "J" : b.suit;
  if (suitOrder[as] !== suitOrder[bs]) return suitOrder[as] - suitOrder[bs];
  return a.deck - b.deck;
}

function sortHand(cards, level) {
  return [...cards].sort((a, b) => compareCards(a, b, level));
}

function makeDeck() {
  const cards = [];
  for (let deck = 0; deck < 2; deck++) {
    for (const suit of SUITS) {
      for (let rank = 2; rank <= 14; rank++) {
        cards.push({
          id: `${deck}${suit}${rank}`,
          deck,
          suit,
          rank,
        });
      }
    }
    cards.push({ id: `${deck}BJ`, deck, suit: "J", rank: "BJ" });
    cards.push({ id: `${deck}RJ`, deck, suit: "J", rank: "RJ" });
  }
  return cards;
}

function shuffle(cards, rng = Math.random) {
  const out = [...cards];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function dealHands(rng = Math.random) {
  const deck = shuffle(makeDeck(), rng);
  const hands = [[], [], [], []];
  deck.forEach((card, i) => hands[i % 4].push(card));
  return hands;
}

function publicCard(card) {
  return {
    id: card.id,
    suit: card.suit,
    rank: card.rank,
    label: cardLabel(card),
    red: isRed(card),
  };
}

function teamOf(seat) {
  return seat % 2;
}

function partnerOf(seat) {
  return (seat + 2) % 4;
}

function nextSeat(seat) {
  return (seat + 1) % 4;
}

function addLevels(level, gain) {
  const idx = LEVELS.indexOf(level);
  if (idx < 0) return 2;
  return LEVELS[Math.min(LEVELS.length - 1, idx + gain)];
}

module.exports = {
  SUITS,
  SUIT_SYMBOL,
  RANK_LABEL,
  LEVELS,
  isJoker,
  isWild,
  isRed,
  cardLabel,
  levelLabel,
  teamLevelLabel,
  rankStrength,
  compareCards,
  sortHand,
  makeDeck,
  shuffle,
  dealHands,
  publicCard,
  teamOf,
  partnerOf,
  nextSeat,
  addLevels,
};
