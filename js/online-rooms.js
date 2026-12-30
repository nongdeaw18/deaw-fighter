/**
 * Deaw Diablo — Online Room & Lobby Module
 * Supports:
 *  - Real online multiplayer via Firebase Realtime Database REST when FIREBASE_RTDB_URL is set in config.js
 *  - Instant zero-setup testing across tabs/same device via BroadcastChannel + localStorage when offline
 *  - 4-digit room codes + shareable ?room=XXXX invite links + Host start + Rally sync
 */
import { FIREBASE_RTDB_URL } from "../config.js?v=2";

const LOCAL_ROOMS_KEY = "dsf_diablo_rooms_v1";
const BC_NAME = "dsf_diablo_room_bus";

const rtdbBase = () => {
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

async function rtdbFetch(path, method = "GET", body = undefined) {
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

export function createRoomManager() {
  let activeCode = "";
  let myId = "";
  let isHost = false;
  let pollTimer = 0;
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
      }, 900);
    }
  };

  return {
    getCode: () => activeCode,
    getMyId: () => myId,
    getIsHost: () => isHost,
    getRoom: () => lastState,
    onChange(cb) { onChangeCb = cb; },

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
          [myId]: { ...player, id: myId, ready: true, hp: player.maxHp || 200, x: 1400, y: 1000, state: "idle", facing: 1, updatedAt: Date.now() },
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
      myId = "p_" + Math.random().toString(36).slice(2, 8);
      activeCode = clean;
      isHost = false;
      existing.members = existing.members || {};
      existing.members[myId] = { ...player, id: myId, ready: true, hp: player.maxHp || 200, x: 1360, y: 1020, state: "idle", facing: 1, updatedAt: Date.now() };
      await saveRoom(clean, existing);
      startWatching(clean);
      return existing;
    },

    async startGame() {
      if (!activeCode || !lastState) return;
      const next = { ...lastState, status: "started", startedAt: Date.now() };
      await saveRoom(activeCode, next);
    },

    async triggerRally() {
      if (!activeCode || !lastState) return;
      const next = { ...lastState, rallyAt: Date.now() };
      await saveRoom(activeCode, next);
    },

    async syncHero(data) {
      if (!activeCode || !myId) return;
      try {
        await patchMember(activeCode, myId, { ...data, updatedAt: Date.now() });
      } catch {}
    },

    async leave() {
      const code = activeCode, id = myId;
      stop();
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
