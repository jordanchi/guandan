const CARD_RANK = { 11: "J", 12: "Q", 13: "K", 14: "A" };
const SUIT_SYMBOL = { S: "♠", H: "♥", D: "♦", C: "♣" };

function isJokerCard(card) {
  return card.rank === "BJ" || card.rank === "RJ";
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

function jokerFaceHtml(card) {
  const ink = card.red ? "#c41230" : "#1c1a17";
  const peekLabel = card.red ? "★ RJ" : "★ BJ";
  const star = `<g fill="${ink}" font-family="Georgia, 'Times New Roman', serif" font-weight="700" text-anchor="middle"><text x="11.5" y="15" font-size="13">★</text></g>`;
  return `<span class="joker-peek" aria-hidden="true">${peekLabel}</span><svg class="face" viewBox="0 0 70 100" aria-hidden="true">
    <rect x="1.2" y="1.2" width="67.6" height="97.6" rx="6" fill="var(--card-face, #fffdf8)" stroke="#d9d0c1" stroke-width="1.4"/>
    <g fill="${ink}">
      ${jokerFigure(ink)}
      <g transform="rotate(180 35 50)">${jokerFigure(ink)}</g>
      <text x="8" y="50" text-anchor="middle" font-size="5.2" font-family="Georgia, serif" font-weight="700" fill="${ink}" transform="rotate(-90 8 50)">JOKER</text>
      <text x="62" y="50" text-anchor="middle" font-size="5.2" font-family="Georgia, serif" font-weight="700" fill="${ink}" transform="rotate(90 62 50)">JOKER</text>
    </g>
    ${star}
    <g transform="rotate(180 35 50)">${star}</g>
  </svg>`;
}

function cardFaceHtml(card) {
  if (isJokerCard(card)) return jokerFaceHtml(card);
  const rank = CARD_RANK[card.rank] || card.rank;
  const suit = SUIT_SYMBOL[card.suit] || "";
  return `<span class="card-corner"><span class="rank">${rank}</span><span class="suit-mini">${suit}</span></span><span class="suit">${suit}</span>`;
}
