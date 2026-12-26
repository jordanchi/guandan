const lobby = document.getElementById("lobby");
const table = document.getElementById("table");
const lobbyError = document.getElementById("lobby-error");
const lobbyNotice = document.getElementById("lobby-notice");
const tableError = document.getElementById("table-error");

const state = {
  token: localStorage.getItem("guandan-token") || null,
  name: localStorage.getItem("guandan-name") || "",
  ws: null,
  transport: null,
  ready: false,
  roomCode: null,
  roomVersion: 0,
  view: null,
  selected: new Set(),
  handOrder: [],
  handOrderKey: "",
  reconnecting: false,
  autoRejoining: false,
  pollTimer: null,
  pollInFlight: false,
  pollFailures: 0,
  httpQueue: Promise.resolve(),
};
let drag = null;

document.getElementById("name").value = state.name;

function showError(el, message) {
  el.hidden = !message;
  el.textContent = message || "";
}

function showNotice(message) {
  lobbyNotice.hidden = !message;
  lobbyNotice.textContent = message || "";
}

function saveToken(token) {
  state.token = token || null;
  if (token) localStorage.setItem("guandan-token", token);
  else localStorage.removeItem("guandan-token");
}

function authHeaders(extra = {}) {
  const headers = { ...extra };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  return headers;
}

function returnToHome(notice) {
  localStorage.removeItem("guandan-room");
  state.view = null;
  state.roomCode = null;
  state.roomVersion = 0;
  state.selected.clear();
  state.handOrder = [];
  state.handOrderKey = "";
  drag = null;
  hideGhost();
  clearDropTargets();
  table.hidden = true;
  lobby.hidden = false;
  document.getElementById("code").value = "";
  showError(tableError, "");
  showError(lobbyError, "");
  showNotice(notice || "");
}

function onServerMessage(msg) {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "hello") {
    state.ready = true;
  } else if (msg.type === "state") {
    const next = msg.state;
    const incomingVersion = Number(msg.version) || 0;
    if (
      incomingVersion > 0 &&
      state.roomCode === next.code &&
      incomingVersion < state.roomVersion
    ) {
      return;
    }
    const prev = state.view;
    const sameTableAndVersion =
      incomingVersion > 0 &&
      prev &&
      prev.code === next.code &&
      incomingVersion === state.roomVersion;
    state.roomCode = next.code;
    if (incomingVersion > 0) state.roomVersion = incomingVersion;
    state.view = next;
    state.autoRejoining = false;
    localStorage.setItem("guandan-room", next.code);
    showNotice("");
    if (sameTableAndVersion) return;

    const handChanged =
      !prev ||
      prev.code !== next.code ||
      prev.handNumber !== next.handNumber ||
      prev.phase !== next.phase ||
      prev.hand.length !== next.hand.length;
    if (handChanged) {
      state.selected.clear();
    } else {
      const validIds = new Set(next.hand.map((card) => card.id));
      for (const id of [...state.selected]) {
        if (!validIds.has(id)) state.selected.delete(id);
      }
    }
    render();
    schedulePoll(450);
  } else if (msg.type === "ended") {
    if (!lobby.hidden && !state.view) return;
    returnToHome(msg.byHost ? "" : msg.message || "The host ended the game.");
  } else if (msg.type === "hint") {
    state.selected = new Set(msg.cardIds || []);
    renderHand();
    updateActions();
    if (!msg.cardIds.length) showError(tableError, "No beating play. You can pass.");
  } else if (msg.type === "error") {
    if (
      state.autoRejoining &&
      (msg.message === "No table with that code." || msg.message === "That table has ended.")
    ) {
      localStorage.removeItem("guandan-room");
      state.autoRejoining = false;
      return;
    }
    state.autoRejoining = false;
    const target = lobby.hidden ? tableError : lobbyError;
    showError(target, msg.message);
  }
}

async function ensureSession(forceFresh = false) {
  if (forceFresh) saveToken(null);
  const res = await fetch("/api/connect", {
    method: "POST",
    headers: authHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ name: currentName() }),
  });
  if (!res.ok) throw new Error("connect failed");
  const data = await res.json();
  saveToken(data.token);
  (data.messages || []).forEach(onServerMessage);
  return data.token;
}

