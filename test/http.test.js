"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { WebSocket } = require("ws");
const { generateCandidates, chooseInterpretation, hasAnyLegalPlay } = require("../game/combos");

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
      env: { ...process.env, PORT: String(PORT), PGLITE_MEMORY: "1", AUTO_SKIP_DELAY_MS: "250" },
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

  async function setupUnplayableTurn({ requireThirdPlayable = false } = {}) {
    const players = await Promise.all([
      post("/api/connect", { name: "Ada" }),
      post("/api/connect", { name: "Bob" }),
      post("/api/connect", { name: "Cara" }),
      post("/api/connect", { name: "Dan" }),
    ]);
    const tokens = players.map((p) => p.body.token);
    const created = await post(
      "/api/message",
      { message: { type: "create", name: "Ada", team: 0 } },
      tokens[0]
    );
    const code = created.body.messages[0].state.code;
    await post("/api/message", { message: { type: "join", code, name: "Bob", seat: 1 } }, tokens[1]);
    await post("/api/message", { message: { type: "join", code, name: "Cara", seat: 2 } }, tokens[2]);
    await post("/api/message", { message: { type: "join", code, name: "Dan", seat: 3 } }, tokens[3]);
    await post("/api/message", { message: { type: "start", fillEmpty: false } }, tokens[0]);

    // Seat 1 sheds down to 1..3 cards while Seat 0 keeps multi-card combos so Seat 0 leads
    // a combo larger than Seat 1's hand (<4 cards) -> publicly obvious zero-info auto-skip!
    for (let step = 0; step < 260; step++) {
      const polls = await Promise.all(tokens.map((tok) => poll(tok, 0)));
      const views = polls.map((p) => p.body.messages.find((m) => m.type === "state").state);
      const cur = views[0];
      if (cur.phase !== "playing") break;
      const turn = cur.turn;
      const nextSeat = (turn + 1) % 4;
      const thirdSeat = (turn + 2) % 4;
      const level = cur.handLevel;

      if (
        !cur.trick.current &&
        views[nextSeat].hand.length > 0 &&
        views[nextSeat].hand.length < 4 &&
        views[thirdSeat].hand.length >= 4
      ) {
        const candidates = generateCandidates(views[turn].hand, level);
        for (const cards of candidates) {
          if (cards.length === views[turn].hand.length) continue;
          const play = chooseInterpretation(cards, level, null);
          if (!play) continue;
          const triggersZeroInfoSkip =
            play.type === "jokerBomb" ||
            (views[nextSeat].hand.length < 4 && views[nextSeat].hand.length < play.size);
          if (!triggersZeroInfoSkip) continue;
          if (requireThirdPlayable && play.type === "jokerBomb") continue;
          return {
            code,
            tokens,
            leader: turn,
            nextSeat,
            thirdSeat,
            cardIds: cards.map((c) => c.id),
            beforeAutoSeq: views[nextSeat].autoSkipped?.seq || 0,
          };
        }
      }

      const myHand = views[turn].hand;
      const cands = generateCandidates(myHand, level);
      if (turn === 1) {
        // Seat 1 sheds down to 1 or 2 cards (never finishes!)
        if (!cur.trick.current) {
          const best = cands
            .filter((cards) => myHand.length - cards.length >= 1)
            .sort((a, b) => b.length - a.length)[0];
          if (best && myHand.length > 2) {
            await post(
              "/api/message",
              { message: { type: "play", cardIds: best.map((c) => c.id) } },
              tokens[turn]
            );
            continue;
          }
          // Play lowest single so Seat 0 can easily beat it and take the lead
          await post(
            "/api/message",
            { message: { type: "play", cardIds: [myHand[myHand.length - 1].id] } },
            tokens[turn]
          );
          continue;
        }
        const beat = cands.find((cards) => {
          if (myHand.length - cards.length < 1) return false;
          return Boolean(chooseInterpretation(cards, level, cur.trick.current));
        });
        if (beat && myHand.length > 2) {
          await post(
            "/api/message",
            { message: { type: "play", cardIds: beat.map((c) => c.id) } },
            tokens[turn]
          );
        } else {
          await post("/api/message", { message: { type: "pass" } }, tokens[turn]);
        }
      } else if (turn === 0 && views[1].hand.length < 4 && cur.trick.current) {
        // Seat 0 takes the lead with a beating card once Seat 1 has < 4 cards
        const beat = cands.find((cards) => {
          if (cards.length >= myHand.length) return false;
          return Boolean(chooseInterpretation(cards, level, cur.trick.current));
        });
        if (beat) {
          await post(
            "/api/message",
            { message: { type: "play", cardIds: beat.map((c) => c.id) } },
            tokens[turn]
          );
        } else {
          await post("/api/message", { message: { type: "pass" } }, tokens[turn]);
        }
      } else if (!cur.trick.current) {
        // Lead lowest single so Seat 1 can easily beat it and shed down to < 4 cards
        const lowSingle = myHand[myHand.length - 1];
        await post(
          "/api/message",
          { message: { type: "play", cardIds: [lowSingle.id] } },
          tokens[turn]
        );
      } else {
        await post("/api/message", { message: { type: "pass" } }, tokens[turn]);
      }
    }
    throw new Error("Could not reach a zero-info auto-skip turn state within 260 steps");
  }

  it("auto-skips an unplayable human turn over HTTP /api/poll while keeping hand info private", async () => {
    const { tokens, leader, nextSeat, thirdSeat, cardIds } = await setupUnplayableTurn({
      requireThirdPlayable: true,
    });

    const leadRes = await post(
      "/api/message",
      { message: { type: "play", cardIds } },
      tokens[leader]
    );
    assert.equal(leadRes.status, 200);
    const leaderAfterPlay = leadRes.body.messages.find((m) => m.type === "state").state;
    assert.equal(leaderAfterPlay.turn, nextSeat);
    assert.equal(leaderAfterPlay.noPlayableMove, false);

    // Immediately poll as the unplayable player -> sees noPlayableMove: true before auto-skip fires
    const beforeSkip = await poll(tokens[nextSeat], 0);
    const beforeState = beforeSkip.body.messages.find((m) => m.type === "state").state;
    assert.equal(beforeState.turn, nextSeat);
    assert.equal(beforeState.noPlayableMove, true);

    // Wait past AUTO_SKIP_DELAY_MS (250ms) and poll -> server auto-skips cleanly
    await new Promise((r) => setTimeout(r, 380));
    const afterSkip = await poll(tokens[nextSeat], beforeSkip.body.version);
    const afterState = afterSkip.body.messages.find((m) => m.type === "state").state;
    assert.equal(afterState.turn, thirdSeat);
    assert.equal(afterState.noPlayableMove, false);
    assert.ok(afterState.autoSkipped);
    assert.equal(afterState.autoSkipped.seq, 1);
    assert.equal(afterState.log[afterState.log.length - 1].key, "autoPassed");

    // Leader sees normal passed log and no autoSkipped metadata
    const leaderPoll = await poll(tokens[leader], 0);
    const leaderState = leaderPoll.body.messages.find((m) => m.type === "state").state;
    assert.equal(leaderState.turn, thirdSeat);
    assert.equal(leaderState.autoSkipped, null);
    assert.equal(leaderState.log[leaderState.log.length - 1].key, "passed");
  });

  it("auto-skips an unplayable human turn automatically over WebSocket without client input", async () => {
    const { tokens, leader, nextSeat, thirdSeat, cardIds } = await setupUnplayableTurn({
      requireThirdPlayable: true,
    });

    const received = [];
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("Timed out waiting for WebSocket auto-skip"));
      }, 4000);

      ws.on("open", () => {
        ws.send(JSON.stringify({ type: "auth", token: tokens[nextSeat] }));
      });
      ws.on("message", async (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === "hello") {
          // Trigger unbeatable lead from leader once nextSeat WS is authenticated
          await post("/api/message", { message: { type: "play", cardIds } }, tokens[leader]);
          return;
        }
        if (msg.type === "state") {
          received.push(msg.state);
          if (msg.state.turn === thirdSeat && msg.state.autoSkipped?.seq === 1) {
            clearTimeout(timer);
            ws.close();
            resolve();
          }
        }
      });
      ws.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    assert.equal(
      received.some((s) => s.turn === nextSeat && s.noPlayableMove === true),
      true
    );
    const last = received[received.length - 1];
    assert.equal(last.turn, thirdSeat);
    assert.equal(last.autoSkipped.seq, 1);
    assert.equal(last.log[last.log.length - 1].key, "autoPassed");
  });

  it("handles manual Pass during the auto-skip delay cleanly without double-pass", async () => {
    const { tokens, leader, nextSeat, thirdSeat, cardIds } = await setupUnplayableTurn({
      requireThirdPlayable: true,
    });

    await post("/api/message", { message: { type: "play", cardIds } }, tokens[leader]);

    // Player manually passes right away during the 250ms auto-skip delay
    const manualPass = await post("/api/message", { message: { type: "pass" } }, tokens[nextSeat]);
    assert.equal(manualPass.status, 200);
    const stateAfterManual = manualPass.body.messages.find((m) => m.type === "state").state;
    assert.equal(stateAfterManual.turn, thirdSeat);
    assert.equal(stateAfterManual.autoSkipped, null);

    // Wait well past AUTO_SKIP_DELAY_MS -> no double-pass and turn remains on thirdSeat
    await new Promise((r) => setTimeout(r, 420));
    const later = await poll(tokens[nextSeat], 0);
    const laterState = later.body.messages.find((m) => m.type === "state").state;
    assert.equal(laterState.turn, thirdSeat);
    assert.equal(laterState.autoSkipped, null);
    assert.equal(laterState.trick.plays[nextSeat]?.type, "pass");
    assert.equal(laterState.trick.plays[thirdSeat], null);
  });

  it("persists host-only setBotDifficulty over HTTP /api/message and WebSocket", async () => {
    const hostConn = await post("/api/connect", { name: "Host" });
    const guestConn = await post("/api/connect", { name: "Guest" });
    const hostToken = hostConn.body.token;
    const guestToken = guestConn.body.token;

    const hostCreate = await post(
      "/api/message",
      { message: { type: "create", name: "Host" } },
      hostToken
    );
    assert.equal(hostCreate.status, 200);
    const code = hostCreate.body.messages.find((m) => m.type === "state").state.code;
    assert.equal(
      hostCreate.body.messages.find((m) => m.type === "state").state.botDifficulty,
      "medium"
    );

    const guestJoin = await post(
      "/api/message",
      { message: { type: "join", code, name: "Guest" } },
      guestToken
    );
    assert.equal(guestJoin.status, 200);

    // Guest cannot change difficulty over HTTP
    const guestAttempt = await post(
      "/api/message",
      { message: { type: "setBotDifficulty", difficulty: "hard" } },
      guestToken
    );
    assert.equal(guestAttempt.status, 200);
    assert.equal(
      guestAttempt.body.messages.find((m) => m.type === "error")?.message,
      "Only the host can change bot difficulty."
    );

    // Host sets difficulty to "easy" over HTTP -> persisted & visible to guest via poll
    const setEasy = await post(
      "/api/message",
      { message: { type: "setBotDifficulty", difficulty: "easy" } },
      hostToken
    );
    assert.equal(
      setEasy.body.messages.find((m) => m.type === "state").state.botDifficulty,
      "easy"
    );

    const guestPoll = await poll(guestToken, 0);
    assert.equal(
      guestPoll.body.messages.find((m) => m.type === "state").state.botDifficulty,
      "easy"
    );

    // Host updates difficulty to "hard" over WebSocket -> both host & guest see "hard"
    const wsState = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("Timed out waiting for WS setBotDifficulty"));
      }, 4000);
      ws.on("open", () => ws.send(JSON.stringify({ type: "auth", token: hostToken })));
      ws.on("message", (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === "hello") {
          ws.send(JSON.stringify({ type: "setBotDifficulty", difficulty: "hard" }));
        } else if (msg.type === "state" && msg.state.botDifficulty === "hard") {
          clearTimeout(timer);
          ws.close();
          resolve(msg.state);
        }
      });
      ws.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    assert.equal(wsState.botDifficulty, "hard");

    // Start match -> botDifficulty stays "hard" and further changes are rejected
    const started = await post(
      "/api/message",
      { message: { type: "start", fillEmpty: true } },
      hostToken
    );
    assert.equal(started.body.messages.find((m) => m.type === "state").state.botDifficulty, "hard");
    const lateChange = await post(
      "/api/message",
      { message: { type: "setBotDifficulty", difficulty: "easy" } },
      hostToken
    );
    assert.equal(
      lateChange.body.messages.find((m) => m.type === "error")?.message,
      "You can only change bot difficulty before a match starts."
    );
  });

  it("never auto-skips a human with >= 4 cards over HTTP /api/poll even when they have no bomb or beating play", async () => {
    const players = await Promise.all([
      post("/api/connect", { name: "Ada" }),
      post("/api/connect", { name: "Bob" }),
      post("/api/connect", { name: "Cara" }),
      post("/api/connect", { name: "Dan" }),
    ]);
    const tokens = players.map((p) => p.body.token);
    const created = await post(
      "/api/message",
      { message: { type: "create", name: "Ada", team: 0 } },
      tokens[0]
    );
    const code = created.body.messages[0].state.code;
    await post("/api/message", { message: { type: "join", code, name: "Bob", seat: 1 } }, tokens[1]);
    await post("/api/message", { message: { type: "join", code, name: "Cara", seat: 2 } }, tokens[2]);
    await post("/api/message", { message: { type: "join", code, name: "Dan", seat: 3 } }, tokens[3]);
    const started = await post(
      "/api/message",
      { message: { type: "start", fillEmpty: false } },
      tokens[0]
    );
    const st = started.body.messages.find((m) => m.type === "state").state;
    const leader = st.turn;
    const nextSeat = (leader + 1) % 4;

    const leaderPoll = await poll(tokens[leader], 0);
    const leaderView = leaderPoll.body.messages.find((m) => m.type === "state").state;
    const playRes = await post(
      "/api/message",
      { message: { type: "play", cardIds: [leaderView.hand[0].id] } },
      tokens[leader]
    );
    assert.equal(playRes.status, 200);

    await new Promise((r) => setTimeout(r, 420));
    const afterWait = await poll(tokens[nextSeat], 0);
    const nextState = afterWait.body.messages.find((m) => m.type === "state").state;
    assert.equal(nextState.turn, nextSeat);
    assert.equal(nextState.noPlayableMove, false);
    assert.equal(nextState.autoSkipped, null);
  });

  it("supports Spectator mode via same room code across HTTP /api/poll, WebSocket, full 4-player rooms, and clean Leave", async () => {
    const players = await Promise.all([
      post("/api/connect", { name: "Ada" }),
      post("/api/connect", { name: "Bob" }),
      post("/api/connect", { name: "Cara" }),
      post("/api/connect", { name: "Dan" }),
      post("/api/connect", { name: "Eve" }),
    ]);
    const [t0, t1, t2, t3, tSpec] = players.map((p) => p.body.token);

    const created = await post(
      "/api/message",
      { message: { type: "create", name: "Ada", team: 0 } },
      t0
    );
    const code = created.body.messages[0].state.code;
    await post("/api/message", { message: { type: "join", code, name: "Bob", seat: 1 } }, t1);
    await post("/api/message", { message: { type: "join", code, name: "Cara", seat: 2 } }, t2);
    await post("/api/message", { message: { type: "join", code, name: "Dan", seat: 3 } }, t3);
    const started = await post(
      "/api/message",
      { message: { type: "start", fillEmpty: false } },
      t0
    );
    const leader = started.body.messages.find((m) => m.type === "state").state.turn;

    // 5th user joins the full, active 4-player room as a spectator using the exact same room code
    const specJoin = await post(
      "/api/message",
      { message: { type: "spectate", code, name: "Eve" } },
      tSpec
    );
    assert.equal(specJoin.status, 200);
    const specState = specJoin.body.messages.find((m) => m.type === "state")?.state;
    assert.ok(specState);
    assert.equal(specState.code, code);
    assert.equal(specState.phase, "playing");
    assert.equal(specState.isSpectator, true);
    assert.equal(specState.mySeat, null);
    assert.equal(specState.you, null);
    assert.equal(specState.isHost, false);
    assert.deepEqual(specState.hand, []);
    assert.equal(specState.spectatorCount, 1);

    // HTTP /api/poll keeps the spectator attached and delivers updated state
    const specPoll = await poll(tSpec, 0);
    assert.equal(specPoll.status, 200);
    const polledSpec = specPoll.body.messages.find((m) => m.type === "state")?.state;
    assert.ok(polledSpec);
    assert.equal(polledSpec.isSpectator, true);
    assert.deepEqual(polledSpec.hand, []);

    // Spectator cannot play, pass, or end the game
    const playAttempt = await post(
      "/api/message",
      { message: { type: "play", cardIds: ["fake"] } },
      tSpec
    );
    assert.equal(playAttempt.body.messages[0].type, "error");
    const passAttempt = await post("/api/message", { message: { type: "pass" } }, tSpec);
    assert.equal(passAttempt.body.messages[0].type, "error");
    const endAttempt = await post("/api/message", { message: { type: "endGame" } }, tSpec);
    assert.equal(endAttempt.body.messages[0].type, "error");

    // WebSocket spectator receives live play updates with hand: []
    const leaderView = (await poll([t0, t1, t2, t3][leader], 0)).body.messages.find(
      (m) => m.type === "state"
    ).state;
    const wsUpdate = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("Timed out waiting for WS spectator broadcast"));
      }, 4000);
      ws.on("open", () => ws.send(JSON.stringify({ type: "auth", token: tSpec })));
      ws.on("message", async (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === "hello") {
          await post(
            "/api/message",
            { message: { type: "play", cardIds: [leaderView.hand[leaderView.hand.length - 1].id] } },
            [t0, t1, t2, t3][leader]
          );
        } else if (msg.type === "state" && msg.state.trick?.current) {
          clearTimeout(timer);
          ws.close();
          resolve(msg.state);
        }
      });
      ws.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    assert.equal(wsUpdate.isSpectator, true);
    assert.deepEqual(wsUpdate.hand, []);
    assert.equal(wsUpdate.turn, (leader + 1) % 4);

    // Spectator leaves cleanly without affecting any seated player or host
    const leftRes = await post("/api/message", { message: { type: "leaveGame" } }, tSpec);
    assert.equal(leftRes.body.messages[0].type, "left");
    const hostAfter = (await poll(t0, 0)).body.messages.find((m) => m.type === "state").state;
    assert.equal(hostAfter.phase, "playing");
    assert.equal(hostAfter.spectatorCount, 0);
    assert.equal(hostAfter.seats.every((s) => s.name && !s.bot), true);
  });
});
