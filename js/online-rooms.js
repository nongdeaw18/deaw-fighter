/**
 * High School Fighter (Action Wave) — Online Room, Leaderboard & Admin Config Module
 * Uses Firebase Realtime Database REST when FIREBASE_RTDB_URL is set in config.js,
 * with BroadcastChannel + localStorage fallback when offline.
 */
import { FIREBASE_RTDB_URL } from "../config.js?v=2";

const LOCAL_ROOMS_KEY = "dsf_diablo_rooms_v1";
const LOCAL_ADMIN_CFG_KEY = "hsf_action_admin_cfg_v1";
const BC_NAME = "dsf_diablo_room_bus";

export const rtdbBase = () => {
  const fromCfg = (FIREBASE_RTDB_URL || "").trim();
  let fromLs = "";
  try { fromLs = (localStorage.getItem("dsf_firebase_rtdb_url") || "").trim(); } catch {}
  return (fromCfg || fromLs).replace(/\/$/, "");
};

export function isOnlineConfigured() {
  return Boolean(rtdbBase());
}

export function getInviteCodeFromUrl() {
  try {
    const c = new URLSearchParams(location.search).get("room") || "";
    return /^\d{4,6}$/.test(c) ? c : "";
  } catch {
    return "";
  }
}

export function buildInviteUrl(code) {
  try {
    const u = new URL(location.href);
    u.searchParams.set("room", code);
    return u.toString();
  } catch {
    return `?room=${code}`;
  }
}

export function randomRoomCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function readLocalRooms() {
  try { return JSON.parse(localStorage.getItem(LOCAL_ROOMS_KEY) || "{}") || {}; } catch { return {}; }
}
function writeLocalRooms(map) {
  try { localStorage.setItem(LOCAL_ROOMS_KEY, JSON.stringify(map)); } catch {}
}

let bc = null;
try { if (typeof BroadcastChannel !== "undefined") bc = new BroadcastChannel(BC_NAME); } catch {}

function broadcast(msg) {
  try { bc?.postMessage(msg); } catch {}
}

