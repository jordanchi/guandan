(function (root) {
  function rankGroupKey(card, handLevel) {
    if (!card) return "other";
    if (card.rank === "RJ") return "RJ";
    if (card.rank === "BJ") return "BJ";
    if (card.rank === handLevel) return "LEVEL";
    return String(card.rank);
  }

  function initDefaultStacks(hand, handLevel) {
    if (!Array.isArray(hand) || hand.length === 0) return [];
    const groups = new Map();
    const order = [];
    for (const card of hand) {
      const key = rankGroupKey(card, handLevel);
      if (!groups.has(key)) {
        groups.set(key, []);
        order.push(key);
      }
      groups.get(key).push(card.id);
    }
    return order.map((key) => groups.get(key));
  }

  function syncStacksWithHand(existingStacks, hand, handLevel) {
    if (!Array.isArray(hand) || hand.length === 0) return [];
    if (!Array.isArray(existingStacks) || existingStacks.length === 0) {
      return initDefaultStacks(hand, handLevel);
    }
    const byId = new Map(hand.map((card) => [card.id, card]));
    const seen = new Set();
    const next = [];
    for (const col of existingStacks) {
      if (!Array.isArray(col)) continue;
      const kept = [];
      for (const id of col) {
        if (byId.has(id) && !seen.has(id)) {
          kept.push(id);
          seen.add(id);
        }
      }
      if (kept.length > 0) next.push(kept);
    }
    if (next.length === 0) {
      return initDefaultStacks(hand, handLevel);
    }
    for (const card of hand) {
      if (seen.has(card.id)) continue;
      seen.add(card.id);
      const key = rankGroupKey(card, handLevel);
      const targetCol = next.find((col) => {
        const firstCard = byId.get(col[0]);
        return firstCard && rankGroupKey(firstCard, handLevel) === key;
      });
      if (targetCol) {
        targetCol.push(card.id);
      } else {
        next.push([card.id]);
      }
    }
    return next;
  }

  function moveCardInStacks(stacks, cardId, target) {
    if (!Array.isArray(stacks) || !cardId || !target) return stacks || [];
    const copy = stacks.map((col) => col.slice());
    let srcCol = -1;
    let srcRow = -1;
    for (let c = 0; c < copy.length; c++) {
      const r = copy[c].indexOf(cardId);
      if (r !== -1) {
        srcCol = c;
        srcRow = r;
        break;
      }
    }
    if (srcCol === -1) return copy;

    copy[srcCol].splice(srcRow, 1);
    const removedEmptySrc = copy[srcCol].length === 0;
    if (removedEmptySrc) {
      copy.splice(srcCol, 1);
    }

    if (target.kind === "newColumn") {
      let insertCol = Math.max(0, Math.min(stacks.length, Number(target.insertCol) || 0));
      if (removedEmptySrc && insertCol > srcCol) insertCol -= 1;
      insertCol = Math.max(0, Math.min(copy.length, insertCol));
      copy.splice(insertCol, 0, [cardId]);
      return copy.filter((col) => col.length > 0);
    }

    if (target.kind === "column") {
      let colIndex = Number(target.colIndex);
      if (!Number.isInteger(colIndex)) return stacks;
      if (removedEmptySrc && colIndex === srcCol) {
        // Re-inserting sole card back into its own emptied column is a no-op
        copy.splice(Math.min(srcCol, copy.length), 0, [cardId]);
        return copy;
      }
      if (removedEmptySrc && colIndex > srcCol) colIndex -= 1;
      colIndex = Math.max(0, Math.min(copy.length - 1, colIndex));
      let rowIndex = Number.isInteger(target.rowIndex) ? target.rowIndex : copy[colIndex].length;
      if (!removedEmptySrc && colIndex === srcCol && rowIndex > srcRow) {
        rowIndex -= 1;
      }
      rowIndex = Math.max(0, Math.min(copy[colIndex].length, rowIndex));
      copy[colIndex].splice(rowIndex, 0, cardId);
      return copy.filter((col) => col.length > 0);
    }

    return stacks;
  }

  const api = {
    rankGroupKey,
    initDefaultStacks,
    syncStacksWithHand,
    moveCardInStacks,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.HandStacks = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
