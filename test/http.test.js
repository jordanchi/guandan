"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { WebSocket } = require("ws");

const PORT = 34567;
let child;

async function post(url, body, token) {
  const headers = { "content-type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`http://127.0.0.1:${PORT}${url}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function poll(token, since = 0) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`http://127.0.0.1:${PORT}/api/poll?since=${since}`, { headers });
  return { status: res.status, body: await res.json() };
}

describe("http and ws session transport", () => {
  before(async () => {
    child = spawn(process.execPath, ["server.js"], {
      cwd: path.join(__dirname, ".."),
      env: { ...process.env, PORT: String(PORT), PGLITE_MEMORY: "1" },
      stdio: "ignore",
    });
    const start = Date.now();
    while (Date.now() - start < 8000) {
      try {
        const res = await fetch(`http://127.0.0.1:${PORT}/health`);
        if (res.ok) return;
      } catch {}
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error("server did not start");
  });

  after(() => {
    if (child) child.kill();
  });

  it("creates a table over HTTP with server-issued sessions and hides hostId", async () => {
    const connected = await post("/api/connect", { name: "Ada" });
    assert.equal(connected.status, 200);
    assert.ok(connected.body.token);
    assert.equal(connected.body.messages[0].type, "hello");

    const created = await post(
      "/api/message",
      { message: { type: "create" } },
      connected.body.token
    );
    assert.equal(created.status, 200);
    const state = created.body.messages.find((msg) => msg.type === "state");
    assert.ok(state);
    assert.equal(state.state.phase, "lobby");
    assert.equal(state.state.seats[0].name, "Ada");
    assert.equal(state.state.isHost, true);
    assert.equal("hostId" in state.state, false);
    assert.equal(state.state.hand.length, 0);
  });

  it("keeps two human players connected across first turn and prevents identity spoofing", async () => {
    const adaConn = await post("/api/connect", { name: "Ada" });
    const bobConn = await post("/api/connect", { name: "Bob" });

    const created = await post(
      "/api/message",
      { message: { type: "create", name: "Ada" } },
      adaConn.body.token
    );
    const roomCode = created.body.messages[0].state.code;

    const joined = await post(
      "/api/message",
      { message: { type: "join", code: roomCode, name: "Bob" } },
      bobConn.body.token
    );
    assert.equal(joined.status, 200);
    assert.equal(joined.body.messages[0].state.seats[1].name, "Bob");
    assert.equal(joined.body.messages[0].state.isHost, false);

    // Sending hello with a forged playerId cannot hijack the host identity
    await post(
      "/api/message",
      { message: { type: "hello", playerId: "forged-host", name: "Bob" } },
      bobConn.body.token
    );
    const bobStartAttempt = await post(
      "/api/message",
      { message: { type: "start", fillEmpty: true } },
      bobConn.body.token
    );
    assert.equal(bobStartAttempt.body.messages[0].type, "error");
    assert.match(bobStartAttempt.body.messages[0].message, /Only the host/i);

    // Query-string tokens are rejected on /api/poll (header required)
    const queryPoll = await fetch(
      `http://127.0.0.1:${PORT}/api/poll?token=${encodeURIComponent(bobConn.body.token)}&since=0`
    );
    assert.equal(queryPoll.status, 401);

    const started = await post(
      "/api/message",
      { message: { type: "start", fillEmpty: true } },
      adaConn.body.token
    );
    assert.equal(started.status, 200);
    const adaVersion = started.body.messages[0].version;
    assert.equal(started.body.messages[0].state.phase, "playing");
    assert.equal(started.body.messages[0].state.hand.length, 27);

    // Poll until a human seat has the turn (bots advance automatically via polls)
    let bobState = null;
    let bobVersion = 0;
    for (let i = 0; i < 12; i++) {
      const pBob = await poll(bobConn.body.token, bobVersion);
      assert.equal(pBob.status, 200);
      const stMsg = pBob.body.messages.find((m) => m.type === "state");
      if (stMsg) {
        bobState = stMsg.state;
        bobVersion = stMsg.version;
      }
      if (bobState && (bobState.turn === 0 || bobState.turn === 1)) break;
      await new Promise((r) => setTimeout(r, 250));
    }

    assert.ok(bobState, "Bob should receive live playing state");
    assert.equal(bobState.hand.length, 27);
    assert.ok(bobState.turn === 0 || bobState.turn === 1, "turn should reach a human seat");

    const actorIsAda = bobState.turn === 0;
    const actorToken = actorIsAda ? adaConn.body.token : bobConn.body.token;
    const otherToken = actorIsAda ? bobConn.body.token : adaConn.body.token;
    const otherSince = actorIsAda ? bobVersion : adaVersion;

    // Resuming an existing session token via /api/connect keeps the same seat
    const resumed = await post("/api/connect", { name: actorIsAda ? "Ada" : "Bob" }, actorToken);
    assert.equal(resumed.status, 200);
    assert.equal(resumed.body.token, actorToken);

    // Hint action is removed and rejected as unknown action
    const hintAttempt = await post("/api/message", { message: { type: "hint" } }, actorToken);
    assert.equal(hintAttempt.status, 200);
    assert.equal(hintAttempt.body.messages[0].type, "error");
    assert.equal(hintAttempt.body.messages[0].message, "Unknown action.");

    const actorPoll = await poll(actorToken, 0);
    const actorState = actorPoll.body.messages.find((m) => m.type === "state").state;
    const action = actorState.trick?.current
      ? { type: "pass" }
      : { type: "play", cardIds: [actorState.hand[0].id] };

    const played = await post("/api/message", { message: action }, actorToken);
    assert.equal(played.status, 200);
    assert.ok(played.body.messages.find((m) => m.type === "state"));

    const otherPoll = await poll(otherToken, otherSince);
    assert.equal(otherPoll.status, 200);
    const otherMsg = otherPoll.body.messages.find((m) => m.type === "state");
    assert.ok(otherMsg, "Other player should see the first turn play cleanly");
    assert.ok(otherMsg.version > otherSince);
  });

  it("rejects unauthenticated WebSocket clients", async () => {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      let gotUnauthorized = false;
      ws.on("open", () => {
        ws.send(JSON.stringify({ type: "hello", playerId: "spoofed-id", name: "Eve" }));
      });
      ws.on("message", (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === "error" && /Unauthorized/i.test(msg.message)) {
          gotUnauthorized = true;
        }
      });
      ws.on("close", (code) => {
        try {
          assert.equal(gotUnauthorized, true);
          assert.equal(code, 4001);
          resolve();
        } catch (err) {
          reject(err);
        }
      });
      ws.on("error", reject);
    });
  });

  it("allows only the table host to end the game and notifies other players", async () => {
    const hostConn = await post("/api/connect", { name: "Host" });
    const guestConn = await post("/api/connect", { name: "Guest" });

    const created = await post(
      "/api/message",
      { message: { type: "create", name: "Host" } },
      hostConn.body.token
    );
    const code = created.body.messages[0].state.code;

    await post(
      "/api/message",
      { message: { type: "join", code, name: "Guest" } },
      guestConn.body.token
    );

    await post(
      "/api/message",
      { message: { type: "start", fillEmpty: true } },
      hostConn.body.token
    );

    // Non-host cannot end the game
    const guestAttempt = await post(
      "/api/message",
      { message: { type: "endGame" } },
      guestConn.body.token
    );
    assert.equal(guestAttempt.status, 200);
    assert.equal(guestAttempt.body.messages[0].type, "error");
    assert.match(guestAttempt.body.messages[0].message, /Only the host/i);

    // Host ends the game
    const hostEnd = await post(
      "/api/message",
      { message: { type: "endGame" } },
      hostConn.body.token
    );
    assert.equal(hostEnd.status, 200);
    assert.equal(hostEnd.body.messages[0].type, "ended");
    assert.equal(hostEnd.body.messages[0].byHost, true);

    // Guest's poll immediately receives ended notification
    const guestPoll = await poll(guestConn.body.token, 1);
    assert.equal(guestPoll.status, 200);
    assert.equal(guestPoll.body.messages[0].type, "ended");

    // Rejoining the ended room returns a clear error
    const rejoin = await post(
      "/api/message",
      { message: { type: "join", code, name: "Guest" } },
      guestConn.body.token
    );
    assert.equal(rejoin.body.messages[0].type, "error");
    assert.match(rejoin.body.messages[0].message, /ended/i);
  });

  it("lets players pick a team when creating/joining, switch teams, and use international names", async () => {
    const p1 = await post("/api/connect", { name: "小明" });
    const p2 = await post("/api/connect", { name: "Renée" });
    const p3 = await post("/api/connect", { name: "José" });

    const created = await post(
      "/api/message",
      { message: { type: "create", name: "小明", team: 1 } },
      p1.body.token
    );
    assert.equal(created.status, 200);
    const createdState = created.body.messages[0].state;
    assert.equal(createdState.yourTeam, 1);
    assert.equal(createdState.seats[createdState.you].name, "小明");
    const code = createdState.code;

    // Renée joins Team 2 (same team as host!)
    const joined2 = await post(
      "/api/message",
      { message: { type: "join", code, name: "Renée", team: 1 } },
      p2.body.token
    );
    assert.equal(joined2.status, 200);
    assert.equal(joined2.body.messages[0].state.yourTeam, 1);
    assert.equal(joined2.body.messages[0].state.seats[joined2.body.messages[0].state.you].name, "Renée");

    // José tries Blue -> full!
    const fullAttempt = await post(
      "/api/message",
      { message: { type: "join", code, name: "José", team: 1 } },
      p3.body.token
    );
    assert.equal(fullAttempt.body.messages[0].type, "error");
    assert.equal(fullAttempt.body.messages[0].message, "Blue is full.");

    // José joins Red
    const joined1 = await post(
      "/api/message",
      { message: { type: "join", code, name: "José", team: 0 } },
      p3.body.token
    );
    assert.equal(joined1.body.messages[0].state.yourTeam, 0);

    // Renée switches from Blue to Red in the lobby
    const switched = await post(
      "/api/message",
      { message: { type: "switchTeam", team: 0 } },
      p2.body.token
    );
    assert.equal(switched.status, 200);
    assert.equal(switched.body.messages[0].state.yourTeam, 0);
  });

  it("supports Leave game over HTTP in lobby and mid-game with bot takeover, host transfer, and cleared session", async () => {
    const hostConn = await post("/api/connect", { name: "Ada" });
    const guestConn = await post("/api/connect", { name: "Bob" });

    const created = await post(
      "/api/message",
      { message: { type: "create", name: "Ada" } },
      hostConn.body.token
    );
    const code = created.body.messages[0].state.code;

    await post(
      "/api/message",
      { message: { type: "join", code, name: "Bob" } },
      guestConn.body.token
    );

    await post(
      "/api/message",
      { message: { type: "start", fillEmpty: true } },
      hostConn.body.token
    );

    // Host leaves mid-game -> receives "left", session roomCode cleared, seat becomes Bot 1, host transfers to Bob
    const leftRes = await post(
      "/api/message",
      { message: { type: "leaveGame" } },
      hostConn.body.token
    );
    assert.equal(leftRes.status, 200);
    assert.equal(leftRes.body.messages[0].type, "left");

    // Host's subsequent poll does not rejoin or return room state
    const afterLeavePoll = await poll(hostConn.body.token, 0);
    assert.equal(afterLeavePoll.status, 200);
    assert.equal(afterLeavePoll.body.version, 0);
    assert.deepEqual(afterLeavePoll.body.messages, []);

    // Bob sees the game still running, seat 0 replaced by Bot 1, and Bob is now host
    const bobPoll = await poll(guestConn.body.token, 0);
    assert.equal(bobPoll.status, 200);
    const bobState = bobPoll.body.messages.find((m) => m.type === "state")?.state;
    assert.ok(bobState);
    assert.equal(bobState.phase, "playing");
    assert.equal(bobState.seats[0].bot, true);
    assert.equal(bobState.seats[0].name, "Bot 1");
    assert.equal(bobState.isHost, true);
  });
});
