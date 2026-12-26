"use strict";

const path = require("path");
const crypto = require("crypto");
const http = require("http");
const express = require("express");
const { WebSocketServer } = require("ws");
const engine = require("./game/engine");
const { stepBot, tableContext } = require("./game/bot");
const { suggestPlay } = require("./game/combos");
const { sql, withTransaction, initDb } = require("./game/db");

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const BOT_FIRST_DELAY_MS = 400;
const BOT_STEP_DELAY_MS = 500;
const STALE_TTL_HOURS = 24;

const app = express();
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
const wss = new WebSocketServer({ server, path: "/ws" });

const sockets = new Map();
const localBotTimers = new Map();

function randomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 4; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

function cleanCode(code) {
  return String(code || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
}

function cleanPlayerId(playerId) {
  const clean = String(playerId || "")
    .replace(/[^\w\-]/g, "")
    .slice(0, 64);
  return clean || `p-${crypto.randomBytes(6).toString("hex")}`;
}

function cleanName(name) {
  const text = String(name || "")
    .replace(/[^\w \-'.]/g, "")
    .trim()
    .slice(0, 16);
  return text || "Player";
}

function computeNextBotAt(room, delayMs = BOT_FIRST_DELAY_MS) {
  if (!room || room.phase === "ended") return 0;
  if (room.phase === "playing" && room.seats[room.turn]?.bot) {
    return Date.now() + delayMs;
  }
  if (
    room.phase === "tributeReturn" &&
    room.tribute &&
    (room.tribute.pendingReturns || []).some((seat) => room.seats[seat]?.bot)
  ) {
    return Date.now() + delayMs;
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
    if (meta.roomCode !== room.code) continue;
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
       player_id = excluded.player_id,
       name = excluded.name,
       room_code = excluded.room_code,
       last_seen = now()`,
    [token, meta.playerId, meta.name, meta.roomCode || null]
  );
}

async function loadSession(token, fallback) {
  const cleanToken = String(token || "").trim();
  if (cleanToken) {
    const rows = await sql(
      `update guandan_sessions
         set last_seen = now()
       where token = $1
       returning token, player_id, name, room_code`,
      [cleanToken]
    );
    if (rows[0]) {
      return {
        token: rows[0].token,
        meta: {
          playerId: rows[0].player_id,
          name: rows[0].name,
          roomCode: rows[0].room_code || null,
        },
      };
    }
  }

  // Self-heal HTTP session if a valid playerId was provided alongside a stale token
  if (fallback && fallback.playerId) {
    const recoveredToken = cleanToken || crypto.randomBytes(24).toString("hex");
    const meta = {
      playerId: cleanPlayerId(fallback.playerId),
      name: cleanName(fallback.name),
      roomCode: cleanCode(fallback.roomCode) || null,
    };
    await upsertSession(recoveredToken, meta);
    return { token: recoveredToken, meta };
  }

  return null;
}

async function createPersistedRoom(meta) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = randomCode();
    const room = engine.createRoom(code);
    const result = engine.sit(room, { id: meta.playerId, name: meta.name }, 0);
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

async function readRoom(code) {
  const rows = await sql(
    "select code, version, state, next_bot_at from guandan_rooms where code = $1",
    [code]
  );
  if (!rows[0]) return null;
  return {
    code: rows[0].code,
    version: Number(rows[0].version),
    room: rows[0].state,
    nextBotAt: Number(rows[0].next_bot_at) || 0,
  };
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

async function handleAction(meta, msg, sourceWs = null) {
  if (!msg || typeof msg !== "object") {
    return [{ type: "error", message: "Bad message." }];
  }

  if (msg.type === "hello") {
    meta.playerId = cleanPlayerId(msg.playerId);
    meta.name = cleanName(msg.name);
    return [{ type: "hello", playerId: meta.playerId }];
  }

  if (!meta.playerId) {
    return [{ type: "error", message: "Say hello first." }];
  }

  if (msg.name) {
    meta.name = cleanName(msg.name);
  }

  if (msg.type === "create") {
    const created = await createPersistedRoom(meta);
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
    const joined = await mutateRoom(
      code,
      (room) => {
        const result = engine.sit(
          room,
          { id: meta.playerId, name: meta.name },
          msg.seat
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

  const roomCode = cleanCode(msg.roomCode) || meta.roomCode;
  if (!roomCode) {
    return [{ type: "error", message: "Join a table first." }];
  }
  meta.roomCode = roomCode;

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

  if (msg.type === "hint") {
    const current = await readRoom(roomCode);
    if (!current) return [{ type: "error", message: "Join a table first." }];
    const room = current.room;
    if (room.phase === "ended") {
      meta.roomCode = null;
      return [{ type: "ended", message: "The host ended the game." }];
    }
    const seat = engine.findPlayerSeat(room, meta.playerId);
    if (seat < 0 || room.phase !== "playing" || room.turn !== seat) {
      return [{ type: "error", message: "Hint is only available on your turn." }];
    }
    const ctx = tableContext(room, seat);
    const choice = suggestPlay(room.hands[seat], room.handLevel, room.trick?.current, {
      ...ctx,
      partnerWinning: false,
      allowSmartPass: false,
    });
    if (!choice) {
      return [{ type: "hint", cardIds: [], label: "Pass" }];
    }
    return [
      {
        type: "hint",
        cardIds: choice.cards.map((c) => c.id),
        label: choice.interpretation.label,
      },
    ];
  }

  const actions = {
    start: (room) =>
      engine.startMatch(room, meta.playerId, { fillEmpty: msg.fillEmpty !== false }),
    play: (room) => {
      const seat = engine.findPlayerSeat(room, meta.playerId);
      return engine.playCards(room, seat, msg.cardIds || []);
    },
    pass: (room) => {
      const seat = engine.findPlayerSeat(room, meta.playerId);
      return engine.passTurn(room, seat);
    },
    returnTribute: (room) => {
      const seat = engine.findPlayerSeat(room, meta.playerId);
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
  if (!meta.roomCode || !meta.playerId) return;
  try {
    await mutateRoom(meta.roomCode, (room) => {
      if (room.phase === "ended") return { changed: false };
      if (engine.findPlayerSeat(room, meta.playerId) === -1) return { changed: false };
      engine.leave(room, meta.playerId);
      return { changed: true };
    });
  } catch (err) {
    console.error("Drop connection error:", err.message);
  }
}

wss.on("connection", (ws) => {
  const meta = { playerId: null, name: "Player", roomCode: null };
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
        const replies = await handleAction(meta, msg, ws);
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
    const token = crypto.randomBytes(24).toString("hex");
    const meta = {
      playerId: cleanPlayerId(req.body?.playerId),
      name: cleanName(req.body?.name),
      roomCode: cleanCode(req.body?.roomCode) || null,
    };
    await upsertSession(token, meta);
    res.json({
      token,
      messages: [{ type: "hello", playerId: meta.playerId }],
    });
  } catch (err) {
    console.error("Connect error:", err);
    res.status(500).json({ error: "Server error." });
  }
});

app.post("/api/message", async (req, res) => {
  try {
    const session = await loadSession(req.body?.token, {
      playerId: req.body?.playerId,
      name: req.body?.name,
      roomCode: req.body?.roomCode,
    });
    if (!session) {
      res.status(401).json({ error: "Unknown session." });
      return;
    }
    const messages = await handleAction(session.meta, req.body?.message || {});
    await upsertSession(session.token, session.meta);
    res.json({ token: session.token, messages });
  } catch (err) {
    console.error("Message error:", err);
    res.status(500).json({ messages: [{ type: "error", message: "Server error." }] });
  }
});

app.get("/api/poll", async (req, res) => {
  try {
    const session = await loadSession(req.query.token, {
      playerId: req.query.playerId,
      name: req.query.name,
      roomCode: req.query.roomCode,
    });
    if (!session) {
      res.status(401).json({ error: "Unknown session." });
      return;
    }

    const roomCode = cleanCode(req.query.roomCode) || session.meta.roomCode;
    const since = Math.max(0, Number.parseInt(String(req.query.since || "0"), 10) || 0);

    if (!roomCode) {
      res.json({ version: 0, messages: [] });
      return;
    }

    if (roomCode !== session.meta.roomCode) {
      session.meta.roomCode = roomCode;
      await upsertSession(session.token, session.meta);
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
        where updated_at < now() - ($1::int * interval '1 hour')`,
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

setInterval(pruneStaleRecords, 15 * 60 * 1000).unref();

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
