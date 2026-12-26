"use strict";

const crypto = require("crypto");
const {
  dealHands,
  sortHand,
  publicCard,
  teamOf,
  partnerOf,
  nextSeat,
  addLevels,
  levelLabel,
  cardLabel,
} = require("./cards");
const {
  chooseInterpretation,
  highestTributeCard,
  legalTributeCards,
  canReturnTribute,
  legalReturnCards,
  chooseReturnCard,
  holdsBothRedJokers,
  tributeValue,
} = require("./combos");

function seatName(room, seat) {
  const player = room.seats[seat];
  return player ? player.name : `Seat ${seat + 1}`;
}

function createRoom(code) {
  return {
    code,
    phase: "lobby",
    seats: [null, null, null, null],
    hostId: null,
    hands: [[], [], [], []],
    levels: [2, 2],
    handLevel: 2,
    handNumber: 0,
    leader: 0,
    turn: 0,
    trick: null,
    finishOrder: [],
    lastResult: null,
    tribute: null,
    winnerTeam: null,
    log: [],
    passesInRow: 0,
  };
}

function pushLog(room, text, key = null, params = null) {
  const entry = { t: Date.now(), text };
  if (key) {
    entry.key = key;
    if (params) entry.params = params;
  }
  room.log.push(entry);
  if (room.log.length > 40) room.log.shift();
}

function teamSeats(team) {
  return team === 1 ? [1, 3] : [0, 2];
}

function teamLabel(team) {
  return team === 1 ? "Team 2" : "Team 1";
}

function occupiedSeats(room) {
  return room.seats
    .map((seat, i) => (seat ? i : -1))
    .filter((i) => i >= 0);
}

function humanCount(room) {
  return room.seats.filter((s) => s && !s.bot).length;
}

function findPlayerSeat(room, playerId) {
  return room.seats.findIndex((s) => s && s.id === playerId);
}

function sit(room, player, seat, team = null) {
  if (room.phase === "ended") {
    return { error: "That table has ended." };
  }
  const existing = findPlayerSeat(room, player.id);
  if (existing !== -1) {
    room.seats[existing].connected = true;
    room.seats[existing].name = player.name;
    if (
      (team === 0 || team === 1) &&
      teamOf(existing) !== team &&
      (room.phase === "lobby" || room.phase === "handOver" || room.phase === "matchOver")
    ) {
      const moved = switchTeam(room, player.id, team);
      if (moved.error) return moved;
      return { seat: moved.seat };
    }
    return { seat: existing };
  }
  if (room.phase !== "lobby" && room.phase !== "handOver" && room.phase !== "matchOver") {
    return { error: "That table is already playing." };
  }
  if (seat == null && (team === 0 || team === 1)) {
    const candidates = teamSeats(team);
    seat = candidates.find((s) => !room.seats[s]);
    if (seat == null) {
      seat = candidates.find((s) => room.seats[s] && room.seats[s].bot);
    }
    if (seat == null) {
      return { error: `${teamLabel(team)} is full.` };
    }
  }
  if (seat == null) {
    seat = room.seats.findIndex((s) => !s);
  }
  if (seat < 0 || seat > 3) return { error: "No empty seat." };
  if (room.seats[seat] && !room.seats[seat].bot) {
    return { error: "That seat is taken." };
  }
  room.seats[seat] = {
    id: player.id,
    name: player.name,
    bot: false,
    connected: true,
  };
  if (!room.hostId) room.hostId = player.id;
  const joinedTeam = teamOf(seat);
  pushLog(room, `${player.name} joined ${teamLabel(joinedTeam)}.`, "joinedTeam", {
    name: player.name,
    team: joinedTeam,
  });
  return { seat };
}

