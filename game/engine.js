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
  teamLevelLabel,
  cardLabel,
} = require("./cards");
const {
  BOT_DIFFICULTIES,
  normalizeDifficulty,
} = require("./ai");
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
    spectators: [],
    hostId: null,
    botDifficulty: "medium",
    hands: [[], [], [], []],
    playedCards: [],
    levels: [2, 2],
    aceAttempts: [0, 0],
    declaringTeam: null,
    handLevel: 2,
    handNumber: 0,
    leader: 0,
    turn: 0,
    trick: null,
    finishOrder: [],
    lastResult: null,
    lastAutoSkip: null,
    tribute: null,
    winnerTeam: null,
    log: [],
    passesInRow: 0,
  };
}

function readAceState(room) {
  const levels = Array.isArray(room.levels) && room.levels.length === 2 ? room.levels : [2, 2];
  const rawAttempts = Array.isArray(room.aceAttempts) && room.aceAttempts.length === 2
    ? room.aceAttempts
    : [levels[0] === 14 ? 1 : 0, levels[1] === 14 ? 1 : 0];
  const aceAttempts = [0, 1].map((t) => {
    if (levels[t] !== 14) return 0;
    const n = Number(rawAttempts[t]);
    return n >= 1 && n <= 3 ? n : 1;
  });
  let declaringTeam =
    room.declaringTeam === 0 || room.declaringTeam === 1 || room.declaringTeam === null
      ? room.declaringTeam
      : room.lastResult && (room.lastResult.winnerTeam === 0 || room.lastResult.winnerTeam === 1)
        ? room.lastResult.winnerTeam
        : null;
  if (declaringTeam === null && room.handLevel === 14) {
    if (levels[0] === 14 && levels[1] !== 14) declaringTeam = 0;
    else if (levels[1] === 14 && levels[0] !== 14) declaringTeam = 1;
  }
  return { aceAttempts, declaringTeam };
}

function ensureAceState(room) {
  const { aceAttempts, declaringTeam } = readAceState(room);
  room.aceAttempts = aceAttempts;
  room.declaringTeam = declaringTeam;
}

function currentHandLevelLabel(room) {
  const { aceAttempts, declaringTeam } = readAceState(room);
  if (room.handLevel === 14 && declaringTeam != null && room.levels[declaringTeam] === 14) {
    return teamLevelLabel(14, aceAttempts[declaringTeam]);
  }
  return levelLabel(room.handLevel);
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
  return team === 1 ? "Blue" : "Red";
}

function occupiedSeats(room) {
  return room.seats
    .map((seat, i) => (seat ? i : -1))
    .filter((i) => i >= 0);
}

function humanCount(room) {
  return room.seats.filter((s) => s && !s.bot).length;
}

function ensureSpectators(room) {
  if (!Array.isArray(room.spectators)) room.spectators = [];
  return room.spectators;
}

function findPlayerSeat(room, playerId) {
  return room.seats.findIndex((s) => s && s.id === playerId);
}

function findSpectatorIndex(room, playerId) {
  return ensureSpectators(room).findIndex((s) => s && s.id === playerId);
}

function isSpectator(room, playerId) {
  return findPlayerSeat(room, playerId) === -1 && findSpectatorIndex(room, playerId) !== -1;
}

function isParticipant(room, playerId) {
  return findPlayerSeat(room, playerId) !== -1 || findSpectatorIndex(room, playerId) !== -1;
}

function removeSpectator(room, playerId) {
  const specs = ensureSpectators(room);
  const idx = specs.findIndex((s) => s && s.id === playerId);
  if (idx === -1) return null;
  return specs.splice(idx, 1)[0];
}

