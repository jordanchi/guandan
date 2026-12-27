const lobby = document.getElementById("lobby");
const table = document.getElementById("table");
const lobbyError = document.getElementById("lobby-error");
const lobbyNotice = document.getElementById("lobby-notice");
const tableError = document.getElementById("table-error");

const UI_MODE_STORAGE_KEY = "guandan-ui-mode";
const HAND_LAYOUT_STORAGE_KEY = "guandan-hand-layout";
const ROOM_ROLE_STORAGE_KEY = "guandan-room-role";

function readSavedUiMode() {
  try {
    return localStorage.getItem(UI_MODE_STORAGE_KEY) === "mobile" ? "mobile" : "standard";
  } catch {
    return "standard";
  }
}

function readSavedHandLayout() {
  try {
    return localStorage.getItem(HAND_LAYOUT_STORAGE_KEY) === "stacked" ? "stacked" : "row";
  } catch {
    return "row";
  }
}

const state = {
  token: localStorage.getItem("guandan-token") || null,
  name: localStorage.getItem("guandan-name") || "",
  uiMode: readSavedUiMode(),
  handLayout: readSavedHandLayout(),
  drawerOpen: false,
  ws: null,
  transport: null,
  ready: false,
  roomCode: null,
  roomRole: localStorage.getItem(ROOM_ROLE_STORAGE_KEY) || "player",
  roomVersion: 0,
  view: null,
  selected: new Set(),
  handOrder: [],
  handOrderKey: "",
  handStacks: [],
  handStacksKey: "",
  reconnecting: false,
  autoRejoining: false,
  pollTimer: null,
  pollInFlight: false,
  pollFailures: 0,
  httpQueue: Promise.resolve(),
  lastNoticeKey: "",
  lastErrorRaw: "",
  lastAutoSkipSeq: 0,
  autoSkipToastTimer: null,
  autoSkipToastActive: false,
};
let drag = null;

document.getElementById("name").value = state.name;

function populateLangSelectors() {
  const selects = [
    document.getElementById("lang-select"),
    document.getElementById("table-lang-select"),
    document.getElementById("drawer-lang-select"),
  ].filter(Boolean);
  for (const sel of selects) {
    sel.innerHTML = "";
    for (const lang of LANGUAGES) {
      const opt = document.createElement("option");
      opt.value = lang.code;
      opt.textContent = lang.label;
      if (lang.code === getLang()) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.value = getLang();
    sel.onchange = () => {
      setLang(sel.value);
      for (const other of selects) other.value = getLang();
      applyStaticTranslations();
      if (state.view) render();
      if (state.lastNoticeKey) showNotice(t(state.lastNoticeKey), state.lastNoticeKey);
      if (state.lastErrorRaw) {
        showError(lobby.hidden ? tableError : lobbyError, state.lastErrorRaw);
      }
    };
  }
}

function setMobileDrawerOpen(open) {
  state.drawerOpen = Boolean(open);
  const drawer = document.getElementById("mobile-drawer");
  const backdrop = document.getElementById("mobile-drawer-backdrop");
  const btn = document.getElementById("mobile-menu-btn");
  if (drawer) drawer.hidden = !state.drawerOpen;
  if (backdrop) backdrop.hidden = !state.drawerOpen;
  if (btn) btn.setAttribute("aria-expanded", String(state.drawerOpen));
  if (state.drawerOpen) {
    const mlog = document.getElementById("mobile-log");
    if (mlog) mlog.scrollTop = mlog.scrollHeight;
  }
}

function applyUiMode(mode, { persist = true } = {}) {
  const next = mode === "mobile" ? "mobile" : "standard";
  state.uiMode = next;
  if (persist) {
    try {
      localStorage.setItem(UI_MODE_STORAGE_KEY, next);
    } catch {}
  }
  document.body.classList.toggle("mobile-mode", next === "mobile");
  document.querySelectorAll("[data-ui-mode]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.uiMode === next));
  });
  if (next !== "mobile") setMobileDrawerOpen(false);
  if (state.view) {
    renderHand();
    updateActions();
  }
}

function applyHandLayout(layout, { persist = true } = {}) {
  const next = layout === "stacked" ? "stacked" : "row";
  state.handLayout = next;
  if (persist) {
    try {
      localStorage.setItem(HAND_LAYOUT_STORAGE_KEY, next);
    } catch {}
  }
  document.querySelectorAll("[data-hand-layout]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.handLayout === next));
  });
  if (state.view && !state.view.isSpectator) {
    renderHand();
  }
}

function wireModeAndDrawer() {
  document.querySelectorAll("[data-ui-mode]").forEach((btn) => {
    btn.onclick = () => applyUiMode(btn.dataset.uiMode);
  });
  document.querySelectorAll("[data-hand-layout]").forEach((btn) => {
    btn.onclick = () => applyHandLayout(btn.dataset.handLayout);
  });
  const menuBtn = document.getElementById("mobile-menu-btn");
  if (menuBtn) menuBtn.onclick = () => setMobileDrawerOpen(!state.drawerOpen);
  const closeBtn = document.getElementById("mobile-drawer-close");
  if (closeBtn) closeBtn.onclick = () => setMobileDrawerOpen(false);
  const backdrop = document.getElementById("mobile-drawer-backdrop");
  if (backdrop) backdrop.onclick = () => setMobileDrawerOpen(false);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.drawerOpen) setMobileDrawerOpen(false);
  });
  window.addEventListener("resize", () => {
    if (state.uiMode === "mobile" && state.view && !drag?.moved) {
      updateMobileHandOverlap();
    }
  });
}