function switchTeam(room, playerId, targetTeam) {
  if (room.phase === "ended") {
    return { error: "That table has ended." };
  }
  if (room.phase !== "lobby" && room.phase !== "handOver" && room.phase !== "matchOver") {
    return { error: "You can only switch teams before a hand starts." };
  }
  if (targetTeam !== 0 && targetTeam !== 1) {
    return { error: "Pick Team 1 or Team 2." };
  }
  const currentSeat = findPlayerSeat(room, playerId);
  if (currentSeat === -1) {
    return { error: "You are not seated at this table." };
  }
  if (teamOf(currentSeat) === targetTeam) {
    return { ok: true, seat: currentSeat, unchanged: true };
  }
  const candidates = teamSeats(targetTeam);
  let targetSeat = candidates.find((s) => !room.seats[s]);
  if (targetSeat == null) {
    targetSeat = candidates.find((s) => room.seats[s] && room.seats[s].bot);
  }
  if (targetSeat == null) {
    return { error: `${teamLabel(targetTeam)} is full.` };
  }
  const displaced = room.seats[targetSeat];
  room.seats[targetSeat] = room.seats[currentSeat];
  room.seats[currentSeat] = room.phase === "lobby" ? null : displaced || null;
  pushLog(room, `${room.seats[targetSeat].name} switched to ${teamLabel(targetTeam)}.`, "switchedTeam", {
    name: room.seats[targetSeat].name,
    team: targetTeam,
  });
  return { ok: true, seat: targetSeat };
}

function leave(room, playerId) {
  const seat = findPlayerSeat(room, playerId);
  if (seat === -1) return;
  const name = room.seats[seat].name;
  if (room.phase === "lobby" || room.phase === "handOver" || room.phase === "matchOver") {
    room.seats[seat] = null;
    pushLog(room, `${name} left the table.`, "leftTable", { name });
  } else {
    room.seats[seat].connected = false;
    pushLog(room, `${name} disconnected.`, "disconnected", { name });
  }
  if (room.hostId === playerId) {
    const nextHost = room.seats.find((s) => s && !s.bot);
    room.hostId = nextHost ? nextHost.id : null;
  }
}

function fillBots(room) {
  const botNames = ["Bot 1", "Bot 2", "Bot 3", "Bot 4"];
  for (let i = 0; i < 4; i++) {
    if (!room.seats[i]) {
      room.seats[i] = {
        id: `bot-${crypto.randomBytes(12).toString("hex")}`,
        name: botNames[i],
        bot: true,
        connected: true,
      };
    }
  }
}

function startMatch(room, playerId, { fillEmpty = true } = {}) {
  if (room.hostId && room.hostId !== playerId) {
    return { error: "Only the host can start the match." };
  }
  if (humanCount(room) < 1) return { error: "Need at least one player." };
  if (fillEmpty) fillBots(room);
  if (room.seats.some((s) => !s)) {
    return { error: "All four seats must be filled." };
  }
  room.levels = [2, 2];
  room.handLevel = 2;
  room.handNumber = 0;
  room.winnerTeam = null;
  room.lastResult = null;
  pushLog(room, "Match started. Both teams begin at level 2.", "matchStarted");
  startHand(room, { firstHand: true });
  return { ok: true };
}

function startHand(room, { firstHand = false } = {}) {
  room.handNumber += 1;
  room.hands = dealHands().map((hand) => sortHand(hand, room.handLevel));
  room.finishOrder = [];
  room.trick = null;
  room.passesInRow = 0;
  room.tribute = null;
  for (let i = 0; i < 4; i++) {
    room.hands[i] = sortHand(room.hands[i], room.handLevel);
  }
  pushLog(
    room,
    `Hand ${room.handNumber} dealt. Level cards are ${levelLabel(room.handLevel)}s.`,
    "handDealt",
    { handNumber: room.handNumber, level: levelLabel(room.handLevel) }
  );

  if (firstHand || room.handNumber === 1 || !room.lastResult) {
    room.leader = Math.floor(Math.random() * 4);
    room.turn = room.leader;
    room.phase = "playing";
    beginTrick(room, room.leader);
    pushLog(room, `${seatName(room, room.leader)} leads the first trick.`, "leadsFirstTrick", {
      name: seatName(room, room.leader),
    });
    return;
  }

  setupTribute(room);
}

function beginTrick(room, leader) {
  room.leader = leader;
  room.turn = leader;
  room.passesInRow = 0;
  room.trick = {
    leader,
    current: null,
    plays: [null, null, null, null],
    lastPlayer: null,
  };
}

function activeSeats(room) {
  return [0, 1, 2, 3].filter((s) => room.hands[s].length > 0);
}

function nextActive(room, seat) {
  let s = nextSeat(seat);
  for (let i = 0; i < 4; i++) {
    if (room.hands[s].length > 0) return s;
    s = nextSeat(s);
  }
  return seat;
}

