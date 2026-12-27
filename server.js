"use strict";

const path = require("path");
const crypto = require("crypto");
const http = require("http");
const express = require("express");
const { WebSocketServer } = require("ws");
const engine = require("./game/engine");
const { stepBot } = require("./game/bot");
const { sql, withTransaction, initDb } = require("./game/db");

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const BOT_FIRST_DELAY_MS = 400;
const BOT_STEP_DELAY_MS = 500;
const AUTO_SKIP_DELAY_MS = Math.max(50, Number(process.env.AUTO_SKIP_DELAY_MS) || 1350);
const STALE_TTL_HOURS = 24;
const MAX_ACTIVE_ROOMS = 500;
const MAX_ROOMS_PER_HOST = 3;
const MAX_SESSIONS = 10000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_ROOMS_PER_IP = 15;
const MAX_CONNECTS_PER_IP = 60;

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "16kb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/health", async (_req, res) => {
  try {
    const rows = await sql(
      "select count(*)::int as count from guandan_rooms where (state->>'phase') is distinct from 'ended'"
    );
    res.json({ ok: true, rooms: rows[0]?.count ?? 0 });
  } catch (err) {
    console.error("Health check failed:", err.message);
    res.status(500).json({ ok: false });
  }
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 16 * 1024 });

const sockets = new Map();
const localBotTimers = new Map();
const rateBuckets = new Map();

function checkRateLimit(bucket, key, limit) {
  const now = Date.now();
  const id = `${bucket}:${key || "unknown"}`;
  let entry = rateBuckets.get(id);
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + RATE_WINDOW_MS };
    rateBuckets.set(id, entry);
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || "unknown").slice(0, 64);
}

function extractHeaderToken(req) {
  const auth = String(req.get("authorization") || "").trim();
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const headerToken = String(req.get("x-session-token") || "").trim();
  return headerToken || "";
}

function randomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 4; i++) {
    code += alphabet[crypto.randomInt(alphabet.length)];
  }
  return code;
}