function applyStaticTranslations() {
  document.getElementById("lang-select").setAttribute("aria-label", t("languageLabel"));
  document.getElementById("table-lang-select").setAttribute("aria-label", t("languageLabel"));
  const drawerLang = document.getElementById("drawer-lang-select");
  if (drawerLang) drawerLang.setAttribute("aria-label", t("languageLabel"));
  document.getElementById("lobby-eyebrow").textContent = t("eyebrow");
  document.getElementById("lobby-title").textContent = t("brand");
  document.getElementById("lobby-lede").textContent = t("lede");
  document.getElementById("lbl-your-name").textContent = t("yourName");
  document.getElementById("name").placeholder = t("namePlaceholder");
  document.getElementById("create").textContent = t("createTable");
  document.getElementById("code").placeholder = t("codePlaceholder");
  document.getElementById("join").textContent = t("joinTable");
  const watchBtn = document.getElementById("watch");
  if (watchBtn) watchBtn.textContent = t("watchTable");
  document.getElementById("rules-summary").textContent = t("rulesSummary");
  document.getElementById("rules-body").textContent = t("rulesBody");
  document.getElementById("table-brand").textContent = t("brand");
  document.getElementById("lbl-team-1").textContent = t("team1");
  document.getElementById("lbl-team-2").textContent = t("team2");
  document.getElementById("lbl-hand-level").textContent = t("levelLabel");
  document.getElementById("leave-game").textContent = t("leaveGame");
  document.getElementById("end-game").textContent = t("endGame");
  document.getElementById("deselect").textContent = t("deselectBtn");
  document.getElementById("pass").textContent = t("passBtn");
  document.getElementById("start").textContent = t("startMatchBtn");
  document.getElementById("next").textContent = t("nextHandBtn");
  document.querySelectorAll('[data-ui-mode="standard"]').forEach((el) => {
    el.textContent = t("modeStandard");
  });
  document.querySelectorAll('[data-ui-mode="mobile"]').forEach((el) => {
    el.textContent = t("modeMobile");
  });
  document.querySelectorAll('[data-hand-layout="row"]').forEach((el) => {
    el.textContent = t("handLayoutRow");
  });
  document.querySelectorAll('[data-hand-layout="stacked"]').forEach((el) => {
    el.textContent = t("handLayoutStacked");
  });
  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };
  setText("lbl-lobby-mode", t("layoutLabel"));
  setText("lbl-drawer-mode", t("layoutLabel"));
  setText("lbl-drawer-hand-layout", t("handLayoutLabel"));
  setText("lbl-drawer-lang", t("languageLabel"));
  setText("spectating-badge", t("spectatingBadge"));
  setText("spectator-bar-badge", t("spectatingBadge"));
  setText("spectator-leave-btn", t("leaveGame"));
  setText("mobile-drawer-title", t("menuBtn"));
  setText("mobile-log-title", t("gameLogTitle"));
  setText("drawer-rules-summary", t("rulesSummary"));
  setText("drawer-rules-body", t("rulesBody"));
  setText("mobile-leave-game", t("leaveGame"));
  setText("mobile-end-game", t("endGame"));
  const menuBtn = document.getElementById("mobile-menu-btn");
  if (menuBtn) menuBtn.setAttribute("aria-label", t("menuBtn"));
  const closeBtn = document.getElementById("mobile-drawer-close");
  if (closeBtn) closeBtn.setAttribute("aria-label", t("closeMenu"));
  if (!state.view) {
    document.getElementById("play").textContent = t("playBtn");
  }
}

function showError(el, message) {
  state.lastErrorRaw = message || "";
  el.hidden = !message;
  el.textContent = message ? tError(message) : "";
}