function setupTribute(room) {
  const result = room.lastResult;
  const dwellers = result.dwellers;
  const banker = result.banker;
  const follower = result.follower;
  const payers = dwellers.filter((seat) => room.hands[seat]);

  const resist = payers.some((seat) => holdsBothRedJokers(room.hands[seat]));
  if (resist) {
    room.tribute = { resisted: true, pendingPayments: [], pendingReturns: [], exchanges: [] };
    room.phase = "playing";
    beginTrick(room, banker);
    pushLog(
      room,
      `Tribute resisted: a dweller held both red jokers. ${seatName(room, banker)} leads.`,
      "tributeResisted",
      { name: seatName(room, banker) }
    );
    return;
  }

  room.tribute = {
    resisted: false,
    banker,
    follower,
    pendingPayments: [...payers],
    offers: [],
    exchanges: [],
    pendingReturns: [],
  };
  room.phase = "tributePay";
  room.turn = payers[0];

  // Bots pay tribute immediately; human payers choose explicitly.
  for (const seat of [...room.tribute.pendingPayments]) {
    if (room.seats[seat]?.bot) {
      const card = highestTributeCard(room.hands[seat], room.handLevel);
      if (card) applyTribute(room, seat, card.id);
    }
  }
}

function applyTribute(room, seat, cardId) {
  if (room.phase !== "tributePay" || !room.tribute) {
    return { error: "No tribute payment is pending." };
  }
  if (!room.tribute.pendingPayments.includes(seat)) {
    return { error: "You do not need to give a tribute card." };
  }
  const card = room.hands[seat].find((c) => c.id === cardId);
  if (!card) return { error: "That card is not in your hand." };
  const legal = legalTributeCards(room.hands[seat], room.handLevel);
  if (!legal.some((c) => c.id === card.id)) {
    return { error: "Give your highest non-wild card as tribute." };
  }
  room.tribute.offers.push({ from: seat, cardId: card.id });
  room.tribute.pendingPayments = room.tribute.pendingPayments.filter((s) => s !== seat);
  if (room.tribute.pendingPayments.length === 0) {
    finalizeTributePayments(room);
  } else {
    room.turn = room.tribute.pendingPayments[0];
  }
  return { ok: true };
}

function finalizeTributePayments(room) {
  const { banker, follower } = room.tribute;
  const offers = room.tribute.offers
    .map((o) => ({
      from: o.from,
      card: room.hands[o.from].find((c) => c.id === o.cardId),
    }))
    .filter((o) => o.card);

  let assignments;
  if (offers.length === 1) {
    assignments = [{ ...offers[0], to: banker }];
  } else {
    const [a, b] = offers;
    const cmp = tributeValue(a.card, room.handLevel) - tributeValue(b.card, room.handLevel);
    let high;
    let low;
    if (cmp > 0) {
      high = a;
      low = b;
    } else if (cmp < 0) {
      high = b;
      low = a;
    } else {
      // Equal rank: the payer clockwise from the banker pays the banker.
      const clockwiseFromBanker = nextSeat(banker);
      if (a.from === clockwiseFromBanker || nextSeat(a.from) === banker) {
        high = a.from === clockwiseFromBanker ? a : b;
        low = high === a ? b : a;
      } else {
        high = a;
        low = b;
      }
    }
    assignments = [
      { ...high, to: banker },
      { ...low, to: follower },
    ];
  }

  for (const ex of assignments) {
    removeCard(room.hands[ex.from], ex.card.id);
    room.hands[ex.to].push(ex.card);
    room.hands[ex.to] = sortHand(room.hands[ex.to], room.handLevel);
    room.hands[ex.from] = sortHand(room.hands[ex.from], room.handLevel);
    pushLog(
      room,
      `${seatName(room, ex.from)} paid tribute ${cardLabel(ex.card)} to ${seatName(room, ex.to)}.`,
      "paidTribute",
      { from: seatName(room, ex.from), card: cardLabel(ex.card), to: seatName(room, ex.to) }
    );
  }

  room.tribute = {
    resisted: false,
    banker,
    follower,
    pendingPayments: [],
    exchanges: assignments.map((ex) => ({
      from: ex.from,
      to: ex.to,
      tribute: publicCard(ex.card),
      returned: null,
    })),
    pendingReturns: assignments.map((ex) => ex.to),
  };
  room.phase = "tributeReturn";
  room.turn = assignments[0].to;

  // Bots return immediately.
  for (const seat of [...room.tribute.pendingReturns]) {
    if (room.seats[seat]?.bot) {
      const card = chooseReturnCard(room.hands[seat], room.handLevel);
      applyReturn(room, seat, card.id);
    }
  }
}