function spectate(room, player) {
  if (room.phase === "ended") {
    return { error: "That table has ended." };
  }
  const existingSeat = findPlayerSeat(room, player.id);
  if (existingSeat !== -1) {
    room.seats[existingSeat].connected = true;
    room.seats[existingSeat].name = player.name;
    return { seat: existingSeat, alreadySeated: true };
  }
  const specs = ensureSpectators(room);
  const existingSpec = specs.find((s) => s && s.id === player.id);
  if (existingSpec) {
    existingSpec.name = player.name;
    existingSpec.connected = true;
    return { spectator: true, reconnected: true };
  }
  specs.push({
    id: player.id,
    name: player.name,
    connected: true,
  });
  pushLog(room, `${player.name} is watching.`, "spectatorJoined", {
    name: player.name,
  });
  return { spectator: true };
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
  removeSpectator(room, player.id);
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
    return { error: "Pick Red or Blue." };
  }
  const currentSeat = findPlayerSeat(room, playerId);
  if (currentSeat === -1) {
    const specIdx = findSpectatorIndex(room, playerId);
    if (specIdx !== -1 && room.phase === "lobby") {
      const spec = ensureSpectators(room)[specIdx];
      const joined = sit(room, { id: spec.id, name: spec.name }, null, targetTeam);
      if (joined.error) return joined;
      return { ok: true, seat: joined.seat, fromSpectator: true };
    }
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
  if (seat === -1) {
    const specIdx = findSpectatorIndex(room, playerId);
    if (specIdx !== -1) {
      ensureSpectators(room)[specIdx].connected = false;
    }
    return;
  }
  const name = room.seats[seat].name;
  if (room.phase === "lobby" || room.phase === "matchOver") {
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

function leaveGame(room, playerId) {
  if (room.phase === "ended") {
    return { ok: true, alreadyLeft: true };
  }
  const seat = findPlayerSeat(room, playerId);
  if (seat === -1) {
    const removed = removeSpectator(room, playerId);
    if (removed) {
      pushLog(room, `${removed.name} stopped watching.`, "spectatorLeft", {
        name: removed.name,
      });
      return { ok: true, spectator: true, roomEnded: false };
    }
    return { ok: true, alreadyLeft: true };
  }
  const name = room.seats[seat].name;
  if (room.phase === "lobby" || room.phase === "matchOver") {
    room.seats[seat] = null;
    pushLog(room, `${name} left the table.`, "leftTable", { name });
  } else {
    const botNames = ["Bot 1", "Bot 2", "Bot 3", "Bot 4"];
    const botName = botNames[seat] || `Bot ${seat + 1}`;
    room.seats[seat] = {
      id: `bot-${crypto.randomBytes(12).toString("hex")}`,
      name: botName,
      bot: true,
      connected: true,
    };
    pushLog(room, `${name} left the game. ${botName} took over.`, "leftGameBot", {
      name,
      botName,
    });
  }
  if (room.hostId === playerId) {
    const nextHost = room.seats.find((s) => s && !s.bot);
    room.hostId = nextHost ? nextHost.id : null;
  }
  if (humanCount(room) === 0) {
    room.phase = "ended";
  }
  return { ok: true, seat, roomEnded: room.phase === "ended" };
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
  room.aceAttempts = [0, 0];
  room.declaringTeam = null;
  room.handLevel = 2;
  room.handNumber = 0;
  room.winnerTeam = null;
  room.lastResult = null;
  room.lastAutoSkip = null;
  room.playedCards = [];
  pushLog(room, "Match started. Both teams begin at level 2.", "matchStarted");
  startHand(room, { firstHand: true });
  return { ok: true };
}

function startHand(room, { firstHand = false } = {}) {
  ensureAceState(room);
  room.handNumber += 1;
  room.hands = dealHands().map((hand) => sortHand(hand, room.handLevel));
  room.finishOrder = [];
  room.trick = null;
  room.passesInRow = 0;
  room.tribute = null;
  room.lastAutoSkip = null;
  room.playedCards = [];
  for (let i = 0; i < 4; i++) {
    room.hands[i] = sortHand(room.hands[i], room.handLevel);
  }
  const dealtLevelLabel = currentHandLevelLabel(room);
  pushLog(
    room,
    `Hand ${room.handNumber} dealt. Current level: ${dealtLevelLabel}.`,
    "handDealt",
    { handNumber: room.handNumber, level: dealtLevelLabel }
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

  const resistors = payers.filter((seat) => holdsBothRedJokers(room.hands[seat]));
  if (resistors.length > 0) {
    room.tribute = {
      resisted: true,
      resistedBy: resistors,
      resistedCards: resistors.map((seat) => ({
        seat,
        cards: room.hands[seat]
          .filter((c) => c.rank === "RJ")
          .slice(0, 2)
          .map(publicCard),
      })),
      pendingPayments: [],
      pendingReturns: [],
      offers: [],
      exchanges: [],
      dismissed: false,
    };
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
    resistedBy: [],
    resistedCards: [],
    banker,
    follower,
    pendingPayments: [...payers],
    offers: [],
    exchanges: [],
    pendingReturns: [],
    dismissed: false,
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
  room.tribute.offers.push({ from: seat, cardId: card.id, card: publicCard(card) });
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
    resistedBy: [],
    resistedCards: [],
    banker,
    follower,
    pendingPayments: [],
    offers: [],
    exchanges: assignments.map((ex) => ({
      from: ex.from,
      to: ex.to,
      tribute: publicCard(ex.card),
      returned: null,
    })),
    pendingReturns: assignments.map((ex) => ex.to),
    dismissed: false,
  };
  room.phase = "tributeReturn";
  room.turn = assignments[0].to;

  // Bots return immediately.
  for (const seat of [...room.tribute.pendingReturns]) {
    if (room.seats[seat]?.bot) {
      const difficulty = room.seats[seat]?.difficulty || room.botDifficulty || "medium";
      const card = chooseReturnCard(room.hands[seat], room.handLevel, {
        difficulty,
        playedCards: room.playedCards || [],
        publicTribute: room.tribute.exchanges || [],
        mySeat: seat,
      });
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
    `${seatName(room, seat)} returned ${cardLabel(card)} to ${seatName(room, exchange.from)}.`,
    "returnedTribute",
    { from: seatName(room, seat), card: cardLabel(card), to: seatName(room, exchange.from) }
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
  if (!Array.isArray(room.playedCards)) room.playedCards = [];
  const playedPublic = cards.map(publicCard);
  room.playedCards.push(...playedPublic);
  room.trick.plays[seat] = {
    type: "play",
    cards: playedPublic,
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

function isUnplayableHumanTurn(room) {
  if (!room || room.phase !== "playing") return false;
  if (!room.trick || !room.trick.current) return false;
  const seat = room.turn;
  const player = room.seats[seat];
  if (!player || player.bot) return false;
  const hand = room.hands[seat];
  if (!hand || hand.length === 0) return false;
  const current = room.trick.current;
  if (current.type === "jokerBomb" || current.type === "fourJokers") return true;
  const currentSize = current.size || (Array.isArray(current.cards) ? current.cards.length : 0);
  return hand.length < currentSize && hand.length < 4;
}

function autoPassTurn(room) {
  if (!isUnplayableHumanTurn(room)) return false;
  const seat = room.turn;
  const name = seatName(room, seat);
  room.trick.plays[seat] = { type: "pass" };
  room.passesInRow += 1;
  const entry = {
    t: Date.now(),
    text: `${name} passed.`,
    key: "passed",
    params: { name },
    privateAutoSkipSeat: seat,
  };
  room.log.push(entry);
  if (room.log.length > 40) room.log.shift();
  room.lastAutoSkip = {
    seat,
    handNumber: room.handNumber,
    at: Date.now(),
    seq: (room.lastAutoSkip?.seq || 0) + 1,
  };
  advanceAfterAction(room, seat);
  return true;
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
  if (room.tribute && !room.tribute.dismissed) {
    room.tribute.dismissed = true;
  }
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
  ensureAceState(room);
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

  const declaringTeam = room.declaringTeam;
  const isAceAttemptHand =
    declaringTeam !== null &&
    room.handLevel === 14 &&
    room.levels[declaringTeam] === 14;

  let matchWon = false;
  let stayedOnAce = false;
  let tookAceLead = false;
  let wonOnAceAttempt = null;
  let winnerGain = 0;
  let aceAdvancedTeam = null;
  let aceAdvancedFrom = null;
  let aceAdvancedTo = null;
  let aceResetTeam = null;

  if (isAceAttemptHand && winnerTeam === declaringTeam) {
    const attemptBefore = room.aceAttempts[winnerTeam] || 1;
    if (partnerPlace !== 4) {
      matchWon = true;
      wonOnAceAttempt = attemptBefore;
      room.winnerTeam = winnerTeam;
    } else if (attemptBefore < 3) {
      stayedOnAce = true;
      room.aceAttempts[winnerTeam] = attemptBefore + 1;
      aceAdvancedTeam = winnerTeam;
      aceAdvancedFrom = teamLevelLabel(14, attemptBefore);
      aceAdvancedTo = teamLevelLabel(14, attemptBefore + 1);
    } else {
      room.levels[winnerTeam] = 2;
      room.aceAttempts[winnerTeam] = 0;
      aceResetTeam = winnerTeam;
    }
  } else {
    if (isAceAttemptHand && declaringTeam !== winnerTeam) {
      const attemptBefore = room.aceAttempts[declaringTeam] || 1;
      if (attemptBefore < 3) {
        room.aceAttempts[declaringTeam] = attemptBefore + 1;
        aceAdvancedTeam = declaringTeam;
        aceAdvancedFrom = teamLevelLabel(14, attemptBefore);
        aceAdvancedTo = teamLevelLabel(14, attemptBefore + 1);
      } else {
        room.levels[declaringTeam] = 2;
        room.aceAttempts[declaringTeam] = 0;
        aceResetTeam = declaringTeam;
      }
    }

    if (room.levels[winnerTeam] < 14) {
      const previousLevel = room.levels[winnerTeam];
      const nextLevel = addLevels(previousLevel, gain);
      room.levels[winnerTeam] = nextLevel;
      if (nextLevel === 14) {
        room.aceAttempts[winnerTeam] = 1;
      }
      winnerGain = gain;
    } else {
      tookAceLead = true;
    }
  }

  room.declaringTeam = winnerTeam;
  room.handLevel = room.levels[winnerTeam];
  const winnerLevelLabel = teamLevelLabel(room.levels[winnerTeam], room.aceAttempts[winnerTeam]);

  room.lastResult = {
    banker,
    follower,
    third,
    last,
    winnerTeam,
    gain: winnerGain,
    partnerPlace,
    dwellers,
    finishOrder: [...room.finishOrder],
    matchWon,
    stayedOnAce,
    tookAceLead,
    wonOnAceAttempt,
    winnerLevelLabel,
    aceAdvancedTeam,
    aceAdvancedFrom,
    aceAdvancedTo,
    aceResetTeam,
  };
  room.phase = matchWon ? "matchOver" : "handOver";
  room.trick = room.trick || { plays: [null, null, null, null], current: null };
  const teamName = teamLabel(winnerTeam);
  if (matchWon) {
    const attemptLabel = teamLevelLabel(14, wonOnAceAttempt);
    pushLog(room, `${teamName} wins the match on ${attemptLabel}.`, "teamWonMatch", {
      team: winnerTeam,
      level: attemptLabel,
    });
  } else if (stayedOnAce) {
    pushLog(
      room,
      `${teamName} finished first but partner was last — moves from ${aceAdvancedFrom} to ${aceAdvancedTo}.`,
      "stayedOnAce",
      { team: winnerTeam, from: aceAdvancedFrom, level: aceAdvancedTo }
    );
  } else if (aceResetTeam === winnerTeam) {
    pushLog(
      room,
      `${teamName} finished first (1–4) on A3 and resets to level 2.`,
      "aceResetPartnerLast",
      { team: winnerTeam }
    );
  } else {
    if (tookAceLead) {
      pushLog(
        room,
        `${teamName} wins the hand and takes the lead for ${winnerLevelLabel} next.`,
        "tookAceLead",
        { team: winnerTeam, level: winnerLevelLabel }
      );
    } else {
      pushLog(
        room,
        `${teamName} wins the hand and rises ${winnerGain} to ${winnerLevelLabel}.`,
        "teamWonHand",
        { team: winnerTeam, gain: winnerGain, level: winnerLevelLabel }
      );
    }
    if (aceResetTeam != null && aceResetTeam !== winnerTeam) {
      pushLog(
        room,
        `${teamLabel(aceResetTeam)} failed A3 and resets to level 2.`,
        "aceResetLost",
        { team: aceResetTeam }
      );
    } else if (aceAdvancedTeam != null && aceAdvancedTeam !== winnerTeam) {
      pushLog(
        room,
        `${teamLabel(aceAdvancedTeam)} failed ${aceAdvancedFrom} and moves to ${aceAdvancedTo}.`,
        "aceFailedAttempt",
        { team: aceAdvancedTeam, from: aceAdvancedFrom, level: aceAdvancedTo }
      );
    }
  }
}

function nextHand(room, playerId) {
  if (room.phase !== "handOver") return { error: "The hand is still in progress." };
  if (room.hostId && room.hostId !== playerId) {
    const host = room.seats.find((s) => s && s.id === room.hostId);
    if (host && !host.bot) return { error: "Only the host can deal the next hand." };
  }
  fillBots(room);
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

function setBotDifficulty(room, playerId, difficulty) {
  if (room.hostId !== playerId) {
    return { error: "Only the host can change bot difficulty." };
  }
  if (room.phase !== "lobby") {
    return { error: "You can only change bot difficulty before a match starts." };
  }
  const raw = String(difficulty || "").trim().toLowerCase();
  if (!BOT_DIFFICULTIES.includes(raw)) {
    return { error: "Choose Easy, Medium, or Hard." };
  }
  room.botDifficulty = raw;
  return { ok: true, botDifficulty: raw };
}

function viewFor(room, playerId) {
  const { aceAttempts, declaringTeam } = readAceState(room);
  const seat = findPlayerSeat(room, playerId);
  const you = seat === -1 ? null : seat;
  const spectators = ensureSpectators(room);
  const spectator = you == null && findSpectatorIndex(room, playerId) !== -1;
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
  const showTribute =
    room.tribute &&
    !room.tribute.dismissed &&
    (room.phase === "tributePay" || room.phase === "tributeReturn" || room.phase === "playing");
  return {
    code: room.code,
    phase: room.phase,
    you,
    mySeat: you,
    isSpectator: spectator,
    spectatorCount: spectators.length,
    spectators: spectators.map((s) => ({ name: s.name })),
    isHost: Boolean(room.hostId && room.hostId === playerId),
    botDifficulty: normalizeDifficulty(room.botDifficulty),
    handLevel: room.handLevel,
    handLevelLabel: currentHandLevelLabel(room),
    handNumber: room.handNumber,
    levels: [
      teamLevelLabel(room.levels[0], aceAttempts[0]),
      teamLevelLabel(room.levels[1], aceAttempts[1]),
    ],
    aceAttempts,
    declaringTeam,
    turn: room.turn,
    leader: room.leader,
    winnerTeam: room.winnerTeam,
    lastResult: room.lastResult,
    noPlayableMove: Boolean(you != null && room.turn === you && isUnplayableHumanTurn(room)),
    autoSkipped:
      you != null &&
      room.lastAutoSkip &&
      room.lastAutoSkip.seat === you &&
      room.lastAutoSkip.handNumber === room.handNumber
        ? { seq: room.lastAutoSkip.seq, at: room.lastAutoSkip.at }
        : null,
    tributeEligibleIds,
    tribute: showTribute
      ? {
          resisted: Boolean(room.tribute.resisted),
          resistedBy: room.tribute.resistedBy || [],
          resistedCards: room.tribute.resistedCards || [],
          pendingPayments: room.tribute.pendingPayments || [],
          pendingReturns: room.tribute.pendingReturns || [],
          offers: (room.tribute.offers || []).map((o) => ({
            from: o.from,
            card: o.card || null,
          })),
          exchanges: (room.tribute.exchanges || []).map((ex) => ({
            from: ex.from,
            to: ex.to,
            tribute: ex.tribute,
            returned: ex.returned || null,
          })),
        }
      : null,
    seats: room.seats.map((player, i) => {
      const rawCount = room.hands[i] ? room.hands[i].length : 0;
      const isViewer = you != null && i === you;
      const visibleCount = isViewer || rawCount <= 10 ? rawCount : null;
      return {
        seat: i,
        name: player ? player.name : null,
        bot: player ? player.bot : false,
        connected: player ? player.connected : false,
        count: visibleCount,
        team: teamOf(i),
        partner: partnerOf(i),
        finished: room.finishOrder.indexOf(i),
      };
    }),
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
    log: room.log.slice(-12).map((entry) => {
      if (entry.privateAutoSkipSeat != null) {
        if (you != null && entry.privateAutoSkipSeat === you) {
          return {
            t: entry.t,
            text: `${entry.params?.name || "Player"} had no playable cards and auto-passed.`,
            key: "autoPassed",
            params: entry.params,
          };
        }
        return {
          t: entry.t,
          text: entry.text,
          key: entry.key,
          params: entry.params,
        };
      }
      return entry;
    }),
    yourTeam: you == null ? null : teamOf(you),
  };
}

module.exports = {
  createRoom,
  sit,
  spectate,
  switchTeam,
  setBotDifficulty,
  leave,
  leaveGame,
  fillBots,
  startMatch,
  playCards,
  passTurn,
  isUnplayableHumanTurn,
  autoPassTurn,
  applyTribute,
  applyReturn,
  nextHand,
  endGame,
  viewFor,
  findPlayerSeat,
  findSpectatorIndex,
  isSpectator,
  isParticipant,
  startHand,
};