function showNotice(message, noticeKey = "") {
  state.lastNoticeKey = message ? noticeKey : "";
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

function clearAutoSkipToast() {
  if (state.autoSkipToastTimer) {
    clearTimeout(state.autoSkipToastTimer);
    state.autoSkipToastTimer = null;
  }
  state.autoSkipToastActive = false;
  const el = document.getElementById("autoskip-notice");
  if (el) {
    el.hidden = true;
    el.textContent = "";
    el.classList.remove("completed");
  }
}

function renderAutoSkipNotice(view) {
  const el = document.getElementById("autoskip-notice");
  if (!el) return;
  if (view?.noPlayableMove) {
    if (state.autoSkipToastTimer) {
      clearTimeout(state.autoSkipToastTimer);
      state.autoSkipToastTimer = null;
    }
    state.autoSkipToastActive = false;
    el.hidden = false;
    el.classList.remove("completed");
    el.textContent = t("autoSkippingNotice");
    return;
  }
  if (state.autoSkipToastActive) {
    el.hidden = false;
    el.classList.add("completed");
    el.textContent = t("autoSkippedNotice");
    return;
  }
  el.hidden = true;
  el.textContent = "";
  el.classList.remove("completed");
}

function triggerAutoSkipToast() {
  if (state.autoSkipToastTimer) clearTimeout(state.autoSkipToastTimer);
  state.autoSkipToastActive = true;
  state.autoSkipToastTimer = setTimeout(() => {
    state.autoSkipToastTimer = null;
    state.autoSkipToastActive = false;
    renderAutoSkipNotice(state.view);
  }, 3800);
}

function returnToHome(notice, noticeKey = "") {
  if (state.pollTimer) {
    clearTimeout(state.pollTimer);
    state.pollTimer = null;
  }
  clearAutoSkipToast();
  setMobileDrawerOpen(false);
  state.lastAutoSkipSeq = 0;
  localStorage.removeItem("guandan-room");
  localStorage.removeItem(ROOM_ROLE_STORAGE_KEY);
  state.roomRole = "player";
  state.view = null;
  state.roomCode = null;
  state.roomVersion = 0;
  state.selected.clear();
  state.handOrder = [];
  state.handOrderKey = "";
  state.handStacks = [];
  state.handStacksKey = "";
  if (drag?.holdTimer) clearTimeout(drag.holdTimer);
  drag = null;
  hideGhost();
  clearDropTargets();
  const felt = document.querySelector(".felt");
  if (felt) felt.classList.remove("your-turn");
  table.classList.remove("spectator-view");
  table.hidden = true;
  lobby.hidden = false;
  document.getElementById("code").value = "";
  showError(tableError, "");
  showError(lobbyError, "");
  showNotice(notice || "", noticeKey);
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
    state.roomRole = next.isSpectator ? "spectator" : "player";
    if (incomingVersion > 0) state.roomVersion = incomingVersion;
    state.view = next;
    state.autoRejoining = false;
    localStorage.setItem("guandan-room", next.code);
    localStorage.setItem(ROOM_ROLE_STORAGE_KEY, state.roomRole);
    showNotice("");
    if (sameTableAndVersion) return;

    const handChanged =
      !prev ||
      prev.code !== next.code ||
      prev.handNumber !== next.handNumber ||
      prev.phase !== next.phase ||
      prev.hand.length !== next.hand.length;
    if (!prev || prev.code !== next.code || prev.handNumber !== next.handNumber) {
      clearAutoSkipToast();
      state.lastAutoSkipSeq = next.autoSkipped?.seq || 0;
    } else if (next.autoSkipped && next.autoSkipped.seq > state.lastAutoSkipSeq) {
      state.lastAutoSkipSeq = next.autoSkipped.seq;
      triggerAutoSkipToast();
    }
    if (handChanged) {
      state.selected.clear();
    } else {
      const validIds = new Set(next.hand.map((card) => card.id));
      for (const id of [...state.selected]) {
        if (!validIds.has(id)) state.selected.delete(id);
      }
    }
    render();
    schedulePoll(next.noPlayableMove ? 350 : 450);
  } else if (msg.type === "left") {
    returnToHome(t("leftGameNotice"), "leftGameNotice");
  } else if (msg.type === "ended") {
    if (!lobby.hidden && !state.view) return;
    if (msg.byHost) {
      returnToHome("");
    } else if (msg.message === "The table is no longer open.") {
      returnToHome(t("tableClosedNotice"), "tableClosedNotice");
    } else {
      returnToHome(t("hostEndedNotice"), "hostEndedNotice");
    }
  } else if (msg.type === "error") {
    if (
      state.autoRejoining &&
      (msg.message === "No table with that code." || msg.message === "That table has ended.")
    ) {
      localStorage.removeItem("guandan-room");
      localStorage.removeItem(ROOM_ROLE_STORAGE_KEY);
      state.roomRole = "player";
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
  showError(target, t("reconnecting"));
  let delay = 500;
  while (state.reconnecting) {
    try {
      await ensureSession();
      const wsOk = await connectWebSocket();
      if (!wsOk) await connectHttp();
      state.reconnecting = false;
      showError(target, "");
      if (state.roomCode) {
        const type = state.roomRole === "spectator" ? "spectate" : "join";
        send({ type, code: state.roomCode, name: currentName() });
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
        const type = state.roomRole === "spectator" ? "spectate" : "join";
        await postHttpMessage({ type, code: state.roomCode, name: currentName() }, false);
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
      showError(tableError, t("connectionHiccup"));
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
  const role = localStorage.getItem(ROOM_ROLE_STORAGE_KEY) === "spectator" ? "spectator" : "player";
  state.roomRole = role;
  state.autoRejoining = true;
  send({ type: role === "spectator" ? "spectate" : "join", code, name: currentName() });
}

async function connect() {
  try {
    await ensureSession();
  } catch {
    showError(lobbyError, t("cannotConnect"));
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
  const name = document.getElementById("name").value.trim() || t("namePlaceholder");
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
    if (
      state.roomCode &&
      payload.type !== "create" &&
      payload.type !== "join" &&
      payload.type !== "spectate"
    ) {
      const type = state.roomRole === "spectator" ? "spectate" : "join";
      await postHttpMessage({ type, code: state.roomCode, name: currentName() }, false);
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
        showError(lobby.hidden ? tableError : lobbyError, t("cannotReach"))
      );
    return;
  }
  showError(lobby.hidden ? tableError : lobbyError, t("reconnecting"));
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
  showError(lobbyError, t("connecting"));
  const started = Date.now();
  const timer = setInterval(() => {
    if (isConnected()) {
      clearInterval(timer);
      showError(lobbyError, "");
      fn();
    } else if (Date.now() - started > 8000) {
      clearInterval(timer);
      showError(lobbyError, t("cannotConnect"));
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
document.getElementById("watch").onclick = () => {
  const name = currentName();
  const code = document.getElementById("code").value.trim().toUpperCase();
  showNotice("");
  whenReady(() => {
    send({ type: "spectate", code, name });
  });
};
document.getElementById("spectator-leave-btn").onclick = () => send({ type: "leaveGame" });
document.getElementById("play").onclick = () => {
  const view = state.view;
  if (view?.phase === "tributePay") {
    const [cardId] = [...state.selected];
    send({ type: "payTribute", cardId });
    return;
  }
  if (view?.phase === "tributeReturn") {
    const [cardId] = [...state.selected];
    send({ type: "returnTribute", cardId });
    return;
  }
  send({ type: "play", cardIds: [...state.selected] });
};
document.getElementById("deselect").onclick = () => {
  state.selected.clear();
  showError(tableError, "");
  renderHand();
  updateActions();
};
document.getElementById("pass").onclick = () => send({ type: "pass" });
document.getElementById("start").onclick = () => send({ type: "start", fillEmpty: true });
document.getElementById("next").onclick = () => send({ type: "nextHand" });
document.getElementById("leave-game").onclick = () => send({ type: "leaveGame" });
document.getElementById("end-game").onclick = () => send({ type: "endGame" });
document.getElementById("mobile-leave-game").onclick = () => {
  setMobileDrawerOpen(false);
  send({ type: "leaveGame" });
};
document.getElementById("mobile-end-game").onclick = () => {
  setMobileDrawerOpen(false);
  send({ type: "endGame" });
};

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

function cardNode(card, { small = false, selected = false, disabled = false, eligible = false } = {}) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = `card${card.red ? " red" : ""}${isJokerCard(card) ? " joker" : ""}${small ? " small" : ""}${selected ? " selected" : ""}${disabled ? " tribute-disabled" : ""}${eligible ? " tribute-eligible" : ""}`;
  el.dataset.id = card.id;
  if (disabled) {
    el.disabled = true;
    el.setAttribute("aria-disabled", "true");
  }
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
  const who = info.name || t("emptySeat");
  const botText = info.bot ? ` ${t("botTag")}` : "";
  const partnerHtml = partner ? ` <span class="partner-tag">· ${escapeHtml(t("partnerTag"))}</span>` : "";
  const teamBadgeHtml = `<span class="team-badge ${info.team === 0 ? "t1" : "t2"}">${escapeHtml(tTeam(info.team))}</span>`;

  const metaParts = [];
  const isViewer = you != null && seat === you;
  const showCount =
    view.phase !== "lobby" &&
    info.count != null &&
    (isViewer || info.count <= 10);
  if (showCount) {
    const countText = escapeHtml(t("cardsCount", { count: info.count }));
    if (!isViewer && info.count > 0 && info.count <= 10) {
      metaParts.push(`<span class="low-cards-badge">${countText}</span>`);
    } else {
      metaParts.push(countText);
    }
  }
  if (info.finished >= 0) {
    metaParts.push(escapeHtml(t(`place${info.finished + 1}`)));
  }
  if (!info.connected && !info.bot && info.name) {
    metaParts.push(escapeHtml(t("awayTag")));
  }

  el.innerHTML = `<div class="name">${escapeHtml(who)}${escapeHtml(botText)}${partnerHtml}${teamBadgeHtml}</div>
    <div class="meta">${metaParts.join(" · ")}</div>`;
}

function tBotDifficulty(diff) {
  if (diff === "easy") return t("botDiffEasy");
  if (diff === "hard") return t("botDiffHard");
  return t("botDiffMedium");
}

function renderLobbyTeams(view, container) {
  const wrap = document.createElement("div");
  wrap.className = "lobby-center-stack";

  const grid = document.createElement("div");
  grid.className = "lobby-teams";
  [0, 1].forEach((teamIdx) => {
    const seats = view.seats.filter((s) => s.team === teamIdx);
    const humans = seats.filter((s) => s.name && !s.bot);
    const isMine = view.yourTeam === teamIdx;
    const isFull = humans.length >= 2;

    const card = document.createElement("div");
    card.className = `team-card ${teamIdx === 0 ? "t1" : "t2"}${isMine ? " mine" : ""}`;

    const head = document.createElement("div");
    head.className = "team-card-head";
    const title = document.createElement("span");
    title.textContent = tTeam(teamIdx);
    head.appendChild(title);
    if (isMine) {
      const badge = document.createElement("span");
      badge.className = `team-badge ${teamIdx === 0 ? "t1" : "t2"}`;
      badge.textContent = t("yourTeamBadge");
      head.appendChild(badge);
    } else if (isFull) {
      const badge = document.createElement("span");
      badge.className = "team-badge";
      badge.textContent = t("teamFullBadge");
      head.appendChild(badge);
    }
    card.appendChild(head);

    const list = document.createElement("ul");
    list.className = "team-card-slots";
    seats.forEach((s) => {
      const li = document.createElement("li");
      if (s.name) {
        li.textContent = `${s.name}${s.bot ? ` ${t("botTag")}` : ""}`;
      } else {
        li.className = "empty";
        li.textContent = t("emptySlot");
      }
      list.appendChild(li);
    });
    card.appendChild(list);

    if (!isMine) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.switchTeam = String(teamIdx);
      btn.textContent = t("joinTeamBtn", { team: tTeam(teamIdx) });
      btn.disabled = isFull;
      btn.onclick = () => send({ type: "switchTeam", team: teamIdx });
      card.appendChild(btn);
    }

    grid.appendChild(card);
  });
  wrap.appendChild(grid);

  const activeDiff = view.botDifficulty || "medium";
  const diffBar = document.createElement("div");
  diffBar.id = "lobby-bot-difficulty";
  diffBar.className = "lobby-bot-skill";

  const diffLabel = document.createElement("span");
  diffLabel.className = "bot-skill-label";
  diffLabel.textContent = t("botDifficultyLabel");
  diffBar.appendChild(diffLabel);

  if (view.isHost) {
    const group = document.createElement("div");
    group.className = "mode-toggle bot-skill-toggle";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", t("botDifficultyLabel"));
    ["easy", "medium", "hard"].forEach((diff) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mode-btn";
      btn.dataset.botDifficulty = diff;
      btn.setAttribute("aria-pressed", String(activeDiff === diff));
      btn.textContent = tBotDifficulty(diff);
      btn.onclick = () => send({ type: "setBotDifficulty", difficulty: diff });
      group.appendChild(btn);
    });
    diffBar.appendChild(group);
  } else {
    const pill = document.createElement("span");
    pill.className = "bot-skill-readonly";
    pill.dataset.botDifficultyValue = activeDiff;
    pill.textContent = tBotDifficulty(activeDiff);
    diffBar.appendChild(pill);
  }

  wrap.appendChild(diffBar);
  container.appendChild(wrap);
}

function seatDisplayName(view, seat) {
  return view.seats?.[seat]?.name || `${t("emptySeat")} ${seat + 1}`;
}

function renderTributeBanner(view) {
  const banner = document.getElementById("tribute-banner");
  banner.innerHTML = "";
  const trib = view.tribute;
  const activePhase =
    view.phase === "tributePay" || view.phase === "tributeReturn" || view.phase === "playing";
  if (!trib || !activePhase) {
    banner.hidden = true;
    banner.classList.remove("compact");
    return;
  }

  banner.classList.toggle("compact", view.phase === "playing");

  if (trib.resisted) {
    const title = document.createElement("div");
    title.className = "tribute-title";
    title.textContent = t("tributeResistedTitle");
    banner.appendChild(title);

    const row = document.createElement("div");
    row.className = "tribute-exchange";

    const cardsWrap = document.createElement("div");
    cardsWrap.className = "tribute-resisted-cards";
    const cards =
      trib.resistedCards?.[0]?.cards?.length
        ? trib.resistedCards[0].cards
        : [
            { id: "rj-0", rank: "RJ", suit: "J", red: true, label: t("redJoker") },
            { id: "rj-1", rank: "RJ", suit: "J", red: true, label: t("redJoker") },
          ];
    cards.forEach((c) => {
      const node = cardNode(c, { small: true });
      node.classList.add("tribute-given-card");
      cardsWrap.appendChild(node);
    });
    row.appendChild(cardsWrap);

    const names = (trib.resistedBy || []).map((s) => seatDisplayName(view, s)).join(", ");
    if (names) {
      const detail = document.createElement("span");
      detail.className = "tribute-detail";
      detail.textContent = t("tributeResistedDetail", { names });
      row.appendChild(detail);
    }

    banner.appendChild(row);
    banner.hidden = false;
    return;
  }

  const exchanges = trib.exchanges || [];
  if (exchanges.length > 0) {
    const title = document.createElement("div");
    title.className = "tribute-title";
    title.textContent = exchanges.length > 1 ? t("tributeDoubleTitle") : t("tributeGivenTitle");
    banner.appendChild(title);

    const rows = document.createElement("div");
    rows.className = "tribute-rows";
    exchanges.forEach((ex) => {
      const item = document.createElement("div");
      item.className = "tribute-exchange";

      const fromEl = document.createElement("span");
      fromEl.className = "tribute-player";
      fromEl.textContent = seatDisplayName(view, ex.from);
      item.appendChild(fromEl);

      const arrow1 = document.createElement("span");
      arrow1.className = "tribute-arrow";
      arrow1.textContent = "→";
      item.appendChild(arrow1);

      if (ex.tribute) {
        const cardEl = cardNode(ex.tribute, { small: true });
        cardEl.classList.add("tribute-given-card");
        item.appendChild(cardEl);
      }

      const arrow2 = document.createElement("span");
      arrow2.className = "tribute-arrow";
      arrow2.textContent = "→";
      item.appendChild(arrow2);

      const toEl = document.createElement("span");
      toEl.className = "tribute-player";
      toEl.textContent = seatDisplayName(view, ex.to);
      item.appendChild(toEl);

      if (ex.returned) {
        const retWrap = document.createElement("div");
        retWrap.className = "tribute-return";
        const lbl = document.createElement("span");
        lbl.textContent = t("tributeReturnedLabel");
        retWrap.appendChild(lbl);
        const retCard = cardNode(ex.returned, { small: true });
        retCard.classList.add("tribute-return-card");
        retWrap.appendChild(retCard);
        item.appendChild(retWrap);
      }

      rows.appendChild(item);
    });
    banner.appendChild(rows);
    banner.hidden = false;
    return;
  }

  const offers = (trib.offers || []).filter((o) => o.card);
  if (view.phase === "tributePay" && offers.length > 0) {
    const title = document.createElement("div");
    title.className = "tribute-title";
    title.textContent = t("tributeGivenTitle");
    banner.appendChild(title);

    const rows = document.createElement("div");
    rows.className = "tribute-rows";
    offers.forEach((offer) => {
      const item = document.createElement("div");
      item.className = "tribute-exchange";
      const fromEl = document.createElement("span");
      fromEl.className = "tribute-player";
      fromEl.textContent = seatDisplayName(view, offer.from);
      item.appendChild(fromEl);

      const arrow = document.createElement("span");
      arrow.className = "tribute-arrow";
      arrow.textContent = "→";
      item.appendChild(arrow);

      const cardEl = cardNode(offer.card, { small: true });
      cardEl.classList.add("tribute-given-card");
      item.appendChild(cardEl);
      rows.appendChild(item);
    });
    banner.appendChild(rows);
    banner.hidden = false;
    return;
  }

  banner.hidden = true;
}

function renderCenter(view) {
  const plays = document.getElementById("center-plays");
  plays.innerHTML = "";
  const label = document.getElementById("trick-label");
  label.className = "trick-label";
  label.hidden = false;
  renderTributeBanner(view);
  if (view.phase === "lobby") {
    label.textContent = t("waitingLobbyCenter");
    renderLobbyTeams(view, plays);
    return;
  }
  if (view.phase === "tributePay") {
    label.textContent = t("tributePayCenter");
  } else if (view.phase === "tributeReturn") {
    label.textContent = t("tributeCenter");
  } else if (view.trick?.current) {
    label.textContent = "";
    label.hidden = true;
  } else if (view.phase === "playing") {
    label.textContent = t("leadCenter");
  } else if (view.phase === "handOver" || view.phase === "matchOver") {
    label.textContent = view.phase === "matchOver" ? t("matchOverCenter") : t("handOverCenter");
  }
  if (!view.trick) return;
  const lastPlayer = view.trick.lastPlayer;
  view.trick.plays.forEach((play, seat) => {
    if (!play) return;
    const isLastPlay = play.type === "play" && lastPlayer === seat;
    const wrap = document.createElement("div");
    wrap.className = `center-play${
      isLastPlay
        ? " last-play"
        : play.type === "pass"
          ? " pass-play"
          : " stale-play"
    }`;
    const title = document.createElement("div");
    title.className = "center-play-head";
    const nameEl = document.createElement("span");
    nameEl.textContent = seatDisplayName(view, seat);
    title.appendChild(nameEl);
    if (isLastPlay) {
      const badge = document.createElement("span");
      badge.className = "last-play-badge";
      badge.textContent = t("lastPlayBadge");
      title.appendChild(badge);
    }
    wrap.appendChild(title);
    if (play.type === "pass") {
      const chip = document.createElement("div");
      chip.className = "pass-chip";
      chip.textContent = t("passChip");
      wrap.appendChild(chip);
    } else {
      const row = document.createElement("div");
      row.className = "center-play-cards";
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

function moveCardToIndex(fromId, insertIndex) {
  if (!fromId || insertIndex == null) return;
  const from = state.handOrder.indexOf(fromId);
  if (from < 0) return;
  if (insertIndex === from || insertIndex === from + 1) return;
  const [movedCard] = state.handOrder.splice(from, 1);
  const adjusted = insertIndex > from ? insertIndex - 1 : insertIndex;
  state.handOrder.splice(adjusted, 0, movedCard);
  if (state.handOrderKey) localStorage.setItem(state.handOrderKey, JSON.stringify(state.handOrder));
}

function clearDropTargets() {
  document
    .querySelectorAll(
      "#hand .card.drop-before, #hand .card.drop-after, #hand .card.drop-left-neighbor, #hand .card.drop-right-neighbor, #hand .card.stack-drop-before, #hand .card.stack-drop-after, #hand .hand-stack.stack-drop-target, #hand .hand-stack.stack-gap-before, #hand .hand-stack.stack-gap-after"
    )
    .forEach((node) =>
      node.classList.remove(
        "drop-before",
        "drop-after",
        "drop-left-neighbor",
        "drop-right-neighbor",
        "stack-drop-before",
        "stack-drop-after",
        "stack-drop-target",
        "stack-gap-before",
        "stack-gap-after"
      )
    );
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

function snapshotHandRects() {
  return [...document.querySelectorAll("#hand .card")].map((node, index) => {
    const r = node.getBoundingClientRect();
    return {
      node,
      index,
      id: node.dataset.id,
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
      midX: (r.left + r.right) / 2,
      midY: (r.top + r.bottom) / 2,
    };
  });
}

function computeDropSlot(x, y, fromId, rects) {
  if (!rects || !rects.length) return null;
  const fromIndex = state.handOrder.indexOf(fromId);
  if (fromIndex < 0) return null;

  // Group cards into visual rows (for wrapped multi-row hands).
  const rows = [];
  for (const item of rects) {
    let row = rows.find((r) => Math.abs(r.midY - item.midY) < 24);
    if (!row) {
      row = { midY: item.midY, items: [] };
      rows.push(row);
    }
    row.items.push(item);
  }
  rows.sort((a, b) => a.midY - b.midY);

  let bestRow = rows[0];
  let bestDist = Math.abs(y - bestRow.midY);
  for (const row of rows) {
    const dist = Math.abs(y - row.midY);
    if (dist < bestDist) {
      bestDist = dist;
      bestRow = row;
    }
  }
  if (bestDist > 140) return null;

  const items = bestRow.items.slice().sort((a, b) => a.left - b.left);
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const nextItem = items[i + 1];
    const splitX =
      nextItem && nextItem.left < item.right
        ? (item.left + nextItem.left) / 2
        : item.midX;
    if (x < splitX) {
      const insertIndex = item.index;
      if (insertIndex === fromIndex || insertIndex === fromIndex + 1) return null;
      return {
        insertIndex,
        anchorNode: item.node,
        side: "before",
        neighborNode: i > 0 ? items[i - 1].node : null,
      };
    }
  }

  const last = items[items.length - 1];
  const insertIndex = last.index + 1;
  if (insertIndex === fromIndex || insertIndex === fromIndex + 1) return null;
  return {
    insertIndex,
    anchorNode: last.node,
    side: "after",
    neighborNode: null,
  };
}

function applyDropIndicator(slot) {
  clearDropTargets();
  if (!slot) return;
  if (slot.side === "before") {
    slot.anchorNode.classList.add("drop-before");
    if (slot.neighborNode) slot.neighborNode.classList.add("drop-left-neighbor");
  } else {
    slot.anchorNode.classList.add("drop-after");
  }
}

function updateMobileHandOverlap() {
  const hand = document.getElementById("hand");
  if (!hand || state.uiMode !== "mobile") return;
  const rows = hand.querySelectorAll(".hand-row");
  if (!rows.length) return;
  const available = Math.max(240, (hand.clientWidth || window.innerWidth) - 16);
  const cardWidth = 48;
  rows.forEach((row) => {
    const count = row.children.length;
    if (count <= 1) {
      row.style.setProperty("--mobile-overlap", "0px");
      return;
    }
    const maxStep = (available - cardWidth) / (count - 1);
    const desiredStep = Math.min(cardWidth + 4, Math.max(18, maxStep));
    const overlap = Math.min(4, desiredStep - cardWidth);
    row.style.setProperty("--mobile-overlap", `${overlap.toFixed(2)}px`);
  });
}

function buildHandCardNode(card, { eligibleSet, singlePickMode }) {
  const disabled = Boolean(eligibleSet && !eligibleSet.has(card.id));
  const eligible = Boolean(eligibleSet && eligibleSet.has(card.id));
  const node = cardNode(card, {
    selected: !disabled && state.selected.has(card.id),
    disabled,
    eligible,
  });
  node.draggable = false;
  if (disabled) return node;
  node.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    drag = {
      id: card.id,
      card,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      rects: null,
      slot: null,
    };
    node.classList.add("held");
    node.setPointerCapture(event.pointerId);
  });
  node.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== card.id) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 8) {
      drag.moved = true;
      drag.rects = snapshotHandRects();
      node.classList.add("dragging");
    }
    if (!drag.moved) return;
    document.getElementById("hand").classList.add("reordering");
    showGhost(card, event.clientX, event.clientY);
    drag.slot = computeDropSlot(event.clientX, event.clientY, card.id, drag.rects);
    applyDropIndicator(drag.slot);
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
    const slot = moved ? computeDropSlot(event.clientX, event.clientY, fromId, drag.rects) : null;
    drag = null;
    hideGhost();
    clearDropTargets();
    document.getElementById("hand").classList.remove("reordering");
    node.classList.remove("held", "dragging");
    if (moved) {
      if (slot) moveCardToIndex(fromId, slot.insertIndex);
      renderHand();
      updateActions();
      return;
    }
    if (singlePickMode) {
      if (state.selected.has(card.id)) state.selected.clear();
      else {
        state.selected.clear();
        state.selected.add(card.id);
      }
    } else {
      if (state.selected.has(card.id)) state.selected.delete(card.id);
      else state.selected.add(card.id);
    }
    renderHand();
    updateActions();
  });
  return node;
}

function stacksStorageKey(view) {
  return `guandan-hand-stacks:${view.code}:${view.handNumber}:${view.you ?? 0}`;
}

function syncHandStacks(view) {
  const key = stacksStorageKey(view);
  if (state.handStacksKey !== key) {
    state.handStacksKey = key;
    try {
      state.handStacks = JSON.parse(localStorage.getItem(key) || "[]");
    } catch {
      state.handStacks = [];
    }
    if (!Array.isArray(state.handStacks)) state.handStacks = [];
  }
  const synced = HandStacks.syncStacksWithHand(state.handStacks, view.hand || [], view.handLevel);
  state.handStacks = synced;
  try {
    localStorage.setItem(key, JSON.stringify(synced));
  } catch {}
  return synced;
}

function saveHandStacks() {
  if (!state.handStacksKey) return;
  try {
    localStorage.setItem(state.handStacksKey, JSON.stringify(state.handStacks));
  } catch {}
}

function snapshotStackColumns() {
  const cols = [...document.querySelectorAll("#hand .hand-stack")].map((colNode, colIndex) => {
    const r = colNode.getBoundingClientRect();
    const cards = [...colNode.querySelectorAll(".card")].map((cardNodeEl, rowIndex) => {
      const cr = cardNodeEl.getBoundingClientRect();
      return {
        node: cardNodeEl,
        rowIndex,
        id: cardNodeEl.dataset.id,
        top: cr.top,
        bottom: cr.bottom,
        height: cr.height,
        midY: (cr.top + cr.bottom) / 2,
      };
    });
    return {
      node: colNode,
      colIndex,
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
      midX: (r.left + r.right) / 2,
      cards,
    };
  });
  return cols;
}

function computeStackDropTarget(x, y, fromId, cols) {
  if (!cols || !cols.length) return null;
  const minTop = Math.min(...cols.map((c) => c.top)) - 80;
  const maxBottom = Math.max(...cols.map((c) => c.bottom)) + 80;
  if (y < minTop || y > maxBottom) return null;

  if (x < cols[0].left - 6) {
    return { kind: "newColumn", insertCol: 0, edge: "before", refColIndex: 0 };
  }
  const lastCol = cols[cols.length - 1];
  if (x > lastCol.right + 6) {
    return {
      kind: "newColumn",
      insertCol: cols.length,
      edge: "after",
      refColIndex: cols.length - 1,
    };
  }

  for (let i = 0; i < cols.length - 1; i++) {
    const gapMid = (cols[i].right + cols[i + 1].left) / 2;
    const halfBand = state.uiMode === "mobile" ? 4.5 : 6.5;
    if (Math.abs(x - gapMid) <= halfBand) {
      return {
        kind: "newColumn",
        insertCol: i + 1,
        edge: "after",
        refColIndex: i,
      };
    }
  }

  let bestCol = null;
  let bestDist = Infinity;
  for (const col of cols) {
    const dist = x < col.left ? col.left - x : x > col.right ? x - col.right : 0;
    if (dist < bestDist || (dist === bestDist && Math.abs(x - col.midX) < Math.abs(x - (bestCol?.midX ?? 0)))) {
      bestDist = dist;
      bestCol = col;
    }
  }
  if (!bestCol || bestDist > 44) return null;

  const cards = bestCol.cards;
  let rowIndex = cards.length;
  for (let r = 0; r < cards.length; r++) {
    const item = cards[r];
    const nextItem = cards[r + 1];
    const splitY = nextItem ? (item.top + nextItem.top) / 2 : item.midY;
    if (y < splitY) {
      rowIndex = r;
      break;
    }
  }
  return {
    kind: "column",
    colIndex: bestCol.colIndex,
    rowIndex,
  };
}

function applyStackDropIndicator(target, cols) {
  clearDropTargets();
  if (!target || !cols || !cols.length) return;
  if (target.kind === "newColumn") {
    const ref = cols[target.refColIndex];
    if (!ref) return;
    ref.node.classList.add(target.edge === "before" ? "stack-gap-before" : "stack-gap-after");
    return;
  }
  const col = cols[target.colIndex];
  if (!col) return;
  col.node.classList.add("stack-drop-target");
  if (!col.cards.length) return;
  if (target.rowIndex < col.cards.length) {
    col.cards[target.rowIndex].node.classList.add("stack-drop-before");
  } else {
    col.cards[col.cards.length - 1].node.classList.add("stack-drop-after");
  }
}

function toggleCardSelection(cardId, singlePickMode) {
  if (singlePickMode) {
    if (state.selected.has(cardId)) state.selected.clear();
    else {
      state.selected.clear();
      state.selected.add(cardId);
    }
  } else {
    if (state.selected.has(cardId)) state.selected.delete(cardId);
    else state.selected.add(cardId);
  }
}

function buildStackedHandCardNode(card, { eligibleSet, singlePickMode }) {
  const disabled = Boolean(eligibleSet && !eligibleSet.has(card.id));
  const eligible = Boolean(eligibleSet && eligibleSet.has(card.id));
  const node = cardNode(card, {
    selected: !disabled && state.selected.has(card.id),
    disabled,
    eligible,
  });
  node.draggable = false;
  if (disabled) return node;

  const beginStackDrag = (event) => {
    if (!drag || drag.id !== card.id || drag.moved) return;
    drag.moved = true;
    drag.snapshot = snapshotStackColumns();
    node.classList.add("dragging");
    document.getElementById("hand").classList.add("reordering");
    try {
      node.setPointerCapture(event.pointerId);
    } catch {}
    showGhost(card, event.clientX, event.clientY);
    drag.target = computeStackDropTarget(event.clientX, event.clientY, card.id, drag.snapshot);
    applyStackDropIndicator(drag.target, drag.snapshot);
  };

  node.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const isTouch = event.pointerType === "touch";
    drag = {
      mode: "stacked",
      id: card.id,
      card,
      pointerId: event.pointerId,
      isTouch,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      scrolling: false,
      holdReady: !isTouch,
      holdTimer: null,
      snapshot: null,
      target: null,
    };
    node.classList.add("held");
    if (isTouch) {
      drag.holdTimer = setTimeout(() => {
        if (drag && drag.id === card.id && !drag.scrolling) {
          drag.holdReady = true;
        }
      }, 150);
    } else {
      try {
        node.setPointerCapture(event.pointerId);
      } catch {}
    }
  });

  node.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== card.id) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    const dist = Math.hypot(dx, dy);
    if (!drag.moved) {
      if (drag.isTouch && !drag.holdReady) {
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
          drag.scrolling = true;
          if (drag.holdTimer) clearTimeout(drag.holdTimer);
          node.classList.remove("held");
          drag = null;
          return;
        }
        if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx) * 1.1) {
          if (drag.holdTimer) clearTimeout(drag.holdTimer);
          drag.holdReady = true;
          beginStackDrag(event);
          return;
        }
        return;
      }
      if (dist > 8) {
        if (drag.holdTimer) clearTimeout(drag.holdTimer);
        beginStackDrag(event);
      }
      return;
    }
    showGhost(card, event.clientX, event.clientY);
    drag.target = computeStackDropTarget(event.clientX, event.clientY, card.id, drag.snapshot);
    applyStackDropIndicator(drag.target, drag.snapshot);
  });

  node.addEventListener("pointercancel", () => {
    if (!drag || drag.id !== card.id) return;
    if (drag.holdTimer) clearTimeout(drag.holdTimer);
    drag = null;
    hideGhost();
    clearDropTargets();
    document.getElementById("hand").classList.remove("reordering");
    node.classList.remove("held", "dragging");
  });

  node.addEventListener("pointerup", (event) => {
    if (!drag || drag.id !== card.id) return;
    if (drag.holdTimer) clearTimeout(drag.holdTimer);
    const moved = drag.moved;
    const fromId = drag.id;
    const target = moved
      ? computeStackDropTarget(event.clientX, event.clientY, fromId, drag.snapshot)
      : null;
    drag = null;
    hideGhost();
    clearDropTargets();
    document.getElementById("hand").classList.remove("reordering");
    node.classList.remove("held", "dragging");
    if (moved) {
      if (target) {
        state.handStacks = HandStacks.moveCardInStacks(state.handStacks, fromId, target);
        saveHandStacks();
      }
      renderHand();
      updateActions();
      return;
    }
    toggleCardSelection(card.id, singlePickMode);
    renderHand();
    updateActions();
  });

  return node;
}

