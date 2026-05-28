const state = {
  roomId: getRoomId(),
  viewer: getViewer(),
  room: null,
  source: null,
  lastAppliedPlaybackAt: 0,
  toastTimer: null
};

const els = {
  roomLabel: document.querySelector("#roomLabel"),
  roomForm: document.querySelector("#roomForm"),
  roomInput: document.querySelector("#roomInput"),
  copyInvite: document.querySelector("#copyInvite"),
  playerFrame: document.querySelector("#playerFrame"),
  biliPlayer: document.querySelector("#biliPlayer"),
  videoForm: document.querySelector("#videoForm"),
  videoUrl: document.querySelector("#videoUrl"),
  playTogether: document.querySelector("#playTogether"),
  pauseTogether: document.querySelector("#pauseTogether"),
  positionInput: document.querySelector("#positionInput"),
  sendPosition: document.querySelector("#sendPosition"),
  roomStatus: document.querySelector("#roomStatus"),
  roomPosition: document.querySelector("#roomPosition"),
  viewerCount: document.querySelector("#viewerCount"),
  nameInput: document.querySelector("#nameInput"),
  colorInput: document.querySelector("#colorInput"),
  heartbeat: document.querySelector("#heartbeat"),
  viewerList: document.querySelector("#viewerList"),
  messages: document.querySelector("#messages"),
  chatForm: document.querySelector("#chatForm"),
  chatInput: document.querySelector("#chatInput"),
  toast: document.querySelector("#toast")
};

init();

function init() {
  if (!location.hash.includes("room=")) {
    history.replaceState(null, "", `#room=${state.roomId}`);
  }

  els.roomLabel.textContent = state.roomId;
  els.roomInput.value = state.roomId;
  els.nameInput.value = state.viewer.name;
  els.colorInput.value = state.viewer.color;
  connectEvents();
  bindEvents();
  loadState();
  setInterval(sendPresence, 7000);
  setInterval(renderClock, 1000);
}

function bindEvents() {
  els.copyInvite.addEventListener("click", copyInvite);

  els.roomForm.addEventListener("submit", event => {
    event.preventDefault();
    switchRoom(els.roomInput.value);
  });

  els.nameInput.addEventListener("input", () => {
    state.viewer.name = els.nameInput.value.trim() || "我";
    saveViewer();
    sendPresence();
  });

  els.colorInput.addEventListener("input", () => {
    state.viewer.color = els.colorInput.value;
    saveViewer();
    sendPresence();
  });

  els.videoForm.addEventListener("submit", event => {
    event.preventDefault();
    const parsed = parseBiliUrl(els.videoUrl.value);
    if (!parsed) {
      showToast("这个链接没认出来，试试 BV 或 av 视频页链接。");
      return;
    }
    postAction("video", { video: parsed });
  });

  els.playTogether.addEventListener("click", () => {
    const position = parseTime(els.positionInput.value) ?? currentRoomPosition();
    refreshIframeAt(position, true);
    postAction("playback", { status: "playing", position });
    showToast("已发送一起播放信号。Bilibili iframe 可能需要双方手动点播放。");
  });

  els.pauseTogether.addEventListener("click", () => {
    const position = parseTime(els.positionInput.value) ?? currentRoomPosition();
    refreshIframeAt(position, false);
    postAction("playback", { status: "paused", position });
    showToast("已发送暂停信号。");
  });

  els.sendPosition.addEventListener("click", () => {
    const position = parseTime(els.positionInput.value);
    if (position === null) {
      showToast("进度可以填 12:34 或 1:02:03。");
      return;
    }
    postAction("playback", { status: state.room?.status || "paused", position });
    refreshIframeAt(position, state.room?.status === "playing");
  });

  els.chatForm.addEventListener("submit", event => {
    event.preventDefault();
    const text = els.chatInput.value.trim();
    if (!text) return;
    els.chatInput.value = "";
    postAction("message", { text });
  });
}

function getRoomId() {
  const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
  return sanitizeRoomId(hash.get("room")) || randomRoom();
}