function removeCard(hand, cardId) {
  const idx = hand.findIndex((c) => c.id === cardId);
  if (idx === -1) return null;
  return hand.splice(idx, 1)[0];
}

function applyReturn(room, seat, cardId) {
  if (room.phase !== "tributeReturn" || !room.tribute) {
    return { error: "No tribute return is pending." };
  }
  if (!room.tribute.pendingReturns.includes(seat)) {
    return { error: "You do not need to return a tribute card." };
  }
  const card = room.hands[seat].find((c) => c.id === cardId);
  if (!card) return { error: "That card is not in your hand." };
  const anyLegal = room.hands[seat].some((c) => canReturnTribute(c, room.handLevel));
  if (anyLegal && !canReturnTribute(card, room.handLevel)) {
    return { error: "Return a card of rank 10 or lower (not a level card or joker)." };
  }
  const exchange = room.tribute.exchanges.find((ex) => ex.to === seat && !ex.returned);
  if (!exchange) return { error: "Tribute return already completed." };
  removeCard(room.hands[seat], card.id);
  room.hands[exchange.from].push(card);
  room.hands[seat] = sortHand(room.hands[seat], room.handLevel);
  room.hands[exchange.from] = sortHand(room.hands[exchange.from], room.handLevel);
  exchange.returned = publicCard(card);
  room.tribute.pendingReturns = room.tribute.pendingReturns.filter((s) => s !== seat);
  pushLog(
    room,
    `${seatName(room, seat)} returned a card to ${seatName(room, exchange.from)}.`,
    "returnedTribute",
    { from: seatName(room, seat), to: seatName(room, exchange.from) }
  );
  if (room.tribute.pendingReturns.length === 0) {
    const leader = room.tribute.exchanges[0].from;
    room.phase = "playing";
    beginTrick(room, leader);
    pushLog(room, `${seatName(room, leader)} leads after tribute.`, "leadsAfterTribute", {
      name: seatName(room, leader),
    });
  } else {
    room.turn = room.tribute.pendingReturns[0];
  }
  return { ok: true };
}

function currentCombo(room) {
  return room.trick?.current || null;
}

function playCards(room, seat, cardIds) {
  if (room.phase !== "playing") return { error: "The hand is not in play." };
  if (room.turn !== seat) return { error: "It is not your turn." };
  if (!Array.isArray(cardIds) || cardIds.length === 0) {
    return { error: "Select cards to play." };
  }
  const unique = [...new Set(cardIds)];
  const cards = [];
  for (const id of unique) {
    const card = room.hands[seat].find((c) => c.id === id);
    if (!card) return { error: "Those cards are not in your hand." };
    cards.push(card);
  }
  const leading = !room.trick.current;
  const interpretation = chooseInterpretation(
    cards,
    room.handLevel,
    leading ? null : room.trick.current
  );
  if (!interpretation) {
    return {
      error: leading
        ? "Those cards are not a legal combination."
        : "That play does not beat the current combination.",
    };
  }
  for (const card of cards) removeCard(room.hands[seat], card.id);
  room.hands[seat] = sortHand(room.hands[seat], room.handLevel);
  room.trick.plays[seat] = {
    type: "play",
    cards: cards.map(publicCard),
    interpretation,
  };
  room.trick.current = interpretation;
  room.trick.lastPlayer = seat;
  room.passesInRow = 0;
  pushLog(room, `${seatName(room, seat)} played ${interpretation.label}.`, "played", {
    name: seatName(room, seat),
    combo: {
      type: interpretation.type,
      strength: interpretation.strength,
      size: interpretation.size,
      level: room.handLevel,
      label: interpretation.label,
    },
  });

  if (room.hands[seat].length === 0) {
    room.finishOrder.push(seat);
    pushLog(
      room,
      `${seatName(room, seat)} finished ${placeName(room.finishOrder.length)}.`,
      "finished",
      { name: seatName(room, seat), place: room.finishOrder.length }
    );
    if (handShouldEnd(room)) {
      endHand(room);
      return { ok: true };
    }
  }

  advanceAfterAction(room, seat);
  return { ok: true, interpretation };
}