function renderStackedHand(hand, view, { eligibleSet, singlePickMode, prevScrollLeft = 0 }) {
  const stacks = syncHandStacks(view);
  const byId = new Map((view.hand || []).map((card) => [card.id, card]));
  const tray = document.createElement("div");
  tray.className = "hand-stacks-tray";
  const isMobile = state.uiMode === "mobile";
  const cardHeight = isMobile ? 70 : 94;

  stacks.forEach((colIds, colIndex) => {
    const colEl = document.createElement("div");
    colEl.className = "hand-stack";
    colEl.dataset.stackIndex = String(colIndex);
    const count = colIds.length;
    let peek = isMobile ? 20 : 24;
    if (isMobile && count >= 5) {
      peek = Math.max(14, Math.floor((152 - cardHeight) / Math.max(1, count - 1)));
    } else if (!isMobile && count >= 6) {
      peek = Math.max(18, Math.floor((214 - cardHeight) / Math.max(1, count - 1)));
    }
    colEl.style.setProperty("--stack-overlap", `${-(cardHeight - peek)}px`);
    colIds.forEach((id) => {
      const card = byId.get(id);
      if (!card) return;
      colEl.appendChild(buildStackedHandCardNode(card, { eligibleSet, singlePickMode }));
    });
    if (colEl.children.length > 0) tray.appendChild(colEl);
  });

  hand.appendChild(tray);
  if (prevScrollLeft > 0) {
    tray.scrollLeft = prevScrollLeft;
  }
}

