"use strict";

const { suggestPlay, highestTributeCard, chooseReturnCard } = require("./combos");
const { normalizeDifficulty } = require("./ai");
const { partnerOf, teamOf, nextSeat } = require("./cards");

function partnerIsWinning(room, seat) {
  if (!room.trick || !room.trick.current || room.trick.lastPlayer == null) return false;
  return room.trick.lastPlayer === partnerOf(seat);
}

function tableContext(room, seat) {
  const partner = partnerOf(seat);
  const myTeam = teamOf(seat);
  const seatCounts = [0, 1, 2, 3].map((s) => room.hands[s]?.length ?? 0);
  const partnerCount = seatCounts[partner];
  const partnerFinished = room.finishOrder.includes(partner);

  const oppCounts = [];
  for (let s = 0; s < 4; s++) {
    if (teamOf(s) !== myTeam && seatCounts[s] > 0) {
      oppCounts.push(seatCounts[s]);
    }
  }
  const minOpponentCount = oppCounts.length ? Math.min(...oppCounts) : 27;

  let next = nextSeat(seat);
  let nextOpponentCount = 27;
  for (let i = 0; i < 3; i++) {
    if (teamOf(next) !== myTeam && seatCounts[next] > 0) {
      nextOpponentCount = seatCounts[next];
      break;
    }
    next = nextSeat(next);
  }

  let prev = (seat + 3) % 4;
  let prevOpponentCount = 27;
  for (let i = 0; i < 3; i++) {
    if (teamOf(prev) !== myTeam && seatCounts[prev] > 0) {
      prevOpponentCount = seatCounts[prev];
      break;
    }
    prev = (prev + 3) % 4;
  }

  const lastPlayer = room.trick?.lastPlayer;
  const lastPlayerCount = lastPlayer != null ? seatCounts[lastPlayer] ?? 27 : 27;
  const difficulty = normalizeDifficulty(room.seats[seat]?.difficulty || room.botDifficulty);
  const publicTribute = (room.tribute?.exchanges || []).map((ex) => ({
    from: ex.from,
    to: ex.to,
    tribute: ex.tribute || null,
    returned: ex.returned || null,
  }));

  return {
    difficulty,
    mySeat: seat,
    lastPlayer: lastPlayer ?? null,
    passesInRow: room.passesInRow || 0,
    partnerWinning: partnerIsWinning(room, seat),
    leading: !room.trick?.current,
    partnerCount,
    partnerFinished,
    lastPlayerCount,
    minOpponentCount,
    nextOpponentCount,
    prevOpponentCount,
    seatCounts,
    finishOrder: [...(room.finishOrder || [])],
    playedCards: [...(room.playedCards || [])],
    publicTribute,
  };
}

function stepBot(room, engine) {
  if (room.phase === "tributePay" && room.tribute) {
    const pending = (room.tribute.pendingPayments || []).find((s) => room.seats[s]?.bot);
    if (pending == null) return false;
    const card = highestTributeCard(room.hands[pending], room.handLevel);
    if (!card) return false;
    engine.applyTribute(room, pending, card.id);
    return true;
  }
  if (room.phase === "tributeReturn" && room.tribute) {
    const pending = room.tribute.pendingReturns.find((s) => room.seats[s]?.bot);
    if (pending == null) return false;
    const ctx = tableContext(room, pending);
    const card = chooseReturnCard(room.hands[pending], room.handLevel, ctx);
    if (!card) return false;
    engine.applyReturn(room, pending, card.id);
    return true;
  }
  if (room.phase !== "playing") return false;
  const seat = room.turn;
  if (!room.seats[seat]?.bot) return false;
  if (room.hands[seat].length === 0) return false;

  const ctx = tableContext(room, seat);
  const choice = suggestPlay(room.hands[seat], room.handLevel, room.trick?.current, {
    ...ctx,
    allowSmartPass: true,
  });
  if (!choice) {
    if (ctx.leading) engine.playCards(room, seat, [room.hands[seat][0].id]);
    else engine.passTurn(room, seat);
    return true;
  }
  engine.playCards(
    room,
    seat,
    choice.cards.map((c) => c.id)
  );
  return true;
}

function actBots(room, engine) {
  let guard = 0;
  while (guard++ < 2500) {
    if (!stepBot(room, engine)) break;
  }
}

module.exports = { actBots, stepBot, tableContext };
