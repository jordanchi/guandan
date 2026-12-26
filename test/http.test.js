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

describe("http table transport", () => {
  before(async () => {
    child = spawn(process.execPath, ["server.js"], {
      cwd: path.join(__dirname, ".."),
      env: { ...process.env, PORT: String(PORT) },
      stdio: "ignore",
    });
    const start = Date.now();
    while (Date.now() - start < 5000) {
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
});
