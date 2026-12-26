const CARD_RANK = { 11: "J", 12: "Q", 13: "K", 14: "A" };

const SUIT_PATH = {
  H: "M12 21.2C12 21.2 2.4 14.4 2.4 8.6 2.4 5.6 4.7 3.4 7.6 3.4c1.8 0 3.4.9 4.4 2.4 1-1.5 2.6-2.4 4.4-2.4 2.9 0 5.2 2.2 5.2 5.2 0 5.8-9.6 12.6-9.6 12.6z",
  D: "M12 1.6 21.2 12 12 22.4 2.8 12z",
  S: "M12 2.2C12 2.2 3.2 9.4 3.2 14.2c0 2.8 2.1 4.6 4.5 4.6 1.5 0 2.8-.7 3.6-1.8-.2 2.2-1.2 3.8-2.8 4.8h7c-1.6-1-2.6-2.6-2.8-4.8.8 1.1 2.1 1.8 3.6 1.8 2.4 0 4.5-1.8 4.5-4.6C20.8 9.4 12 2.2 12 2.2z",
  C: "M12 2.4c-2.3 0-4.1 1.8-4.1 4 0 1 .3 1.8.9 2.5-2.3.3-4 2.2-4 4.5 0 2.5 2 4.5 4.5 4.5 1.1 0 2.1-.4 2.9-1.1-.2 2.1-1.1 3.6-2.6 4.6h5.2c-1.5-1-2.4-2.5-2.6-4.6.8.7 1.8 1.1 2.9 1.1 2.5 0 4.5-2 4.5-4.5 0-2.3-1.7-4.2-4-4.5.6-.7.9-1.5.9-2.5 0-2.2-1.8-4-4.1-4z",
};

const PIPS = {
  2: [[35, 28, 0], [35, 72, 1]],
  3: [[35, 26, 0], [35, 50, 0], [35, 74, 1]],
  4: [[24, 30, 0], [46, 30, 0], [24, 70, 1], [46, 70, 1]],
  5: [[24, 30, 0], [46, 30, 0], [35, 50, 0], [24, 70, 1], [46, 70, 1]],
  6: [[24, 28, 0], [46, 28, 0], [24, 50, 0], [46, 50, 0], [24, 72, 1], [46, 72, 1]],
  7: [[24, 26, 0], [46, 26, 0], [35, 37, 0], [24, 50, 0], [46, 50, 0], [24, 74, 1], [46, 74, 1]],
  8: [[24, 25, 0], [46, 25, 0], [35, 37, 0], [24, 48, 0], [46, 48, 0], [35, 63, 1], [24, 75, 1], [46, 75, 1]],
  9: [[24, 24, 0], [46, 24, 0], [24, 40, 0], [46, 40, 0], [35, 50, 0], [24, 60, 1], [46, 60, 1], [24, 76, 1], [46, 76, 1]],
  10: [[24, 23, 0], [46, 23, 0], [35, 33, 0], [24, 42, 0], [46, 42, 0], [24, 58, 1], [46, 58, 1], [35, 67, 1], [24, 77, 1], [46, 77, 1]],
};

function rankLabel(card) {
  if (card.rank === "BJ" || card.rank === "RJ") return "JOKER";
  return CARD_RANK[card.rank] || String(card.rank);
}

function cardInk(card) {
  return card.red ? "#c41230" : "#1c1a17";
}

function suitMark(suit, x, y, size, flip) {
  const path = SUIT_PATH[suit];
  if (!path) return "";
  const spin = flip ? ` rotate(180)` : "";
  return `<g transform="translate(${x} ${y})${spin} scale(${size / 24}) translate(-12 -12)"><path d="${path}"/></g>`;
}

function cornerIndex(card, ink) {
  const joker = card.rank === "BJ" || card.rank === "RJ";
  const rank = joker ? "★" : rankLabel(card);
  const rankSize = rank === "10" ? 11 : 13;
  const suit = joker ? "" : suitMark(card.suit, 11.5, 26, 9, false);
  return `<g fill="${ink}" font-family="Georgia, 'Times New Roman', serif" font-weight="700" text-anchor="middle">
    <text x="11.5" y="15" font-size="${rankSize}">${rank}</text>
    ${suit}
  </g>`;
}