function renderHand() {
  const hand = document.getElementById("hand");
  const prevTray = hand.querySelector(".hand-stacks-tray");
  const prevScrollLeft = prevTray ? prevTray.scrollLeft : 0;
  hand.innerHTML = "";
  const view = state.view;
  if (!view || view.isSpectator) {
    hand.classList.remove("stacked-mode");
    hand.hidden = Boolean(view?.isSpectator);
    return;
  }
  hand.hidden = false;
  const eligibleSet = Array.isArray(view.tributeEligibleIds)
    ? new Set(view.tributeEligibleIds)
    : null;
  const singlePickMode = Boolean(eligibleSet);
  const cards = orderedHand(view);
  if (!cards.length) {
    hand.classList.remove("stacked-mode");
    return;
  }

  if (state.handLayout === "stacked") {
    hand.classList.add("stacked-mode");
    renderStackedHand(hand, view, { eligibleSet, singlePickMode, prevScrollLeft });
    return;
  }

  hand.classList.remove("stacked-mode");
  if (state.uiMode === "mobile") {
    const splitAt = cards.length <= 7 ? cards.length : Math.ceil(cards.length / 2);
    const chunks = splitAt < cards.length ? [cards.slice(0, splitAt), cards.slice(splitAt)] : [cards];
    chunks.forEach((chunk) => {
      const row = document.createElement("div");
      row.className = "hand-row";
      chunk.forEach((card) => {
        row.appendChild(buildHandCardNode(card, { eligibleSet, singlePickMode }));
      });
      hand.appendChild(row);
    });
    updateMobileHandOverlap();
    return;
  }

  cards.forEach((card) => {
    hand.appendChild(buildHandCardNode(card, { eligibleSet, singlePickMode }));
  });
}

