"use strict";

const path = require("path");
const http = require("http");
const express = require("express");
const { WebSocketServer } = require("ws");
const engine = require("./game/engine");
const { stepBot } = require("./game/bot");
const { suggestPlay } = require("./game/combos");

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";

const app = express();
app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

const rooms = new Map();
const sockets = new Map();

function makeCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 4; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  return rooms.has(code) ? makeCode() : code;
}

function cleanName(name) {
  const text = String(name || "")
    .replace(/[^\w \-'.]/g, "")
    .trim()
    .slice(0, 16);
  return text || "Player";
}

function send(ws, payload) {
  if (ws.readyState === 1) ws.send(JSON.stringify(payload));
}

function broadcast(room) {
  for (const [ws, meta] of sockets) {
    if (meta.roomCode === room.code) {
      send(ws, { type: "state", state: engine.viewFor(room, meta.playerId) });
    }
  }
}

function scheduleBots(room) {
  if (room.botTimer) return;
  const tick = () => {
    room.botTimer = null;
    if (!rooms.has(room.code)) return;
    const acted = stepBot(room, engine);
    if (acted) {
      broadcast(room);
      room.botTimer = setTimeout(tick, 550);
    }
  };
  room.botTimer = setTimeout(tick, 400);
}

function getRoom(code) {
  return rooms.get(String(code || "").toUpperCase());
}

wss.on("connection", (ws) => {
  const meta = { playerId: null, name: "Player", roomCode: null };
  sockets.set(ws, meta);

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      send(ws, { type: "error", message: "Bad message." });
      return;
    }
    try {
      handle(ws, meta, msg);
    } catch (err) {
      console.error(err);
      send(ws, { type: "error", message: "Server error." });
    }
  });

  ws.on("close", () => {
    sockets.delete(ws);
    if (meta.roomCode) {
      const room = rooms.get(meta.roomCode);
      if (room && meta.playerId) {
        engine.leave(room, meta.playerId);
        broadcast(room);
      }
    }
  });
});

function handle(ws, meta, msg) {
  if (msg.type === "hello") {
    meta.playerId = String(msg.playerId || "").slice(0, 64) || `p-${Math.random().toString(36).slice(2)}`;
    meta.name = cleanName(msg.name);
    send(ws, { type: "hello", playerId: meta.playerId });
    return;
  }
  if (!meta.playerId) {
    send(ws, { type: "error", message: "Say hello first." });
    return;
  }

  if (msg.type === "create") {
    const code = makeCode();
    const room = engine.createRoom(code);
    rooms.set(code, room);
    meta.roomCode = code;
    const result = engine.sit(room, { id: meta.playerId, name: meta.name }, 0);
    if (result.error) {
      send(ws, { type: "error", message: result.error });
      return;
    }
    broadcast(room);
    return;
  }

  if (msg.type === "join") {
    const room = getRoom(msg.code);
    if (!room) {
      send(ws, { type: "error", message: "No table with that code." });
      return;
    }
    meta.roomCode = room.code;
    const result = engine.sit(room, { id: meta.playerId, name: meta.name }, msg.seat);
    if (result.error) {
      send(ws, { type: "error", message: result.error });
      return;
    }
    broadcast(room);
    scheduleBots(room);
    return;
  }

  const room = meta.roomCode ? rooms.get(meta.roomCode) : null;
  if (!room) {
    send(ws, { type: "error", message: "Join a table first." });
    return;
  }

  const seat = engine.findPlayerSeat(room, meta.playerId);

  if (msg.type === "start") {
    const result = engine.startMatch(room, meta.playerId, { fillEmpty: msg.fillEmpty !== false });
    if (result.error) send(ws, { type: "error", message: result.error });
    else {
      broadcast(room);
      scheduleBots(room);
    }
    return;
  }

  if (msg.type === "play") {
    const result = engine.playCards(room, seat, msg.cardIds || []);
    if (result.error) send(ws, { type: "error", message: result.error });
    else {
      broadcast(room);
      scheduleBots(room);
    }
    return;
  }

  if (msg.type === "pass") {
    const result = engine.passTurn(room, seat);
    if (result.error) send(ws, { type: "error", message: result.error });
    else {
      broadcast(room);
      scheduleBots(room);
    }
    return;
  }

  if (msg.type === "returnTribute") {
    const result = engine.applyReturn(room, seat, msg.cardId);
    if (result.error) send(ws, { type: "error", message: result.error });
    else {
      broadcast(room);
      scheduleBots(room);
    }
    return;
  }

  if (msg.type === "nextHand") {
    const result = engine.nextHand(room, meta.playerId);
    if (result.error) send(ws, { type: "error", message: result.error });
    else {
      broadcast(room);
      scheduleBots(room);
    }
    return;
  }

  if (msg.type === "hint") {
    if (seat < 0 || room.phase !== "playing" || room.turn !== seat) {
      send(ws, { type: "error", message: "Hint is only available on your turn." });
      return;
    }
    const leading = !room.trick?.current;
    const choice = suggestPlay(room.hands[seat], room.handLevel, room.trick?.current, {
      partnerWinning: false,
      leading,
    });
    if (!choice) {
      send(ws, { type: "hint", cardIds: [], label: "Pass" });
      return;
    }
    send(ws, {
      type: "hint",
      cardIds: choice.cards.map((c) => c.id),
      label: choice.interpretation.label,
    });
    return;
  }

  send(ws, { type: "error", message: "Unknown action." });
}

server.listen(PORT, HOST, () => {
  console.log(`Guandan listening on http://${HOST}:${PORT}`);
});