function passTurn(room, seat) {
  if (room.phase !== "playing") return { error: "The hand is not in play." };
  if (room.turn !== seat) return { error: "It is not your turn." };
  if (!room.trick.current) return { error: "You cannot pass when leading a trick." };
  room.trick.plays[seat] = { type: "pass" };
  room.passesInRow += 1;
  pushLog(room, `${seatName(room, seat)} passed.`, "passed", { name: seatName(room, seat) });
  advanceAfterAction(room, seat);
  return { ok: true };
}

function placeName(n) {
  return ["", "1st", "2nd", "3rd", "4th"][n] || `${n}`;
}

function handShouldEnd(room) {
  if (room.finishOrder.length >= 3) return true;
  if (
    room.finishOrder.length === 2 &&
    teamOf(room.finishOrder[0]) === teamOf(room.finishOrder[1])
  ) {
    return true;
  }
  return false;
}

function advanceAfterAction(room, seat) {
  if (handShouldEnd(room)) {
    endHand(room);
    return;
  }

  const last = room.trick.lastPlayer;
  const stillIn = activeSeats(room);
  if (last != null && room.trick.current) {
    const othersStillIn = stillIn.filter((s) => s !== last);
    const needed = last != null && room.hands[last].length === 0
      ? stillIn.length
      : othersStillIn.length;
    if (needed > 0 && room.passesInRow >= needed) {
      endTrick(room);
      return;
    }
    if (needed === 0) {
      endTrick(room);
      return;
    }
  }

  let next = nextActive(room, seat);
  if (room.hands[next].length === 0) next = nextActive(room, next);
  room.turn = next;
}

function endTrick(room) {
  let leader = room.trick.lastPlayer;
  if (leader == null) leader = room.leader;
  if (room.hands[leader].length === 0) {
    const partner = partnerOf(leader);
    if (room.hands[partner].length > 0) {
      leader = partner;
      pushLog(
        room,
        `${seatName(room, leader)} takes the lead for their partner.`,
        "takesLeadPartner",
        { name: seatName(room, leader) }
      );
    } else {
      leader = nextActive(room, leader);
    }
  }
  if (activeSeats(room).length === 0 || handShouldEnd(room)) {
    endHand(room);
    return;
  }
  beginTrick(room, leader);
  pushLog(room, `${seatName(room, leader)} leads the next trick.`, "leadsNextTrick", {
    name: seatName(room, leader),
  });
}

function endHand(room) {
  const remaining = [0, 1, 2, 3].filter((s) => !room.finishOrder.includes(s));
  remaining.sort((a, b) => room.hands[a].length - room.hands[b].length);
  for (const seat of remaining) room.finishOrder.push(seat);

  const banker = room.finishOrder[0];
  const follower = room.finishOrder[1];
  const third = room.finishOrder[2];
  const last = room.finishOrder[3];
  const winnerTeam = teamOf(banker);
  const partner = partnerOf(banker);
  const partnerPlace = room.finishOrder.indexOf(partner) + 1;
  let gain = 1;
  if (partnerPlace === 2) gain = 3;
  else if (partnerPlace === 3) gain = 2;

  const dwellers =
    partnerPlace === 2
      ? [third, last]
      : [last];

  const previousLevel = room.levels[winnerTeam];
  let matchWon = false;
  if (previousLevel === 14) {
    if (partnerPlace !== 4) {
      matchWon = true;
      room.winnerTeam = winnerTeam;
    }
  } else {
    room.levels[winnerTeam] = addLevels(previousLevel, gain);
  }

  room.lastResult = {
    banker,
    follower,
    third,
    last,
    winnerTeam,
    gain: previousLevel === 14 ? 0 : gain,
    partnerPlace,
    dwellers,
    finishOrder: [...room.finishOrder],
    matchWon,
    stayedOnAce: previousLevel === 14 && partnerPlace === 4,
  };
  room.handLevel = room.levels[winnerTeam];
  room.phase = matchWon ? "matchOver" : "handOver";
  room.trick = room.trick || { plays: [null, null, null, null], current: null };
  const teamName = teamLabel(winnerTeam);
  if (matchWon) {
    pushLog(room, `${teamName} wins the match.`, "teamWonMatch", { team: winnerTeam });
  } else if (room.lastResult.stayedOnAce) {
    pushLog(
      room,
      `${teamName} finished first but stays on Ace because their partner was last.`,
      "stayedOnAce",
      { team: winnerTeam }
    );
  } else {
    pushLog(
      room,
      `${teamName} wins the hand and rises ${gain} to ${levelLabel(room.levels[winnerTeam])}.`,
      "teamWonHand",
      { team: winnerTeam, gain, level: levelLabel(room.levels[winnerTeam]) }
    );
  }
}