function localizedPhase(phase) {
  if (phase === "lobby") return t("phaseLobby");
  if (phase === "playing") return t("phasePlaying");
  if (phase === "tributePay") return t("phaseTributePay");
  if (phase === "tributeReturn") return t("phaseTributeReturn");
  if (phase === "handOver") return t("phaseHandOver");
  if (phase === "matchOver") return t("phaseMatchOver");
  return phase || "";
}

function formatHandOverStatus(view) {
  const r = view.lastResult;
  if (!r) return t("statusHandOverSimple");
  const winnerTeamName = tTeam(r.winnerTeam);
  const winnerLevel = r.winnerLevelLabel || view.levels[r.winnerTeam];
  if (r.stayedOnAce) {
    return t("statusHandOverStayedAce", {
      team: winnerTeamName,
      from: r.aceAdvancedFrom || "A1",
      level: r.aceAdvancedTo || winnerLevel,
    });
  }
  if (r.aceResetTeam === r.winnerTeam) {
    return t("statusHandOverAceReset", { team: winnerTeamName });
  }
  if (r.tookAceLead) {
    if (r.aceResetTeam != null && r.aceResetTeam !== r.winnerTeam) {
      return t("statusHandOverAceLeadAndAceReset", {
        team: winnerTeamName,
        level: winnerLevel,
        aceTeam: tTeam(r.aceResetTeam),
      });
    }
    if (r.aceAdvancedTeam != null && r.aceAdvancedTeam !== r.winnerTeam) {
      return t("statusHandOverAceLeadAndAceAdvanced", {
        team: winnerTeamName,
        level: winnerLevel,
        aceTeam: tTeam(r.aceAdvancedTeam),
        from: r.aceAdvancedFrom || "A1",
        aceLevel: r.aceAdvancedTo || "A2",
      });
    }
    return t("statusHandOverAceLead", { team: winnerTeamName, level: winnerLevel });
  }
  if (r.aceResetTeam != null && r.aceResetTeam !== r.winnerTeam) {
    return t("statusHandOverAndAceReset", {
      team: winnerTeamName,
      gain: r.gain || 0,
      level: winnerLevel,
      aceTeam: tTeam(r.aceResetTeam),
    });
  }
  if (r.aceAdvancedTeam != null && r.aceAdvancedTeam !== r.winnerTeam) {
    return t("statusHandOverAndAceAdvanced", {
      team: winnerTeamName,
      gain: r.gain || 0,
      level: winnerLevel,
      aceTeam: tTeam(r.aceAdvancedTeam),
      from: r.aceAdvancedFrom || "A1",
      aceLevel: r.aceAdvancedTo || "A2",
    });
  }
  return t("statusHandOverTo", {
    name: view.seats[r.banker]?.name || t("namePlaceholder"),
    team: winnerTeamName,
    gain: r.gain || 0,
    level: winnerLevel,
  });
}

