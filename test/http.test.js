"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");

const PORT = 34567;
let child;

async function post(url, body) {
  const res = await fetch(`http://127.0.0.1:${PORT}${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function poll(params) {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`http://127.0.0.1:${PORT}/api/poll?${qs}`);
  return { status: res.status, body: await res.json() };
}

describe("http table transport", () => {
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

  it("creates a table over HTTP when WebSockets are unused", async () => {
    const connected = await post("/api/connect", { playerId: "http-ada", name: "Ada" });
    assert.equal(connected.status, 200);
    assert.ok(connected.body.token);
    assert.equal(connected.body.messages[0].type, "hello");

    const created = await post("/api/message", {
      token: connected.body.token,
      message: { type: "create" },
    });
    assert.equal(created.status, 200);
    const state = created.body.messages.find((msg) => msg.type === "state");
    assert.ok(state);
    assert.equal(state.state.phase, "lobby");
    assert.equal(state.state.seats[0].name, "Ada");
    assert.equal(state.state.hand.length, 0);
  });

  it("keeps two human players connected across first turn and recovers stale tokens", async () => {
    const adaConn = await post("/api/connect", { playerId: "p-ada-2", name: "Ada" });
    const bobConn = await post("/api/connect", { playerId: "p-bob-2", name: "Bob" });

    const created = await post("/api/message", {
      token: adaConn.body.token,
      playerId: "p-ada-2",
      name: "Ada",
      message: { type: "create", name: "Ada" },
    });
    const roomCode = created.body.messages[0].state.code;

    const joined = await post("/api/message", {
      token: bobConn.body.token,
      playerId: "p-bob-2",
      name: "Bob",
      message: { type: "join", code: roomCode, name: "Bob" },
    });
    assert.equal(joined.status, 200);
    assert.equal(joined.body.messages[0].state.seats[1].name, "Bob");

    const started = await post("/api/message", {
      token: adaConn.body.token,
      playerId: "p-ada-2",
      roomCode,
      message: { type: "start", fillEmpty: true },
    });
    assert.equal(started.status, 200);
    let adaState = started.body.messages[0].state;
    let adaVersion = started.body.messages[0].version;
    assert.equal(adaState.phase, "playing");
    assert.equal(adaState.hand.length, 27);

    // Wait until it's a human's turn (polling advances any leading bots)
    let bobState = null;
    let bobVersion = 0;
    for (let i = 0; i < 12; i++) {
      const pBob = await poll({
        token: bobConn.body.token,
        playerId: "p-bob-2",
        name: "Bob",
        roomCode,
        since: String(bobVersion),
      });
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

    // Unrecognized tokens are rejected with 401 (no cross-session spoofing)
    const rejected = await post("/api/message", {
      token: "invalid-token",
      message: { type: "hint" },
    });
    assert.equal(rejected.status, 401);

    // Have whoever's turn it is reconnect with a fresh session if needed, ask for a hint, and play/pass
    const actorIsAda = bobState.turn === 0;
    const actorId = actorIsAda ? "p-ada-2" : "p-bob-2";
    const actorName = actorIsAda ? "Ada" : "Bob";
    const reconnected = await post("/api/connect", {
      playerId: actorId,
      name: actorName,
    });
    assert.equal(reconnected.status, 200);
    const freshToken = reconnected.body.token;
    const rejoined = await post("/api/message", {
      token: freshToken,
      message: { type: "join", code: roomCode, name: actorName },
    });
    assert.equal(rejoined.status, 200);

    const hint = await post("/api/message", {
      token: freshToken,
      message: { type: "hint" },
    });
    assert.equal(hint.status, 200);
    const hintMsg = hint.body.messages.find((m) => m.type === "hint");
    assert.ok(hintMsg);

    const action = hintMsg.cardIds.length
      ? { type: "play", cardIds: hintMsg.cardIds }
      : { type: "pass" };

    const played = await post("/api/message", {
      token: freshToken,
      message: action,
    });
    assert.equal(played.status, 200);
    const playedState = played.body.messages.find((m) => m.type === "state");
    assert.ok(playedState, "First human turn should succeed without disconnecting");

    // Verify the OTHER player polls and receives the updated state without any disconnect
    const otherToken = actorIsAda ? bobConn.body.token : adaConn.body.token;
    const otherSince = actorIsAda ? bobVersion : adaVersion;

    const otherPoll = await poll({
      token: otherToken,
      since: String(otherSince),
    });
    assert.equal(otherPoll.status, 200);
    const otherMsg = otherPoll.body.messages.find((m) => m.type === "state");
    assert.ok(otherMsg, "Other player should see the first turn play cleanly");
    assert.ok(otherMsg.version > otherSince);
  });

  it("allows only the table host to end the game and notifies other players", async () => {
    const hostConn = await post("/api/connect", { playerId: "p-host-end", name: "Host" });
    const guestConn = await post("/api/connect", { playerId: "p-guest-end", name: "Guest" });

    const created = await post("/api/message", {
      token: hostConn.body.token,
      playerId: "p-host-end",
      message: { type: "create", name: "Host" },
    });
    const code = created.body.messages[0].state.code;

    await post("/api/message", {
      token: guestConn.body.token,
      playerId: "p-guest-end",
      message: { type: "join", code, name: "Guest" },
    });

    await post("/api/message", {
      token: hostConn.body.token,
      playerId: "p-host-end",
      roomCode: code,
      message: { type: "start", fillEmpty: true },
    });

    // Non-host cannot end the game
    const guestAttempt = await post("/api/message", {
      token: guestConn.body.token,
      playerId: "p-guest-end",
      roomCode: code,
      message: { type: "endGame" },
    });
    assert.equal(guestAttempt.status, 200);
    assert.equal(guestAttempt.body.messages[0].type, "error");
    assert.match(guestAttempt.body.messages[0].message, /Only the host/i);

    // Host ends the game
    const hostEnd = await post("/api/message", {
      token: hostConn.body.token,
      playerId: "p-host-end",
      roomCode: code,
      message: { type: "endGame" },
    });
    assert.equal(hostEnd.status, 200);
    assert.equal(hostEnd.body.messages[0].type, "ended");
    assert.equal(hostEnd.body.messages[0].byHost, true);

    // Guest's poll immediately receives ended notification
    const guestPoll = await poll({
      token: guestConn.body.token,
      playerId: "p-guest-end",
      roomCode: code,
      since: "1",
    });
    assert.equal(guestPoll.status, 200);
    assert.equal(guestPoll.body.messages[0].type, "ended");

    // Rejoining the ended room returns a clear error
    const rejoin = await post("/api/message", {
      token: guestConn.body.token,
      playerId: "p-guest-end",
      message: { type: "join", code, name: "Guest" },
    });
    assert.equal(rejoin.body.messages[0].type, "error");
    assert.match(rejoin.body.messages[0].message, /ended/i);
  });
});