function nextHand(room, playerId) {
  if (room.phase !== "handOver") return { error: "The hand is still in progress." };
  if (room.hostId && room.hostId !== playerId) {
    const host = room.seats.find((s) => s && s.id === room.hostId);
    if (host && !host.bot) return { error: "Only the host can deal the next hand." };
  }
  startHand(room);
  return { ok: true };
}

function endGame(room, playerId) {
  if (room.hostId !== playerId) {
    return { error: "Only the host can end the game." };
  }
  room.phase = "ended";
  pushLog(room, "The host ended the game.", "hostEnded");
  return { ok: true };
}

function viewFor(room, playerId) {
  const seat = findPlayerSeat(room, playerId);
  const you = seat === -1 ? null : seat;
  let tributeEligibleIds = null;
  if (
    you != null &&
    room.phase === "tributePay" &&
    room.tribute?.pendingPayments?.includes(you)
  ) {
    tributeEligibleIds = legalTributeCards(room.hands[you], room.handLevel).map((c) => c.id);
  } else if (
    you != null &&
    room.phase === "tributeReturn" &&
    room.tribute?.pendingReturns?.includes(you)
  ) {
    tributeEligibleIds = legalReturnCards(room.hands[you], room.handLevel).map((c) => c.id);
  }
  return {
    code: room.code,
    phase: room.phase,
    you,
    isHost: Boolean(room.hostId && room.hostId === playerId),
    handLevel: room.handLevel,
    handLevelLabel: levelLabel(room.handLevel),
    handNumber: room.handNumber,
    levels: room.levels.map(levelLabel),
    turn: room.turn,
    leader: room.leader,
    winnerTeam: room.winnerTeam,
    lastResult: room.lastResult,
    tributeEligibleIds,
    tribute: room.tribute
      ? {
          resisted: room.tribute.resisted,
          pendingPayments: room.tribute.pendingPayments || [],
          pendingReturns: room.tribute.pendingReturns || [],
          exchanges: (room.tribute.exchanges || []).map((ex) => ({
            from: ex.from,
            to: ex.to,
            tribute: ex.tribute,
            returned: ex.returned
              ? ex.to === you || ex.from === you
                ? ex.returned
                : { hidden: true }
              : null,
          })),
        }
      : null,
    seats: room.seats.map((player, i) => ({
      seat: i,
      name: player ? player.name : null,
      bot: player ? player.bot : false,
      connected: player ? player.connected : false,
      count: room.hands[i] ? room.hands[i].length : 0,
      team: teamOf(i),
      partner: partnerOf(i),
      finished: room.finishOrder.indexOf(i),
    })),
    hand: you == null ? [] : room.hands[you].map(publicCard),
    trick: room.trick
      ? {
          leader: room.trick.leader,
          lastPlayer: room.trick.lastPlayer,
          current: room.trick.current
            ? {
                type: room.trick.current.type,
                label: room.trick.current.label,
                strength: room.trick.current.strength,
                size: room.trick.current.size,
              }
            : null,
          plays: room.trick.plays,
        }
      : null,
    log: room.log.slice(-12),
    yourTeam: you == null ? null : teamOf(you),
  };
}

module.exports = {
  createRoom,
  sit,
  switchTeam,
  leave,
  fillBots,
  startMatch,
  playCards,
  passTurn,
  applyTribute,
  applyReturn,
  nextHand,
  endGame,
  viewFor,
  findPlayerSeat,
  startHand,
};