function connectWebSocket() {
  return new Promise((resolve) => {
    if (!state.token) {
      resolve(false);
      return;
    }
    const proto = location.protocol === "https:" ? "wss" : "ws";
    let settled = false;
    let ws;
    try {
      ws = new WebSocket(`${proto}://${location.host}/ws`);
    } catch {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { ws.close(); } catch {}
      resolve(false);
    }, 1500);
    ws.addEventListener("open", () => {
      ws.send(JSON.stringify({ type: "auth", token: state.token, name: currentName() }));
    });
    ws.addEventListener("message", (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!settled && msg.type === "error" && msg.message === "Unauthorized.") {
        settled = true;
        clearTimeout(timer);
        try { ws.close(); } catch {}
        resolve(false);
        return;
      }
      onServerMessage(msg);
      if (!settled && msg.type === "hello") {
        settled = true;
        clearTimeout(timer);
        state.ws = ws;
        state.transport = "ws";
        state.reconnecting = false;
        showError(lobby.hidden ? tableError : lobbyError, "");
        resolve(true);
      }
    });
    ws.addEventListener("error", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(false);
    });
    ws.addEventListener("close", () => {
      if (state.ws === ws && state.transport === "ws") {
        state.ws = null;
        state.ready = false;
        recoverConnection();
      }
    });
  });
}

async function connectHttp(forceFresh = false) {
  await ensureSession(forceFresh);
  state.transport = "http";
  state.ready = true;
  state.reconnecting = false;
  state.pollFailures = 0;
  schedulePoll(450);
}

async function recoverConnection() {
  if (state.reconnecting) return;
  state.reconnecting = true;
  const target = lobby.hidden ? tableError : lobbyError;
  showError(target, "Reconnecting…");
  let delay = 500;
  while (state.reconnecting) {
    try {
      await ensureSession();
      const wsOk = await connectWebSocket();
      if (!wsOk) await connectHttp();
      state.reconnecting = false;
      showError(target, "");
      if (state.roomCode) {
        send({ type: "join", code: state.roomCode, name: currentName() });
      }
      return;
    } catch {
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(delay * 2, 4000);
    }
  }
}

function schedulePoll(delayMs = 450) {
  if (state.transport !== "http") return;
  if (state.pollTimer) {
    clearTimeout(state.pollTimer);
    state.pollTimer = null;
  }
  if (!state.roomCode) return;
  state.pollTimer = setTimeout(() => {
    state.pollTimer = null;
    runPollOnce();
  }, delayMs);
}

async function runPollOnce() {
  if (state.transport !== "http" || !state.roomCode || state.pollInFlight) return;
  state.pollInFlight = true;
  try {
    if (!state.token) await connectHttp();
    const params = new URLSearchParams({
      since: String(state.roomVersion || 0),
    });
    const res = await fetch(`/api/poll?${params.toString()}`, {
      cache: "no-store",
      headers: authHeaders(),
    });
    if (res.status === 401) {
      await connectHttp(true);
      if (state.roomCode) {
        await postHttpMessage({ type: "join", code: state.roomCode, name: currentName() }, false);
      }
      state.pollFailures = 0;
      schedulePoll(250);
      return;
    }
    if (!res.ok) throw new Error(`poll ${res.status}`);
    const data = await res.json();
    if (state.pollFailures >= 2) {
      showError(lobby.hidden ? tableError : lobbyError, "");
    }
    state.pollFailures = 0;
    (data.messages || []).forEach(onServerMessage);
    if (state.roomCode) schedulePoll(450);
  } catch {
    state.pollFailures += 1;
    if (state.pollFailures >= 2 && state.roomCode) {
      showError(tableError, "Connection hiccup — reconnecting…");
    }
    const backoff = Math.min(500 * Math.pow(2, state.pollFailures - 1), 4000);
    if (state.roomCode) schedulePoll(backoff);
  } finally {
    state.pollInFlight = false;
  }
}

function rejoinSavedRoom() {
  const code = localStorage.getItem("guandan-room");
  if (!code || !isConnected()) return;
  state.autoRejoining = true;
  send({ type: "join", code, name: currentName() });
}

async function connect() {
  try {
    await ensureSession();
  } catch {
    showError(lobbyError, "Could not connect to the table server.");
    return;
  }
  const wsOk = await connectWebSocket();
  if (!wsOk) {
    state.transport = "http";
    state.ready = true;
    schedulePoll(450);
  }
  rejoinSavedRoom();
}

function currentName() {
  const name = document.getElementById("name").value.trim() || "Player";
  state.name = name;
  localStorage.setItem("guandan-name", name);
  return name;
}