function render() {
  const view = state.view;
  if (!view) return;
  lobby.hidden = true;
  table.hidden = false;
  table.classList.toggle("spectator-view", Boolean(view.isSpectator));
  document.getElementById("room-code").textContent = view.code;
  const specCountEl = document.getElementById("spectator-count");
  if (specCountEl) {
    const count = Number(view.spectatorCount) || 0;
    specCountEl.hidden = count <= 0;
    specCountEl.textContent = count > 0 ? t("spectatorCount", { count }) : "";
  }
  const specBadgeEl = document.getElementById("spectating-badge");
  if (specBadgeEl) specBadgeEl.hidden = !view.isSpectator;
  const specBarEl = document.getElementById("spectator-bar");
  const specBarTextEl = document.getElementById("spectator-bar-text");
  if (specBarEl) {
    specBarEl.hidden = !view.isSpectator;
    if (specBarTextEl && view.isSpectator) {
      specBarTextEl.textContent =
        view.phase === "lobby" ? t("spectatorLobbyStatus") : t("spectatorStatus");
    }
  }
  const showHandLayoutToggle = Boolean(!view.isSpectator && view.hand && view.hand.length > 0);
  const handLayoutToggle = document.getElementById("hand-layout-toggle");
  if (handLayoutToggle) handLayoutToggle.hidden = !showHandLayoutToggle;
  const drawerHandRow = document.getElementById("drawer-hand-layout-row");
  if (drawerHandRow) drawerHandRow.hidden = !showHandLayoutToggle;
  const lvl1El = document.getElementById("lvl-t1");
  const lvl2El = document.getElementById("lvl-t2");
  const handLvlEl = document.getElementById("hand-level");
  lvl1El.textContent = view.levels[0];
  lvl2El.textContent = view.levels[1];
  handLvlEl.textContent = view.handLevelLabel;
  lvl1El.classList.toggle("ace-level", String(view.levels[0]).startsWith("A"));
  lvl2El.classList.toggle("ace-level", String(view.levels[1]).startsWith("A"));
  handLvlEl.classList.toggle("ace-level", String(view.handLevelLabel).startsWith("A"));
  for (let seat = 0; seat < 4; seat++) renderSeat(view, seat);
  renderCenter(view);
  if (!drag?.moved) renderHand();
  updateActions();

  const myTurn = view.you != null && view.turn === view.you;
  const playing = view.phase === "playing";
  const paying = view.phase === "tributePay" && Boolean(view.tribute?.pendingPayments?.includes(view.you));
  const returning = view.phase === "tributeReturn" && Boolean(view.tribute?.pendingReturns?.includes(view.you));
  const isMyAction = (playing && myTurn) || paying || returning;

  const feltEl = document.querySelector(".felt");
  if (feltEl) feltEl.classList.toggle("your-turn", isMyAction);

  let status = "";
  if (view.phase === "lobby") {
    status = view.isSpectator ? t("spectatorLobbyStatus") : t("statusLobby");
  } else if (paying) {
    status = t("statusTributePay");
  } else if (view.phase === "tributePay") {
    status = t("statusTributeWait");
  } else if (returning) {
    status = t("statusTributeReturn");
  } else if (view.phase === "tributeReturn") {
    status = t("statusTributeWait");
  } else if (playing && myTurn && view.noPlayableMove) status = "";
  else if (playing && myTurn) status = t("statusYourTurn");
  else if (playing) status = t("statusOtherTurn", { name: view.seats[view.turn]?.name || t("namePlaceholder") });
  else if (view.phase === "handOver") {
    status = formatHandOverStatus(view);
  } else if (view.phase === "matchOver") {
    const attempt = view.lastResult?.wonOnAceAttempt;
    const levelText = attempt ? `A${attempt}` : null;
    if (view.isSpectator || view.yourTeam == null) {
      const team = tTeam(view.winnerTeam);
      status = levelText
        ? t("statusMatchTeamWonOn", { team, level: levelText })
        : t("statusMatchTeamWon", { team });
    } else if (view.winnerTeam === view.yourTeam) {
      status = levelText ? t("statusMatchWonOn", { level: levelText }) : t("statusMatchWon");
    } else {
      status = levelText ? t("statusMatchLostOn", { level: levelText }) : t("statusMatchLost");
    }
  }
  const statusEl = document.getElementById("status");
  statusEl.textContent = status;
  statusEl.hidden = Boolean(playing && myTurn && view.noPlayableMove);
  statusEl.classList.toggle("your-turn", isMyAction);
  renderAutoSkipNotice(view);

  const turnName = view.phase === "playing" ? view.seats[view.turn]?.name : localizedPhase(view.phase);
  const bannerEl = document.getElementById("turn-banner");
  bannerEl.textContent = turnName ? `${t("nowPrefix")}: ${turnName}` : "";
  bannerEl.classList.toggle("your-turn", isMyAction);

  const log = document.getElementById("log");
  log.innerHTML = "";
  const mobileLog = document.getElementById("mobile-log");
  if (mobileLog) mobileLog.innerHTML = "";
  const entries = view.log || [];
  entries.forEach((entry) => {
    const text = tLog(entry, view.handLevel);
    const li = document.createElement("li");
    li.textContent = text;
    log.appendChild(li);
    if (mobileLog) {
      const mli = document.createElement("li");
      mli.textContent = text;
      mobileLog.appendChild(mli);
    }
  });
  if (mobileLog && entries.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = t("logEmpty");
    mobileLog.appendChild(empty);
  }
  log.scrollTop = log.scrollHeight;
  if (mobileLog) mobileLog.scrollTop = mobileLog.scrollHeight;
}