export async function rtdbFetch(path, method = "GET", body = undefined) {
  const base = rtdbBase();
  if (!base) return null;
  const res = await fetch(`${base}/${path}.json`, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Firebase HTTP ${res.status}`);
  return res.json();
}

/* ==================== ONLINE LEADERBOARD (Firebase RTDB) ==================== */
function safeKey(name) {
  return String(name || "player")
    .trim()
    .toLowerCase()
    .replace(/[.#$\[\]\/\s]+/g, "_")
    .slice(0, 40) || "player";
}

export async function pushOnlineLb(entry) {
  if (!isOnlineConfigured() || !entry?.username) return;
  try {
    const k = safeKey(entry.username);
    await rtdbFetch(`actionLeaderboard/${k}`, "PATCH", {
      username: entry.username,
      title: entry.title || "",
      level: entry.level || 1,
      heroClass: entry.heroClass || "fighter",
      bestWave: entry.bestWave || { solo: 0, coop: 0 },
      bestScore: entry.bestScore || { solo: 0, coop: 0, boss: 0, pvp: 0 },
      updatedAt: Date.now(),
    });
  } catch {}
}

export async function fetchOnlineLb() {
  if (!isOnlineConfigured()) return null;
  try {
    const map = await rtdbFetch("actionLeaderboard", "GET");
    if (!map || typeof map !== "object") return [];
    return Object.entries(map).map(([key, val]) => ({ _key: key, ...(val || {}) })).filter((r) => r.username);
  } catch {
    return null;
  }
}

export async function deleteOnlineLbEntry(key) {
  if (!isOnlineConfigured() || !key) return;
  await rtdbFetch(`actionLeaderboard/${key}`, "DELETE");
}

/* ==================== LIVE ADMIN CONFIG OVERRIDES ==================== */
export function loadLocalAdminConfig() {
  try { return JSON.parse(localStorage.getItem(LOCAL_ADMIN_CFG_KEY) || "null") || {}; } catch { return {}; }
}

export async function fetchAdminConfig() {
  const local = loadLocalAdminConfig();
  if (!isOnlineConfigured()) return local;
  try {
    const remote = await rtdbFetch("actionAdminConfig", "GET");
    if (remote && typeof remote === "object") {
      try { localStorage.setItem(LOCAL_ADMIN_CFG_KEY, JSON.stringify(remote)); } catch {}
      return remote;
    }
  } catch {}
  return local;
}

export async function saveAdminConfig(cfg) {
  const payload = { ...(cfg || {}), updatedAt: Date.now() };
  try { localStorage.setItem(LOCAL_ADMIN_CFG_KEY, JSON.stringify(payload)); } catch {}
  if (isOnlineConfigured()) {
    await rtdbFetch("actionAdminConfig", "PUT", payload);
  }
  return payload;
}

/* ==================== REAL-TIME ONLINE ROOM MANAGER ==================== */
export function createRoomManager() {
  let activeCode = "";
  let myId = "";
  let isHost = false;
  let pollTimer = 0;
  let pollMs = 750;
  let lastState = null;
  let onChangeCb = null;
  let bcListener = null;

  const stop = () => {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = 0; }
    if (bc && bcListener) { bc.removeEventListener("message", bcListener); bcListener = null; }
  };

  const emit = (room) => {
    lastState = room;
    onChangeCb?.(room);
  };

  const readRoom = async (code) => {
    if (isOnlineConfigured()) return rtdbFetch(`diabloRooms/${code}`, "GET");
    return readLocalRooms()[code] || null;
  };

  const saveRoom = async (code, room) => {
    if (isOnlineConfigured()) {
      await rtdbFetch(`diabloRooms/${code}`, "PUT", room);
    } else {
      const all = readLocalRooms();
      all[code] = room;
      writeLocalRooms(all);
      broadcast({ type: "room_update", code, room });
    }
    emit(room);
  };

  const patchRoom = async (code, patch) => {
    if (isOnlineConfigured()) {
      await rtdbFetch(`diabloRooms/${code}`, "PATCH", patch);
      const fresh = await readRoom(code);
      if (fresh) emit(fresh);
    } else {
      const all = readLocalRooms();
      const rm = all[code];
      if (!rm) return;
      Object.assign(rm, patch);
      writeLocalRooms(all);
      broadcast({ type: "room_update", code, room: rm });
      emit(rm);
    }
  };

  const patchMember = async (code, id, data) => {
    if (isOnlineConfigured()) {
      await rtdbFetch(`diabloRooms/${code}/members/${id}`, "PATCH", data);
    } else {
      const all = readLocalRooms();
      const rm = all[code];
      if (!rm) return;
      rm.members = rm.members || {};
      rm.members[id] = { ...(rm.members[id] || {}), ...data };
      writeLocalRooms(all);
      broadcast({ type: "room_update", code, room: rm });
      emit(rm);
    }
  };

  const startWatching = (code) => {
    stop();
    if (bc) {
      bcListener = (ev) => {
        if (ev.data?.type === "room_update" && ev.data.code === code) emit(ev.data.room);
      };
      bc.addEventListener("message", bcListener);
    }
    if (isOnlineConfigured()) {
      pollTimer = setInterval(async () => {
        try {
          const rm = await readRoom(code);
          if (rm) emit(rm);
        } catch {}
      }, pollMs);
    }
  };

  return {
    getCode: () => activeCode,
    getMyId: () => myId,
    getIsHost: () => isHost,
    getRoom: () => lastState,
    onChange(cb) { onChangeCb = cb; },

    setFastPoll(fast) {
      const nextMs = fast ? 220 : 750;
      if (nextMs === pollMs) return;
      pollMs = nextMs;
      if (activeCode) startWatching(activeCode);
    },

    async create({ mode, maxPlayers, player }) {
      const code = randomRoomCode();
      myId = "p_" + Math.random().toString(36).slice(2, 8);
      activeCode = code;
      isHost = true;
      const room = {
        code,
        mode,
        maxPlayers,
        hostId: myId,
        status: "lobby", // lobby | started
        rallyAt: 0,
        createdAt: Date.now(),
        members: {
          [myId]: {
            ...player,
            id: myId,
            team: "A",
            ready: true,
            hp: player.maxHp || 200,
            maxHp: player.maxHp || 200,
            x: 1180,
            y: 720,
            state: "idle",
            facing: 1,
            updatedAt: Date.now(),
          },
        },
      };
      await saveRoom(code, room);
      startWatching(code);
      return room;
    },

    async join({ code, player }) {
      const clean = String(code || "").trim();
      if (!/^\d{4,6}$/.test(clean)) throw new Error("กรุณากรอกรหัสห้อง 4–6 หลัก");
      const existing = await readRoom(clean);
      if (!existing) throw new Error(`ไม่พบห้อง ${clean} (ตรวจสอบรหัสอีกครั้ง)`);
      const curCount = Object.keys(existing.members || {}).length;
      if (existing.maxPlayers && curCount >= existing.maxPlayers) {
        throw new Error(`ห้อง ${clean} เต็มแล้ว (${curCount}/${existing.maxPlayers})`);
      }
      myId = "p_" + Math.random().toString(36).slice(2, 8);
      activeCode = clean;
      isHost = false;
      const team = existing.mode === "pvp" ? (curCount % 2 === 1 ? "B" : "A") : "A";
      const memberData = {
        ...player,
        id: myId,
        team,
        ready: true,
        hp: player.maxHp || 200,
        maxHp: player.maxHp || 200,
        x: team === "B" ? 1480 : 1120,
        y: 720,
        state: "idle",
        facing: team === "B" ? -1 : 1,
        updatedAt: Date.now(),
      };
      // Non-destructive PATCH so concurrent joins never clobber other members!
      await patchMember(clean, myId, memberData);
      const fresh = (await readRoom(clean)) || { ...existing, members: { ...(existing.members || {}), [myId]: memberData } };
      emit(fresh);
      startWatching(clean);
      return fresh;
    },

    async startGame() {
      if (!activeCode) return;
      await patchRoom(activeCode, { status: "started", startedAt: Date.now() });
    },

    async triggerRally() {
      if (!activeCode) return;
      await patchRoom(activeCode, { rallyAt: Date.now() });
    },

    async syncHero(data) {
      if (!activeCode || !myId) return;
      try {
        await patchMember(activeCode, myId, { ...data, updatedAt: Date.now() });
      } catch {}
    },

    async syncWorld(worldData) {
      if (!activeCode || !isHost) return;
      try {
        if (isOnlineConfigured()) {
          await rtdbFetch(`diabloRooms/${activeCode}/world`, "PUT", { ...worldData, updatedAt: Date.now() });
        } else {
          await patchRoom(activeCode, { world: { ...worldData, updatedAt: Date.now() } });
        }
      } catch {}
    },

    async pushHit(hit) {
      if (!activeCode || !myId) return;
      const hid = "h_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6);
      const payload = { id: hid, from: myId, ...hit, at: Date.now() };
      try {
        if (isOnlineConfigured()) {
          await rtdbFetch(`diabloRooms/${activeCode}/hits/${hid}`, "PUT", payload);
        } else {
          const all = readLocalRooms();
          const rm = all[activeCode];
          if (!rm) return;
          rm.hits = rm.hits || {};
          rm.hits[hid] = payload;
          writeLocalRooms(all);
          broadcast({ type: "room_update", code: activeCode, room: rm });
        }
      } catch {}
    },

    async clearHit(hid) {
      if (!activeCode || !hid) return;
      try {
        if (isOnlineConfigured()) {
          await rtdbFetch(`diabloRooms/${activeCode}/hits/${hid}`, "DELETE");
        } else {
          const all = readLocalRooms();
          if (all[activeCode]?.hits) {
            delete all[activeCode].hits[hid];
            writeLocalRooms(all);
          }
        }
      } catch {}
    },

    async leave() {
      const code = activeCode, id = myId;
      stop();
      pollMs = 750;
      activeCode = ""; myId = ""; isHost = false; lastState = null;
      if (!code || !id) return;
      try {
        if (isOnlineConfigured()) {
          await rtdbFetch(`diabloRooms/${code}/members/${id}`, "DELETE");
        } else {
          const all = readLocalRooms();
          if (all[code]?.members) {
            delete all[code].members[id];
            writeLocalRooms(all);
            broadcast({ type: "room_update", code, room: all[code] });
          }
        }
      } catch {}
    },
  };
}
