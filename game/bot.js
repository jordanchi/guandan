"use strict";

const { suggestPlay, highestTributeCard, chooseReturnCard } = require("./combos");
const { partnerOf, teamOf, nextSeat } = require("./cards");

function partnerIsWinning(room, seat) {
  if (!room.trick || !room.trick.current || room.trick.lastPlayer == null) return false;
  return room.trick.lastPlayer === partnerOf(seat);
}

function tableContext(room, seat) {
  const partner = partnerOf(seat);
  const myTeam = teamOf(seat);
  const partnerCount = room.hands[partner]?.length ?? 0;
  const partnerFinished = room.finishOrder.includes(partner);

  const oppCounts = [];
  for (let s = 0; s < 4; s++) {
    if (teamOf(s) !== myTeam && room.hands[s].length > 0) {
      oppCounts.push(room.hands[s].length);
    }
  }
  const minOpponentCount = oppCounts.length ? Math.min(...oppCounts) : 27;

  let next = nextSeat(seat);
  let nextOpponentCount = 27;
  for (let i = 0; i < 3; i++) {
    if (teamOf(next) !== myTeam && room.hands[next].length > 0) {
      nextOpponentCount = room.hands[next].length;
      break;
    }
    next = nextSeat(next);
  }

  const lastPlayer = room.trick?.lastPlayer;
  const lastPlayerCount = lastPlayer != null ? room.hands[lastPlayer]?.length ?? 27 : 27;

  return {
    partnerWinning: partnerIsWinning(room, seat),
    leading: !room.trick?.current,
    partnerCount,
    partnerFinished,
    lastPlayerCount,
    minOpponentCount,
    nextOpponentCount,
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
    const card = chooseReturnCard(room.hands[pending], room.handLevel);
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