function cleanCode(code) {
  return String(code || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
}

function cleanName(name) {
  const text = String(name || "")
    .replace(/[^\w \-'.\u4e00-\u9fff\u00c0-\u024f]/g, "")
    .trim()
    .slice(0, 16);
  return text || "Player";
}

function cleanTeam(team) {
  if (team === 0 || team === "0") return 0;
  if (team === 1 || team === "1") return 1;
  return null;
}

function computeNextBotAt(room, delayMs = BOT_FIRST_DELAY_MS) {
  if (!room || room.phase === "ended") return 0;
  if (room.phase === "playing" && room.seats[room.turn]?.bot) {
    return Date.now() + delayMs;
  }
  if (
    room.phase === "tributePay" &&
    room.tribute &&
    (room.tribute.pendingPayments || []).some((seat) => room.seats[seat]?.bot)
  ) {
    return Date.now() + delayMs;
  }
  if (
    room.phase === "tributeReturn" &&
    room.tribute &&
    (room.tribute.pendingReturns || []).some((seat) => room.seats[seat]?.bot)
  ) {
    return Date.now() + delayMs;
  }
  if (engine.isUnplayableHumanTurn(room)) {
    return Date.now() + AUTO_SKIP_DELAY_MS;
  }
  return 0;
}

function sendWs(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastWs(room, version, excludeWs = null) {
  for (const [ws, meta] of sockets) {
    if (ws === excludeWs) continue;
    if (!meta.authenticated || meta.roomCode !== room.code) continue;
    if (room.phase === "ended") {
      meta.roomCode = null;
      sendWs(ws, { type: "ended", message: "The host ended the game." });
    } else {
      sendWs(ws, {
        type: "state",
        version,
        state: engine.viewFor(room, meta.playerId),
      });
    }
  }
}

function clearLocalBotTimer(code) {
  const existing = localBotTimers.get(code);
  if (existing) {
    clearTimeout(existing);
    localBotTimers.delete(code);
  }
}

function scheduleLocalBot(code, nextBotAt) {
  clearLocalBotTimer(code);
  if (!nextBotAt || nextBotAt <= 0) return;
  const delay = Math.max(25, nextBotAt - Date.now());
  const timer = setTimeout(async () => {
    localBotTimers.delete(code);
    try {
      await maybeAdvanceBot(code);
    } catch (err) {
      console.error("Bot step error:", err.message);
    }
  }, delay);
  timer.unref();
  localBotTimers.set(code, timer);
}

async function upsertSession(token, meta) {
  await sql(
    `insert into guandan_sessions (token, player_id, name, room_code, last_seen)
     values ($1, $2, $3, $4, now())
     on conflict (token) do update set
       name = excluded.name,
       room_code = excluded.room_code,
       last_seen = now()`,
    [token, meta.playerId, meta.name, meta.roomCode || null]
  );
}

async function loadSession(token) {
  const cleanToken = String(token || "").trim();
  if (!cleanToken || cleanToken.length < 32 || cleanToken.length > 128) return null;
  const rows = await sql(
    `update guandan_sessions
       set last_seen = now()
     where token = $1
     returning token, player_id, name, room_code`,
    [cleanToken]
  );
  if (!rows[0]) return null;
  return {
    token: rows[0].token,
    meta: {
      playerId: rows[0].player_id,
      name: rows[0].name,
      roomCode: rows[0].room_code || null,
    },
  };
}

async function createPersistedRoom(meta, ip, team = 0) {
  if (!checkRateLimit("create-room", ip, MAX_ROOMS_PER_IP)) {
    return { error: "Too many tables created recently. Please wait a moment." };
  }

  const counts = await sql(
    `select
       count(*) filter (where (state->>'phase') is distinct from 'ended')::int as active_total,
       count(*) filter (
         where (state->>'phase') is distinct from 'ended'
           and state->>'hostId' = $1
       )::int as host_active
     from guandan_rooms`,
    [meta.playerId]
  );
  let activeTotal = counts[0]?.active_total ?? 0;
  const hostActive = counts[0]?.host_active ?? 0;

  if (activeTotal >= MAX_ACTIVE_ROOMS) {
    await pruneStaleRecords();
    const recheck = await sql(
      "select count(*)::int as active_total from guandan_rooms where (state->>'phase') is distinct from 'ended'"
    );
    activeTotal = recheck[0]?.active_total ?? 0;
    if (activeTotal >= MAX_ACTIVE_ROOMS) {
      return { error: "The server is at table capacity. Please try again shortly." };
    }
  }

  if (hostActive >= MAX_ROOMS_PER_HOST) {
    return { error: "You already have active tables open. End one before creating another." };
  }

  const targetTeam = team === 1 ? 1 : 0;
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = randomCode();
    const room = engine.createRoom(code);
    const result = engine.sit(room, { id: meta.playerId, name: meta.name }, null, targetTeam);
    if (result.error) return { error: result.error };
    try {
      const rows = await sql(
        `insert into guandan_rooms (code, version, state, next_bot_at, updated_at)
         values ($1, 1, $2::jsonb, 0, now())
         returning version`,
        [code, JSON.stringify(room)]
      );
      return { room, version: rows[0].version, nextBotAt: 0 };
    } catch (err) {
      if (err && err.code === "23505") continue;
      throw err;
    }
  }
  return { error: "Could not allocate a table code. Please try again." };
}

async function mutateRoom(code, mutator, excludeWs = null) {
  const outcome = await withTransaction(async (txSql) => {
    const rows = await txSql(
      "select code, version, state, next_bot_at from guandan_rooms where code = $1 for update",
      [code]
    );
    if (!rows[0]) return { notFound: true };
    const room = rows[0].state;
    const prevVersion = Number(rows[0].version);
    const res = mutator(room);
    if (res.error) return { error: res.error, room, version: prevVersion };
    if (!res.changed) {
      return {
        room,
        version: prevVersion,
        nextBotAt: Number(rows[0].next_bot_at) || 0,
        changed: false,
        extra: res.extra,
      };
    }
    const nextVersion = prevVersion + 1;
    const nextBotAt = computeNextBotAt(room, res.botDelayMs ?? BOT_FIRST_DELAY_MS);
    await txSql(
      `update guandan_rooms
          set version = $2,
              state = $3::jsonb,
              next_bot_at = $4,
              updated_at = now()
        where code = $1`,
      [code, nextVersion, JSON.stringify(room), nextBotAt]
    );
    return { room, version: nextVersion, nextBotAt, changed: true, extra: res.extra };
  });

  if (outcome.changed && outcome.room) {
    broadcastWs(outcome.room, outcome.version, excludeWs);
    if (outcome.room.phase === "ended") {
      clearLocalBotTimer(code);
    } else {
      scheduleLocalBot(code, outcome.nextBotAt);
    }
  }
  return outcome;
}

async function maybeAdvanceBot(code) {
  if (!code) return null;
  const outcome = await withTransaction(async (txSql) => {
    const rows = await txSql(
      "select code, version, state, next_bot_at from guandan_rooms where code = $1 for update",
      [code]
    );
    if (!rows[0]) return null;
    const room = rows[0].state;
    let version = Number(rows[0].version);
    let nextBotAt = Number(rows[0].next_bot_at) || 0;
    let acted = false;

    if (room.phase !== "ended" && nextBotAt > 0 && Date.now() >= nextBotAt) {
      acted = Boolean(stepBot(room, engine));
      if (!acted && engine.isUnplayableHumanTurn(room)) {
        acted = Boolean(engine.autoPassTurn(room));
      }
      if (acted) {
        version += 1;
        nextBotAt = computeNextBotAt(room, BOT_STEP_DELAY_MS);
        await txSql(
          `update guandan_rooms
              set version = $2,
                  state = $3::jsonb,
                  next_bot_at = $4,
                  updated_at = now()
            where code = $1`,
          [code, version, JSON.stringify(room), nextBotAt]
        );
      } else {
        nextBotAt = computeNextBotAt(room, BOT_STEP_DELAY_MS);
        await txSql("update guandan_rooms set next_bot_at = $2 where code = $1", [
          code,
          nextBotAt,
        ]);
      }
    }

    return { room, version, nextBotAt, acted };
  });

  if (outcome && outcome.acted) {
    broadcastWs(outcome.room, outcome.version);
    scheduleLocalBot(code, outcome.nextBotAt);
  } else if (outcome && outcome.nextBotAt > 0 && !localBotTimers.has(code)) {
    scheduleLocalBot(code, outcome.nextBotAt);
  }
  return outcome;
}

async function handleAction(meta, msg, { sourceWs = null, ip = "unknown" } = {}) {
  if (!msg || typeof msg !== "object") {
    return [{ type: "error", message: "Bad message." }];
  }

  if (!meta.playerId) {
    return [{ type: "error", message: "Unauthorized." }];
  }

  if (msg.type === "hello") {
    // Player identity is strictly server-issued; hello may only update display name.
    if (msg.name) meta.name = cleanName(msg.name);
    return [{ type: "hello" }];
  }

  if (msg.name) {
    meta.name = cleanName(msg.name);
  }

  if (msg.type === "create") {
    const team = cleanTeam(msg.team) ?? 0;
    const created = await createPersistedRoom(meta, ip, team);
    if (created.error) return [{ type: "error", message: created.error }];
    meta.roomCode = created.room.code;
    return [
      {
        type: "state",
        version: created.version,
        state: engine.viewFor(created.room, meta.playerId),
      },
    ];
  }

  if (msg.type === "join") {
    const code = cleanCode(msg.code);
    if (!code) return [{ type: "error", message: "Enter a table code." }];
    const team = cleanTeam(msg.team);
    const joined = await mutateRoom(
      code,
      (room) => {
        const result = engine.sit(
          room,
          { id: meta.playerId, name: meta.name },
          msg.seat,
          team
        );
        if (result.error) return { error: result.error };
        return { changed: true };
      },
      sourceWs
    );
    if (joined.notFound) return [{ type: "error", message: "No table with that code." }];
    if (joined.error) return [{ type: "error", message: joined.error }];
    meta.roomCode = joined.room.code;
    return [
      {
        type: "state",
        version: joined.version,
        state: engine.viewFor(joined.room, meta.playerId),
      },
    ];
  }

  if (msg.type === "spectate") {
    const code = cleanCode(msg.code);
    if (!code) return [{ type: "error", message: "Enter a table code." }];
    const watched = await mutateRoom(
      code,
      (room) => {
        const result = engine.spectate(room, { id: meta.playerId, name: meta.name });
        if (result.error) return { error: result.error };
        return { changed: true };
      },
      sourceWs
    );
    if (watched.notFound) return [{ type: "error", message: "No table with that code." }];
    if (watched.error) return [{ type: "error", message: watched.error }];
    meta.roomCode = watched.room.code;
    return [
      {
        type: "state",
        version: watched.version,
        state: engine.viewFor(watched.room, meta.playerId),
      },
    ];
  }

  const roomCode = meta.roomCode;
  if (!roomCode) {
    return [{ type: "error", message: "Join a table first." }];
  }

  if (msg.type === "leaveGame") {
    const left = await mutateRoom(
      roomCode,
      (room) => {
        if (room.phase === "ended") return { changed: false };
        const result = engine.leaveGame(room, meta.playerId);
        if (result.error) return { error: result.error };
        return { changed: !result.alreadyLeft };
      },
      sourceWs
    );
    meta.roomCode = null;
    if (left.error) return [{ type: "error", message: left.error }];
    return [{ type: "left", message: "You left the game." }];
  }

  if (msg.type === "endGame") {
    const ended = await mutateRoom(
      roomCode,
      (room) => {
        const result = engine.endGame(room, meta.playerId);
        if (result.error) return { error: result.error };
        return { changed: true };
      },
      sourceWs
    );
    if (ended.notFound) {
      meta.roomCode = null;
      return [{ type: "ended", message: "Game ended.", byHost: true }];
    }
    if (ended.error) return [{ type: "error", message: ended.error }];
    meta.roomCode = null;
    return [{ type: "ended", message: "Game ended.", byHost: true }];
  }

  const actions = {
    switchTeam: (room) => engine.switchTeam(room, meta.playerId, cleanTeam(msg.team)),
    setBotDifficulty: (room) => engine.setBotDifficulty(room, meta.playerId, msg.difficulty),
    start: (room) =>
      engine.startMatch(room, meta.playerId, { fillEmpty: msg.fillEmpty !== false }),
    play: (room) => {
      const seat = engine.findPlayerSeat(room, meta.playerId);
      if (seat === -1) return { error: "Spectators cannot play." };
      return engine.playCards(room, seat, msg.cardIds || []);
    },
    pass: (room) => {
      const seat = engine.findPlayerSeat(room, meta.playerId);
      if (seat === -1) return { error: "Spectators cannot play." };
      return engine.passTurn(room, seat);
    },
    payTribute: (room) => {
      const seat = engine.findPlayerSeat(room, meta.playerId);
      if (seat === -1) return { error: "Spectators cannot play." };
      return engine.applyTribute(room, seat, msg.cardId);
    },
    returnTribute: (room) => {
      const seat = engine.findPlayerSeat(room, meta.playerId);
      if (seat === -1) return { error: "Spectators cannot play." };
      return engine.applyReturn(room, seat, msg.cardId);
    },
    nextHand: (room) => engine.nextHand(room, meta.playerId),
  };

  const runner = actions[msg.type];
  if (!runner) {
    return [{ type: "error", message: "Unknown action." }];
  }

  const updated = await mutateRoom(
    roomCode,
    (room) => {
      if (room.phase === "ended") return { extra: { ended: true }, changed: false };
      const result = runner(room);
      if (result.error) return { error: result.error };
      return { changed: true };
    },
    sourceWs
  );

  if (updated.notFound) return [{ type: "error", message: "Join a table first." }];
  if (updated.extra?.ended) {
    meta.roomCode = null;
    return [{ type: "ended", message: "The host ended the game." }];
  }
  if (updated.error) return [{ type: "error", message: updated.error }];

  return [
    {
      type: "state",
      version: updated.version,
      state: engine.viewFor(updated.room, meta.playerId),
    },
  ];
}

async function dropWsConnection(meta) {
  if (!meta.authenticated || !meta.roomCode || !meta.playerId) return;
  try {
    await mutateRoom(meta.roomCode, (room) => {
      if (room.phase === "ended") return { changed: false };
      if (!engine.isParticipant(room, meta.playerId)) return { changed: false };
      engine.leave(room, meta.playerId);
      return { changed: true };
    });
  } catch (err) {
    console.error("Drop connection error:", err.message);
  }
}

wss.on("connection", (ws, req) => {
  const ip = String(
    req.headers["x-forwarded-for"]?.toString().split(",")[0].trim() ||
      req.socket?.remoteAddress ||
      "unknown"
  ).slice(0, 64);
  const meta = {
    authenticated: false,
    token: null,
    playerId: null,
    name: "Player",
    roomCode: null,
  };
  sockets.set(ws, meta);

  let queue = Promise.resolve();
  ws.on("message", (raw) => {
    queue = queue.then(async () => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        sendWs(ws, { type: "error", message: "Bad message." });
        return;
      }
      try {
        if (!meta.authenticated) {
          if (!msg || msg.type !== "auth" || typeof msg.token !== "string") {
            sendWs(ws, { type: "error", message: "Unauthorized." });
            ws.close(4001, "Unauthorized");
            return;
          }
          const session = await loadSession(msg.token);
          if (!session) {
            sendWs(ws, { type: "error", message: "Unauthorized." });
            ws.close(4001, "Unauthorized");
            return;
          }
          meta.authenticated = true;
          meta.token = session.token;
          meta.playerId = session.meta.playerId;
          meta.name = msg.name ? cleanName(msg.name) : session.meta.name;
          meta.roomCode = session.meta.roomCode;
          await upsertSession(meta.token, meta);
          sendWs(ws, { type: "hello" });
          return;
        }

        const replies = await handleAction(meta, msg, { sourceWs: ws, ip });
        await upsertSession(meta.token, meta);
        for (const reply of replies) sendWs(ws, reply);
      } catch (err) {
        console.error(err);
        sendWs(ws, { type: "error", message: "Server error." });
      }
    });
  });

  ws.on("close", () => {
    sockets.delete(ws);
    dropWsConnection(meta);
  });
});

app.post("/api/connect", async (req, res) => {
  try {
    const existingToken = extractHeaderToken(req) || String(req.body?.token || "").trim();
    if (existingToken) {
      const existing = await loadSession(existingToken);
      if (existing) {
        if (req.body?.name) {
          existing.meta.name = cleanName(req.body.name);
          await upsertSession(existing.token, existing.meta);
        }
        res.json({
          token: existing.token,
          messages: [{ type: "hello" }],
        });
        return;
      }
    }

    if (!checkRateLimit("connect", clientIp(req), MAX_CONNECTS_PER_IP)) {
      res.status(429).json({ error: "Too many connections. Please wait a moment." });
      return;
    }

    const sessionCountRows = await sql("select count(*)::int as count from guandan_sessions");
    if ((sessionCountRows[0]?.count ?? 0) >= MAX_SESSIONS) {
      await pruneStaleRecords();
    }

    const token = crypto.randomBytes(24).toString("hex");
    const meta = {
      playerId: `p-${crypto.randomBytes(16).toString("hex")}`,
      name: cleanName(req.body?.name),
      roomCode: null,
    };
    await upsertSession(token, meta);
    res.json({
      token,
      messages: [{ type: "hello" }],
    });
  } catch (err) {
    console.error("Connect error:", err);
    res.status(500).json({ error: "Server error." });
  }
});

app.post("/api/message", async (req, res) => {
  try {
    const token = extractHeaderToken(req) || String(req.body?.token || "").trim();
    const session = await loadSession(token);
    if (!session) {
      res.status(401).json({ error: "Unknown session." });
      return;
    }
    const messages = await handleAction(session.meta, req.body?.message || {}, {
      ip: clientIp(req),
    });
    await upsertSession(session.token, session.meta);
    res.json({ messages });
  } catch (err) {
    console.error("Message error:", err);
    res.status(500).json({ messages: [{ type: "error", message: "Server error." }] });
  }
});

app.get("/api/poll", async (req, res) => {
  try {
    const token = extractHeaderToken(req);
    const session = await loadSession(token);
    if (!session) {
      res.status(401).json({ error: "Unknown session." });
      return;
    }

    const roomCode = session.meta.roomCode;
    const since = Math.max(0, Number.parseInt(String(req.query.since || "0"), 10) || 0);

    if (!roomCode) {
      res.json({ version: 0, messages: [] });
      return;
    }

    const current = await maybeAdvanceBot(roomCode);
    if (!current) {
      session.meta.roomCode = null;
      await upsertSession(session.token, session.meta);
      res.json({
        version: 0,
        messages: since > 0 ? [{ type: "ended", message: "The table is no longer open." }] : [],
      });
      return;
    }

    if (!engine.isParticipant(current.room, session.meta.playerId)) {
      session.meta.roomCode = null;
      await upsertSession(session.token, session.meta);
      res.json({ version: 0, messages: [] });
      return;
    }

    if (current.room.phase === "ended") {
      session.meta.roomCode = null;
      await upsertSession(session.token, session.meta);
      res.json({
        version: current.version,
        messages: [{ type: "ended", message: "The host ended the game." }],
      });
      return;
    }

    if (since === 0 || current.version !== since) {
      res.json({
        version: current.version,
        messages: [
          {
            type: "state",
            version: current.version,
            state: engine.viewFor(current.room, session.meta.playerId),
          },
        ],
      });
      return;
    }

    res.json({ version: current.version, messages: [] });
  } catch (err) {
    console.error("Poll error:", err);
    res.status(500).json({ error: "Server error." });
  }
});

async function pruneStaleRecords() {
  try {
    await sql(
      `delete from guandan_rooms
        where updated_at < now() - ($1::int * interval '1 hour')
           or ((state->>'phase') = 'ended' and updated_at < now() - interval '15 minutes')`,
      [STALE_TTL_HOURS]
    );
    await sql(
      `delete from guandan_sessions
        where last_seen < now() - ($1::int * interval '1 hour')`,
      [STALE_TTL_HOURS]
    );
  } catch (err) {
    console.error("Cleanup error:", err.message);
  }
}

setInterval(() => {
  pruneStaleRecords();
  const now = Date.now();
  for (const [k, v] of rateBuckets) {
    if (now >= v.resetAt) rateBuckets.delete(k);
  }
}, 15 * 60 * 1000).unref();

initDb()
  .then(() => {
    server.listen(PORT, HOST, () => {
      console.log(`Guandan listening on http://${HOST}:${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Database initialization failed:", err);
    process.exit(1);
  });
