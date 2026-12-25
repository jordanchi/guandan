"use strict";

const { suggestPlay, lowestReturnCard } = require("./combos");
const { partnerOf } = require("./cards");

function partnerIsWinning(room, seat) {
  if (!room.trick || !room.trick.current || room.trick.lastPlayer == null) return false;
  return room.trick.lastPlayer === partnerOf(seat);
}

function stepBot(room, engine) {
  if (room.phase === "tributeReturn" && room.tribute) {
    const pending = room.tribute.pendingReturns.find((s) => room.seats[s]?.bot);
    if (pending == null) return false;
    const card = lowestReturnCard(room.hands[pending], room.handLevel);
    if (!card) return false;
    engine.applyReturn(room, pending, card.id);
    return true;
  }
  if (room.phase !== "playing") return false;
  const seat = room.turn;
  if (!room.seats[seat]?.bot) return false;
  if (room.hands[seat].length === 0) return false;

  const leading = !room.trick?.current;
  const choice = suggestPlay(room.hands[seat], room.handLevel, room.trick?.current, {
    partnerWinning: partnerIsWinning(room, seat),
    leading,
  });
  if (!choice) {
    if (leading) engine.playCards(room, seat, [room.hands[seat][0].id]);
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

module.exports = { actBots, stepBot };