function sanitizeRoomId(value) {
  return String(value || "")
    .trim()
    .replace(/[^\w-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

function switchRoom(value) {
  const nextRoomId = sanitizeRoomId(value);
  if (!nextRoomId) {
    showToast("请输入房间号。");
    return;
  }
  if (nextRoomId === state.roomId) {
    showToast("已经在这个房间。");
    return;
  }

  state.roomId = nextRoomId;
  state.room = null;
  state.lastAppliedPlaybackAt = 0;
  els.roomLabel.textContent = nextRoomId;
  els.roomInput.value = nextRoomId;
  els.biliPlayer.removeAttribute("src");
  els.playerFrame.classList.remove("has-video");
  els.viewerList.innerHTML = "";
  els.messages.innerHTML = "";
  history.pushState(null, "", `#room=${encodeURIComponent(nextRoomId)}`);
  connectEvents();
  loadState();
  showToast(`已进入房间 ${nextRoomId}`);
}

function randomRoom() {
  const words = ["moon", "rose", "sofa", "rain", "star", "mango", "late", "film"];
  return `${words[Math.floor(Math.random() * words.length)]}-${Math.random().toString(36).slice(2, 6)}`;
}

function getViewer() {
  const saved = JSON.parse(localStorage.getItem("biliTogetherViewer") || "null");
  if (saved?.id) return saved;
  const viewer = {
    id: crypto.randomUUID(),
    name: `观众${Math.floor(Math.random() * 90 + 10)}`,
    color: ["#ef6f6c", "#4fb3a3", "#f0c75e", "#8fb8ed"][Math.floor(Math.random() * 4)]
  };
  localStorage.setItem("biliTogetherViewer", JSON.stringify(viewer));
  return viewer;
}

function saveViewer() {
  localStorage.setItem("biliTogetherViewer", JSON.stringify(state.viewer));
}

function connectEvents() {
  state.source?.close();
  state.source = new EventSource(`/api/rooms/${encodeURIComponent(state.roomId)}/events`);
  state.source.addEventListener("open", () => {
    els.heartbeat.textContent = "已连接";
  });
  state.source.addEventListener("error", () => {
    els.heartbeat.textContent = "重连中";
  });
  state.source.addEventListener("state", event => {
    applyRoom(JSON.parse(event.data));
  });
}

async function loadState() {
  const response = await fetch(`/api/rooms/${encodeURIComponent(state.roomId)}/state`);
  applyRoom(await response.json());
  sendPresence();
}

async function postAction(type, payload = {}) {
  const body = {
    type,
    viewer: {
      ...state.viewer,
      position: currentRoomPosition(),
      status: state.room?.status || "paused"
    },
    ...payload
  };
  const response = await fetch(`/api/rooms/${encodeURIComponent(state.roomId)}/action`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  applyRoom(await response.json());
}

function sendPresence() {
  postAction("presence").catch(() => {
    els.heartbeat.textContent = "离线";
  });
}

function applyRoom(room) {
  const previousRoom = state.room;
  const previousVideo = state.room?.video?.embed;
  state.room = room;

  if (room.video) {
    els.videoUrl.value = room.video.originalUrl || "";
    if (room.video.embed !== previousVideo) {
      els.biliPlayer.src = room.video.embed;
    }
    els.playerFrame.classList.add("has-video");
  } else {
    els.biliPlayer.removeAttribute("src");
    els.playerFrame.classList.remove("has-video");
  }

  const isRemotePlayback =
    previousRoom &&
    room.video &&
    room.host &&
    room.host !== state.viewer.id &&
    room.updatedAt !== previousRoom.updatedAt &&
    room.updatedAt !== state.lastAppliedPlaybackAt &&
    (room.status !== previousRoom.status || Math.abs(Number(room.position || 0) - Number(previousRoom.position || 0)) > 0.3);

  if (isRemotePlayback) {
    state.lastAppliedPlaybackAt = room.updatedAt;
    refreshIframeAt(currentRoomPosition(), room.status === "playing");
    showToast(room.status === "playing" ? "已跟随对方跳到同一进度，并尝试播放。" : "已跟随对方跳到同一进度。");
  }

  renderClock();
  renderViewers(room.viewers || []);
  renderMessages(room.messages || []);
}

function renderClock() {
  if (!state.room) return;
  const position = currentRoomPosition();
  els.roomStatus.textContent = state.room.status === "playing" ? "播放中" : "已暂停";
  els.roomPosition.textContent = formatTime(position);
  els.viewerCount.textContent = `${Math.max(1, state.room.viewers?.length || 1)} 人`;
}

function renderViewers(viewers) {
  const sorted = [...viewers].sort((a, b) => {
    if (a.id === state.viewer.id) return -1;
    if (b.id === state.viewer.id) return 1;
    return a.name.localeCompare(b.name, "zh-CN");
  });

  els.viewerList.innerHTML = "";
  for (const viewer of sorted) {
    const node = document.createElement("div");
    node.className = "viewer";
    node.innerHTML = `
      <i style="background:${escapeHtml(viewer.color)}"></i>
      <strong>${escapeHtml(viewer.name)}${viewer.id === state.viewer.id ? "（我）" : ""}</strong>
      <span>${viewer.status === "playing" ? "播放" : "暂停"} · ${formatTime(viewer.position || 0)}</span>
    `;
    els.viewerList.append(node);
  }
}

function renderMessages(messages) {
  const shouldStick = els.messages.scrollTop + els.messages.clientHeight >= els.messages.scrollHeight - 30;
  els.messages.innerHTML = "";
  for (const message of messages) {
    const node = document.createElement("article");
    node.className = "message";
    node.innerHTML = `
      <strong style="color:${escapeHtml(message.color)}">${escapeHtml(message.name)}</strong>
      <p>${escapeHtml(message.text)}</p>
    `;
    els.messages.append(node);
  }
  if (shouldStick) els.messages.scrollTop = els.messages.scrollHeight;
}

function parseBiliUrl(value) {
  const normalized = normalizeVideoUrl(value);
  let url;
  try {
    url = new URL(normalized);
  } catch {
    return null;
  }

  const text = decodeURIComponent(`${url.pathname}${url.search}${url.hash}`);
  const bvid = text.match(/BV[0-9A-Za-z]{10,}/)?.[0];
  const aid = text.match(/(?:\/av|av|aid=)(\d+)/i)?.[1];
  const page = Number(url.searchParams.get("p") || "1");
  const start = parseTime(url.searchParams.get("t") || "") || 0;

  if (!bvid && !aid) return null;

  const params = new URLSearchParams({
    high_quality: "1",
    autoplay: "0",
    page: String(Number.isFinite(page) && page > 0 ? page : 1)
  });
  if (bvid) params.set("bvid", bvid);
  if (aid) params.set("aid", aid);
  if (start) params.set("t", String(start));

  return {
    bvid,
    aid,
    page: Number(params.get("page")),
    start,
    originalUrl: url.href,
    embed: `https://player.bilibili.com/player.html?${params.toString()}`
  };
}

function normalizeVideoUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^\/\//.test(raw)) return `https:${raw}`;
  if (/^(www\.)?(bilibili\.com|b23\.tv)\b/i.test(raw)) return `https://${raw}`;
  return raw;
}

function refreshIframeAt(position, autoplay = false) {
  if (!state.room?.video) return;
  const embed = new URL(state.room.video.embed);
  embed.searchParams.set("t", String(Math.max(0, Math.floor(position))));
  embed.searchParams.set("autoplay", autoplay ? "1" : "0");
  embed.searchParams.set("danmaku", "0");
  els.biliPlayer.src = embed.toString();
}

function currentRoomPosition() {
  if (!state.room) return 0;
  const base = Number(state.room.position || 0);
  if (state.room.status !== "playing") return base;
  return base + Math.max(0, Date.now() - Number(state.room.updatedAt || Date.now())) / 1000;
}

function parseTime(value) {
  if (!value) return null;
  const raw = String(value).trim();
  if (/^\d+$/.test(raw)) return Number(raw);
  const parts = raw.split(":").map(part => Number(part));
  if (parts.some(part => !Number.isFinite(part) || part < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

function formatTime(seconds) {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

async function copyInvite() {
  const url = `${location.origin}${location.pathname}#room=${state.roomId}`;
  await navigator.clipboard.writeText(url);
  showToast("邀请链接已复制。");
}

function showToast(text) {
  clearTimeout(state.toastTimer);
  els.toast.textContent = text;
  els.toast.classList.add("show");
  state.toastTimer = setTimeout(() => els.toast.classList.remove("show"), 2600);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}