function updateActions() {
  const view = state.view;
  if (!view) return;
  const isSpectator = Boolean(view.isSpectator);
  const isHost = Boolean(view.isHost) && !isSpectator;
  const myTurn = !isSpectator && view.you != null && view.turn === view.you;
  const playing = view.phase === "playing";
  const paying =
    !isSpectator && view.phase === "tributePay" && view.tribute?.pendingPayments?.includes(view.you);
  const returning =
    !isSpectator && view.phase === "tributeReturn" && view.tribute?.pendingReturns?.includes(view.you);
  const hideCardActions =
    isSpectator ||
    (state.uiMode === "mobile" &&
      (view.phase === "lobby" || view.phase === "handOver" || view.phase === "matchOver"));
  const actionsEl = document.querySelector(".actions");
  if (actionsEl) actionsEl.hidden = isSpectator;
  const playBtn = document.getElementById("play");
  const deselectBtn = document.getElementById("deselect");
  const passBtn = document.getElementById("pass");
  playBtn.hidden = hideCardActions;
  deselectBtn.hidden = hideCardActions;
  passBtn.hidden = hideCardActions;
  playBtn.disabled = !(
    (playing && myTurn && !view.noPlayableMove && state.selected.size) ||
    (paying && state.selected.size === 1) ||
    (returning && state.selected.size === 1)
  );
  if (paying) playBtn.textContent = t("giveTributeBtn");
  else if (returning) playBtn.textContent = t("returnCardBtn");
  else playBtn.textContent = t("playBtn");
  deselectBtn.disabled = state.selected.size === 0;
  passBtn.disabled = !(playing && myTurn && view.trick?.current);
  document.getElementById("start").hidden = !(view.phase === "lobby" && isHost);
  document.getElementById("next").hidden = !(view.phase === "handOver" && isHost);
  const canLeave = view.you != null || isSpectator;
  document.getElementById("leave-game").hidden = !canLeave;
  document.getElementById("end-game").hidden = !isHost;
  const mLeave = document.getElementById("mobile-leave-game");
  const mEnd = document.getElementById("mobile-end-game");
  if (mLeave) mLeave.hidden = !canLeave;
  if (mEnd) mEnd.hidden = !isHost;
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

populateLangSelectors();
applyStaticTranslations();
wireModeAndDrawer();
applyUiMode(state.uiMode, { persist: false });
applyHandLayout(state.handLayout, { persist: false });
connect();