function courtFigure(rank, ink) {
  const robe = rank === 12 ? "#7a1f4b" : rank === 13 ? "#1f3d7a" : "#1f6a45";
  const hat = rank === 11
    ? `<path d="M22 30c4-8 22-8 26 0l-2 4H24z" fill="#c9a227"/><path d="M34 22c6-8 10-2 8 4" fill="none" stroke="#c9a227" stroke-width="1.6"/>`
    : `<path d="M23 31 28 22l7 6 7-6 5 9z" fill="#e2b657" stroke="#8a6a12" stroke-width="0.6"/>`;
  const hair = rank === 12
    ? `<path d="M24 34c2 10 4 14 11 14s9-4 11-14c-3 2-7 3-11 3s-8-1-11-3z" fill="#5a3318"/>`
    : rank === 13
      ? `<path d="M27 42c2 8 14 8 16 0v6c-4 4-12 4-16 0z" fill="#d9d3c7"/>`
      : "";
  return `<g>
    <rect x="18" y="34" width="34" height="30" rx="3" fill="${robe}"/>
    <circle cx="35" cy="36" r="8" fill="#f0d2b4"/>
    ${hair}
    ${hat}
    <circle cx="32.2" cy="35.5" r="0.8" fill="#1c1a17"/>
    <circle cx="37.8" cy="35.5" r="0.8" fill="#1c1a17"/>
    <path d="M32 39.5c1.6 1.4 4.4 1.4 6 0" fill="none" stroke="#8a4b3a" stroke-width="0.7"/>
    <path d="M27 48h16l3 14H24z" fill="${ink}" opacity="0.18"/>
  </g>`;
}

function jokerFigure(ink) {
  return `<g>
    <path d="M22 34c0-8 26-8 26 0l-3 3H25z" fill="${ink}"/>
    <circle cx="27" cy="30" r="2.2" fill="#e2b657"/>
    <circle cx="35" cy="26" r="2.2" fill="#e2b657"/>
    <circle cx="43" cy="30" r="2.2" fill="#e2b657"/>
    <circle cx="35" cy="40" r="8" fill="#f0d2b4"/>
    <circle cx="32.2" cy="39.5" r="0.8" fill="#1c1a17"/>
    <circle cx="37.8" cy="39.5" r="0.8" fill="#1c1a17"/>
    <path d="M31.5 43.5c2 2 5 2 7 0" fill="none" stroke="${ink}" stroke-width="0.8"/>
    <path d="M24 50h22l-2 16H26z" fill="${ink}"/>
    <path d="M35 54v10" stroke="#fffdf8" stroke-width="1.2"/>
  </g>`;
}

function cardFaceHtml(card) {
  const ink = cardInk(card);
  const joker = card.rank === "BJ" || card.rank === "RJ";
  let center = "";
  if (joker) {
    center = `${jokerFigure(ink)}<g transform="rotate(180 35 50)">${jokerFigure(ink)}</g>
      <text x="8" y="50" text-anchor="middle" font-size="5.2" font-family="Georgia, serif" font-weight="700" fill="${ink}" transform="rotate(-90 8 50)">JOKER</text>
      <text x="62" y="50" text-anchor="middle" font-size="5.2" font-family="Georgia, serif" font-weight="700" fill="${ink}" transform="rotate(90 62 50)">JOKER</text>`;
  } else if (card.rank === 14) {
    center = suitMark(card.suit, 35, 52, 28, false);
  } else if (card.rank >= 11) {
    center = `${courtFigure(card.rank, ink)}<g transform="rotate(180 35 50)">${courtFigure(card.rank, ink)}</g>`;
  } else {
    center = (PIPS[card.rank] || []).map(([x, y, flip]) => suitMark(card.suit, x, y, card.rank >= 9 ? 11 : 13, flip)).join("");
  }
  const corners = `${cornerIndex(card, ink)}<g transform="rotate(180 35 50)">${cornerIndex(card, ink)}</g>`;
  return `<svg class="face" viewBox="0 0 70 100" aria-hidden="true">
    <rect x="1.2" y="1.2" width="67.6" height="97.6" rx="6" fill="#fffdf8" stroke="#d7cbb8" stroke-width="1.4"/>
    <g fill="${ink}">${center}</g>
    ${corners}
  </svg>`;
}
