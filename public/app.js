const lobby = document.getElementById("lobby");
const table = document.getElementById("table");
const lobbyError = document.getElementById("lobby-error");
const tableError = document.getElementById("table-error");

const state = {
  playerId: localStorage.getItem("guandan-id") || crypto.randomUUID(),
  name: localStorage.getItem("guandan-name") || "",
  ws: null,
  token: null,
  transport: null,
  view: null,
  selected: new Set(),
  handOrder: [],
  handOrderKey: "",
};
let drag = null;

localStorage.setItem("guandan-id", state.playerId);
document.getElementById("name").value = state.name;

function showError(el, message) {
  el.hidden = !message;
  el.textContent = message || "";
}

function onServerMessage(msg) {
  if (msg.type === "hello") {
    state.playerId = msg.playerId;
    state.ready = true;
    localStorage.setItem("guandan-id", msg.playerId);
  } else if (msg.type === "state") {
    state.view = msg.state;
    localStorage.setItem("guandan-room", msg.state.code);
    state.selected.clear();
    render();
  } else if (msg.type === "hint") {
    state.selected = new Set(msg.cardIds || []);
    renderHand();
    updateActions();
    if (!msg.cardIds.length) showError(tableError, "No beating play. You can pass.");
  } else if (msg.type === "error") {
    const target = lobby.hidden ? tableError : lobbyError;
    showError(target, msg.message);
  }
}

function connectWebSocket() {
  return new Promise((resolve) => {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    let settled = false;
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { ws.close(); } catch {}
      resolve(false);
    }, 1500);
    ws.addEventListener("open", () => {
      ws.send(JSON.stringify({ type: "hello", playerId: state.playerId, name: currentName() }));
    });
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      onServerMessage(msg);
      if (!settled && msg.type === "hello") {
        settled = true;
        clearTimeout(timer);
        state.ws = ws;
        state.transport = "ws";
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
      if (state.transport === "ws") {
        state.ready = false;
        showError(lobby.hidden ? tableError : lobbyError, "Disconnected. Refresh to reconnect.");
      }
    });
  });
}

async function connectHttp() {
  const res = await fetch("/api/connect", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ playerId: state.playerId, name: currentName() }),
  });
  if (!res.ok) throw new Error("connect failed");
  const data = await res.json();
  state.token = data.token;
  state.transport = "http";
  (data.messages || []).forEach(onServerMessage);
  pollLoop();
}

async function pollLoop() {
  while (state.transport === "http" && state.token) {
    try {
      const res = await fetch(`/api/poll?token=${encodeURIComponent(state.token)}`);
      if (!res.ok) throw new Error("poll failed");
      const data = await res.json();
      (data.messages || []).forEach(onServerMessage);
    } catch {
      state.ready = false;
      showError(lobby.hidden ? tableError : lobbyError, "Disconnected. Refresh to reconnect.");
      return;
    }
  }
}

function rejoinSavedRoom() {
  const code = localStorage.getItem("guandan-room");
  if (!code || !isConnected()) return;
  send({ type: "join", code });
}

async function connect() {
  const wsOk = await connectWebSocket();
  if (!wsOk) {
    try {
      await connectHttp();
    } catch {
      showError(lobbyError, "Could not connect to the table server.");
      return;
    }
  }
  rejoinSavedRoom();
}

function currentName() {
  const name = document.getElementById("name").value.trim() || "Player";
  state.name = name;
  localStorage.setItem("guandan-name", name);
  return name;
}

function send(payload) {
  showError(tableError, "");
  showError(lobbyError, "");
  if (state.transport === "ws" && state.ws && state.ws.readyState === 1) {
    state.ws.send(JSON.stringify(payload));
    return;
  }
  if (state.transport === "http" && state.token) {
    fetch("/api/message", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: state.token, message: payload }),
    })
      .then((res) => res.json())
      .then((data) => (data.messages || []).forEach(onServerMessage))
      .catch(() => showError(lobby.hidden ? tableError : lobbyError, "Could not reach the table server."));
    return;
  }
  showError(lobbyError, "Not connected yet.");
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
  currentName();
  whenReady(() => {
    send({ type: "hello", playerId: state.playerId, name: state.name });
    send({ type: "create" });
  });
};
document.getElementById("join").onclick = () => {
  currentName();
  const code = document.getElementById("code").value.trim().toUpperCase();
  whenReady(() => {
    send({ type: "hello", playerId: state.playerId, name: state.name });
    send({ type: "join", code });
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

function seatEl(view, absoluteSeat) {
  const you = view.you ?? 0;
  const rel = (absoluteSeat - you + 4) % 4;
  return [document.getElementById("seat-s"), document.getElementById("seat-e"), document.getElementById("seat-n"), document.getElementById("seat-w")][rel];
}

function cardNode(card, { small = false, selected = false } = {}) {
  const el = document.createElement("button");
  el.className = `card${card.red ? " red" : ""}${small ? " small" : ""}${selected ? " selected" : ""}`;
  el.dataset.id = card.id;
  const rank = card.rank === "BJ" ? "BJ" : card.rank === "RJ" ? "RJ" : ({ 11: "J", 12: "Q", 13: "K", 14: "A" }[card.rank] || card.rank);
  const suit = card.rank === "BJ" || card.rank === "RJ" ? "★" : ({ S: "♠", H: "♥", D: "♦", C: "♣" }[card.suit] || "");
  el.innerHTML = `<span>${rank}</span><span class="suit">${suit}</span>`;
  el.title = card.label;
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
  return `guandan-hand-order:${view.code}:${view.handNumber}:${state.playerId}`;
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
  const rank = card.rank === "BJ" ? "BJ" : card.rank === "RJ" ? "RJ" : ({ 11: "J", 12: "Q", 13: "K", 14: "A" }[card.rank] || card.rank);
  const suit = card.rank === "BJ" || card.rank === "RJ" ? "★" : ({ S: "♠", H: "♥", D: "♦", C: "♣" }[card.suit] || "");
  ghost.hidden = false;
  ghost.className = `card drag-ghost${card.red ? " red" : ""}`;
  ghost.innerHTML = `<span>${rank}</span><span class="suit">${suit}</span>`;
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
}

function updateActions() {
  const view = state.view;
  if (!view) return;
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
  document.getElementById("start").hidden = !(view.phase === "lobby" && view.hostId === state.playerId);
  document.getElementById("next").hidden = !(view.phase === "handOver" && view.hostId === state.playerId);
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

connect();