async function postHttpMessage(payload, allowRetry = true) {
  if (!state.token) await connectHttp();
  const res = await fetch("/api/message", {
    method: "POST",
    headers: authHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ message: payload }),
  });
  if (res.status === 401 && allowRetry) {
    await connectHttp(true);
    if (state.roomCode && payload.type !== "create" && payload.type !== "join") {
      await postHttpMessage({ type: "join", code: state.roomCode, name: currentName() }, false);
    }
    return postHttpMessage(payload, false);
  }
  if (!res.ok) throw new Error(`message ${res.status}`);
  const data = await res.json();
  (data.messages || []).forEach(onServerMessage);
}

function send(payload) {
  showError(tableError, "");
  showError(lobbyError, "");
  if (state.transport === "ws" && state.ws && state.ws.readyState === 1) {
    state.ws.send(JSON.stringify(payload));
    return;
  }
  if (state.transport === "http") {
    state.httpQueue = state.httpQueue
      .then(() => postHttpMessage(payload))
      .catch(() =>
        showError(
          lobby.hidden ? tableError : lobbyError,
          "Could not reach the table server. Please try again."
        )
      );
    return;
  }
  showError(lobby.hidden ? tableError : lobbyError, "Reconnecting…");
  recoverConnection();
}

function isConnected() {
  if (!state.ready) return false;
  if (state.transport === "http") return Boolean(state.token);
  return Boolean(state.ws && state.ws.readyState === 1);
}

function whenReady(fn) {
  if (isConnected()) {
    fn();
    return;
  }
  showError(lobbyError, "Connecting…");
  const started = Date.now();
  const timer = setInterval(() => {
    if (isConnected()) {
      clearInterval(timer);
      showError(lobbyError, "");
      fn();
    } else if (Date.now() - started > 8000) {
      clearInterval(timer);
      showError(lobbyError, "Could not connect to the table server.");
    }
  }, 50);
}

document.getElementById("create").onclick = () => {
  const name = currentName();
  showNotice("");
  whenReady(() => {
    send({ type: "create", name });
  });
};
document.getElementById("join").onclick = () => {
  const name = currentName();
  const code = document.getElementById("code").value.trim().toUpperCase();
  showNotice("");
  whenReady(() => {
    send({ type: "join", code, name });
  });
};
document.getElementById("play").onclick = () => {
  const view = state.view;
  if (view?.phase === "tributeReturn") {
    const [cardId] = [...state.selected];
    send({ type: "returnTribute", cardId });
    return;
  }
  send({ type: "play", cardIds: [...state.selected] });
};
document.getElementById("pass").onclick = () => send({ type: "pass" });
document.getElementById("hint").onclick = () => send({ type: "hint" });
document.getElementById("start").onclick = () => send({ type: "start", fillEmpty: true });
document.getElementById("next").onclick = () => send({ type: "nextHand" });
document.getElementById("end-game").onclick = () => send({ type: "endGame" });

function seatEl(view, absoluteSeat) {
  const you = view.you ?? 0;
  const rel = (absoluteSeat - you + 4) % 4;
  return [
    document.getElementById("seat-s"),
    document.getElementById("seat-e"),
    document.getElementById("seat-n"),
    document.getElementById("seat-w"),
  ][rel];
}

function cardNode(card, { small = false, selected = false } = {}) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = `card${card.red ? " red" : ""}${isJokerCard(card) ? " joker" : ""}${small ? " small" : ""}${selected ? " selected" : ""}`;
  el.dataset.id = card.id;
  el.innerHTML = cardFaceHtml(card);
  el.title = card.label;
  el.setAttribute("aria-label", card.label);
  return el;
}

function renderSeat(view, seat) {
  const info = view.seats[seat];
  const el = seatEl(view, seat);
  const you = view.you;
  const partner = you != null && seat === (you + 2) % 4;
  el.className = `seat ${["south", "east", "north", "west"][(seat - (you ?? 0) + 4) % 4]}${view.turn === seat && view.phase === "playing" ? " active" : ""}${partner ? " partner" : ""}`;
  const place = info.finished >= 0 ? ` · ${["1st", "2nd", "3rd", "4th"][info.finished]}` : "";
  const who = info.name || "Empty seat";
  el.innerHTML = `<div class="name">${escapeHtml(who)}${info.bot ? " (bot)" : ""}</div>
    <div class="meta">${info.count} cards${place}${info.connected || info.bot || !info.name ? "" : " · away"}</div>`;
}

