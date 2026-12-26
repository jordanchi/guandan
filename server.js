"use strict";

const path = require("path");
const crypto = require("crypto");
const http = require("http");
const express = require("express");
const { WebSocketServer } = require("ws");
const engine = require("./game/engine");
const { stepBot, tableContext } = require("./game/bot");
const { suggestPlay } = require("./game/combos");

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const SESSION_TTL_MS = 45000;

const app = express();
app.use(express.json({ limit: "16kb" }));
app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

const rooms = new Map();
const sockets = new Map();
const sessions = new Map();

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

function send(conn, payload) {
  if (!conn) return;
  if (typeof conn.sendJson === "function") {
    conn.sendJson(payload);
    return;
  }
  if (conn.readyState === 1) conn.send(JSON.stringify(payload));
}

function broadcast(room) {
  for (const [conn, meta] of sockets) {
    if (meta.roomCode === room.code) {
      send(conn, { type: "state", state: engine.viewFor(room, meta.playerId) });
    }
  }
  for (const session of sessions.values()) {
    if (session.meta.roomCode === room.code) {
      enqueue(session, { type: "state", state: engine.viewFor(room, session.meta.playerId) });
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

function enqueue(session, payload) {
  session.queue.push(payload);
  session.lastSeen = Date.now();
  const waiters = session.waiters.splice(0);
  for (const waiter of waiters) waiter();
}

function dropConnection(meta) {
  if (!meta.roomCode || !meta.playerId) return;
  const room = rooms.get(meta.roomCode);
  if (!room) return;
  engine.leave(room, meta.playerId);
  broadcast(room);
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
    dropConnection(meta);
  });
});

function handle(conn, meta, msg) {
  if (!msg || typeof msg !== "object") {
    send(conn, { type: "error", message: "Bad message." });
    return;
  }
  if (msg.type === "hello") {
    meta.playerId = String(msg.playerId || "").slice(0, 64) || `p-${Math.random().toString(36).slice(2)}`;
    meta.name = cleanName(msg.name);
    send(conn, { type: "hello", playerId: meta.playerId });
    return;
  }
  if (!meta.playerId) {
    send(conn, { type: "error", message: "Say hello first." });
    return;
  }

  if (msg.type === "create") {
    const code = makeCode();
    const room = engine.createRoom(code);
    rooms.set(code, room);
    meta.roomCode = code;
    const result = engine.sit(room, { id: meta.playerId, name: meta.name }, 0);
    if (result.error) {
      send(conn, { type: "error", message: result.error });
      return;
    }
    broadcast(room);
    return;
  }

  if (msg.type === "join") {
    const room = getRoom(msg.code);
    if (!room) {
      send(conn, { type: "error", message: "No table with that code." });
      return;
    }
    meta.roomCode = room.code;
    const result = engine.sit(room, { id: meta.playerId, name: meta.name }, msg.seat);
    if (result.error) {
      send(conn, { type: "error", message: result.error });
      return;
    }
    broadcast(room);
    scheduleBots(room);
    return;
  }

  const room = meta.roomCode ? rooms.get(meta.roomCode) : null;
  if (!room) {
    send(conn, { type: "error", message: "Join a table first." });
    return;
  }

  const seat = engine.findPlayerSeat(room, meta.playerId);

  if (msg.type === "start") {
    const result = engine.startMatch(room, meta.playerId, { fillEmpty: msg.fillEmpty !== false });
    if (result.error) send(conn, { type: "error", message: result.error });
    else {
      broadcast(room);
      scheduleBots(room);
    }
    return;
  }

  if (msg.type === "play") {
    const result = engine.playCards(room, seat, msg.cardIds || []);
    if (result.error) send(conn, { type: "error", message: result.error });
    else {
      broadcast(room);
      scheduleBots(room);
    }
    return;
  }

  if (msg.type === "pass") {
    const result = engine.passTurn(room, seat);
    if (result.error) send(conn, { type: "error", message: result.error });
    else {
      broadcast(room);
      scheduleBots(room);
    }
    return;
  }

  if (msg.type === "returnTribute") {
    const result = engine.applyReturn(room, seat, msg.cardId);
    if (result.error) send(conn, { type: "error", message: result.error });
    else {
      broadcast(room);
      scheduleBots(room);
    }
    return;
  }

  if (msg.type === "nextHand") {
    const result = engine.nextHand(room, meta.playerId);
    if (result.error) send(conn, { type: "error", message: result.error });
    else {
      broadcast(room);
      scheduleBots(room);
    }
    return;
  }

  if (msg.type === "hint") {
    if (seat < 0 || room.phase !== "playing" || room.turn !== seat) {
      send(conn, { type: "error", message: "Hint is only available on your turn." });
      return;
    }
    const ctx = tableContext(room, seat);
    const choice = suggestPlay(room.hands[seat], room.handLevel, room.trick?.current, {
      ...ctx,
      partnerWinning: false,
      allowSmartPass: false,
    });
    if (!choice) {
      send(conn, { type: "hint", cardIds: [], label: "Pass" });
      return;
    }
    send(conn, {
      type: "hint",
      cardIds: choice.cards.map((c) => c.id),
      label: choice.interpretation.label,
    });
    return;
  }

  send(conn, { type: "error", message: "Unknown action." });
}

function httpConn(session) {
  return {
    sendJson(payload) {
      enqueue(session, payload);
    },
  };
}

app.post("/api/connect", (req, res) => {
  const token = crypto.randomBytes(24).toString("hex");
  const session = {
    token,
    meta: { playerId: null, name: "Player", roomCode: null },
    queue: [],
    waiters: [],
    lastSeen: Date.now(),
  };
  sessions.set(token, session);
  const conn = httpConn(session);
  handle(conn, session.meta, {
    type: "hello",
    playerId: req.body?.playerId,
    name: req.body?.name,
  });
  res.json({ token, messages: session.queue.splice(0) });
});

app.post("/api/message", (req, res) => {
  const session = sessions.get(String(req.body?.token || ""));
  if (!session) {
    res.status(401).json({ error: "Unknown session." });
    return;
  }
  session.lastSeen = Date.now();
  try {
    handle(httpConn(session), session.meta, req.body?.message || {});
  } catch (err) {
    console.error(err);
    enqueue(session, { type: "error", message: "Server error." });
  }
  res.json({ messages: session.queue.splice(0) });
});

app.get("/api/poll", (req, res) => {
  const session = sessions.get(String(req.query.token || ""));
  if (!session) {
    res.status(401).json({ error: "Unknown session." });
    return;
  }
  session.lastSeen = Date.now();
  if (session.queue.length) {
    res.json({ messages: session.queue.splice(0) });
    return;
  }
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    res.json({ messages: session.queue.splice(0) });
  };
  const timer = setTimeout(finish, 20000);
  session.waiters.push(finish);
  req.on("close", () => {
    session.waiters = session.waiters.filter((waiter) => waiter !== finish);
    if (!settled) {
      settled = true;
      clearTimeout(timer);
    }
  });
});

setInterval(() => {
  const now = Date.now();
  for (const [token, session] of sessions) {
    if (now - session.lastSeen > SESSION_TTL_MS) {
      sessions.delete(token);
      dropConnection(session.meta);
    }
  }
}, 10000).unref();

server.listen(PORT, HOST, () => {
  console.log(`Guandan listening on http://${HOST}:${PORT}`);
});