function renderCenter(view) {
  const plays = document.getElementById("center-plays");
  plays.innerHTML = "";
  const label = document.getElementById("trick-label");
  if (view.phase === "lobby") {
    label.textContent = "Share the room code and start when ready.";
    return;
  }
  if (view.phase === "tributeReturn") {
    label.textContent = "Tribute: return a card of 10 or lower.";
  } else if (view.trick?.current) {
    label.textContent = view.trick.current.label;
  } else if (view.phase === "playing") {
    label.textContent = "Lead any legal combination.";
  } else if (view.phase === "handOver" || view.phase === "matchOver") {
    label.textContent = view.phase === "matchOver" ? "Match over" : "Hand over";
  }
  if (!view.trick) return;
  view.trick.plays.forEach((play, seat) => {
    if (!play) return;
    const wrap = document.createElement("div");
    wrap.style.textAlign = "center";
    const title = document.createElement("div");
    title.className = "meta";
    title.textContent = view.seats[seat].name || `Seat ${seat + 1}`;
    wrap.appendChild(title);
    if (play.type === "pass") {
      const chip = document.createElement("div");
      chip.className = "pass-chip";
      chip.textContent = "Pass";
      wrap.appendChild(chip);
    } else {
      const row = document.createElement("div");
      row.style.display = "flex";
      row.style.gap = "2px";
      row.style.justifyContent = "center";
      play.cards.forEach((card) => row.appendChild(cardNode(card, { small: true })));
      wrap.appendChild(row);
    }
    plays.appendChild(wrap);
  });
}

function orderStorageKey(view) {
  return `guandan-hand-order:${view.code}:${view.handNumber}:${view.you ?? 0}`;
}

function syncHandOrder(view) {
  const key = orderStorageKey(view);
  if (state.handOrderKey !== key) {
    state.handOrderKey = key;
    try {
      state.handOrder = JSON.parse(localStorage.getItem(key) || "[]");
    } catch {
      state.handOrder = [];
    }
    if (!Array.isArray(state.handOrder)) state.handOrder = [];
  }
  const present = new Set(view.hand.map((card) => card.id));
  const kept = state.handOrder.filter((id) => present.has(id));
  const keptSet = new Set(kept);
  for (const card of view.hand) {
    if (!keptSet.has(card.id)) kept.push(card.id);
  }
  state.handOrder = kept;
  localStorage.setItem(key, JSON.stringify(kept));
}

function orderedHand(view) {
  syncHandOrder(view);
  const byId = new Map(view.hand.map((card) => [card.id, card]));
  return state.handOrder.map((id) => byId.get(id)).filter(Boolean);
}

function swapCards(fromId, toId) {
  if (!fromId || !toId || fromId === toId) return;
  const from = state.handOrder.indexOf(fromId);
  const to = state.handOrder.indexOf(toId);
  if (from < 0 || to < 0) return;
  state.handOrder[from] = toId;
  state.handOrder[to] = fromId;
  if (state.handOrderKey) localStorage.setItem(state.handOrderKey, JSON.stringify(state.handOrder));
}

function clearDropTargets() {
  document.querySelectorAll("#hand .card.drop-target").forEach((node) => node.classList.remove("drop-target"));
}

function showGhost(card, x, y) {
  const ghost = document.getElementById("drag-ghost");
  ghost.hidden = false;
  ghost.className = `card drag-ghost${card.red ? " red" : ""}${isJokerCard(card) ? " joker" : ""}`;
  ghost.innerHTML = cardFaceHtml(card);
  ghost.style.left = `${x}px`;
  ghost.style.top = `${y}px`;
}

function hideGhost() {
  const ghost = document.getElementById("drag-ghost");
  ghost.hidden = true;
}

function cardUnderPointer(x, y, exceptId) {
  const ghost = document.getElementById("drag-ghost");
  ghost.style.visibility = "hidden";
  const target = document.elementFromPoint(x, y)?.closest("#hand .card");
  ghost.style.visibility = "";
  if (!target || target.dataset.id === exceptId) return null;
  return target;
}

function renderHand() {
  const hand = document.getElementById("hand");
  hand.innerHTML = "";
  const view = state.view;
  if (!view) return;
  orderedHand(view).forEach((card) => {
    const node = cardNode(card, { selected: state.selected.has(card.id) });
    node.draggable = false;
    node.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      drag = { id: card.id, card, startX: event.clientX, startY: event.clientY, moved: false };
      node.classList.add("held");
      node.setPointerCapture(event.pointerId);
    });
    node.addEventListener("pointermove", (event) => {
      if (!drag || drag.id !== card.id) return;
      if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 8) {
        drag.moved = true;
        node.classList.add("dragging");
      }
      if (!drag.moved) return;
      document.getElementById("hand").classList.add("reordering");
      showGhost(card, event.clientX, event.clientY);
      clearDropTargets();
      const target = cardUnderPointer(event.clientX, event.clientY, card.id);
      if (target) target.classList.add("drop-target");
    });
    node.addEventListener("pointercancel", () => {
      if (!drag || drag.id !== card.id) return;
      drag = null;
      hideGhost();
      clearDropTargets();
      document.getElementById("hand").classList.remove("reordering");
      node.classList.remove("held", "dragging");
    });
    node.addEventListener("pointerup", (event) => {
      if (!drag || drag.id !== card.id) return;
      const moved = drag.moved;
      const fromId = drag.id;
      drag = null;
      hideGhost();
      clearDropTargets();
      document.getElementById("hand").classList.remove("reordering");
      node.classList.remove("held", "dragging");
      if (moved) {
        const target = cardUnderPointer(event.clientX, event.clientY, fromId);
        if (target?.dataset.id) swapCards(fromId, target.dataset.id);
        renderHand();
        updateActions();
        return;
      }
      if (state.selected.has(card.id)) state.selected.delete(card.id);
      else state.selected.add(card.id);
      renderHand();
      updateActions();
    });
    hand.appendChild(node);
  });
}

function render() {
  const view = state.view;
  if (!view) return;
  lobby.hidden = true;
  table.hidden = false;
  document.getElementById("room-code").textContent = view.code;
  document.getElementById("lvl-ns").textContent = view.levels[0];
  document.getElementById("lvl-ew").textContent = view.levels[1];
  document.getElementById("hand-level").textContent = view.handLevelLabel;
  for (let seat = 0; seat < 4; seat++) renderSeat(view, seat);
  renderCenter(view);
  if (!drag?.moved) renderHand();
  updateActions();

  const myTurn = view.you != null && view.turn === view.you;
  const playing = view.phase === "playing";
  let status = "";
  if (view.phase === "lobby") status = "Waiting in the lobby. Empty seats become bots when the host starts.";
  else if (view.phase === "tributeReturn" && view.tribute?.pendingReturns?.includes(view.you)) {
    status = "Select one card to return for tribute.";
  } else if (playing && myTurn) status = "Your turn.";
  else if (playing) status = `${view.seats[view.turn]?.name || "Someone"} to play.`;
  else if (view.phase === "handOver") {
    const r = view.lastResult;
    status = r
      ? `Hand over. ${view.seats[r.banker].name} finished first. Winner climbed ${r.gain || 0}.`
      : "Hand over.";
  } else if (view.phase === "matchOver") {
    status = view.winnerTeam === view.yourTeam ? "Your team won the match." : "The other team won the match.";
  }
  document.getElementById("status").textContent = status;

  const turnName = view.phase === "playing" ? view.seats[view.turn]?.name : view.phase;
  document.getElementById("turn-banner").textContent = turnName ? `Now: ${turnName}` : "";

  const log = document.getElementById("log");
  log.innerHTML = "";
  (view.log || []).forEach((entry) => {
    const li = document.createElement("li");
    li.textContent = entry.text;
    log.appendChild(li);
  });
  log.scrollTop = log.scrollHeight;
}

function updateActions() {
  const view = state.view;
  if (!view) return;
  const isHost = Boolean(view.isHost);
  const myTurn = view.you != null && view.turn === view.you;
  const playing = view.phase === "playing";
  const returning = view.phase === "tributeReturn" && view.tribute?.pendingReturns?.includes(view.you);
  document.getElementById("play").disabled = !(
    (playing && myTurn && state.selected.size) ||
    (returning && state.selected.size === 1)
  );
  document.getElementById("play").textContent = returning ? "Return card" : "Play";
  document.getElementById("pass").disabled = !(playing && myTurn && view.trick?.current);
  document.getElementById("hint").disabled = !(playing && myTurn);
  document.getElementById("start").hidden = !(view.phase === "lobby" && isHost);
  document.getElementById("next").hidden = !(view.phase === "handOver" && isHost);
  document.getElementById("end-game").hidden = !isHost;
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

connect();
