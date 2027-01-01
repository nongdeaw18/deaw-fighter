/**
 * Deaw School Fighter — Real-Time 2.5D Action Wave Brawler (Plan B)
 * Flow: Login -> Mode Select -> One-Stop Prep Hub (3 tabs) -> Real-Time Arena -> Lose returns to Prep Hub
 * Note: UI windows/buttons are pure HTML/DOM + real assets/ui/* images (ZERO Canvas-drawn UI).
 *       Original js/game-shell.js (Turn-Based) is untouched as backup.
 */

import {
  MAX_UPGRADE,
  UPGRADE_RATES,
  getUpgradeCost,
  getUpgradeMult,
  getExpForNextLevel,
  ENEMY_VARIANTS,
  ELITE_AFFIXES,
  formatAffix,
  createGearInstance,
  getSalvageValue,
  HERO_CLASSES,
  GUARDIAN_LIST,
  ELEMENTS,
  LINES,
  computeMatchup,
  TIER_COLORS,
  GEAR_CATALOG,
  STONE_CATALOG,
  ITEM_CATALOG,
  ENEMY_ROSTER,
  getGearById,
  getClassById,
  getGuardianById,
  rollDrop,
} from "./drop-catalog.js?v=26";
import { getTitleForLevel, getTitleTierForWave, rollRandomTitleForTier } from "./titles.js?v=2";
import * as store from "./store.js?v=20261229c";
import { createRoomManager, isOnlineConfigured, getInviteCodeFromUrl, buildInviteUrl, pushOnlineLb, fetchOnlineLb, fetchAdminConfig, loadLocalAdminConfig } from "./online-rooms.js?v=3";

const STORAGE_KEY = "dsf_action_profile_v1";
const LB_KEY = "dsf_action_leaderboard_v1";
const GAME_VER = "High School Fighter V.1.54 Beta";
let ADMIN_RULES = { waveGoalBase: 90, waveGoalStep: 30, nightMult: 1.25, bossBeamPct: 0.625 };
const getWaveGoal = (tier) => (ADMIN_RULES.waveGoalBase || 90) + (Math.max(1, tier) - 1) * (ADMIN_RULES.waveGoalStep || 30);

function applyAdminOverrides(cfg) {
  if (!cfg || typeof cfg !== "object") return;
  if (cfg.rules && typeof cfg.rules === "object") {
    ADMIN_RULES = { ...ADMIN_RULES, ...cfg.rules };
  }
  const patchList = (list, map) => {
    if (!map || typeof map !== "object") return;
    for (const item of list) {
      const ov = map[item.id];
      if (!ov || typeof ov !== "object") continue;
      for (const [k, v] of Object.entries(ov)) {
        if (v !== undefined && v !== null && v !== "") item[k] = v;
      }
    }
  };
  patchList(HERO_CLASSES, cfg.heroes);
  patchList(ENEMY_ROSTER, cfg.enemies);
  patchList(GEAR_CATALOG, cfg.gears);
  patchList(GUARDIAN_LIST, cfg.guardians);
}

const ARENA_W = 1280;
const ARENA_H = 720;
const WORLD_W = 2560;
const WORLD_H = 1440; // Exact 2x2 grid of native 1280x720 stage tiles (HUGE map, ZERO zoom/stretch!)
const WALK_TOP = 160;
const WALK_BOTTOM = 1320;
const WALK_LEFT = 120;
const WALK_RIGHT = 2440;

// Smooth Radial Light Radius / Darkness Overlay Config (easy to tweak)
const LIGHT_INNER_RADIUS = 135; // 100% clear area radius around player (px)
const LIGHT_OUTER_RADIUS = 460; // full darkness radius around player (px)
const LIGHT_FLICKER_AMP = 8;    // gentle subtle breathing amplitude (px)
// Foreground & Weather Config (disabled temporarily for max FPS)
const ENABLE_FOREGROUND = false; // disabled temporarily per request
const ENABLE_WEATHER = false;    // all weather disabled temporarily per request
const FORCE_WEATHER = "";        // "" = no forced weather
// Action Wave Arena Background (drawn once cleanly at exact 16:9, zero mirroring / zero seams)
const SEAMLESS_BG_TILE = "./assets/stages/action-courtyard.jpg";

const INDOOR_STAGES = [
  "./assets/stages/indoor/indoor-01.jpg",
  "./assets/stages/indoor/indoor-02.jpg",
  "./assets/stages/indoor/indoor-03.jpg",
  "./assets/stages/indoor/indoor-04.jpg",
  "./assets/stages/indoor/indoor-05.jpg",
  "./assets/stages/indoor/indoor-06.jpg",
  "./assets/stages/indoor/indoor-07.jpg",
  "./assets/stages/indoor/indoor-08.jpg",
  "./assets/stages/indoor/indoor-09.jpg",
  "./assets/stages/indoor/indoor-10.jpg",
];
const OUTDOOR_STAGES = [
  "./assets/stages/outdoor/outdoor-01.jpg",
  "./assets/stages/outdoor/outdoor-02.jpg",
  "./assets/stages/outdoor/outdoor-03.jpg",
  "./assets/stages/outdoor/outdoor-04.jpg",
];
const STAGE_BGS = [...OUTDOOR_STAGES, ...INDOOR_STAGES];

// Foreground frame overlays (transparent center, rendered strictly BELOW all HUD/UI/buttons!)
const FOREGROUND_LIST = [
  "./assets/foreground/fg-canteen-lights.png",
  "./assets/foreground/fg-temple-flags.png",
  "./assets/foreground/fg-street-gate.png",
  "./assets/foreground/fg-garden-bench.png",
];
function pickRandomForeground(prev = "") {
  const pool = FOREGROUND_LIST.filter((f) => f !== prev);
  return pool[Math.floor(Math.random() * pool.length)] || FOREGROUND_LIST[0];
}

function pickRandomStage(prevSrc = "") {
  const pool = STAGE_BGS.filter((s) => s !== prevSrc);
  const src = pool[Math.floor(Math.random() * pool.length)] || STAGE_BGS[0];
  return {
    src,
    isOutdoor: src.includes("/outdoor/"),
    flipX: false,
    flipY: false,
  };
}

const WEATHER_LIST = [
  { id: "clear", name: "แดดใส", img: "", visionMult: 1.0, spdMult: 1.0 },
  { id: "blossom", name: "ซากุระ", img: "./assets/weathers/blossom.png", visionMult: 0.96, spdMult: 1.0 },
  { id: "sunset", name: "ยามเย็น", img: "./assets/weathers/sunset.png", visionMult: 0.92, spdMult: 1.0 },
  { id: "windy", name: "ลมแรง", img: "./assets/weathers/windy.png", visionMult: 0.9, spdMult: 1.05 },
  { id: "rain", name: "ฝนตก", img: "./assets/weathers/rain.png", visionMult: 0.82, spdMult: 0.95 },
  { id: "frost", name: "หิมะ/หนาว", img: "./assets/weathers/frost.png", visionMult: 0.84, spdMult: 0.92 },
];

const MODE_META = {
  solo: { id: "solo", icon: "⚔️", name: "Solo", desc: "ฮีโร่ 1 ตัววิ่งลุยศัตรูต่อเนื่อง", badge: "Endless" },
  coop: { id: "coop", icon: "🤝", name: "Co-op", desc: "มีเพื่อน AI ช่วยสู้! รางวัล ×1.4", badge: "เงิน ×1.4" },
  boss: { id: "boss", icon: "👑", name: "ล่าบอส", desc: "ดวลบอสใหญ่โดยตรง การันตีของ Cyber/Magic สูง!", badge: "ดรอปโหด" },
  pvp: { id: "pvp", icon: "🆚", name: "PvP", desc: "เลือกทีม 1v1 / 2v2 / 4v4 หรือไม่เท่ากันได้ (เช่น 2 รุม 1)", badge: "1v1 · 2v2 · 4v4" },
};

// Universal 8x10 Sprite Sheet Row Order:
// 0=idle, 1=walk, 2=run, 3=attack, 4=skill, 5=hurt, 6=dead, 7=jump, 8=dash, 9=guard
const ROW_MAP = { idle: 0, walk: 1, run: 2, attack: 3, skill: 4, hurt: 5, dead: 6, jump: 7, dash: 8, guard: 9 };
const ROW_FPS = { idle: 6, walk: 10, run: 14, attack: 14, skill: 13, hurt: 10, dead: 8, jump: 10, dash: 15, guard: 7 };

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function defaultProfile() {
  return {
    name: "",
    pass: "",
    avatar: "",
    level: 1,
    exp: 0,
    coins: 260,
    tickets: 1,
    heroClass: "fighter",
    guardianId: "math",
    lockedHero: false,
    ownedGear: {
      n_w_tank_1: 0,
      n_w_fighter_1: 0,
      n_w_archer_1: 0,
      n_w_mage_1: 0,
      n_a_1: 0,
      n_b_1: 0,
      pet_dog: 0,
    },
    equipped: {
      weapon: "n_w_fighter_1",
      armor: "n_a_1",
      boots: "n_b_1",
      pet: "pet_dog",
      spirit: "",
    },
    ownedStones: [""],
    weaponStone: "",
    armorStone: "",
    items: { milk: 2, energy: 1, icepop: 1 },
    quickItem: "milk",
    quickItem2: "energy",
    bossLevel: 1,
    savedWave: { solo: 1, coop: 1 },
    bestWave: { solo: 0, coop: 0 },
    bestScore: { solo: 0, coop: 0, boss: 0, pvp: 0 },
    wins: { boss: 0, pvp: 0 },
  };
}

function ensureBagMigrated(p) {
  if (p.guardianId === "music") p.guardianId = "art";
  if (p.quickItem === "luangta") p.quickItem = "milk";
  if (p.quickItem2 === "luangta" || p.quickItem2 == null) p.quickItem2 = "energy";
  if (typeof p.avatar === "string" && (p.avatar.includes("-sheet-") || p.avatar.includes(" idle.png"))) {
    p.avatar = "";
  }
  if (!Array.isArray(p.gearBag)) {
    p.gearBag = [];
    for (const [id, lv] of Object.entries(p.ownedGear || {})) {
      const inst = createGearInstance(id, false);
      if (inst) { inst.lv = Number(lv || 0); p.gearBag.push(inst); }
    }
  }
  if (!p.petDropCleanedV1) {
    p.petDropCleanedV1 = true;
    p.gearBag = (p.gearBag || []).filter((inst) => {
      const g = getGearById(inst?.id);
      if (!g || g.slot !== "pet") return true;
      return inst.bought === true || g.id === "pet_dog";
    });
    if (!p.gearBag.some((x) => x.id === "pet_dog")) {
      const dog = createGearInstance("pet_dog", false);
      if (dog) { dog.bought = true; p.gearBag.push(dog); }
    }
    for (const k of Object.keys(p.ownedGear || {})) {
      const g = getGearById(k);
      if (g?.slot === "pet" && !p.gearBag.some((x) => x.id === k)) {
        delete p.ownedGear[k];
      }
    }
  }
  p.equipped ??= {};
  // Migrate if a Spirit Companion was previously equipped in the physical "pet" slot!
  if (p.equipped.pet) {
    const curPetInst = (p.gearBag || []).find((x) => x.uid === p.equipped.pet || x.id === p.equipped.pet);
    const curPetG = curPetInst ? getGearById(curPetInst.id) : null;
    if (curPetG?.slot === "spirit") {
      if (!p.equipped.spirit) p.equipped.spirit = curPetInst.uid;
      const physPet = (p.gearBag || []).find((x) => getGearById(x.id)?.slot === "pet");
      p.equipped.pet = physPet ? physPet.uid : "";
    }
  }
  for (const slot of ["weapon", "armor", "boots", "pet", "spirit"]) {
    const val = p.equipped[slot];
    if (!val) continue;
    if (!p.gearBag.some((x) => x.uid === val)) {
      const byId = p.gearBag.find((x) => x.id === val);
      if (byId) p.equipped[slot] = byId.uid;
      else if (slot === "pet") {
        const fb = p.gearBag.find((x) => getGearById(x.id)?.slot === "pet");
        p.equipped.pet = fb ? fb.uid : "";
      } else if (slot === "spirit") {
        p.equipped.spirit = "";
      }
    }
  }
  return p;
}

function getEquippedInst(slot) {
  const uid = profile.equipped?.[slot];
  if (!uid) return null;
  return (profile.gearBag || []).find((x) => x.uid === uid) || null;
}

function loadProfile() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (raw && typeof raw === "object") {
      const base = defaultProfile();
      return ensureBagMigrated({
        ...base,
        ...raw,
        ownedGear: { ...base.ownedGear, ...(raw.ownedGear || {}) },
        equipped: { ...base.equipped, ...(raw.equipped || {}) },
        items: { ...base.items, ...(raw.items || {}) },
        ownedStones: Array.isArray(raw.ownedStones) ? [...new Set(["", ...raw.ownedStones])] : [""],
        savedWave: { ...base.savedWave, ...(raw.savedWave || {}) },
        bestWave: { ...base.bestWave, ...(raw.bestWave || {}) },
        bestScore: { ...base.bestScore, ...(raw.bestScore || {}) },
        wins: { ...base.wins, ...(raw.wins || {}) },
      });
    }
  } catch {}
  return ensureBagMigrated(defaultProfile());
}

function saveProfile() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(profile)); } catch {}
  if (profile.name) {
    store.saveFirebasePlayer({
      username: profile.name,
      avatar: profile.avatar || "",
      coins: profile.coins || 0,
      scores: profile.bestScore || {},
      wins: profile.wins || {},
    }).catch(() => {});
  }
}

function loadLocalLb() {
  try {
    const arr = JSON.parse(localStorage.getItem(LB_KEY) || "null");
    if (Array.isArray(arr) && arr.length) return arr;
  } catch {}
  return [
    { username: "ประธานนักเรียน", bestWave: { solo: 9, coop: 11 }, bestScore: { solo: 1200, coop: 1850, boss: 900, pvp: 600 } },
    { username: "หัวหน้าชมรมเคนโด้", bestWave: { solo: 7, coop: 8 }, bestScore: { solo: 920, coop: 1320, boss: 650, pvp: 480 } },
    { username: "อัจฉริยะห้องคิง", bestWave: { solo: 5, coop: 6 }, bestScore: { solo: 680, coop: 980, boss: 450, pvp: 320 } },
  ];
}

function recordLb(mode, score, wave) {
  if (mode === "solo" || mode === "coop") {
    profile.bestWave[mode] = Math.max(profile.bestWave[mode] || 0, wave);
  }
  profile.bestScore[mode] = Math.max(profile.bestScore[mode] || 0, score);
  saveProfile();
  const rows = loadLocalLb();
  const name = profile.name || "ผู้เล่น";
  const heroTitle = getHeroTitle();
  let row = rows.find((r) => r.username === name);
  if (!row) {
    row = { username: name, title: heroTitle, bestWave: { solo: 0, coop: 0 }, bestScore: { solo: 0, coop: 0, boss: 0, pvp: 0 } };
    rows.push(row);
  }
  row.title = heroTitle;
  row.level = profile.level || 1;
  row.heroClass = profile.heroClass || "fighter";
  row.bestWave[mode] = Math.max(row.bestWave?.[mode] || 0, wave || 0);
  row.bestScore[mode] = Math.max(row.bestScore?.[mode] || 0, score || 0);
  try { localStorage.setItem(LB_KEY, JSON.stringify(rows.slice(0, 40))); } catch {}
  pushOnlineLb(row);
}

function computeHeroStats(previewOverride = null) {
  const cls = getClassById(profile.heroClass);
  const pickInst = (slot) => (previewOverride && previewOverride.slot === slot ? previewOverride.inst : getEquippedInst(slot));
  const wInst = pickInst("weapon");
  const aInst = pickInst("armor");
  const bInst = pickInst("boots");
  const pInst = pickInst("pet");
  const sInst = pickInst("spirit");
  const w = wInst ? getGearById(wInst.id) : null;
  const a = aInst ? getGearById(aInst.id) : null;
  const b = bInst ? getGearById(bInst.id) : null;
  const p = pInst ? getGearById(pInst.id) : null;
  const s = sInst ? getGearById(sInst.id) : null;

  const wLv = wInst?.lv || 0;
  const aLv = aInst?.lv || 0;
  const bLv = bInst?.lv || 0;
  const pLv = pInst?.lv || 0;
  const sLv = sInst?.lv || 0;

  const wMult = getUpgradeMult(wLv);
  const aMult = getUpgradeMult(aLv);
  const bMult = getUpgradeMult(bLv);
  const pMult = getUpgradeMult(pLv);
  const sMult = getUpgradeMult(sLv);

  const lv = Math.max(1, Number(profile.level || 1));
  let hp = cls.hp + (lv - 1) * 18 + Math.round((a?.hp || 0) * aMult) + Math.round((p?.hp || 0) * pMult) + Math.round((s?.hp || 0) * sMult);
  let sp = cls.sp + (lv - 1) * 6 + Math.round((w?.sp || 0) * wMult) + Math.round((a?.sp || 0) * aMult) + Math.round((b?.sp || 0) * bMult);
  let atk = cls.atk + (lv - 1) * 3 + Math.round((w?.atk || 0) * wMult) + Math.round((p?.atk || 0) * pMult) + Math.round((s?.atk || 0) * sMult);
  let def = cls.def + Math.floor((lv - 1) * 0.6) + Math.round((w?.def || 0) * wMult) + Math.round((a?.def || 0) * aMult) + Math.round((b?.def || 0) * bMult) + Math.round((p?.def || 0) * pMult) + Math.round((s?.def || 0) * sMult);
  let speed = cls.speed + Math.round((b?.speed || 0) * bMult) + (p?.speed || 0) + (s?.speed || 0);
  let crit = cls.critChance + (w?.crit || 0) + (a?.crit || 0) + (b?.crit || 0) + (p?.crit || 0) + (s?.crit || 0);
  let atkRange = cls.atkRange + (w?.range || 0);
  let hpRegen = (b?.hpRegen || 0) + (a?.hpRegen || 0);
  let spRegen = 3.8;
  let lifesteal = 0;
  let expMult = 1.0;
  let atkPct = 0;
  const affixes = { stun: 0, stealth: 0, poison: 0, chill: 0, burn: 0, critBurst: 0, reflect: 0, pierce: 0 };

  for (const inst of [wInst, aInst, bInst, pInst, sInst]) {
    for (const af of inst?.affixes || []) {
      if (af.id === "atkPct") atkPct += af.val / 100;
      if (af.id === "crit") crit += af.val / 100;
      if (af.id === "lifesteal") lifesteal += af.val / 100;
      if (af.id === "hpFlat") hp += af.val;
      if (af.id === "defFlat") def += af.val;
      if (af.id === "spRegen") spRegen += af.val;
      if (af.id === "speed") speed += af.val;
      if (af.id === "expPct") expMult += af.val / 100;
      if (Object.hasOwn(affixes, af.id)) affixes[af.id] += af.val;
    }
  }
  atk = Math.round(atk * (1 + atkPct));

  // Set bonus if weapon + armor + boots share same line!
  const setLine = w && a && b && w.line === a.line && a.line === b.line ? w.line : "";
  if (setLine === "normal") hp = Math.round(hp * 1.1);
  if (setLine === "cyber") { atk = Math.round(atk * 1.15); crit += 0.06; }
  if (setLine === "magic") { sp = Math.round(sp * 1.2); }

  return {
    cls,
    maxHp: hp,
    maxSp: sp,
    atk,
    def,
    speed,
    crit: Math.min(0.65, crit),
    atkRange,
    visionRadius: cls.visionRadius,
    hpRegen,
    spRegen,
    lifesteal: Math.min(0.35, lifesteal),
    expMult,
    affixes,
    atkLine: w?.line || "normal",
    defLine: a?.line || "normal",
    atkElement: profile.weaponStone || w?.element || "",
    defElement: profile.armorStone || a?.element || "",
    setLine,
    weapon: w,
    armor: a,
    boots: b,
    pet: p,
    spirit: s,
    weaponLv: wLv,
    armorLv: aLv,
    bootsLv: bLv,
    petLv: pLv,
    spiritLv: sLv,
  };
}

/* ==================== 8x10 SPRITE SHEET LOADER (AUTO WHITE/BLACK BG KEY) ==================== */
const sheetCache = new Map();
const sheetPending = new Map();

function loadSheet8x10(url, bgType = "white", cols = 8, rows = 10) {
  const key = url + "::" + bgType + "::" + cols + "::" + rows;
  if (sheetCache.has(key)) return Promise.resolve(sheetCache.get(key));
  if (sheetPending.has(key)) return sheetPending.get(key);

  const prom = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const cw = Math.floor(img.naturalWidth / cols);
        const ch = Math.floor(img.naturalHeight / rows);
        const framesByRow = Array.from({ length: rows }, () => []);

        // Sample corner to confirm actual bg (white vs black)
        const probe = document.createElement("canvas");
        probe.width = 4; probe.height = 4;
        const pctx = probe.getContext("2d", { willReadFrequently: true });
        pctx.drawImage(img, 0, 0, 4, 4, 0, 0, 4, 4);
        const pd = pctx.getImageData(0, 0, 1, 1).data;
        const detectedDark = pd[3] > 200 && pd[0] + pd[1] + pd[2] < 95;
        const isBlackBg = bgType === "black" || detectedDark;
        const alreadyAlpha = pd[3] < 30;

        // Pre-scale each cell down to max 160px tall for silky 60 FPS canvas draw
        const targetH = Math.min(ch, 152);
        const scale = targetH / Math.max(1, ch);
        const dw = Math.max(1, Math.round(cw * scale));
        const dh = Math.max(1, Math.round(ch * scale));

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const cv = document.createElement("canvas");
            cv.width = dw; cv.height = dh;
            const ctx = cv.getContext("2d", { willReadFrequently: true });
            ctx.drawImage(img, c * cw, r * ch, cw, ch, 0, 0, dw, dh);
            if (!alreadyAlpha) {
              const id = ctx.getImageData(0, 0, dw, dh);
              const d = id.data;
              const visited = new Uint8Array(dw * dh);
              const qx = new Int16Array(dw * dh);
              const qy = new Int16Array(dw * dh);
              let head = 0, tail = 0;
              const push = (x, y) => {
                const i = y * dw + x;
                if (visited[i]) return;
                visited[i] = 1;
                qx[tail] = x; qy[tail] = y; tail++;
              };
              for (let x = 0; x < dw; x++) { push(x, 0); push(x, dh - 1); }
              for (let y = 0; y < dh; y++) { push(0, y); push(dw - 1, y); }
              while (head < tail) {
                const x = qx[head], y = qy[head]; head++;
                const off = (y * dw + x) * 4;
                const rr = d[off], gg = d[off + 1], bb = d[off + 2];
                const isBg = isBlackBg
                  ? (rr < 34 && gg < 34 && bb < 38)
                  : (rr > 218 && gg > 218 && bb > 218 && Math.abs(rr - gg) < 28 && Math.abs(gg - bb) < 28);
                if (isBg) {
                  d[off + 3] = 0;
                  if (x > 0) push(x - 1, y);
                  if (x < dw - 1) push(x + 1, y);
                  if (y > 0) push(x, y - 1);
                  if (y < dh - 1) push(x, y + 1);
                }
              }
              ctx.putImageData(id, 0, 0);
            }
            framesByRow[r].push(cv);
          }
        }
        const out = { framesByRow, w: dw, h: dh };
        sheetCache.set(key, out);
        resolve(out);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
  sheetPending.set(key, prom);
  return prom;
}

const imgCache = new Map();
function loadSimpleImg(url) {
  if (!url) return null;
  if (imgCache.has(url)) return imgCache.get(url);
  const img = new Image();
  img.src = url;
  imgCache.set(url, img);
  return img;
}

/* ==================== AUTO-KEY 4x1 STAND-POWER STRIP LOADER (WHITE OR BLACK BG) ==================== */
const powerStripCache = new Map();
const powerStripPending = new Map();

function loadPowerStrip4x1(url, cols = 4, solidBlackKey = false) {
  const key = `${url}::${cols}::${solidBlackKey ? "k" : "b"}`;
  if (!url) return Promise.resolve(null);
  if (powerStripCache.has(key)) return Promise.resolve(powerStripCache.get(key));
  if (powerStripPending.has(key)) return powerStripPending.get(key);
  const prom = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const cw = Math.floor(img.naturalWidth / cols);
        const ch = img.naturalHeight;
        // Sample corner to detect white vs black vs already-transparent background
        const probe = document.createElement("canvas");
        probe.width = 4; probe.height = 4;
        const pctx = probe.getContext("2d", { willReadFrequently: true });
        pctx.drawImage(img, 0, 0, 4, 4, 0, 0, 4, 4);
        const pd = pctx.getImageData(0, 0, 1, 1).data;
        const isTransparent = pd[3] < 30;
        const isWhiteBg = !isTransparent && pd[0] > 205 && pd[1] > 205 && pd[2] > 205;
        const isBlackBg = !isTransparent && pd[0] + pd[1] + pd[2] < 95;

        const frames = [];
        for (let c = 0; c < cols; c++) {
          const cv = document.createElement("canvas");
          cv.width = cw; cv.height = ch;
          const cctx = cv.getContext("2d", { willReadFrequently: true });
          cctx.drawImage(img, c * cw, 0, cw, ch, 0, 0, cw, ch);
          if (isWhiteBg) {
            const id = cctx.getImageData(0, 0, cw, ch);
            const d = id.data;
            const padX = Math.max(8, Math.round(cw * 0.08));
            const padY = Math.max(8, Math.round(ch * 0.08));
            for (let y = 0; y < ch; y++) {
              let fy = 1;
              if (y < padY) { const t = y / padY; fy = t * t * (3 - 2 * t); }
              else if (y >= ch - padY) { const t = (ch - 1 - y) / padY; fy = t * t * (3 - 2 * t); }
              const rowOff = y * cw * 4;
              for (let x = 0; x < cw; x++) {
                const i = rowOff + x * 4;
                const r = d[i], g = d[i + 1], b = d[i + 2];
                const minC = Math.min(r, g, b);
                const maxC = Math.max(r, g, b);
                let a = d[i + 3];
                if (minC > 224 && maxC - minC < 28) a = 0;
                else if (minC > 195 && maxC - minC < 32) a = Math.round(a * Math.max(0, (228 - minC) / 33));
                if (a > 0) {
                  let fm = fy;
                  if (x < padX) { const tx = x / padX; fm *= tx * tx * (3 - 2 * tx); }
                  else if (x >= cw - padX) { const tx = (cw - 1 - x) / padX; fm *= tx * tx * (3 - 2 * tx); }
                  if (fm < 0.999) a = Math.round(a * fm);
                }
                d[i + 3] = a;
              }
            }
            cctx.putImageData(id, 0, 0);
          } else if (isBlackBg && !solidBlackKey) {
            // Pre-bake black-level clamp + 4-side smoothstep feathering ONCE at load time for zero-box screen-blend FX!
            const id = cctx.getImageData(0, 0, cw, ch);
            const d = id.data;
            const padX = Math.max(10, Math.round(cw * 0.14));
            const padY = Math.max(10, Math.round(ch * 0.14));
            for (let y = 0; y < ch; y++) {
              let fy = 1;
              if (y < padY) { const t = y / padY; fy = t * t * (3 - 2 * t); }
              else if (y >= ch - padY) { const t = (ch - 1 - y) / padY; fy = t * t * (3 - 2 * t); }
              const rowOff = y * cw * 4;
              for (let x = 0; x < cw; x++) {
                const i = rowOff + x * 4;
                const R = d[i], G = d[i + 1], B = d[i + 2];
                const maxC = R > G ? (R > B ? R : B) : (G > B ? G : B);
                if (maxC <= 30) {
                  d[i] = 0; d[i + 1] = 0; d[i + 2] = 0;
                  continue;
                }
                let m = fy;
                if (x < padX) { const tx = x / padX; m *= tx * tx * (3 - 2 * tx); }
                else if (x >= cw - padX) { const tx = (cw - 1 - x) / padX; m *= tx * tx * (3 - 2 * tx); }
                if (maxC < 64) m *= (maxC - 30) / 34;
                if (m < 0.999) {
                  d[i] = Math.round(R * m);
                  d[i + 1] = Math.round(G * m);
                  d[i + 2] = Math.round(B * m);
                }
              }
            }
            cctx.putImageData(id, 0, 0);
          } else if (solidBlackKey && isBlackBg) {
            const id = cctx.getImageData(0, 0, cw, ch);
            const d = id.data;
            const visited = new Uint8Array(cw * ch);
            const qx = new Int16Array(cw * ch);
            const qy = new Int16Array(cw * ch);
            let head = 0, tail = 0;
            const push = (x, y) => {
              const i = y * cw + x;
              if (visited[i]) return;
              visited[i] = 1;
              qx[tail] = x; qy[tail] = y; tail++;
            };
            for (let x = 0; x < cw; x++) { push(x, 0); push(x, ch - 1); }
            for (let y = 0; y < ch; y++) { push(0, y); push(cw - 1, y); }
            while (head < tail) {
              const x = qx[head], y = qy[head]; head++;
              const off = (y * cw + x) * 4;
              if (d[off] < 32 && d[off + 1] < 32 && d[off + 2] < 36) {
                d[off + 3] = 0;
                if (x > 0) push(x - 1, y);
                if (x < cw - 1) push(x + 1, y);
                if (y > 0) push(x, y - 1);
                if (y < ch - 1) push(x, y + 1);
              }
            }
            cctx.putImageData(id, 0, 0);
          }
          frames.push(cv);
        }
        const out = { frames, w: cw, h: ch, blend: (isBlackBg && !solidBlackKey) ? "screen" : "source-over" };
        powerStripCache.set(key, out);
        resolve(out);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
  powerStripPending.set(key, prom);
  return prom;
}

/* ==================== COMBAT FX GRID LOADER (WHITE BG AUTO-KEY) ==================== */
const fxGridCache = new Map();
function loadCombatFxGrid(url, cols = 4, rows = 1) {
  const key = `${url}::${cols}x${rows}`;
  if (fxGridCache.has(key)) return Promise.resolve(fxGridCache.get(key));
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const cw = Math.floor(img.naturalWidth / cols);
        const ch = Math.floor(img.naturalHeight / rows);
        const rowsOut = [];
        for (let r = 0; r < rows; r++) {
          const rowFrames = [];
          for (let c = 0; c < cols; c++) {
            const cv = document.createElement("canvas");
            cv.width = cw; cv.height = ch;
            const cctx = cv.getContext("2d", { willReadFrequently: true });
            cctx.drawImage(img, c * cw, r * ch, cw, ch, 0, 0, cw, ch);
            const id = cctx.getImageData(0, 0, cw, ch);
            const d = id.data;
            const padX = Math.max(6, Math.round(cw * 0.08));
            const padY = Math.max(6, Math.round(ch * 0.1));
            for (let y = 0; y < ch; y++) {
              let fy = 1;
              if (y < padY) { const t = y / padY; fy = t * t * (3 - 2 * t); }
              else if (y >= ch - padY) { const t = (ch - 1 - y) / padY; fy = t * t * (3 - 2 * t); }
              const rowOff = y * cw * 4;
              for (let x = 0; x < cw; x++) {
                const i = rowOff + x * 4;
                const rr = d[i], gg = d[i + 1], bb = d[i + 2];
                const minC = Math.min(rr, gg, bb);
                const maxC = Math.max(rr, gg, bb);
                let a = d[i + 3];
                if (minC > 224 && maxC - minC < 26) a = 0;
                else if (minC > 195 && maxC - minC < 30) a = Math.round(a * Math.max(0, (228 - minC) / 33));
                if (a > 0) {
                  let fm = fy;
                  if (x < padX) { const tx = x / padX; fm *= tx * tx * (3 - 2 * tx); }
                  else if (x >= cw - padX) { const tx = (cw - 1 - x) / padX; fm *= tx * tx * (3 - 2 * tx); }
                  if (fm < 0.999) a = Math.round(a * fm);
                }
                d[i + 3] = a;
              }
            }
            cctx.putImageData(id, 0, 0);
            rowFrames.push(cv);
          }
          rowsOut.push(rowFrames);
        }
        const out = { rowsOut, w: cw, h: ch };
        fxGridCache.set(key, out);
        resolve(out);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function loadBeamStrip1xN(url, rows = 6) {
  const key = `beam::${url}::1x${rows}`;
  if (fxGridCache.has(key)) return Promise.resolve(fxGridCache.get(key));
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const cw = img.naturalWidth;
        const ch = Math.floor(img.naturalHeight / rows);
        const padY = Math.max(12, Math.round(ch * 0.2));
        const padX = Math.max(14, Math.round(cw * 0.055));
        const frames = [];
        for (let r = 0; r < rows; r++) {
          const cv = document.createElement("canvas");
          cv.width = cw; cv.height = ch;
          const cctx = cv.getContext("2d", { willReadFrequently: true });
          cctx.drawImage(img, 0, r * ch, cw, ch, 0, 0, cw, ch);
          // Pre-bake black-level clamp + smoothstep edge feathering ONCE at load time (zero per-frame cost!)
          const id = cctx.getImageData(0, 0, cw, ch);
          const d = id.data;
          for (let y = 0; y < ch; y++) {
            let fy = 1;
            if (y < padY) { const t = y / padY; fy = t * t * (3 - 2 * t); }
            else if (y >= ch - padY) { const t = (ch - 1 - y) / padY; fy = t * t * (3 - 2 * t); }
            const rowOff = y * cw * 4;
            for (let x = 0; x < cw; x++) {
              const i = rowOff + x * 4;
              const R = d[i], G = d[i + 1], B = d[i + 2];
              const maxC = R > G ? (R > B ? R : B) : (G > B ? G : B);
              if (maxC <= 32) {
                d[i] = 0; d[i + 1] = 0; d[i + 2] = 0;
                continue;
              }
              let m = fy;
              if (x < padX) { const tx = x / padX; m *= tx * tx * (3 - 2 * tx); }
              if (maxC < 68) m *= (maxC - 32) / 36;
              if (m < 0.999) {
                d[i] = Math.round(R * m);
                d[i + 1] = Math.round(G * m);
                d[i + 2] = Math.round(B * m);
              }
            }
          }
          cctx.putImageData(id, 0, 0);
          frames.push(cv);
        }
        const out = { frames, w: cw, h: ch, blend: "screen" };
        fxGridCache.set(key, out);
        resolve(out);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
const ELEM_FX_ROW = { fire: 0, wind: 1, earth: 2, water: 3, light: 4, dark: 5 };

/* ==================== 5x2 SCHOOL PROP SHEET LOADER (WHITE BG KEY) ==================== */
const propCache = new Map();
function loadProps5x2(url) {
  if (propCache.has(url)) return Promise.resolve(propCache.get(url));
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const cols = 5, rows = 2;
        const cw = Math.floor(img.naturalWidth / cols);
        const ch = Math.floor(img.naturalHeight / rows);
        const targetH = Math.min(ch, 160);
        const sc = targetH / Math.max(1, ch);
        const dw = Math.max(1, Math.round(cw * sc));
        const dh = Math.max(1, Math.round(ch * sc));
        const list = [];
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const cv = document.createElement("canvas");
            cv.width = dw; cv.height = dh;
            const cctx = cv.getContext("2d", { willReadFrequently: true });
            cctx.drawImage(img, c * cw, r * ch, cw, ch, 0, 0, dw, dh);
            const id = cctx.getImageData(0, 0, dw, dh);
            const d = id.data;
            const visited = new Uint8Array(dw * dh);
            const qx = new Int16Array(dw * dh);
            const qy = new Int16Array(dw * dh);
            let head = 0, tail = 0;
            const push = (x, y) => {
              const i = y * dw + x;
              if (visited[i]) return;
              visited[i] = 1;
              qx[tail] = x; qy[tail] = y; tail++;
            };
            for (let x = 0; x < dw; x++) { push(x, 0); push(x, dh - 1); }
            for (let y = 0; y < dh; y++) { push(0, y); push(dw - 1, y); }
            while (head < tail) {
              const x = qx[head], y = qy[head]; head++;
              const off = (y * dw + x) * 4;
              const rr = d[off], gg = d[off + 1], bb = d[off + 2];
              if (rr > 218 && gg > 218 && bb > 218 && Math.abs(rr - gg) < 28 && Math.abs(gg - bb) < 28) {
                d[off + 3] = 0;
                if (x > 0) push(x - 1, y);
                if (x < dw - 1) push(x + 1, y);
                if (y > 0) push(x, y - 1);
                if (y < dh - 1) push(x, y + 1);
              }
            }
            cctx.putImageData(id, 0, 0);
            list.push(cv);
          }
        }
        const out = { list, w: dw, h: dh };
        propCache.set(url, out);
        resolve(out);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function generatePropPattern(heroX, heroY) {
  const patterns = ["line", "diagonal", "triangle", "square", "circle", "scatter"];
  const pat = patterns[Math.floor(Math.random() * patterns.length)];
  const cx = (WALK_LEFT + WALK_RIGHT) / 2;
  const cy = (WALK_TOP + WALK_BOTTOM) / 2;
  const pts = [];
  if (pat === "line") {
    for (let i = -2; i <= 2; i++) pts.push([cx + i * 240, cy + (Math.random() < 0.5 ? -160 : 160)]);
  } else if (pat === "diagonal") {
    for (let i = -2; i <= 2; i++) pts.push([cx + i * 210, cy + i * 115]);
  } else if (pat === "triangle") {
    pts.push([cx, cy - 260], [cx - 320, cy + 200], [cx + 320, cy + 200]);
  } else if (pat === "square") {
    pts.push([cx - 340, cy - 220], [cx + 340, cy - 220], [cx - 340, cy + 220], [cx + 340, cy + 220]);
  } else if (pat === "circle") {
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      pts.push([cx + Math.cos(a) * 340, cy + Math.sin(a) * 230]);
    }
  }
  // Add balanced scatter props up to 10 total, keeping safe distance from hero & each other
  const out = [];
  const tryAdd = (x, y, forceHeavy = null) => {
    const px = Math.max(WALK_LEFT + 70, Math.min(WALK_RIGHT - 70, x));
    const py = Math.max(WALK_TOP + 70, Math.min(WALK_BOTTOM - 70, y));
    if (Math.hypot(px - heroX, py - heroY) < 220) return false;
    if (out.some((o) => Math.hypot(o.x - px, o.y - py) < 130)) return false;
    const isHeavy = forceHeavy !== null ? forceHeavy : Math.random() < 0.5;
    out.push({
      x: px,
      y: py,
      isHeavy,
      idx: Math.floor(Math.random() * 10),
      r: isHeavy ? 38 : 28,
      scale: isHeavy ? 0.68 : 0.54,
    });
    return true;
  };
  for (const [px, py] of pts) tryAdd(px, py, true);
  let guard = 0;
  while (out.length < 10 && guard < 80) {
    guard++;
    const rx = WALK_LEFT + 90 + Math.random() * (WALK_RIGHT - WALK_LEFT - 180);
    const ry = WALK_TOP + 90 + Math.random() * (WALK_BOTTOM - WALK_TOP - 180);
    tryAdd(rx, ry);
  }
  return out;
}

/* ==================== 4x2 ELEMENTAL FOOT AURA LOADER (assets/effects/auras/*.jpg) ==================== */
const AURA_ELEMENTS = ["fire", "water", "earth", "wind", "light", "dark"];
const auraCache = new Map();
const auraPending = new Map();

function loadAura6x4(el) {
  if (!el || !AURA_ELEMENTS.includes(el)) return Promise.resolve(null);
  if (auraCache.has(el)) return Promise.resolve(auraCache.get(el));
  if (auraPending.has(el)) return auraPending.get(el);
  const prom = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const cols = 4, rows = 2;
        const cw = Math.floor(img.naturalWidth / cols);
        const ch = Math.floor(img.naturalHeight / rows);
        const frames = [];
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const cv = document.createElement("canvas");
            cv.width = cw; cv.height = ch;
            const cctx = cv.getContext("2d");
            cctx.drawImage(img, c * cw, r * ch, cw, ch, 0, 0, cw, ch);
            frames.push(cv);
          }
        }
        const out = { rowsOut: [frames, frames], frames, w: cw, h: ch };
        auraCache.set(el, out);
        resolve(out);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = `./assets/effects/auras/${el}.jpg`;
  });
  auraPending.set(el, prom);
  return prom;
}

/* ==================== GLOBAL APP STATE ==================== */
let root = null;
let profile = loadProfile();
let selectedMode = "solo";
let pvpAllyCount = 1;
let pvpEnemyCount = 1;
let prepTab = "hero"; // "hero" | "gear" | "shop"
let shopSub = "gear"; // "gear" | "stones" | "items" | "pets"
let gearSub = "all"; // "all" | "weapon" | "armor" | "boots" | "pet"
let selectedBagUid = "";
let selectedShopKey = "";
let unreadDrop = false;
let rafId = 0;
let battle = null;
let toastTimer = 0;
let activeCleanup = null;

function showToast(msg) {
  const stage = root?.querySelector(".aa-stage");
  if (!stage) return;
  stage.querySelector(".aa-toast")?.remove();
  const el = document.createElement("div");
  el.className = "aa-toast";
  el.textContent = msg;
  stage.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2100);
}

const RALLY_COOLDOWN_PVE = 45;
const RALLY_COOLDOWN_PVP = 60;
const roomMgr = createRoomManager();
let lastSeenRallyAt = 0;
let roomSyncTimer = 0;
let coopTeamSize = 2;
let bossTeamSize = 1;
let rallyCd = 0;
let rallyCount = 0;
let rallyTriggered = false;

function renderRadarSvg(st) {
  const vals = [
    { lbl: "HP", v: Math.min(1, st.maxHp / 620) },
    { lbl: "ATK", v: Math.min(1, st.atk / 120) },
    { lbl: "DEF", v: Math.min(1, st.def / 32) },
    { lbl: "SP", v: Math.min(1, st.maxSp / 260) },
    { lbl: "SPD", v: Math.min(1, st.speed / 340) },
    { lbl: "CRIT", v: Math.min(1, st.crit / 0.65) },
  ];
  const cx = 90, cy = 62, R = 42;
  const pt = (i, r) => {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 6;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  };
  const grid = [0.33, 0.66, 1.0].map((s) =>
    `<polygon points="${vals.map((_, i) => pt(i, R * s).join(",")).join(" ")}" fill="none" stroke="rgba(250,204,21,0.22)" stroke-width="1"/>`
  ).join("");
  const spokes = vals.map((_, i) => {
    const [x, y] = pt(i, R);
    return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(250,204,21,0.18)" stroke-width="1"/>`;
  }).join("");
  const poly = vals.map((d, i) => pt(i, Math.max(8, R * d.v)).map((n) => n.toFixed(1)).join(",")).join(" ");
  const labels = vals.map((d, i) => {
    const [x, y] = pt(i, R + 13);
    return `<text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="middle" class="aa-radar-label">${d.lbl}</text>`;
  }).join("");
  return `<div class="aa-radar-wrap">
    <svg class="aa-radar-svg" viewBox="0 0 180 124" aria-label="กราฟค่าพลัง 6 ด้าน">
      ${grid}${spokes}
      <polygon points="${poly}" fill="rgba(250,204,21,0.34)" stroke="#fde047" stroke-width="2"/>
      ${labels}
    </svg>
  </div>`;
}

function canAnyUpgrade() {
  return ["weapon", "armor", "boots", "pet", "spirit"].some((slot) => {
    const inst = getEquippedInst(slot);
    if (!inst) return false;
    const g = getGearById(inst.id);
    if (!g || inst.lv >= MAX_UPGRADE) return false;
    return profile.tickets > 0 || profile.coins >= getUpgradeCost(g, inst.lv);
  });
}

function getBestWaveEver() {
  return Math.max(profile.bestWave?.solo || 0, profile.bestWave?.coop || 0, battle?.dangerTier || 0);
}

function getHeroTitle() {
  const tier = getTitleTierForWave(getBestWaveEver());
  if (!profile.title || profile.titleTier == null || tier > profile.titleTier) {
    profile.titleTier = tier;
    profile.title = rollRandomTitleForTier(tier);
    saveProfile();
  }
  return profile.title;
}

function showConfirmModal({ icon = "", title = "", desc = "", okText = "ยืนยัน", cancelText = "ยกเลิก", onConfirm }) {
  root.querySelector("#aa-confirm-modal")?.remove();
  const wrap = document.createElement("div");
  wrap.id = "aa-confirm-modal";
  wrap.className = "aa-confirm-overlay";
  wrap.innerHTML = `
    <div class="aa-confirm-box">
      ${icon ? `<img class="aa-confirm-ico" src="${esc(icon)}" alt="">` : ""}
      <div class="aa-confirm-title">${esc(title)}</div>
      <div class="aa-confirm-desc">${desc}</div>
      <div class="aa-confirm-btns">
        <button type="button" class="aa-act-btn green" id="aa-cfm-ok">${esc(okText)}</button>
        <button type="button" class="aa-act-btn purple" id="aa-cfm-no">${esc(cancelText)}</button>
      </div>
    </div>
  `;
  root.appendChild(wrap);
  wrap.querySelector("#aa-cfm-no").onclick = () => wrap.remove();
  wrap.querySelector("#aa-cfm-ok").onclick = () => { wrap.remove(); onConfirm?.(); };
}

function plusTagClass(lv) {
  if (lv >= 10) return "p10";
  if (lv >= 7) return "p7";
  if (lv >= 4) return "p4";
  return "";
}

function tryFullscreen(forceManual = false) {
  // Disable AUTO-fullscreen on local dev (127.0.0.1 / localhost), but ALWAYS allow manual ⛶ button click!
  const isLocal = typeof location !== "undefined" && (location.hostname === "127.0.0.1" || location.hostname === "localhost");
  if (!forceManual && isLocal) return;
  try {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement;
    if (fsEl) {
      if (forceManual) {
        (document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen)?.call(document)?.catch?.(() => {});
      }
    } else {
      const rootEl = document.documentElement;
      const req = rootEl.requestFullscreen || rootEl.webkitRequestFullscreen || rootEl.msRequestFullscreen;
      if (req) Promise.resolve(req.call(rootEl)).catch(() => {});
      screen.orientation?.lock?.("landscape")?.catch?.(() => {});
    }
  } catch {}
}

let sfxCtx = null;
function playSfx(kind) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!sfxCtx) sfxCtx = new AC();
    if (sfxCtx.state === "suspended") sfxCtx.resume().catch(() => {});
    const now = sfxCtx.currentTime;
    const osc = sfxCtx.createOscillator();
    const gain = sfxCtx.createGain();
    osc.connect(gain);
    gain.connect(sfxCtx.destination);
    if (kind === "atk") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.08);
      gain.gain.setValueAtTime(0.10, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      osc.start(now); osc.stop(now + 0.09);
    } else if (kind === "beam") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.36);
      gain.gain.setValueAtTime(0.13, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      osc.start(now); osc.stop(now + 0.39);
    } else if (kind === "dash") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(480, now);
      osc.frequency.exponentialRampToValueAtTime(200, now + 0.11);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.start(now); osc.stop(now + 0.13);
    } else if (kind === "boss") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.32);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.start(now); osc.stop(now + 0.35);
    } else if (kind === "luangta") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(784, now);
      osc.frequency.exponentialRampToValueAtTime(1046, now + 0.25);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.start(now); osc.stop(now + 0.36);
    } else if (kind === "coin") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(980, now);
      osc.frequency.setValueAtTime(1320, now + 0.045);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.start(now); osc.stop(now + 0.13);
    }
  } catch {}
}

let autoFsBound = false;
function bindAutoFullscreen() {
  if (autoFsBound) return;
  autoFsBound = true;
  const trigger = (ev) => {
    if (ev?.target?.closest?.("input, textarea, select, label, #aa-name, #aa-pass, #btn-fs, #aa-btn-fs, .aa-fs-btn")) return;
    if (document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement;
    if (!fsEl) tryFullscreen(false);
  };
  document.addEventListener("pointerdown", trigger, { passive: true });
  document.addEventListener("click", trigger, { passive: true });
}

function stopLoop() {
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  if (activeCleanup) { activeCleanup(); activeCleanup = null; }
  roomMgr.setFastPoll(false);
  battle = null;
}

/* ==================== SCREEN 1: LOGIN ==================== */
function renderLogin() {
  stopLoop();
  let lbTab = "solo";
  const avatarSrc = profile.avatar || "./assets/characters/player/portraits/fighter.png";
  root.innerHTML = `
    <div class="aa-outer">
      <div class="aa-stage">
        <img class="aa-bg" src="${STAGE_BGS[0]}" alt="">
        <div class="aa-ver-badge">${GAME_VER}</div>
        <div class="aa-top-tools">
          <button type="button" id="aa-btn-fs" class="aa-icon-chip" title="เต็มหน้าจอ">⛶</button>
          <a href="admin.html" class="aa-icon-chip" data-ui-btn="btnDashboard" title="Admin Studio">⚙</a>
        </div>
        <div class="aa-overlay">
          <img class="aa-login-logo" src="./assets/branding/game-logo-highschool.jpg" alt="นักสู้มัธยม — High School Fighter" style="border-radius:18px;mask-image:radial-gradient(ellipse 46% 48% at 50% 50%, #000 72%, transparent 100%);-webkit-mask-image:radial-gradient(ellipse 46% 48% at 50% 50%, #000 72%, transparent 100%);">
          <div class="aa-login-split">
            <form class="aa-wood-panel aa-login-card" id="aa-login-form" data-ui-win="login">
              <div class="aa-avatar-row">
                <img class="aa-avatar-img" id="aa-av-preview" src="${esc(avatarSrc)}" alt="avatar">
                <label class="aa-img-btn aa-btn-yellow" style="height:40px;padding:0 16px;flex:1;color:#2b1602;text-shadow:0 1px 0 rgba(255,255,255,0.7);">
                  อัปโหลดรูปโปรไฟล์
                  <input type="file" id="aa-av-input" accept="image/*" hidden>
                </label>
              </div>
              <input id="aa-name" maxlength="20" value="${esc(profile.name)}" placeholder="ชื่อเล่น (เว้นว่าง = ผู้เยี่ยมชม)">
              <input id="aa-pass" type="password" maxlength="32" value="${esc(profile.pass)}" placeholder="รหัสผ่าน (ไม่บังคับ)">
              <button type="submit" class="aa-img-btn aa-btn-play" style="height:50px;width:100%;" data-ui-btn="btnPlayGame" title="เข้าเล่นเกม">เข้าเล่นเกม</button>
            </form>
            <section class="aa-wood-panel aa-lb-card">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <b style="color:#fde047;font-size:14px;">🏆 ตารางอันดับ</b>
                <span style="font-size:10px;color:#4ade80;font-weight:800;">${store.getFirebaseUrl() ? "🔥 Firebase" : "💾 Local"}</span>
              </div>
              <div class="aa-lb-tabs">
                <button type="button" class="aa-tab-pill active" data-lb="solo">Solo</button>
                <button type="button" class="aa-tab-pill" data-lb="coop">Co-op</button>
                <button type="button" class="aa-tab-pill" data-lb="boss">ล่าบอส</button>
                <button type="button" class="aa-tab-pill" data-lb="pvp">PvP</button>
              </div>
              <div class="aa-lb-list" id="aa-lb-list"></div>
            </section>
          </div>
        </div>
      </div>
    </div>
  `;

  let liveLbRows = loadLocalLb();
  const paintLb = () => {
    const list = root.querySelector("#aa-lb-list");
    if (!list) return;
    const rows = liveLbRows
      .slice()
      .sort((a, b) => (b.bestScore?.[lbTab] || 0) - (a.bestScore?.[lbTab] || 0));
    list.innerHTML = rows.slice(0, 12).map((r, i) => {
      const sc = r.bestScore?.[lbTab] || 0;
      const wv = (lbTab === "solo" || lbTab === "coop") ? ` · W${r.bestWave?.[lbTab] || 0}` : "";
      const isMe = profile.name && r.username === profile.name;
      const rTitle = r.title || getTitleForLevel(Math.max(r.bestWave?.solo || 0, r.bestWave?.coop || 0), i * 17 + 3);
      return `<div class="aa-lb-row ${isMe ? "me" : ""}">
        <span style="width:22px;color:#fde047;">#${i + 1}</span>
        <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(r.username)} <span style="color:#fde68a;font-size:10px;opacity:0.9;">[${esc(rTitle)}]</span></span>
        <span style="color:#7dd3fc;">${sc}${wv}</span>
      </div>`;
    }).join("");
  };
  paintLb();
  if (isOnlineConfigured()) {
    fetchOnlineLb().then((remote) => {
      if (!Array.isArray(remote) || !remote.length) return;
      const byName = new Map();
      for (const r of loadLocalLb()) byName.set(r.username, r);
      for (const r of remote) byName.set(r.username, r);
      liveLbRows = Array.from(byName.values());
      try { localStorage.setItem(LB_KEY, JSON.stringify(liveLbRows.slice(0, 40))); } catch {}
      paintLb();
    }).catch(() => {});
  }

  root.querySelectorAll("[data-lb]").forEach((b) => {
    b.onclick = () => {
      lbTab = b.dataset.lb;
      root.querySelectorAll("[data-lb]").forEach((x) => x.classList.toggle("active", x === b));
      paintLb();
    };
  });
  root.querySelector("#aa-btn-fs").onclick = () => tryFullscreen(true);
  root.querySelector("#aa-av-input").onchange = (ev) => {
    const f = ev.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      profile.avatar = String(reader.result || "");
      root.querySelector("#aa-av-preview").src = profile.avatar;
      saveProfile();
    };
    reader.readAsDataURL(f);
  };
  root.querySelector("#aa-name")?.addEventListener("input", (ev) => {
    profile.name = ev.target.value;
    saveProfile();
  });
  root.querySelector("#aa-login-form").onsubmit = (e) => {
    e.preventDefault();
    tryFullscreen();
    const n = root.querySelector("#aa-name").value.trim();
    profile.name = n || `Guest-${Math.floor(100 + Math.random() * 900)}`;
    profile.pass = root.querySelector("#aa-pass").value.trim();
    saveProfile();
    renderModeSelect();
  };
}

/* ==================== SCREEN 2: MODE SELECT (clean 4 cards only) ==================== */
function renderModeSelect() {
  stopLoop();
  root.innerHTML = `
    <div class="aa-outer">
      <div class="aa-stage">
        <img class="aa-bg" src="${STAGE_BGS[1]}" alt="">
        <div class="aa-ver-badge">${GAME_VER}</div>
        <div class="aa-overlay">
          <section class="aa-wood-panel aa-mode-panel" data-ui-win="lobby">
            <h2 class="aa-mode-title">เลือกโหมดการต่อสู้</h2>
            <small style="color:#fde68a;font-weight:800;">${esc(profile.name)} · ฉายา: ${esc(getHeroTitle())}</small>
            <div class="aa-mode-grid">
              ${Object.values(MODE_META).map((m) => `
                <button type="button" class="aa-mode-card" data-pick-mode="${m.id}">
                  <div class="aa-mode-icon">${m.icon}</div>
                  <div class="aa-mode-name">${m.name}</div>
                  <div class="aa-mode-desc">${m.desc}</div>
                  <div class="aa-mode-badge">${m.id === "boss" ? `บอส Lv.${profile.bossLevel}` : m.id === "pvp" ? `${pvpAllyCount} vs ${pvpEnemyCount}` : m.badge}</div>
                </button>
              `).join("")}
            </div>
            <div style="display:flex;align-items:center;gap:12px;margin-top:6px;">
              <button type="button" id="aa-mode-back" class="aa-img-btn aa-btn-back" style="width:116px;height:40px;" title="กลับ">กลับ</button>
              <span class="aa-pill-money">💰 ${profile.coins}</span>
              <span class="aa-pill-money aa-pill-ticket">🎟️ ${profile.tickets}</span>
            </div>
          </section>
        </div>
      </div>
    </div>
  `;
  root.querySelector("#aa-mode-back").onclick = renderLogin;
  root.querySelectorAll("[data-pick-mode]").forEach((btn) => {
    btn.onclick = () => {
      tryFullscreen(false);
      selectedMode = btn.dataset.pickMode;
      if (selectedMode === "solo") renderPrepHub();
      else renderTeamSetup();
    };
  });
}

/* ==================== SCREEN 2B: DEDICATED TEAM SETUP SUB-SCREEN ==================== */
function renderTeamSetup() {
  stopLoop();
  const modeInfo = MODE_META[selectedMode] || MODE_META.coop;
  let body = "";
  if (selectedMode === "coop") {
    body = `
      <div style="color:#fef3c7;font-size:13px;font-weight:800;margin-bottom:8px;">เลือกจำนวนคนในทีม Co-op (รวมตัวคุณ + บอท AI)</div>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
        ${[2, 3, 4].map((n) => `
          <button type="button" class="aa-choice-card ${coopTeamSize === n ? "selected" : ""}" data-set-coop="${n}" style="min-width:120px;padding:14px 18px;">
            <div style="font-size:26px;">${"🧑".repeat(n)}</div>
            <div class="aa-choice-title">${n} คน</div>
            <div class="aa-choice-sub">รางวัล ×${(1 + n * 0.2).toFixed(1)}</div>
          </button>
        `).join("")}
      </div>
    `;
  } else if (selectedMode === "boss") {
    body = `
      <div style="color:#fef3c7;font-size:13px;font-weight:800;margin-bottom:8px;">เลือกรูปแบบทีมล่าบอส (บอส Lv.${profile.bossLevel})</div>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
        ${[[1, "ลุยเดี่ยว"], [2, "คู่หู 2 คน"], [4, "ปาร์ตี้ 4 คน"]].map(([n, lbl]) => `
          <button type="button" class="aa-choice-card ${bossTeamSize === n ? "selected" : ""}" data-set-boss="${n}" style="min-width:130px;padding:14px 18px;">
            <div style="font-size:26px;">${n === 1 ? "👑" : "🤝"}</div>
            <div class="aa-choice-title">${lbl}</div>
            <div class="aa-choice-sub">${n === 1 ? "ดวลบอส 1 ต่อ 1" : `มีเพื่อน AI ช่วย ${n - 1} ตัว`}</div>
          </button>
        `).join("")}
      </div>
    `;
  } else {
    body = `
      <div style="color:#fef3c7;font-size:13px;font-weight:800;margin-bottom:8px;">เลือกรูปแบบทีม PvP (ปรับจำนวนไม่เท่ากันได้ เช่น 2 รุม 1)</div>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-bottom:10px;">
        ${[[1, 1, "1 vs 1"], [2, 2, "2 vs 2"], [4, 4, "4 vs 4"], [2, 1, "2 รุม 1"]].map(([a, e, lbl]) => `
          <button type="button" class="aa-choice-card ${pvpAllyCount === a && pvpEnemyCount === e ? "selected" : ""}" data-pvp-preset="${a},${e}" style="min-width:105px;padding:12px 14px;">
            <div class="aa-choice-title">${lbl}</div>
            <div class="aa-choice-sub">เรา ${a} · ศัตรู ${e}</div>
          </button>
        `).join("")}
      </div>
      <div style="display:flex;gap:18px;justify-content:center;align-items:center;flex-wrap:wrap;padding:8px 14px;border-radius:12px;background:rgba(2,6,23,0.68);border:1px solid rgba(250,204,21,0.35);">
        <span style="font-size:12px;color:#86efac;font-weight:900;">ฝั่งเรา:
          <button type="button" class="aa-subtab" data-pvp-ally="-1">−</button> ${pvpAllyCount} <button type="button" class="aa-subtab" data-pvp-ally="1">+</button>
        </span>
        <span style="font-size:12px;color:#fca5a5;font-weight:900;">ฝั่งศัตรู:
          <button type="button" class="aa-subtab" data-pvp-enemy="-1">−</button> ${pvpEnemyCount} <button type="button" class="aa-subtab" data-pvp-enemy="1">+</button>
        </span>
      </div>
    `;
  }
  root.innerHTML = `
    <div class="aa-outer">
      <div class="aa-stage">
        <img class="aa-bg" src="${STAGE_BGS[1]}" alt="">
        <div class="aa-ver-badge">${GAME_VER}</div>
        <div class="aa-overlay">
          <section class="aa-wood-panel aa-mode-panel" style="max-width:780px;gap:10px;">
            <h2 class="aa-mode-title">${modeInfo.icon} ตั้งค่าทีม & ห้องออนไลน์ — ${modeInfo.name}</h2>
            ${body}
            <div style="width:100%;padding:10px 14px;border-radius:12px;background:rgba(2,6,23,0.74);border:1.5px solid rgba(250,204,21,0.42);display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
                <b style="color:#fde047;font-size:12px;">🌐 ห้องเล่นกับเพื่อน (${isOnlineConfigured() ? "🔥 Firebase ออนไลน์" : "🧪 หลายแท็บ/AI"})</b>
                ${roomMgr.getCode() ? `<span class="aa-pill-money" style="padding:3px 12px;font-size:11px;">รหัสห้อง: ${esc(roomMgr.getCode())}</span>` : ""}
              </div>
              ${roomMgr.getCode() && roomMgr.getRoom() ? `
                <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;">
                  ${Object.values(roomMgr.getRoom().members || {}).map((m) => `
                    <div style="padding:5px 10px;border-radius:8px;background:rgba(30,41,59,0.92);border:1px solid ${m.id === roomMgr.getRoom().hostId ? "#fde047" : "#38bdf8"};font-size:11px;font-weight:800;color:#fef3c7;">
                      ${m.id === roomMgr.getRoom().hostId ? "👑 " : "🧑 "}${esc(m.name || "ผู้เล่น")} (${esc(m.clsName || "นักสู้")})
                    </div>
                  `).join("")}
                </div>
                <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
                  <button type="button" id="aa-room-copy" class="aa-act-btn amber">📋 คัดลอกลิงก์เชิญ</button>
                  <button type="button" id="aa-room-leave" class="aa-act-btn purple">ออกห้อง</button>
                </div>
                <small style="color:#94a3b8;text-align:center;">* ถ้าเพื่อนเข้าไม่ครบจำนวนทีม ระบบจะเติมบอท AI ให้อัตโนมัติตอนเริ่มสู้</small>
              ` : `
                <div style="display:flex;gap:8px;justify-content:center;align-items:center;flex-wrap:wrap;">
                  <button type="button" id="aa-room-create" class="aa-act-btn green">➕ สร้างห้องใหม่</button>
                  <input id="aa-room-code-in" maxlength="6" value="${esc(getInviteCodeFromUrl())}" placeholder="รหัสห้อง 4 หลัก" style="width:130px;padding:6px 10px;border-radius:8px;border:1.5px solid #92400e;background:#0f172a;color:#fef3c7;font-weight:900;text-align:center;">
                  <button type="button" id="aa-room-join" class="aa-act-btn">🔑 เข้าห้อง</button>
                </div>
              `}
            </div>
            <div style="display:flex;align-items:center;gap:14px;margin-top:4px;">
              <button type="button" id="aa-team-back" class="aa-img-btn aa-btn-back" style="width:120px;height:42px;">กลับ</button>
              <button type="button" id="aa-team-next" class="aa-img-btn aa-btn-green" style="width:176px;height:44px;">${roomMgr.getCode() ? "เริ่มเตรียมตัวเข้าห้อง!" : "ถัดไป → แต่งตัว"}</button>
            </div>
          </section>
        </div>
      </div>
    </div>
  `;
  const makePlayerPayload = () => {
    const cls = getClassById(profile.heroClass);
    return { name: profile.name || "ผู้เล่น", clsId: cls.id, clsName: cls.name, guardianId: profile.guardianId, maxHp: computeHeroStats().maxHp };
  };
  roomMgr.onChange((rm) => {
    if (!rm) return;
    if (rm.status === "started" && !roomMgr.getIsHost() && !battle?.running) {
      selectedMode = rm.mode || selectedMode;
      startArena(selectedMode);
    } else if (root.querySelector("#aa-room-copy") || root.querySelector("#aa-room-create")) {
      renderTeamSetup();
    }
  });
  root.querySelector("#aa-room-create")?.addEventListener("click", async () => {
    try {
      const maxP = selectedMode === "coop" ? coopTeamSize : selectedMode === "boss" ? bossTeamSize : pvpAllyCount + pvpEnemyCount;
      const rm = await roomMgr.create({ mode: selectedMode, maxPlayers: maxP, player: makePlayerPayload() });
      showToast(`✅ สร้างห้อง ${rm.code} แล้ว!`);
      renderTeamSetup();
    } catch (err) {
      showToast(`⚠️ ${err.message}`);
    }
  });
  root.querySelector("#aa-room-join")?.addEventListener("click", async () => {
    const code = root.querySelector("#aa-room-code-in")?.value || "";
    try {
      const rm = await roomMgr.join({ code, player: makePlayerPayload() });
      selectedMode = rm.mode || selectedMode;
      showToast(`🎉 เข้าห้อง ${rm.code} สำเร็จ!`);
      renderTeamSetup();
    } catch (err) {
      showToast(`⚠️ ${err.message}`);
    }
  });
  root.querySelector("#aa-room-copy")?.addEventListener("click", async () => {
    const url = buildInviteUrl(roomMgr.getCode());
    try { await navigator.clipboard.writeText(url); showToast("📋 คัดลอกลิงก์เชิญแล้ว!"); } catch { showToast(`รหัสห้อง: ${roomMgr.getCode()}`); }
  });
  root.querySelector("#aa-room-leave")?.addEventListener("click", async () => {
    await roomMgr.leave();
    renderTeamSetup();
  });
  root.querySelector("#aa-team-back").onclick = async () => { await roomMgr.leave(); renderModeSelect(); };
  root.querySelector("#aa-team-next").onclick = renderPrepHub;
  root.querySelectorAll("[data-set-coop]").forEach((b) => { b.onclick = () => { coopTeamSize = Number(b.dataset.setCoop); renderTeamSetup(); }; });
  root.querySelectorAll("[data-set-boss]").forEach((b) => { b.onclick = () => { bossTeamSize = Number(b.dataset.setBoss); renderTeamSetup(); }; });
  root.querySelectorAll("[data-pvp-preset]").forEach((b) => { b.onclick = () => { const [a, e] = b.dataset.pvpPreset.split(",").map(Number); pvpAllyCount = a; pvpEnemyCount = e; renderTeamSetup(); }; });
  root.querySelectorAll("[data-pvp-ally]").forEach((b) => { b.onclick = () => { pvpAllyCount = Math.max(1, Math.min(4, pvpAllyCount + Number(b.dataset.pvpAlly))); renderTeamSetup(); }; });
  root.querySelectorAll("[data-pvp-enemy]").forEach((b) => { b.onclick = () => { pvpEnemyCount = Math.max(1, Math.min(4, pvpEnemyCount + Number(b.dataset.pvpEnemy))); renderTeamSetup(); }; });
}

/* ==================== SCREEN 3: PLAN B ONE-STOP PREP HUB ==================== */
let bgPreloadStarted = false;
function startBackgroundPreload() {
  if (bgPreloadStarted) return;
  bgPreloadStarted = true;
  // Preload enemy roster sheets, hero classes, and common combat FX quietly during Prep Hub
  const queue = [];
  for (const e of ENEMY_ROSTER) {
    if (e?.sheet) queue.push(() => loadSheet8x10(e.sheet, e.bgType || "white", e.cols || 8, e.rows || 10));
  }
  for (const c of Object.values(HERO_CLASSES)) {
    if (c?.sheet) queue.push(() => loadSheet8x10(c.sheet, c.bgType || "black", c.cols || 8));
  }
  queue.push(() => loadProps5x2("./assets/props/heavy-5x2.png"));
  queue.push(() => loadProps5x2("./assets/props/liftable-5x2.png"));
  queue.push(() => loadCombatFxGrid("./assets/effects/combat/punch-arc-4x1.png", 4, 1));
  queue.push(() => loadCombatFxGrid("./assets/effects/combat/monster-slash-4x1.jpg", 4, 1));
  queue.push(() => loadPowerStrip4x1("./assets/effects/combat/victory-flag-4x1.jpg", 4, true));
  queue.push(() => loadPowerStrip4x1("./assets/effects/combat/burst-slash-4x1.jpg", 4));
  queue.push(() => loadBeamStrip1xN("./assets/effects/combat/charge-beam-1x6.jpg", 6));
  // Stagger subtly so UI stays silky smooth on mobile
  queue.forEach((fn, i) => setTimeout(fn, 180 + i * 90));
}

function renderPrepHub() {
  stopLoop();
  startBackgroundPreload();
  const st = computeHeroStats();
  const cls = st.cls;
  const gObj = getGuardianById(profile.guardianId);
  const modeInfo = MODE_META[selectedMode] || MODE_META.solo;
  const showDot = unreadDrop || canAnyUpgrade();

  const slotIcon = (slot) => {
    const inst = getEquippedInst(slot);
    const g = inst ? getGearById(inst.id) : null;
    if (slot === "pet") {
      const spInst = getEquippedInst("spirit");
      const spG = spInst ? getGearById(spInst.id) : null;
      if (g && spG) {
        const spLv = spInst?.lv || 0;
        const pLv = inst?.lv || 0;
        const maxLv = Math.max(pLv, spLv);
        return `<div class="aa-mini-slot paired" style="border-color:#facc15;" data-jump-slot="pet" title="${esc(g.name)} + ${esc(spG.name)}">
          <img class="aa-pair-pet" src="${esc(g.img)}" alt="${esc(g.name)}">
          <img class="aa-pair-spirit" src="${esc(spG.img)}" alt="${esc(spG.name)}">
          ${maxLv > 0 ? `<span class="aa-plus-tag ${plusTagClass(maxLv)}">+${maxLv}</span>` : ""}
        </div>`;
      }
      if (!g && spG) {
        const spLv = spInst?.lv || 0;
        return `<div class="aa-mini-slot" style="border-color:#facc15;" data-jump-slot="pet" title="${esc(spG.name)}">
          <img src="${esc(spG.img)}" alt="">
          ${spLv > 0 ? `<span class="aa-plus-tag ${plusTagClass(spLv)}">+${spLv}</span>` : ""}
        </div>`;
      }
    }
    if (!g) return `<div class="aa-mini-slot" data-jump-slot="${slot}"><span style="font-size:16px;opacity:.45;">${slot === "weapon" ? "⚔️" : slot === "armor" ? "🛡️" : slot === "boots" ? "👟" : "🐾"}</span></div>`;
    const lv = inst?.lv || 0;
    const tc = TIER_COLORS[g.tier] || TIER_COLORS[1];
    return `<div class="aa-mini-slot" style="border-color:${tc.border};" data-jump-slot="${slot}" title="${esc(g.name)}">
      <img src="${esc(g.img)}" alt="">
      ${lv > 0 ? `<span class="aa-plus-tag ${plusTagClass(lv)}">+${lv}</span>` : ""}
    </div>`;
  };

  const currencyHtml = `
    <div class="aa-currency-inline">
      <span class="aa-pill-money" title="เหรียญทอง">💰 ${profile.coins}</span>
      <span class="aa-pill-money aa-pill-ticket" title="ตั๋วตีบวกฟรี">🎟️ ตั๋ว ${profile.tickets}</span>
    </div>`;

  let previewSt = null;
  let bodyHtml = "";
  if (prepTab === "hero") {
    const isLocked = Boolean(profile.lockedHero);
    const swapReady = Boolean(profile.guardianSwapReady);
    bodyHtml = `<div class="aa-prep-scroll">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px;flex-wrap:wrap;">
        <div style="font-size:12px;font-weight:900;color:#fde68a;">1) เลือกฮีโร่ (1 ตัว — ธาตุเลือกจากหินในสหกรณ์)${isLocked ? " 🔒" : ""}</div>
        ${currencyHtml}
      </div>
      ${isLocked ? `<div style="padding:5px 10px;margin-bottom:6px;border-radius:9px;background:rgba(120,53,15,0.55);border:1.5px solid #f59e0b;color:#fde68a;font-size:11px;font-weight:900;text-align:center;">🔒 ล็อกฮีโร่แล้ว — ${swapReady ? "📖 มีสิทธิ์เปลี่ยนครูผู้พิทักษ์ 1 ครั้ง! เลือกครูที่ต้องการได้เลย" : `ครูผู้พิทักษ์ Lv.${profile.guardianLevel || 1} (ซื้อหนังสือเปลี่ยน/เพิ่มสกิลได้ที่สหกรณ์)`}</div>` : ""}
      <div class="aa-cards-4" style="margin-bottom:10px;">
        ${HERO_CLASSES.map((c) => `
          <button type="button" class="aa-choice-card ${profile.heroClass === c.id ? "selected" : ""}" data-pick-cls="${c.id}" ${isLocked && profile.heroClass !== c.id ? `disabled style="opacity:0.42;cursor:not-allowed;"` : ""}>
            <img src="${esc(c.portrait)}" alt="${esc(c.name)}">
            <div class="aa-choice-title">${c.icon} ${c.name}</div>
            <div class="aa-choice-sub">HP ${c.hp} · ATK ${c.atk} · DEF ${c.def}<br>ระยะ ${c.atkRange} · มอง ${c.visionRadius}</div>
          </button>
        `).join("")}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
        <div style="font-size:12px;font-weight:900;color:#fde68a;">2) เลือกครูผู้พิทักษ์ (Lv.${profile.guardianLevel || 1}/5)${isLocked && !swapReady ? " 🔒" : ""}</div>
        <div style="display:flex;gap:10px;align-items:center;">
          ${(profile.guardianLevel || 1) < 5
            ? `<button type="button" id="btn-guard-up-inline" class="aa-guard-ico-btn" title="ตีบวกสกิลครูผู้พิทักษ์ (ปลดล็อกเวฟ 10+)">
                <img src="./assets/items/guardian-book-upgrade.png?v=2" alt="ตีบวกครู">
                <span>ตีบวก</span>
              </button>`
            : `<span class="aa-tab-pill" style="padding:3px 9px;font-size:10.5px;color:#4ade80;">⭐ MAX Lv.5</span>`}
          <button type="button" id="btn-guard-swap-inline" class="aa-guard-ico-btn" title="เปลี่ยนครูผู้พิทักษ์ (ปลดล็อกเวฟ 20+)">
            <img src="./assets/items/guardian-scroll-swap.png?v=2" alt="เปลี่ยนครู">
            <span>${swapReady ? "เลือกได้แล้ว" : "เปลี่ยนครู"}</span>
          </button>
        </div>
      </div>
      <div class="aa-cards-4">
        ${GUARDIAN_LIST.map((gu) => `
          <button type="button" class="aa-choice-card ${profile.guardianId === gu.id ? "selected" : ""}" data-pick-guard="${gu.id}" ${isLocked && !swapReady && profile.guardianId !== gu.id ? `disabled style="opacity:0.42;cursor:not-allowed;"` : ""}>
            <img src="${esc(gu.portrait)}" alt="${esc(gu.name)}" style="width:clamp(48px,10.5vh,68px);height:clamp(48px,10.5vh,68px);object-fit:contain;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.75));">
            <div class="aa-choice-title">${esc(gu.name)}</div>
            <div class="aa-choice-sub">✦ ${esc(gu.skill)}</div>
          </button>
        `).join("")}
      </div>
    </div>`;
  } else if (prepTab === "gear") {
    unreadDrop = false;
    const renderStoneBtn = (el, attrName, activeEl) => {
      const eo = ELEMENTS[el] || ELEMENTS[""];
      const stObj = STONE_CATALOG.find((s) => s.element === el) || STONE_CATALOG[0];
      return `<button type="button" class="aa-stone-ico ${activeEl === el ? "active" : ""}" ${attrName}="${el}" title="${esc(eo.name)}">
        <img src="${esc(stObj.img)}" alt="${esc(eo.name)}">
      </button>`;
    };

    const bagSubtabsHtml = `
      <div class="aa-subtabs-row">
        <div class="aa-subtabs">
          ${[["all", "ทั้งหมด"], ["weapon", "⚔️ อาวุธ"], ["armor", "🛡️ เกราะ"], ["boots", "👟 รองเท้า"], ["pet", "🐾 สัตว์เลี้ยง"], ["items", "🧪 ไอเทม"]].map(([k, lbl]) => `
            <button type="button" class="aa-subtab ${gearSub === k ? "active" : ""}" data-gsub="${k}">${lbl}</button>
          `).join("")}
        </div>
        ${currencyHtml}
      </div>`;

    if (gearSub === "items") {
      const ownedItems = ITEM_CATALOG.filter((it) => it.cat !== "guardian" && (profile.items[it.id] || 0) > 0);
      let selItem = ownedItems.find((it) => `item:${it.id}` === selectedBagUid) || ownedItems[0] || null;
      if (selItem) selectedBagUid = `item:${selItem.id}`;
      let itemDetailHtml = "";
      if (selItem) {
        const qty = profile.items[selItem.id] || 0;
        const isQ1 = profile.quickItem === selItem.id;
        const isQ2 = profile.quickItem2 === selItem.id;
        itemDetailHtml = `
          <div class="aa-detail-bar">
            <img src="${esc(selItem.img)}" alt="">
            <div style="min-width:0;">
              <div style="font-size:12px;font-weight:900;color:#fde68a;">${esc(selItem.name)} <span style="color:#7dd3fc;">×${qty}</span></div>
              <div style="font-size:10.5px;color:#e2e8f0;">${esc(selItem.desc)}</div>
            </div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;">
              <button type="button" class="aa-act-btn ${isQ1 ? "" : "amber"}" data-set-quick="${selItem.id}" ${isQ1 ? "disabled" : ""}>${isQ1 ? "ช่อง 1 ✓" : "พกช่อง 1"}</button>
              <button type="button" class="aa-act-btn ${isQ2 ? "" : "green"}" data-set-quick2="${selItem.id}" ${isQ2 ? "disabled" : ""}>${isQ2 ? "ช่อง 2 ✓" : "พกช่อง 2"}</button>
            </div>
          </div>`;
      }
      bodyHtml = `
        <div class="aa-prep-fixed">
          ${bagSubtabsHtml}
          ${itemDetailHtml}
        </div>
        <div class="aa-prep-scroll">
          ${ownedItems.length ? `<div class="aa-item-grid">${ownedItems.map((it) => {
            const qty = profile.items[it.id] || 0;
            const isQ1 = profile.quickItem === it.id;
            const isQ2 = profile.quickItem2 === it.id;
            const isSel = selItem?.id === it.id;
            const tag = isQ1 && isQ2 ? "1·2" : isQ1 ? "ช่อง1" : isQ2 ? "ช่อง2" : "";
            return `<button type="button" class="aa-item-tile ${isSel ? "selected" : ""} ${isQ1 || isQ2 ? "equipped" : ""}" data-sel-bag="item:${it.id}" title="${esc(it.name)}">
              ${tag ? `<span class="aa-tile-tl" style="color:#4ade80;">${tag}</span>` : ""}
              <span class="aa-tile-tr ${isQ1 || isQ2 ? "eq" : ""}">×${qty}</span>
              <img src="${esc(it.img)}" alt="">
              <div class="aa-item-tile-name" style="color:#fde68a;">${esc(it.name)}</div>
              <div class="aa-item-tile-sub">กดใช้งาน</div>
            </button>`;
          }).join("")}</div>` : `<div style="text-align:center;color:#94a3b8;padding:18px;font-size:12px;">ยังไม่มีไอเทมในกระเป๋า — ซื้อได้ที่แท็บ 🏪 สหกรณ์ → 🧪 ไอเทม!</div>`}
        </div>
      `;
    } else {
    const rawOwned = (profile.gearBag || [])
      .map((inst) => ({ inst, g: getGearById(inst.id) }))
      .filter(({ g }) => g && (gearSub === "all" || g.slot === gearSub || (gearSub === "pet" && g.slot === "spirit")))
      .filter(({ g }) => g.slot !== "weapon" || !g.cls || g.cls === profile.heroClass);

    // Group duplicates by gear ID so bag shows 1 stacked tile with ×N count instead of many repeated rows!
    const stackMap = new Map();
    for (const entry of rawOwned) {
      let stObj = stackMap.get(entry.g.id);
      if (!stObj) {
        stObj = { id: entry.g.id, g: entry.g, items: [] };
        stackMap.set(entry.g.id, stObj);
      }
      stObj.items.push(entry.inst);
    }
    const stackedList = [...stackMap.values()].map((stObj) => {
      const eqUid = profile.equipped[stObj.g.slot];
      stObj.items.sort((a, b) => {
        const aEq = a.uid === eqUid ? 1 : 0;
        const bEq = b.uid === eqUid ? 1 : 0;
        if (bEq !== aEq) return bEq - aEq;
        return (b.lv || 0) - (a.lv || 0) || (b.affixes?.length || 0) - (a.affixes?.length || 0);
      });
      stObj.primary = stObj.items[0];
      stObj.count = stObj.items.length;
      stObj.sellable = stObj.items.filter((x) => x.uid !== eqUid);
      return stObj;
    }).sort((a, b) => (b.g.tier - a.g.tier) || ((b.primary.lv || 0) - (a.primary.lv || 0)) || a.g.line.localeCompare(b.g.line));

    let selStack = stackedList.find((s) => s.items.some((x) => x.uid === selectedBagUid) || s.id === selectedBagUid) || stackedList[0] || null;
    if (selStack) {
      selectedBagUid = selStack.primary.uid;
      if (profile.equipped[selStack.g.slot] !== selStack.primary.uid) {
        previewSt = computeHeroStats({ slot: selStack.g.slot, inst: selStack.primary });
      }
    }

    let detailHtml = "";
    if (selStack) {
      const inst = selStack.primary;
      const g = selStack.g;
      const lv = inst.lv || 0;
      const tc = TIER_COLORS[g.tier] || TIER_COLORS[1];
      const ln = LINES[g.line] || LINES.normal;
      const elObj = g.element ? ELEMENTS[g.element] : null;
      const isEq = profile.equipped[g.slot] === inst.uid;
      const cost = getUpgradeCost(g, lv);
      const rate = UPGRADE_RATES[lv] ?? 0;
      const sellCount = selStack.sellable.length;
      const sellValOne = sellCount > 0 ? getSalvageValue(g, selStack.sellable[sellCount - 1].lv || 0) : 0;
      const affixTxt = (inst.affixes || []).map(formatAffix).filter(Boolean).join(" · ");
      const statTxt = [
        g.atk ? `ATK+${Math.round(g.atk * getUpgradeMult(lv))}` : "",
        g.hp ? `HP+${Math.round(g.hp * getUpgradeMult(lv))}` : "",
        g.def ? `DEF+${Math.round(g.def * getUpgradeMult(lv))}` : "",
        g.sp ? `SP+${Math.round(g.sp * getUpgradeMult(lv))}` : "",
        g.speed ? `SPD+${Math.round(g.speed * getUpgradeMult(lv))}` : "",
        g.power ? `สกิล+${Math.round(g.power * getUpgradeMult(lv))}` : "",
        g.crit ? `CRIT+${Math.round(g.crit * 100)}%` : "",
        g.desc || "",
      ].filter(Boolean).join(" · ");
      detailHtml = `
        <div class="aa-detail-bar" style="border-color:${isEq ? "#4ade80" : tc.border};">
          <img src="${esc(g.img)}" alt="">
          <div style="min-width:0;">
            <div style="font-size:12px;font-weight:900;color:${tc.text};">
              ${esc(g.name)} ${lv > 0 ? `<span style="color:#fde047;">+${lv}</span>` : ""}
              ${selStack.count > 1 ? `<span style="color:#7dd3fc;">×${selStack.count}</span>` : ""}
              <span class="aa-rarity-tag" style="color:${tc.text};background:${tc.bg};border-color:${tc.border};">${tc.name}</span>
              ${elObj ? `<span style="font-size:10px;color:${elObj.color};">[${elObj.icon}${elObj.name}]</span>` : `<span style="font-size:10px;color:${ln.color};">[${ln.icon}${ln.name}]</span>`}
              ${g.isSpirit ? `<span style="font-size:9.5px;color:#facc15;">🐾เพื่อนผู้พิทักษ์</span>` : ""}
            </div>
            <div style="font-size:10.5px;color:#e2e8f0;margin-top:1px;">${statTxt}</div>
            ${affixTxt ? `<div style="font-size:11.5px;color:#e0f2fe;font-weight:800;line-height:1.35;margin-top:2px;text-shadow:0 1px 2px #000;">✦ ${esc(affixTxt)}</div>` : ""}
          </div>
          <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;justify-content:flex-end;">
            ${lv < MAX_UPGRADE ? `
              <button type="button" class="aa-act-btn amber" data-up-uid="${inst.uid}" data-use-ticket="0" ${profile.coins >= cost ? "" : "disabled"}>ตีบวก ${cost} (${rate}%)</button>
              ${profile.tickets > 0 ? `<button type="button" class="aa-act-btn purple" data-up-uid="${inst.uid}" data-use-ticket="1" title="ใช้ตั๋วตีบวกฟรี 1 ใบ">🎟️ (${rate}%)</button>` : ""}
            ` : ""}
            <button type="button" class="aa-act-btn ${isEq ? "" : "green"}" data-eq-uid="${inst.uid}" ${isEq ? "disabled" : ""}>${isEq ? "ใส่อยู่" : "สวมใส่"}</button>
            ${sellCount > 0 ? `<button type="button" class="aa-act-btn purple" data-sell-id="${g.id}" title="ขายย่อยเป็นเหรียญ">${sellCount > 1 ? `ขาย (${sellCount} ชิ้น)` : `ขาย ${sellValOne}💰`}</button>` : ""}
          </div>
        </div>`;
    }

    bodyHtml = `
      <div class="aa-prep-fixed">
        ${bagSubtabsHtml}
        <div class="aa-stone-bar">
          <div class="aa-stone-group">
            <small style="color:#fde68a;">💎 อาวุธ:</small>
            ${profile.ownedStones.map((el) => renderStoneBtn(el, "data-wstone", profile.weaponStone)).join("")}
          </div>
          <div class="aa-stone-group">
            <small style="color:#7dd3fc;">🛡️ เกราะ:</small>
            ${profile.ownedStones.map((el) => renderStoneBtn(el, "data-astone", profile.armorStone)).join("")}
          </div>
        </div>
        ${detailHtml}
      </div>
      <div class="aa-prep-scroll">
        ${stackedList.length ? `<div class="aa-item-grid">${stackedList.map((stObj) => {
          const inst = stObj.primary;
          const g = stObj.g;
          const lv = inst.lv || 0;
          const tc = TIER_COLORS[g.tier] || TIER_COLORS[1];
          const elObj = g.element ? ELEMENTS[g.element] : null;
          const isEq = profile.equipped[g.slot] === inst.uid;
          const isSel = selStack?.id === stObj.id;
          const shortStat = g.atk ? `ATK+${Math.round(g.atk * getUpgradeMult(lv))}` : g.hp ? `HP+${Math.round(g.hp * getUpgradeMult(lv))}` : g.speed ? `SPD+${Math.round(g.speed * getUpgradeMult(lv))}` : g.power ? `PWR+${Math.round(g.power * getUpgradeMult(lv))}` : `T${g.tier}`;
          return `<button type="button" class="aa-item-tile ${isSel ? "selected" : ""} ${isEq ? "equipped" : ""}" style="border-color:${isSel ? "#fde047" : isEq ? "#4ade80" : tc.border};" data-sel-bag="${inst.uid}" title="${esc(g.name)}">
            ${elObj ? `<span class="aa-tile-tl">${elObj.icon}</span>` : ""}
            ${isEq ? `<span class="aa-tile-tr eq">${lv > 0 ? `+${lv}` : "ใส่"}</span>` : lv > 0 ? `<span class="aa-tile-tr">+${lv}</span>` : ""}
            ${stObj.count > 1 ? `<span class="aa-tile-qty">×${stObj.count}</span>` : ""}
            <img src="${esc(g.img)}" alt="">
            <div class="aa-item-tile-name" style="color:${tc.text};">${esc(g.name)}</div>
            <div class="aa-item-tile-sub">${shortStat}</div>
          </button>`;
        }).join("")}</div>` : `<div style="text-align:center;color:#94a3b8;padding:18px;font-size:12px;">ยังไม่มีอุปกรณ์ในหมวดนี้ — ซื้อได้ที่แท็บ 🏪 สหกรณ์ หรือฟาร์มจากเวฟ!</div>`}
      </div>
    `;
    }
  } else {
    // SHOP TAB — Compact 6-column card grid + top detail bar + 2 boss-only previews per element!
    const pickBossElemSample = (filterFn, perElem = 2) => {
      const seen = {};
      const out = [];
      for (const g of GEAR_CATALOG) {
        if (!g.bossOnly || !filterFn(g)) continue;
        const k = g.element || "none";
        seen[k] = (seen[k] || 0) + 1;
        if (seen[k] <= perElem) out.push(g);
      }
      return out;
    };

    const shopEntries = [];
    let bossEntries = [];
    if (shopSub === "gear") {
      const shopBuyList = GEAR_CATALOG.filter((g) => !g.bossOnly && g.slot !== "pet" && g.slot !== "spirit" && (g.slot !== "weapon" || g.cls === profile.heroClass))
        .sort((a, b) => a.line.localeCompare(b.line) || a.tier - b.tier);
      const lineCount = { normal: 0, cyber: 0, magic: 0 };
      for (const g of shopBuyList) {
        const idxInLine = lineCount[g.line] || 0;
        lineCount[g.line] = idxInLine + 1;
        shopEntries.push({ key: `gear:${g.id}`, kind: "gear", g, isV2: idxInLine >= 5 });
      }
      // Show only 2 preview items per element (1 weapon + 1 armor) in Shop!
      const elemSample = [];
      for (const el of ["fire", "earth", "water", "wind", "light", "dark"]) {
        const w1 = GEAR_CATALOG.find((g) => g.bossOnly && g.element === el && g.slot === "weapon");
        const a1 = GEAR_CATALOG.find((g) => g.bossOnly && g.element === el && g.slot === "armor");
        if (w1) elemSample.push(w1);
        if (a1) elemSample.push(a1);
      }
      bossEntries = elemSample.map((g) => ({ key: `gear:${g.id}`, kind: "gear", g, isV2: false }));
    } else if (shopSub === "stones") {
      for (const s of STONE_CATALOG.filter((x) => x.element)) {
        shopEntries.push({ key: `stone:${s.element}`, kind: "stone", s });
      }
    } else if (shopSub === "pets") {
      for (const g of GEAR_CATALOG.filter((x) => x.slot === "pet")) {
        shopEntries.push({ key: `gear:${g.id}`, kind: "gear", g, isV2: false });
      }
      // Show Spirit Companions (separate "spirit" slot paired with physical pet, purchasable in สหกรณ์!)
      bossEntries = GEAR_CATALOG.filter((x) => x.slot === "spirit")
        .map((g) => ({ key: `gear:${g.id}`, kind: "gear", g, isV2: false }));
    } else {
      for (const it of ITEM_CATALOG.filter((x) => x.cat !== "guardian")) {
        shopEntries.push({ key: `item:${it.id}`, kind: "item", it });
      }
      for (const it of ITEM_CATALOG.filter((x) => x.cat === "guardian")) {
        shopEntries.push({ key: `book:${it.id}`, kind: "book", it });
      }
    }

    const allShopEntries = [...shopEntries, ...bossEntries];
    let selShop = allShopEntries.find((e) => e.key === selectedShopKey) || allShopEntries[0] || null;
    if (selShop) {
      selectedShopKey = selShop.key;
      if (selShop.kind === "gear" && selShop.g) {
        const previewInst = {
          uid: "__preview__",
          id: selShop.g.id,
          lv: 0,
          affixes: Array.isArray(selShop.g.innateAffixes) ? selShop.g.innateAffixes : [],
        };
        previewSt = computeHeroStats({ slot: selShop.g.slot, inst: previewInst });
      }
    }

    let shopDetailHtml = "";
    if (selShop) {
      if (selShop.kind === "gear") {
        const g = selShop.g;
        const tc = TIER_COLORS[g.tier] || TIER_COLORS[1];
        const ln = LINES[g.line] || LINES.normal;
        const elObj = g.element ? ELEMENTS[g.element] : null;
        const owned = Object.hasOwn(profile.ownedGear, g.id);
        const innTxt = (g.innateAffixes || []).map(formatAffix).filter(Boolean).join(" · ");
        const statTxt = [
          g.atk ? `ATK+${g.atk}` : "",
          g.hp ? `HP+${g.hp}` : "",
          g.def ? `DEF+${g.def}` : "",
          g.sp ? `SP+${g.sp}` : "",
          g.speed ? `SPD+${g.speed}` : "",
          g.power ? `สกิล+${g.power}` : "",
          g.crit ? `CRIT+${Math.round(g.crit * 100)}%` : "",
          g.desc || "",
        ].filter(Boolean).join(" · ");
        const actionHtml = g.bossOnly
          ? `<span style="font-size:10px;font-weight:900;color:#fde047;padding:5px 9px;border-radius:8px;background:rgba(120,53,15,0.65);border:1px solid #f59e0b;white-space:nowrap;">👑 ดรอปบอส Lv.10+</span>`
          : selShop.isV2
            ? `<span style="font-size:10px;font-weight:900;color:#94a3b8;padding:5px 9px;border-radius:8px;background:rgba(15,23,42,0.75);border:1px solid #475569;white-space:nowrap;">🔒 เวอร์ชัน 2</span>`
            : `<button type="button" class="aa-act-btn ${owned ? "" : "green"}" data-buy-gear="${g.id}" ${owned || profile.coins < g.price ? "disabled" : ""}>${owned ? "มีแล้ว" : `ซื้อ ${g.price}💰`}</button>`;
        shopDetailHtml = `
          <div class="aa-detail-bar" style="border-color:${elObj?.color || tc.border};">
            <img src="${esc(g.img)}" alt="">
            <div style="min-width:0;">
              <div style="font-size:12px;font-weight:900;color:${tc.text};">
                ${esc(g.name)}
                <span class="aa-rarity-tag" style="color:${tc.text};background:${tc.bg};border-color:${tc.border};">${tc.name}</span>
                ${elObj ? `<span style="font-size:10px;color:${elObj.color};">[${elObj.icon}ธาตุ${elObj.name}]</span>` : `<span style="font-size:10px;color:${ln.color};">[${ln.icon}${ln.name}]</span>`}
              </div>
              <div style="font-size:10.5px;color:#e2e8f0;margin-top:1px;">${statTxt}</div>
              ${innTxt ? `<div style="font-size:11.5px;color:#e0f2fe;font-weight:800;line-height:1.35;margin-top:2px;text-shadow:0 1px 2px #000;">✦ ${esc(innTxt)}</div>` : ""}
            </div>
            ${actionHtml}
          </div>`;
      } else if (selShop.kind === "stone") {
        const s = selShop.s;
        const owned = profile.ownedStones.includes(s.element);
        shopDetailHtml = `
          <div class="aa-detail-bar">
            <img src="${esc(s.img)}" alt="">
            <div style="min-width:0;">
              <div style="font-size:12px;font-weight:900;color:#fde68a;">${esc(s.name)}</div>
              <div style="font-size:10px;color:#cbd5e1;">ซื้อครั้งเดียว สลับฝังใส่อาวุธ/เกราะได้ตลอด!</div>
            </div>
            <button type="button" class="aa-act-btn ${owned ? "" : "purple"}" data-buy-stone="${s.element}" ${owned || profile.coins < s.price ? "disabled" : ""}>${owned ? "มีแล้ว" : `ซื้อ ${s.price}💰`}</button>
          </div>`;
      } else if (selShop.kind === "book") {
        const it = selShop.it;
        const gLv = profile.guardianLevel || 1;
        const disabled = (it.guardianUp && gLv >= 10) || (it.guardianSwap && profile.guardianSwapReady) || profile.coins < it.price;
        const btnTxt = it.guardianUp && gLv >= 10 ? "MAX Lv.10" : it.guardianSwap && profile.guardianSwapReady ? "พร้อมใช้" : `ซื้อ ${it.price}💰`;
        shopDetailHtml = `
          <div class="aa-detail-bar">
            <img src="${esc(it.img)}" alt="">
            <div style="min-width:0;">
              <div style="font-size:12px;font-weight:900;color:#fde68a;">${esc(it.name)} ${it.guardianUp ? `<span style="color:#4ade80;">Lv.${gLv}/10</span>` : ""}</div>
              <div style="font-size:10px;color:#cbd5e1;">${esc(it.desc)}</div>
            </div>
            <button type="button" class="aa-act-btn purple" data-buy-book="${it.id}" ${disabled ? "disabled" : ""}>${btnTxt}</button>
          </div>`;
      } else if (selShop.kind === "item") {
        const it = selShop.it;
        const qty = profile.items[it.id] || 0;
        const isQ1 = profile.quickItem === it.id;
        const isQ2 = profile.quickItem2 === it.id;
        shopDetailHtml = `
          <div class="aa-detail-bar">
            <img src="${esc(it.img)}" alt="">
            <div style="min-width:0;">
              <div style="font-size:12px;font-weight:900;color:#fde68a;">${esc(it.name)} <span style="color:#7dd3fc;">×${qty}</span></div>
              <div style="font-size:10px;color:#cbd5e1;">${esc(it.desc)}</div>
            </div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;">
              <button type="button" class="aa-act-btn ${isQ1 ? "" : "amber"}" data-set-quick="${it.id}" ${isQ1 ? "disabled" : ""}>${isQ1 ? "ช่อง1✓" : "พก1"}</button>
              <button type="button" class="aa-act-btn ${isQ2 ? "" : "purple"}" data-set-quick2="${it.id}" ${isQ2 ? "disabled" : ""}>${isQ2 ? "ช่อง2✓" : "พก2"}</button>
              <button type="button" class="aa-act-btn green" data-buy-item="${it.id}" ${profile.coins < it.price ? "disabled" : ""}>+${it.price}💰</button>
            </div>
          </div>`;
      }
    }

    const renderShopTile = (entry) => {
      const isSel = selShop?.key === entry.key;
      if (entry.kind === "gear") {
        const g = entry.g;
        const tc = TIER_COLORS[g.tier] || TIER_COLORS[1];
        const elObj = g.element ? ELEMENTS[g.element] : null;
        const owned = Object.hasOwn(profile.ownedGear, g.id);
        const subTxt = g.bossOnly ? (g.atk ? `ATK+${g.atk}` : g.hp ? `HP+${g.hp}` : `PWR+${g.power || 0}`) : entry.isV2 ? "🔒 V2" : owned ? "มีแล้ว" : `${g.price}💰`;
        return `<button type="button" class="aa-item-tile ${isSel ? "selected" : ""} ${entry.isV2 ? "v2-locked" : ""}" style="border-color:${isSel ? "#fde047" : (elObj?.color || tc.border)};" data-sel-shop="${entry.key}" title="${esc(g.name)}">
          ${elObj ? `<span class="aa-tile-tl">${elObj.icon}</span>` : ""}
          ${g.bossOnly ? `<span class="aa-tile-tr">👑</span>` : owned ? `<span class="aa-tile-tr eq">✓</span>` : ""}
          <img src="${esc(g.img)}" alt="">
          <div class="aa-item-tile-name" style="color:${tc.text};">${esc(g.name)}</div>
          <div class="aa-item-tile-sub">${subTxt}</div>
        </button>`;
      }
      if (entry.kind === "stone") {
        const s = entry.s;
        const owned = profile.ownedStones.includes(s.element);
        return `<button type="button" class="aa-item-tile ${isSel ? "selected" : ""}" data-sel-shop="${entry.key}">
          ${owned ? `<span class="aa-tile-tr eq">✓</span>` : ""}
          <img src="${esc(s.img)}" alt="">
          <div class="aa-item-tile-name" style="color:#fde68a;">${esc(s.name)}</div>
          <div class="aa-item-tile-sub">${owned ? "มีแล้ว" : `${s.price}💰`}</div>
        </button>`;
      }
      if (entry.kind === "book") {
        const it = entry.it;
        return `<button type="button" class="aa-item-tile ${isSel ? "selected" : ""}" data-sel-shop="${entry.key}">
          <img src="${esc(it.img)}" alt="">
          <div class="aa-item-tile-name" style="color:#fde68a;">${esc(it.name)}</div>
          <div class="aa-item-tile-sub">${it.price}💰</div>
        </button>`;
      }
      const it = entry.it;
      const qty = profile.items[it.id] || 0;
      const isQ = profile.quickItem === it.id;
      return `<button type="button" class="aa-item-tile ${isSel ? "selected" : ""} ${isQ ? "equipped" : ""}" data-sel-shop="${entry.key}">
        ${qty > 0 ? `<span class="aa-tile-tr ${isQ ? "eq" : ""}">×${qty}</span>` : ""}
        <img src="${esc(it.img)}" alt="">
        <div class="aa-item-tile-name" style="color:#fde68a;">${esc(it.name)}</div>
        <div class="aa-item-tile-sub">${it.price}💰</div>
      </button>`;
    };

    bodyHtml = `
      <div class="aa-prep-fixed">
        <div class="aa-subtabs-row">
          <div class="aa-subtabs">
            ${[["gear", "⚔️ อุปกรณ์"], ["stones", "💎 หินธาตุ"], ["pets", "🐾 สัตว์เลี้ยง"], ["items", "🧪 ไอเทม"]].map(([k, lbl]) => `
              <button type="button" class="aa-subtab ${shopSub === k ? "active" : ""}" data-ssub="${k}">${lbl}</button>
            `).join("")}
          </div>
          ${currencyHtml}
        </div>
        ${shopDetailHtml}
      </div>
      <div class="aa-prep-scroll">
        <div class="aa-item-grid">${shopEntries.map(renderShopTile).join("")}</div>
        ${bossEntries.length ? `
          <div class="aa-section-sep">${shopSub === "pets" ? "🐾 เพื่อนผู้พิทักษ์สายธาตุ (ซื้อที่สหกรณ์ · ตีบวกได้ในกระเป๋านักเรียน · ไม่ดรอปจากมอน)" : "👑 ตัวอย่างอุปกรณ์ตำนานสายธาตุ (ดรอปจากล่าบอส Lv.10+)"}</div>
          <div class="aa-item-grid">${bossEntries.map(renderShopTile).join("")}</div>
        ` : ""}
      </div>
    `;
  }

  const statDiff = (curVal, nextVal, unit = "") => {
    if (!previewSt || nextVal == null) return "";
    const d = Math.round(nextVal - curVal);
    if (d > 0) return `<span class="aa-diff-up">▲+${d}${unit}</span>`;
    if (d < 0) return `<span class="aa-diff-dn">▼${d}${unit}</span>`;
    return "";
  };

  const atkLn = LINES[st.atkLine] || LINES.normal;
  const defLn = LINES[st.defLine] || LINES.normal;
  const atkEl = ELEMENTS[st.atkElement] || ELEMENTS[""];
  const defEl = ELEMENTS[st.defElement] || ELEMENTS[""];

  root.innerHTML = `
    <div class="aa-outer">
      <div class="aa-stage">
        <img class="aa-bg" src="${STAGE_BGS[2]}" alt="">
        <div class="aa-prep-wrap">
          <aside class="aa-prep-left" data-ui-win="lobby">
            <div style="text-align:center;">
              <div class="aa-mode-ribbon">
                <span>${modeInfo.icon} ${modeInfo.name}</span>
                <span class="aa-mode-ribbon-sub">${selectedMode === "boss" ? `Lv.${profile.bossLevel}` : (selectedMode === "pvp" ? "1v1" : `Best W${profile.bestWave[selectedMode] || 0}`)}</span>
              </div>
            </div>
            <div class="aa-hero-stage">
              <img src="${esc(cls.portrait)}" alt="${esc(cls.name)}">
            </div>
            <div style="text-align:center;margin-top:4px;">
              <div style="font-size:13px;font-weight:900;color:#fef3c7;">${cls.icon} ${cls.name} · ${esc(profile.name)}</div>
              <div style="font-size:10px;color:#fde68a;">${esc(getHeroTitle())}</div>
              <div style="font-size:10px;color:#cbd5e1;margin-top:2px;">🛡️ ${esc(gObj.name)}</div>
            </div>
            <div class="aa-stat-grid">
              <div class="aa-stat-box"><span>HP</span><span class="aa-stat-val"><b style="color:#4ade80;">${st.maxHp}</b>${statDiff(st.maxHp, previewSt?.maxHp)}</span></div>
              <div class="aa-stat-box"><span>SP</span><span class="aa-stat-val"><b style="color:#38bdf8;">${st.maxSp}</b>${statDiff(st.maxSp, previewSt?.maxSp)}</span></div>
              <div class="aa-stat-box"><span>ATK</span><span class="aa-stat-val"><b style="color:#fb923c;">${st.atk}</b>${statDiff(st.atk, previewSt?.atk)}</span></div>
              <div class="aa-stat-box"><span>DEF</span><span class="aa-stat-val"><b style="color:#e2e8f0;">${st.def}</b>${statDiff(st.def, previewSt?.def)}</span></div>
              <div class="aa-stat-box"><span>SPD</span><span class="aa-stat-val"><b>${st.speed}</b>${statDiff(st.speed, previewSt?.speed)}</span></div>
              <div class="aa-stat-box"><span>CRIT</span><span class="aa-stat-val"><b style="color:#facc15;">${Math.round(st.crit * 100)}%</b>${statDiff(Math.round(st.crit * 100), previewSt ? Math.round(previewSt.crit * 100) : null, "%")}</span></div>
            </div>
            <div style="font-size:10px;color:#cbd5e1;margin-top:5px;text-align:center;">
              โจมตี: <b style="color:${atkLn.color};">${atkLn.icon}${atkLn.name}</b> ${atkEl.icon} ·
              ป้องกัน: <b style="color:${defLn.color};">${defLn.icon}${defLn.name}</b> ${defEl.icon}
              ${st.setLine ? `<br><span style="color:#fde047;">★ ครบเซ็ต ${LINES[st.setLine].name}!</span>` : ""}
            </div>
            <div class="aa-equip-strip">
              ${slotIcon("weapon")}${slotIcon("armor")}${slotIcon("boots")}${slotIcon("pet")}
            </div>
            ${renderRadarSvg(st)}
          </aside>

          <section class="aa-prep-right" data-ui-win="shop">
            <div class="aa-prep-tabs">
              <button type="button" class="aa-prep-tab ${prepTab === "hero" ? "active" : ""}" data-ptab="hero">👤 ฮีโร่ & ผู้พิทักษ์</button>
              <button type="button" class="aa-prep-tab ${prepTab === "gear" ? "active" : ""}" data-ptab="gear">🎒 กระเป๋านักเรียน${showDot ? `<span class="aa-dot-badge"></span>` : ""}</button>
              <button type="button" class="aa-prep-tab ${prepTab === "shop" ? "active" : ""}" data-ptab="shop">🏪 สหกรณ์</button>
            </div>
            <div class="aa-prep-body">${bodyHtml}</div>
            <div class="aa-prep-foot">
              <button type="button" id="aa-prep-back" class="aa-img-btn aa-btn-back" style="width:94px;height:32px;font-size:11px;" title="เปลี่ยนโหมด">เปลี่ยนโหมด</button>
              <button type="button" id="aa-btn-fight" class="aa-img-btn aa-btn-green" style="height:34px;padding:0 20px;font-size:13px;" data-ui-btn="btnPlayGame">
                ▶ เริ่ม${modeInfo.name}!
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll("[data-ptab]").forEach((b) => {
    b.onclick = () => { prepTab = b.dataset.ptab; renderPrepHub(); };
  });
  root.querySelectorAll("[data-jump-slot]").forEach((el) => {
    el.onclick = () => { prepTab = "gear"; gearSub = el.dataset.jumpSlot; renderPrepHub(); };
  });
  root.querySelectorAll("[data-gsub]").forEach((b) => {
    b.onclick = () => { gearSub = b.dataset.gsub; selectedBagUid = ""; renderPrepHub(); };
  });
  root.querySelectorAll("[data-ssub]").forEach((b) => {
    b.onclick = () => { shopSub = b.dataset.ssub; selectedShopKey = ""; renderPrepHub(); };
  });
  root.querySelectorAll("[data-sel-bag]").forEach((b) => {
    b.onclick = () => { selectedBagUid = b.dataset.selBag; renderPrepHub(); };
  });
  root.querySelectorAll("[data-sel-shop]").forEach((b) => {
    b.onclick = () => { selectedShopKey = b.dataset.selShop; renderPrepHub(); };
  });
  root.querySelectorAll("[data-pick-cls]").forEach((b) => {
    b.onclick = () => {
      if (profile.lockedHero) { showToast("🔒 ล็อกแล้ว — เปลี่ยนฮีโร่ไม่ได้"); return; }
      const next = b.dataset.pickCls;
      profile.heroClass = next;
      const curInst = getEquippedInst("weapon");
      const curW = curInst ? getGearById(curInst.id) : null;
      if (!curW || (curW.cls && curW.cls !== next)) {
        const own = (profile.gearBag || []).find((x) => {
          const g = getGearById(x.id);
          return g && g.slot === "weapon" && g.cls === next;
        });
        if (own) profile.equipped.weapon = own.uid;
      }
      saveProfile();
      renderPrepHub();
    };
  });
  root.querySelector("#btn-guard-up-inline")?.addEventListener("click", () => {
    const curLv = profile.guardianLevel || 1;
    if (curLv >= 5) { showToast("ครูผู้พิทักษ์เลเวลสูงสุดแล้ว!"); return; }
    const bestW = getBestWaveEver();
    if (bestW < 10) {
      showToast(`🔒 ต้องเล่นถึงเวฟ 10 ขึ้นไปก่อนจึงจะตีบวกสกิลครูได้ (ตอนนี้สูงสุดเวฟ ${bestW})`);
      return;
    }
    const costTable = [0, 2500, 5500, 11000, 22000];
    const rateTable = [100, 60, 40, 25, 15];
    const cost = costTable[curLv] || 22000;
    const rate = rateTable[curLv] || 15;
    showConfirmModal({
      icon: "./assets/items/guardian-book-upgrade.png",
      title: `ตีบวกสกิลครูผู้พิทักษ์ Lv.${curLv} → Lv.${curLv + 1}`,
      desc: `พลังโจมตีครูทั้งฉากจะแรงขึ้นอย่างมาก!<br>ค่าใช้จ่าย: <b style="color:#fde047;">💰 ${cost.toLocaleString()}</b> · โอกาสสำเร็จ: <b style="color:#f87171;">${rate}%</b><br>ต้องการดำเนินการตีบวกหรือไม่?`,
      okText: `ตีบวก (💰${cost.toLocaleString()})`,
      onConfirm: () => {
        if (profile.coins < cost) { showToast(`เหรียญไม่พอ (ต้องใช้ 💰${cost.toLocaleString()})`); return; }
        profile.coins -= cost;
        if (Math.random() * 100 < rate) {
          profile.guardianLevel = curLv + 1;
          saveProfile();
          showToast(`✨ ตีบวกสำเร็จ! ครูผู้พิทักษ์เลื่อนเป็น Lv.${profile.guardianLevel}!`);
        } else {
          saveProfile();
          showToast(`💥 ตีบวกล้มเหลว! (โอกาส ${rate}%) ลองใหม่อีกครั้ง`);
        }
        renderPrepHub();
      },
    });
  });
  root.querySelector("#btn-guard-swap-inline")?.addEventListener("click", () => {
    if (!profile.lockedHero || profile.guardianSwapReady) {
      showToast("✨ ตอนนี้สามารถกดเลือกเปลี่ยนครูผู้พิทักษ์จากการ์ดด้านล่างได้เลยครับ!");
      return;
    }
    const bestW = getBestWaveEver();
    if (bestW < 20) {
      showToast(`🔒 ต้องเล่นถึงเวฟ 20 ขึ้นไปก่อนจึงจะเปลี่ยนครูผู้พิทักษ์ได้ (ตอนนี้สูงสุดเวฟ ${bestW})`);
      return;
    }
    const cost = 4500;
    showConfirmModal({
      icon: "./assets/items/guardian-scroll-swap.png",
      title: "เปลี่ยนครูผู้พิทักษ์",
      desc: `ใช้ม้วนคัมภีร์ปลดล็อกสิทธิ์เลือกครูผู้พิทักษ์ใหม่ 1 ครั้ง<br>ค่าใช้จ่าย: <b style="color:#fde047;">💰 ${cost.toLocaleString()}</b><br>ต้องการปลดล็อกสิทธิ์เปลี่ยนครูหรือไม่?`,
      okText: `ยืนยัน (💰${cost.toLocaleString()})`,
      onConfirm: () => {
        if (profile.coins < cost) { showToast(`เหรียญไม่พอ (ต้องใช้ 💰${cost.toLocaleString()})`); return; }
        profile.coins -= cost;
        profile.guardianSwapReady = true;
        saveProfile();
        showToast("📜 ปลดล็อกสิทธิ์เปลี่ยนครูแล้ว! กดเลือกครูที่ต้องการได้เลย");
        renderPrepHub();
      },
    });
  });
  root.querySelectorAll("[data-pick-guard]").forEach((b) => {
    b.onclick = () => {
      if (profile.lockedHero && !profile.guardianSwapReady) {
        showToast("🔒 ต้องใช้หนังสือเปลี่ยนผู้พิทักษ์จากสหกรณ์ก่อน");
        return;
      }
      profile.guardianId = b.dataset.pickGuard;
      if (profile.guardianSwapReady) {
        profile.guardianSwapReady = false;
        showToast("📖 เปลี่ยนครูผู้พิทักษ์เรียบร้อย!");
      }
      saveProfile();
      renderPrepHub();
    };
  });
  root.querySelectorAll("[data-wstone]").forEach((b) => {
    b.onclick = () => { profile.weaponStone = b.dataset.wstone; saveProfile(); renderPrepHub(); };
  });
  root.querySelectorAll("[data-astone]").forEach((b) => {
    b.onclick = () => { profile.armorStone = b.dataset.astone; saveProfile(); renderPrepHub(); };
  });
  root.querySelectorAll("[data-eq-uid]").forEach((b) => {
    b.onclick = () => {
      const inst = (profile.gearBag || []).find((x) => x.uid === b.dataset.eqUid);
      const g = inst ? getGearById(inst.id) : null;
      if (!inst || !g) return;
      profile.equipped[g.slot] = inst.uid;
      saveProfile();
      renderPrepHub();
    };
  });
  root.querySelectorAll("[data-sell-id]").forEach((b) => {
    b.onclick = () => {
      const gId = b.dataset.sellId;
      const g = getGearById(gId);
      if (!g) return;
      const eqSet = new Set(Object.values(profile.equipped || {}));
      // Sort lowest-level unequipped copies first so player's best upgraded piece is protected!
      const sellable = (profile.gearBag || [])
        .filter((x) => x.id === gId && !eqSet.has(x.uid))
        .sort((a, b2) => (a.lv || 0) - (b2.lv || 0));
      if (!sellable.length) return;

      const execSell = (qty) => {
        const take = sellable.slice(0, Math.max(1, Math.min(qty, sellable.length)));
        const uidSet = new Set(take.map((x) => x.uid));
        let totalVal = 0;
        for (const item of take) totalVal += getSalvageValue(g, item.lv || 0);
        profile.gearBag = (profile.gearBag || []).filter((x) => !uidSet.has(x.uid));
        profile.coins += totalVal;
        saveProfile();
        showToast(`💰 ขาย ${g.name} ×${take.length} ชิ้น ได้ +${totalVal.toLocaleString()} เหรียญ`);
        renderPrepHub();
      };

      if (sellable.length === 1) {
        execSell(1);
        return;
      }

      // Multi-quantity Sell Modal
      root.querySelector("#aa-confirm-modal")?.remove();
      const maxQ = sellable.length;
      let curQ = maxQ;
      const calcVal = (n) => sellable.slice(0, n).reduce((s, it) => s + getSalvageValue(g, it.lv || 0), 0);
      const wrap = document.createElement("div");
      wrap.id = "aa-confirm-modal";
      wrap.className = "aa-confirm-overlay";
      wrap.innerHTML = `
        <div class="aa-confirm-box">
          <img class="aa-confirm-ico" src="${esc(g.img)}" alt="">
          <div class="aa-confirm-title">ขาย ${esc(g.name)}</div>
          <div class="aa-confirm-desc">มีจำนวนที่ขายได้ทั้งหมด <b style="color:#7dd3fc;">${maxQ} ชิ้น</b> (เลือกจำนวนที่ต้องการขาย)</div>
          <div class="aa-sell-qty-row">
            <button type="button" class="aa-sell-step" id="sell-dec">−</button>
            <div style="min-width:110px;text-align:center;">
              <div id="sell-qty-lbl" style="font-size:18px;font-weight:900;color:#fde047;">${curQ} ชิ้น</div>
              <div id="sell-val-lbl" style="font-size:12px;font-weight:800;color:#4ade80;">+${calcVal(curQ).toLocaleString()} 💰</div>
            </div>
            <button type="button" class="aa-sell-step" id="sell-inc">+</button>
          </div>
          <input type="range" id="sell-range" min="1" max="${maxQ}" value="${curQ}" style="width:100%;accent-color:#f59e0b;margin-bottom:10px;">
          <div class="aa-confirm-btns">
            <button type="button" class="aa-act-btn purple" id="aa-cfm-no">ยกเลิก</button>
            <button type="button" class="aa-act-btn green" id="aa-cfm-yes">ขาย ${curQ} ชิ้น</button>
          </div>
        </div>
      `;
      const syncModal = () => {
        wrap.querySelector("#sell-qty-lbl").textContent = `${curQ} ชิ้น`;
        wrap.querySelector("#sell-val-lbl").textContent = `+${calcVal(curQ).toLocaleString()} 💰`;
        wrap.querySelector("#sell-range").value = String(curQ);
        wrap.querySelector("#aa-cfm-yes").textContent = `ขาย ${curQ} ชิ้น`;
      };
      wrap.querySelector("#sell-dec").onclick = () => { curQ = Math.max(1, curQ - 1); syncModal(); };
      wrap.querySelector("#sell-inc").onclick = () => { curQ = Math.min(maxQ, curQ + 1); syncModal(); };
      wrap.querySelector("#sell-range").oninput = (ev) => { curQ = Number(ev.target.value) || 1; syncModal(); };
      wrap.querySelector("#aa-cfm-no").onclick = () => wrap.remove();
      wrap.querySelector("#aa-cfm-yes").onclick = () => { wrap.remove(); execSell(curQ); };
      (root.querySelector(".aa-stage") || root).appendChild(wrap);
    };
  });
  root.querySelectorAll("[data-up-uid]").forEach((b) => {
    b.onclick = () => {
      const inst = (profile.gearBag || []).find((x) => x.uid === b.dataset.upUid);
      const g = inst ? getGearById(inst.id) : null;
      if (!inst || !g) return;
      const lv = inst.lv || 0;
      if (lv >= MAX_UPGRADE) return;
      const cost = getUpgradeCost(g, lv);
      const useTicket = b.dataset.useTicket === "1";
      if (useTicket && profile.tickets <= 0) return;
      if (!useTicket && profile.coins < cost) return;
      if (useTicket) profile.tickets--;
      else profile.coins -= cost;
      const ok = Math.random() * 100 < UPGRADE_RATES[lv];
      if (ok) {
        inst.lv = lv + 1;
        showToast(`✅ ตีบวก ${g.name} สำเร็จ +${lv + 1}!`);
      } else {
        showToast(`⚠️ ตีบวกพลาด — ระดับ +${lv} คงเดิม`);
      }
      saveProfile();
      renderPrepHub();
    };
  });
  root.querySelectorAll("[data-buy-gear]").forEach((b) => {
    b.onclick = () => {
      const g = getGearById(b.dataset.buyGear);
      if (!g) return;
      if (g.bossOnly) { showToast("👑 ชิ้นนี้ดรอปเฉพาะโหมดล่าบอส Lv.10+ เท่านั้น!"); return; }
      if (profile.coins < g.price) return;
      profile.coins -= g.price;
      const inst = createGearInstance(g.id, true);
      if (inst) {
        inst.bought = true;
        profile.gearBag.push(inst);
        profile.ownedGear[g.id] = 0;
        profile.equipped[g.slot] = inst.uid;
      }
      saveProfile();
      const af = inst?.affixes?.length ? ` (✦ ${inst.affixes.map(formatAffix).join(", ")})` : "";
      showToast(`🛍️ ซื้อและสวมใส่ ${g.name}${af}!`);
      renderPrepHub();
    };
  });
  root.querySelectorAll("[data-buy-stone]").forEach((b) => {
    b.onclick = () => {
      const s = STONE_CATALOG.find((x) => x.element === b.dataset.buyStone);
      if (!s || profile.ownedStones.includes(s.element) || profile.coins < s.price) return;
      profile.coins -= s.price;
      profile.ownedStones.push(s.element);
      profile.weaponStone = s.element; // Auto-socket onto weapon for instant convenience!
      saveProfile();
      showToast(`💎 ซื้อและฝัง ${s.name} ที่อาวุธแล้ว!`);
      renderPrepHub();
    };
  });
  root.querySelectorAll("[data-buy-book]").forEach((b) => {
    b.onclick = () => {
      const it = ITEM_CATALOG.find((x) => x.id === b.dataset.buyBook);
      if (!it || profile.coins < it.price) return;
      if (it.guardianUp) {
        if ((profile.guardianLevel || 1) >= 10) return;
        profile.coins -= it.price;
        profile.guardianLevel = (profile.guardianLevel || 1) + 1;
        saveProfile();
        showToast(`📚 เพิ่มสกิลครูเป็น Lv.${profile.guardianLevel}! (แรงขึ้น +${(profile.guardianLevel - 1) * 15}%)`);
        renderPrepHub();
      } else if (it.guardianSwap) {
        if (profile.guardianSwapReady) return;
        profile.coins -= it.price;
        profile.guardianSwapReady = true;
        saveProfile();
        showToast("📖 เปิดสิทธิ์เปลี่ยนครูผู้พิทักษ์แล้ว! ไปเลือกที่แท็บ ฮีโร่ & ผู้พิทักษ์");
        renderPrepHub();
      }
    };
  });
  root.querySelectorAll("[data-buy-item]").forEach((b) => {
    b.onclick = () => {
      const it = ITEM_CATALOG.find((x) => x.id === b.dataset.buyItem);
      if (!it || profile.coins < it.price) return;
      profile.coins -= it.price;
      profile.items[it.id] = (profile.items[it.id] || 0) + 1;
      profile.quickItem = it.id;
      saveProfile();
      renderPrepHub();
    };
  });
  root.querySelectorAll("[data-set-quick]").forEach((b) => {
    b.onclick = () => { profile.quickItem = b.dataset.setQuick; saveProfile(); renderPrepHub(); };
  });
  root.querySelectorAll("[data-set-quick2]").forEach((b) => {
    b.onclick = () => { profile.quickItem2 = b.dataset.setQuick2; saveProfile(); renderPrepHub(); };
  });
  root.querySelector("#aa-prep-back").onclick = renderModeSelect;
  root.querySelector("#aa-btn-fight").onclick = async () => {
    if (roomMgr.getCode() && roomMgr.getIsHost()) {
      try { await roomMgr.startGame(); } catch {}
    }
    startArena(selectedMode);
  };
}

/* ==================== SCREEN 4: REAL-TIME 2.5D ACTION ARENA ==================== */
function startArena(mode) {
  stopLoop();
  tryFullscreen(false);
  if (!profile.lockedHero) {
    profile.lockedHero = true;
    saveProfile();
  }
  const hStats = computeHeroStats();
  const guardian = getGuardianById(profile.guardianId);
  const initStage = pickRandomStage("");
  const initFg = ENABLE_FOREGROUND ? pickRandomForeground("") : "";
  const startBg = initStage.src;
  const initWeather = FORCE_WEATHER
    ? (WEATHER_LIST.find((w) => w.id === FORCE_WEATHER) || WEATHER_LIST[0])
    : WEATHER_LIST[0];

  const startWave = (mode === "solo" || mode === "coop") ? Math.max(1, profile.savedWave?.[mode] || 1) : 1;
  if (roomMgr.getCode()) roomMgr.setFastPoll(true);
  const processedHits = new Set();
  let worldSyncTimer = 0;

  root.innerHTML = `
    <div class="aa-outer">
      <div class="aa-stage" id="aa-arena-stage">
        <img class="aa-bg" id="aa-arena-bg" src="${startBg}" alt="">
        <canvas class="aa-canvas" id="aa-canvas" width="${ARENA_W}" height="${ARENA_H}"></canvas>
        <div class="aa-weather-layer" id="aa-weather-layer"></div>
        <div class="aa-weather-layer aa-weather-far" id="aa-weather-layer-2"></div>
        ${ENABLE_FOREGROUND ? `<img class="aa-fg-layer" id="aa-fg-layer" src="${initFg}" alt="">` : ""}
        <div class="aa-night-veil" id="aa-night-veil"></div>

        <!-- Top-Left Hero HUD (Real HTML/DOM + bar-dark.png) -->
        <div class="aa-hud-tl">
          <img class="aa-hud-avatar" src="${esc(hStats.cls.portrait)}" alt="">
          <div class="aa-hud-bars">
            <div class="aa-hud-name">${hStats.cls.icon} Lv.<span id="hud-lv-txt">${profile.level || 1}</span> ${esc(profile.name)} ${LINES[hStats.atkLine].icon}${ELEMENTS[hStats.atkElement].icon} <span class="aa-hud-title" id="hud-hero-title">[${esc(getHeroTitle())}]</span></div>
            <div class="aa-bar"><div class="aa-bar-fill aa-bar-hp" id="hud-hp-fill" style="width:100%"></div><div class="aa-bar-txt" id="hud-hp-txt">${hStats.maxHp}/${hStats.maxHp}</div></div>
            <div class="aa-bar"><div class="aa-bar-fill aa-bar-sp" id="hud-sp-fill" style="width:100%"></div><div class="aa-bar-txt" id="hud-sp-txt">${hStats.maxSp}/${hStats.maxSp}</div></div>
            <div class="aa-bar" style="height:5px;"><div class="aa-bar-fill aa-bar-exp" id="hud-exp-fill" style="width:0%"></div></div>
          </div>
        </div>

        <!-- Top-Center Wave Pill -->
        <div class="aa-hud-topcenter">
          <div class="aa-wave-pill" id="hud-wave-pill">${mode === "boss" ? `👑 ล่าบอส Lv.${profile.bossLevel}` : mode === "pvp" ? "🆚 PVP" : `♾️ LV.${startWave} · 0/${getWaveGoal(startWave)}`}</div>
        </div>
        <!-- Bottom-Center Boss HP Bar (clears top-left HUD, leaves room between joystick & right buttons) -->
        <div class="aa-boss-bar-wrap" id="hud-boss-wrap" style="display:none;">
          <div style="display:flex;justify-content:space-between;font-size:10px;font-weight:900;color:#fecaca;margin-bottom:2px;text-shadow:0 1px 4px #000;">
            <span id="hud-boss-name">บอส</span><span id="hud-boss-hp-txt"></span>
          </div>
          <div class="aa-bar"><div class="aa-bar-fill aa-bar-boss" id="hud-boss-fill" style="width:100%"></div></div>
        </div>

        <!-- Top-Right Coins + Exit -->
        <div class="aa-hud-tr">
          <span class="aa-pill-money" id="hud-run-coins">💰 0</span>
          <span class="aa-pill-money aa-pill-ticket" style="color:#e0f2fe;" id="hud-time-badge">☀️</span>
          <button type="button" id="aa-btn-exit" class="aa-img-btn aa-btn-exit" style="width:76px;height:30px;" title="ออกกลับสหกรณ์">ออก</button>
        </div>
        <div class="aa-status-bar" id="aa-status-bar"></div>

        <!-- Non-blocking Wave Banner -->
        <div class="aa-boss-flash" id="aa-boss-flash"></div>
        <div class="aa-luangta-fx" id="aa-luangta-fx">
          <img src="./assets/items/luangta-mahadeaw.png" alt="หลวงตามหาเดียว">
          <div class="aa-luangta-txt">🙏 หลวงตามหาเดียวได้คุ้มครอง ${esc(profile.name)} แล้ว</div>
        </div>
        <div class="aa-wave-banner" id="aa-wave-banner">WAVE 1</div>

        <!-- Virtual Joystick Left (Real joy.webp + thumb.webp) -->
        <div class="aa-joy-zone" id="aa-joy">
          <img class="aa-joy-base" src="./assets/ui/joy.webp" alt="">
          <img class="aa-joy-thumb" id="aa-joy-thumb" src="./assets/ui/thumb.webp" alt="">
        </div>

        <!-- Right Action Controls (Real attack/jump/stand/dash-btn/pet/item assets!) -->
        <div class="aa-act-zone">
          <button type="button" class="aa-ctrl-btn aa-btn-attack" id="btn-act-atk" aria-label="โจมตี/ชาร์จ">
            <svg class="aa-charge-ring" id="aa-charge-ring" viewBox="0 0 100 100" aria-hidden="true">
              <circle class="aa-charge-track" cx="50" cy="50" r="46"></circle>
              <circle class="aa-charge-fill" id="aa-charge-fill" cx="50" cy="50" r="46"></circle>
            </svg>
            <img src="./assets/ui/attack.webp" alt="Attack">
          </button>
          <button type="button" class="aa-ctrl-btn aa-btn-dash" id="btn-act-dash" aria-label="Dash">
            <img src="./assets/ui/dash-btn.png" alt="Dash">
            <div class="aa-cd-mask" id="cd-dash" style="display:none;"></div>
          </button>
          <button type="button" class="aa-ctrl-btn aa-btn-jump" id="btn-act-jump" aria-label="Jump">
            <img src="./assets/ui/jump.webp" alt="Jump">
            <div class="aa-cd-mask" id="cd-jump" style="display:none;"></div>
          </button>
          <button type="button" class="aa-ctrl-btn aa-btn-stand" id="btn-act-stand" aria-label="ผู้พิทักษ์">
            <img src="${esc(guardian.portrait || "./assets/ui/stand.webp")}" alt="${esc(guardian.name)}">
            <div class="aa-cd-mask" id="cd-stand" style="display:none;"></div>
          </button>
          <button type="button" class="aa-ctrl-btn aa-btn-pet" id="btn-act-pet" aria-label="สัตว์เลี้ยง" style="display:none;">
            <img src="${esc(hStats.pet?.img || "./assets/ui/btn20/pet.png")}" alt="Pet">
            <div class="aa-cd-mask" id="cd-pet" style="display:none;"></div>
          </button>
          <button type="button" class="aa-ctrl-btn aa-btn-item" id="btn-act-item" aria-label="ไอเทมช่อง 1">
            <img src="${esc(ITEM_CATALOG.find((x) => x.id === profile.quickItem)?.img || "./assets/items/school-milk.png")}" alt="Item 1">
            <span class="aa-mini-label" id="hud-item-qty">×${profile.items[profile.quickItem] || 0}</span>
          </button>
          <button type="button" class="aa-ctrl-btn aa-btn-item2" id="btn-act-item2" aria-label="ไอเทมช่อง 2">
            <img src="${esc(ITEM_CATALOG.find((x) => x.id === profile.quickItem2)?.img || "./assets/items/energy-drink.png")}" alt="Item 2">
            <span class="aa-mini-label" id="hud-item2-qty">×${profile.items[profile.quickItem2] || 0}</span>
          </button>
          <button type="button" class="aa-ctrl-btn aa-btn-luangta" id="btn-act-luangta" aria-label="หลวงตามหาเดียว">
            <img src="./assets/items/luangta-mahadeaw.png" alt="หลวงตามหาเดียว">
            <div class="aa-cd-mask" id="cd-luangta" style="display:none;"></div>
          </button>
        </div>
        <div class="aa-ally-hud-list" id="aa-ally-hud-list"></div>
        ${(mode === "coop" && (coopTeamSize > 1 || Boolean(roomMgr.getCode()))) || (mode === "boss" && (bossTeamSize > 1 || Boolean(roomMgr.getCode()))) || (mode === "pvp" && pvpAllyCount > 1) ? `
          <button type="button" class="aa-rally-btn" id="btn-act-rally" aria-label="รวมพล">
            <img src="./assets/ui/school-pack/med-green-1.png" alt="รวมพล">
            <span class="aa-rally-txt" id="aa-rally-txt">รวมพล</span>
          </button>
        ` : ""}
        <div class="aa-stage-trans" id="aa-stage-trans"><div class="aa-stage-trans-txt" id="aa-stage-trans-txt"></div></div>
        <div class="aa-flag-arrow" id="aa-flag-arrow" style="display:none;">
          <span class="aa-flag-arrow-dir" id="aa-flag-arrow-dir">➤</span>
          <span class="aa-flag-arrow-dist" id="aa-flag-arrow-dist">🚩</span>
        </div>
        <div class="aa-loader" id="aa-loader">
          <div class="aa-skel-row">
            <div class="aa-skel-card"></div>
            <div class="aa-skel-card"></div>
            <div class="aa-skel-card"></div>
          </div>
          <div class="aa-loader-track"><div class="aa-loader-bar" id="aa-loader-bar"></div></div>
          <div class="aa-loader-txt" id="aa-loader-txt">กำลังเตรียมตัวละครและฉาก... 0%</div>
        </div>
      </div>
    </div>
  `;

  const canvas = root.querySelector("#aa-canvas");
  const ctx = canvas.getContext("2d");
  // Offscreen canvas for smooth radial light / darkness overlay
  const lightCanvas = document.createElement("canvas");
  lightCanvas.width = ARENA_W;
  lightCanvas.height = ARENA_H;
  const lightCtx = lightCanvas.getContext("2d");
  let lastLightX = -9999, lastLightY = -9999, lastLightR = -1, lastLightNight = null, lastLightBlind = null;
  let bgPattern = null;
  let bgPatternSrc = "";

  const hero = {
    x: mode === "pvp" ? WORLD_W / 2 - 220 : WORLD_W / 2,
    y: Math.round((WALK_TOP + WALK_BOTTOM) / 2),
    z: 0,
    vz: 0,
    vx: 0,
    vy: 0,
    facing: 1,
    hp: hStats.maxHp,
    maxHp: hStats.maxHp,
    sp: hStats.maxSp,
    maxSp: hStats.maxSp,
    atk: hStats.atk,
    def: hStats.def,
    speed: hStats.speed,
    crit: hStats.crit,
    atkRange: hStats.atkRange,
    visionRadius: hStats.visionRadius,
    hpRegen: hStats.hpRegen,
    spRegen: hStats.spRegen || 3.8,
    lifesteal: hStats.lifesteal || 0,
    expMult: hStats.expMult || 1.0,
    atkLine: hStats.atkLine,
    defLine: hStats.defLine,
    atkElement: hStats.atkElement,
    defElement: hStats.defElement,
    cls: hStats.cls,
    sheet: null,
    state: "idle",
    stateTimer: 0,
    animT: 0,
    atkCd: 0,
    dashCd: 0,
    dashCharges: 2,
    dashGap: 0,
    beamLockTimer: 0,
    dashTime: 0,
    dashDirX: 1,
    dashDirY: 0,
    jumpCd: 0,
    standCd: 0,
    petCd: 0,
    luangtaCd: 0,
    invuln: 0,
    atkBuffTimer: 0,
    defBuffTimer: 0,
    spdBuffTimer: 0,
    critBuffTimer: 0,
    coinBuffTimer: 0,
    regenBuffTimer: 0,
    regenTick: 0,
    blindTimer: 0,
    stunTimer: 0,
    chargeHold: 0,
    isCharging: false,
  };

  battle = {
    mode,
    wave: startWave,
    running: true,
    isNight: false,
    weather: initWeather,
    bgSrc: initStage.src,
    bgIsOutdoor: initStage.isOutdoor,
    bgFlipX: initStage.flipX,
    bgFlipY: initStage.flipY,
    fgSrc: initFg,
    hero,
    guardian,
    guardianFx: null,
    ally: null,
    allies: [],
    petUnit: hStats.pet ? {
      x: hero.x - 62,
      y: hero.y + 18,
      facing: 1,
      img: loadSimpleImg(hStats.pet.img),
      sheet: null,
      state: "idle",
      _lastState: "idle",
      name: hStats.pet.name,
      lv: getEquippedInst("pet")?.lv || 0,
      atkCd: 0.9,
      spiritCd: 3.0,
      atkAnim: 0,
      skillAnim: 0,
      moving: false,
      hurtTimer: 0,
      animT: 0,
      vx: 0,
      vy: 0,
    } : null,
    petFx: null,
    enemies: [],
    projectiles: [],
    chargeBeams: [],
    fxChargeBeamElem: {},
    bossBeams: [],
    telegraphs: [],
    loots: [],
    props: [],
    portal: null,
    waveClearReady: false,
    heavyProps: null,
    liftProps: null,
    popups: [],
    slashFx: [],
    runCoins: 0,
    runTickets: 0,
    runDrops: [],
    kills: 0,
    waveKills: 0,
    score: 0,
    waveClearDelay: 0,
    spawnTimer: 0,
    elapsed: 0,
    nextBossKill: 32,
    dangerTier: startWave,
    // Hit sparks particles & ambient motes
    particles: [],
    motes: Array.from({ length: 28 }, () => ({
      x: Math.random() * ARENA_W,
      y: Math.random() * ARENA_H,
      vx: -18 - Math.random() * 28,
      vy: 14 + Math.random() * 22,
      r: 1.5 + Math.random() * 2.5,
      a: 0.25 + Math.random() * 0.45,
    })),
    bannerTimer: 0,
    statusTimers: {},
    lastStatusKey: "",
    lightScale: 0.46,
    introRevealTimer: 1.65,
    stageTrans: null,
    keys: {},
    joyX: 0,
    joyY: 0,
    lastTs: performance.now(),
    hitstop: 0,
    shake: 0,
  };

  // Priority Queue: 1) Stage Background -> 2) Hero -> 3) First 3 Wave-1 Mobs (+ basic attack FX)!
  const preloadBgPromise = new Promise((res) => {
    const im = loadSimpleImg(battle.bgSrc);
    if (!im || im.complete) { res(); return; }
    im.addEventListener("load", () => res(), { once: true });
    im.addEventListener("error", () => res(), { once: true });
  });
  const bootTasks = [
    preloadBgPromise,
    loadSheet8x10(hero.cls.sheet, hero.cls.bgType, hero.cls.cols || 8).then((s) => { hero.sheet = s; }),
    loadCombatFxGrid("./assets/effects/combat/punch-arc-4x1.png", 4, 1).then((s) => { if (battle) battle.fxPunch = s; }),
    loadCombatFxGrid("./assets/effects/combat/element-proj-4x6.jpg?v=2", 4, 6).then((s) => { if (battle) battle.fxElemProj = s; }),
  ];
  if (hero.cls.id === "archer") bootTasks.push(loadPowerStrip4x1("./assets/effects/combat/archer-arrow-4x1.jpg").then((s) => { if (battle) battle.fxArcherArrow = s; }));
  if (hero.cls.id === "mage") bootTasks.push(loadPowerStrip4x1("./assets/effects/combat/mage-orb-4x1.jpg").then((s) => { if (battle) battle.fxMageOrb = s; }));
  const firstWaveMobs = ENEMY_ROSTER.filter((e) => e?.sheet && e.role === "mob" && e.line === "normal").slice(0, 3);
  for (const eTpl of firstWaveMobs) {
    bootTasks.push(loadSheet8x10(eTpl.sheet, eTpl.bgType || "white", eTpl.cols || 8, eTpl.rows || 10));
  }
  // Stagger all secondary assets in background so hero appears instantly with zero stutter!
  const deferredTasks = [
    () => loadSheet8x10(`./assets/teachers/stands/sheets-8x10/${guardian.file}`, guardian.bgType || "white").then((s) => { if (battle) battle.guardianSheet = s; }),
    () => loadProps5x2("./assets/props/heavy-5x2.png").then((s) => { if (battle) battle.heavyProps = s; }),
    () => loadProps5x2("./assets/props/liftable-5x2.png").then((s) => { if (battle) battle.liftProps = s; }),
    () => loadPowerStrip4x1("./assets/effects/combat/charge-aura-8x1.jpg", 8).then((s) => { if (battle) battle.fxChargeAura = s; }),
    () => loadBeamStrip1xN("./assets/effects/combat/charge-beam-1x6.jpg", 6).then((s) => { if (battle) battle.fxChargeBeam = s; }),
    ...(hero.atkElement ? [() => loadBeamStrip1xN(`./assets/effects/combat/charge-beam-${hero.atkElement}.jpg`, 6).then((s) => { if (battle) battle.fxChargeBeamElem[hero.atkElement] = s; })] : []),
    () => loadPowerStrip4x1("./assets/effects/combat/burst-slash-4x1.jpg", 4).then((s) => { if (battle) battle.fxBurstSlash = s; }),
    () => loadPowerStrip4x1("./assets/effects/combat/victory-flag-4x1.jpg", 4, true).then((s) => { if (battle) battle.fxPortal = s; }),
    () => loadCombatFxGrid("./assets/effects/combat/monster-slash-4x1.jpg", 4, 1).then((s) => { if (battle) battle.fxMonsterSlash = s; }),
    () => loadPowerStrip4x1("./assets/effects/combat/charge-blast-12x1.jpg", 12).then((s) => { if (battle) battle.fxChargeBlast = s; }),
    () => loadPowerStrip4x1("./assets/effects/combat/archer-arrow-4x1.jpg").then((s) => { if (battle) battle.fxArcherArrow = s; }),
    () => loadPowerStrip4x1("./assets/effects/combat/mage-orb-4x1.jpg").then((s) => { if (battle) battle.fxMageOrb = s; }),
  ];
  if (battle.petUnit && hStats.pet?.sheet) {
    deferredTasks.unshift(() => loadSheet8x10(hStats.pet.sheet, hStats.pet.bgType || "black").then((s) => { if (battle?.petUnit) battle.petUnit.sheet = s; }));
  }
  const activeSpirit = hStats.spirit || (hStats.pet?.isSpirit ? hStats.pet : null);
  if (activeSpirit?.spiritFx) {
    deferredTasks.unshift(() => loadPowerStrip4x1(activeSpirit.spiritFx, 4).then((ps) => { if (battle) battle.petSpiritStrip = ps; }));
  }
  if (guardian.powerFx) deferredTasks.push(() => loadPowerStrip4x1(guardian.powerFx).then((ps) => { if (battle) battle.guardianPowerStrip = ps; }));
  for (const eTpl of ENEMY_ROSTER) {
    if (eTpl?.sheet && eTpl.role === "mob" && !firstWaveMobs.includes(eTpl)) {
      deferredTasks.push(() => loadSheet8x10(eTpl.sheet, eTpl.bgType || "white", eTpl.cols || 8, eTpl.rows || 10));
    }
  }
  deferredTasks.forEach((fn, idx) => setTimeout(() => { if (battle) fn(); }, 180 + idx * 120));
  battle.props = generatePropPattern(hero.x, hero.y);
  for (const ae of AURA_ELEMENTS) loadAura6x4(ae);

  // Spawn Online Room Teammates first (if in an online room), then fill remaining slots with AI Allies!
  rallyCd = 0; rallyCount = 0; rallyTriggered = false;
  lastSeenRallyAt = roomMgr.getRoom()?.rallyAt || 0;
  const rmNow = roomMgr.getCode() ? roomMgr.getRoom() : null;
  const myRoomId = roomMgr.getMyId();
  const myRoomTeam = rmNow?.members?.[myRoomId]?.team || "A";
  const remoteMembers = rmNow?.members ? Object.values(rmNow.members).filter((m) => m && m.id !== myRoomId) : [];
  const remoteAllies = mode === "pvp"
    ? remoteMembers.filter((m) => (m.team || "A") === myRoomTeam)
    : remoteMembers;
  for (let i = 0; i < remoteAllies.length; i++) {
    const rmM = remoteAllies[i];
    const allyCls = getClassById(rmM.clsId || "fighter");
    const allyObj = {
      isRemote: true,
      remoteId: rmM.id,
      name: rmM.name || `เพื่อน #${i + 2}`,
      x: rmM.x || (hero.x - 85),
      y: rmM.y || hero.y,
      facing: rmM.facing || 1,
      hp: rmM.hp || rmM.maxHp || 200,
      maxHp: rmM.maxHp || 200,
      atk: hero.atk,
      def: hero.def,
      speed: 220,
      atkRange: allyCls.atkRange,
      cls: allyCls,
      atkCd: 0.5,
      state: rmM.state || "idle",
      animT: 0,
      sheet: null,
    };
    loadSheet8x10(allyCls.sheet, allyCls.bgType, allyCls.cols || 8).then((s) => { allyObj.sheet = s; });
    battle.allies.push(allyObj);
  }
  const desiredAllies = mode === "coop"
    ? Math.max(0, coopTeamSize - 1)
    : mode === "boss"
      ? Math.max(0, bossTeamSize - 1)
      : mode === "pvp"
        ? Math.max(0, pvpAllyCount - 1)
        : 0;
  const aiToSpawn = rmNow ? 0 : Math.max(0, desiredAllies - battle.allies.length);
  for (let i = 0; i < aiToSpawn; i++) {
    const allyCls = HERO_CLASSES[(i + 1) % HERO_CLASSES.length];
    const allyObj = {
      x: hero.x - 85 - (i % 2) * 55,
      y: hero.y + (i - (aiToSpawn - 1) / 2) * 78,
      facing: 1,
      hp: Math.round(hero.maxHp * 0.85),
      maxHp: Math.round(hero.maxHp * 0.85),
      atk: Math.round(hero.atk * 0.68),
      def: Math.round(hero.def * 0.75 + 2),
      speed: 205,
      atkRange: allyCls.atkRange,
      cls: allyCls,
      atkCd: 0.35 + i * 0.1,
      state: "idle",
      animT: i * 0.4,
      sheet: null,
    };
    loadSheet8x10(allyCls.sheet, allyCls.bgType, allyCls.cols || 8).then((s) => { allyObj.sheet = s; });
    battle.allies.push(allyObj);
  }
  battle.ally = battle.allies[0] || null;

  const showBanner = (txt, isBoss = false) => {
    const el = root?.querySelector("#aa-wave-banner");
    if (!el) return;
    el.textContent = txt;
    el.classList.toggle("boss", isBoss);
    el.classList.add("show");
    battle.bannerTimer = 1.65;
  };
  const triggerBossAlert = () => {
    playSfx("boss");
    const fl = root?.querySelector("#aa-boss-flash");
    if (!fl) return;
    fl.classList.remove("active");
    void fl.offsetWidth;
    fl.classList.add("active");
  };
  const markStatus = (id, sec = 2.0) => {
    if (!battle?.statusTimers) return;
    battle.statusTimers[id] = Math.max(battle.statusTimers[id] || 0, sec);
  };

  const applyEnv = (changeStage = false) => {
    if (changeStage) {
      const next = pickRandomStage(battle.bgSrc);
      battle.bgSrc = next.src;
      battle.bgIsOutdoor = next.isOutdoor;
      battle.bgFlipX = next.flipX;
      battle.bgFlipY = next.flipY;
      const bgEl = root.querySelector("#aa-arena-bg");
      if (bgEl) bgEl.src = next.src;
      if (ENABLE_FOREGROUND) {
        battle.fgSrc = pickRandomForeground(battle.fgSrc);
        const fgEl = root.querySelector("#aa-fg-layer");
        if (fgEl) fgEl.src = battle.fgSrc;
      }
      battle.weather = (ENABLE_WEATHER && FORCE_WEATHER)
        ? (WEATHER_LIST.find((w) => w.id === FORCE_WEATHER) || WEATHER_LIST[0])
        : (ENABLE_WEATHER && next.isOutdoor ? WEATHER_LIST[Math.floor(Math.random() * WEATHER_LIST.length)] : WEATHER_LIST[0]);
      battle.isNight = Math.random() < (next.isOutdoor ? 0.5 : 0.35);
      battle.props = generatePropPattern(hero.x, hero.y);
    }
    const wl = root.querySelector("#aa-weather-layer");
    const wl2 = root.querySelector("#aa-weather-layer-2");
    const showWeather = ENABLE_WEATHER && Boolean(battle.weather?.img) && (Boolean(FORCE_WEATHER) || battle.bgIsOutdoor);
    const wId = battle.weather?.id || "clear";
    for (const [el, op] of [[wl, "0.72"], [wl2, "0.42"]]) {
      if (!el) continue;
      el.style.backgroundImage = showWeather ? `url("${battle.weather.img}")` : "none";
      el.style.opacity = showWeather ? op : "0";
      el.dataset.weather = wId;
    }
    const badge = root.querySelector("#hud-time-badge");
    if (badge) {
      const loc = battle.bgIsOutdoor ? "🌳 ภายนอก" : "🏫 ภายใน";
      badge.textContent = battle.isNight
        ? `${loc} · 🌙 กลางคืน (มอนโหด+25%)`
        : `${loc} · ☀️ กลางวัน`;
    }
    // Night darkness is rendered smoothly on lightCanvas (Day = bright wider view, Night = deep dark!)
    lastLightNight = null;
    root.querySelector("#aa-night-veil")?.classList.remove("active");
  };

  const spawnEnemy = (tpl, hpScale, atkScale, spawnX, spawnY, variantKey = "normal") => {
    const v = ENEMY_VARIANTS[variantKey] || ENEMY_VARIANTS.normal;
    const affix = variantKey === "elite" ? ELITE_AFFIXES[Math.floor(Math.random() * ELITE_AFFIXES.length)] : null;
    const displayName = affix ? `${v.label} · ${tpl.name} (${affix.name})` : v.label && tpl.role !== "boss" ? `${v.label} · ${tpl.name}` : tpl.name;
    const isBossOrMini = tpl.role === "boss" || tpl.role === "miniboss";
    const bossStatusPool = ["lifesteal", "stun", "poison", "chill", "burn", "reflect", "blind"];
    const bossElementPool = ["earth", "water", "wind", "fire", "light", "dark"];
    const bossAffixes = [];
    if (tpl.isLastBoss) {
      bossAffixes.push(...bossStatusPool);
    } else if (isBossOrMini) {
      const cnt = tpl.role === "boss" ? 3 : 2;
      const sh = [...bossStatusPool].sort(() => Math.random() - 0.5);
      for (let k = 0; k < cnt; k++) bossAffixes.push(sh[k]);
    }
    const rolledElement = isBossOrMini
      ? bossElementPool[Math.floor(Math.random() * bossElementPool.length)]
      : (tpl.element || "");
    const bossLinePool = ["normal", "cyber", "magic"];
    const rolledLine = (mode === "boss" && isBossOrMini)
      ? bossLinePool[Math.floor(Math.random() * bossLinePool.length)]
      : (tpl.line || "normal");
    const e = {
      id: tpl.id + "_" + Math.random().toString(36).slice(2, 7),
      tpl,
      bossAffixes,
      name: displayName,
      x: spawnX,
      y: spawnY,
      z: 0,
      facing: -1,
      hp: Math.round(tpl.hp * hpScale * v.hpMult * (battle.isNight ? 1.25 : 1.0)),
      maxHp: Math.round(tpl.hp * hpScale * v.hpMult * (battle.isNight ? 1.25 : 1.0)),
      atk: Math.round(tpl.atk * atkScale * v.atkMult * (affix?.atkMult || 1) * (battle.isNight ? 1.25 : 1.0)),
      def: tpl.def + (affix?.defBonus || 0) + (battle.isNight ? 2 : 0),
      speed: tpl.speed * (affix?.spdMult || 1) * (battle.isNight ? 1.15 : 1.0),
      range: tpl.range,
      scale: (tpl.scale || 1) * v.scaleMult,
      variant: v,
      line: rolledLine,
      element: rolledElement,
      archetype: tpl.archetype || "melee",
      role: tpl.role || "mob",
      sheet: null,
      state: "idle",
      stateTimer: 0,
      animT: Math.random() * 5,
      atkCd: 0.7 + Math.random() * 0.7,
      chargeVx: 0,
      chargeVy: 0,
      chargeTime: 0,
      beamChargeTimer: 0,
      beamCd: tpl.isDeawBoss ? 5.5 : tpl.role === "boss" ? 11.0 : 999,
      beamSheetObj: null,
      slotAngle: ((battle._slotSeq = (battle._slotSeq || 0) + 1) * 2.39996) % (Math.PI * 2),
      orbitDir: Math.random() < 0.5 ? 1 : -1,
      dodgeCd: 1.5 + Math.random() * 1.5,
      dodgeTime: 0,
      dodgeVy: 0,
      blitzCd: 2.0 + Math.random() * 2.5,
      deadTimer: 0,
      isPvp: false,
    };
    loadSheet8x10(tpl.sheet, tpl.bgType || "white", tpl.cols || 8, tpl.rows || 10).then((s) => { e.sheet = s; });
    if (tpl.beamSheet) {
      loadBeamStrip1xN(tpl.beamSheet, tpl.beamRows || 6).then((bs) => { e.beamSheetObj = bs; });
    }
    battle.enemies.push(e);
    return e;
  };

  const spawnWave = (w) => {
    battle.wave = w;
    const wavePill = root.querySelector("#hud-wave-pill");
    if (mode === "pvp") {
      // If playing Online PvP in a room, spawn real remote opposing players from rm.members!
      const rmPvp = roomMgr.getCode() ? roomMgr.getRoom() : null;
      const myPId = roomMgr.getMyId();
      const myPTeam = rmPvp?.members?.[myPId]?.team || "A";
      const remoteOpps = rmPvp?.members
        ? Object.values(rmPvp.members).filter((m) => m && m.id !== myPId && (m.team || "B") !== myPTeam)
        : [];
      if (remoteOpps.length) {
        for (let i = 0; i < remoteOpps.length; i++) {
          const m = remoteOpps[i];
          const oppCls = getClassById(m.clsId || "fighter");
          const opp = spawnEnemy({
            id: "remote_" + m.id,
            name: `${m.name || "ผู้เล่น"} (${oppCls.name})`,
            sheet: oppCls.sheet,
            bgType: oppCls.bgType,
            cols: oppCls.cols || 8,
            line: "normal",
            element: "",
            archetype: "melee",
            hp: m.maxHp || 240,
            atk: 20,
            def: 4,
            speed: oppCls.speed,
            range: oppCls.atkRange,
            scale: 1.0,
            role: "boss",
          }, 1, 1, m.x || (hero.x + 360), m.y || hero.y);
          opp.isPvp = true;
          opp.isRemote = true;
          opp.remoteId = m.id;
          opp.hp = m.hp || opp.maxHp;
        }
        showBanner(`🆚 PvP ออนไลน์! ปะทะผู้เล่นจริง`, true);
        if (wavePill) { wavePill.textContent = `🆚 PvP ออนไลน์`; wavePill.classList.add("boss"); }
        return;
      }
      // Offline PvP fallback: spawn AI Opponent Heroes
      for (let i = 0; i < pvpEnemyCount; i++) {
        const oppCls = HERO_CLASSES[Math.floor(Math.random() * HERO_CLASSES.length)];
        const oppLine = ["normal", "cyber", "magic"][Math.floor(Math.random() * 3)];
        const oppEl = ["", "fire", "water", "earth", "wind", "light", "dark"][Math.floor(Math.random() * 7)];
        const oppScale = 0.9 + Math.random() * 0.22;
        const oy = hero.y + (i - (pvpEnemyCount - 1) / 2) * 86;
        const opp = spawnEnemy({
          id: "pvp_opp_" + i,
          name: `คู่ต่อสู้ ${i + 1} (${oppCls.name} · ${LINES[oppLine].name}${ELEMENTS[oppEl].icon})`,
          sheet: oppCls.sheet,
          bgType: oppCls.bgType,
          line: oppLine,
          element: oppEl,
          archetype: oppCls.id === "archer" ? "ranged" : oppCls.id === "mage" ? "aoe" : oppCls.id === "tank" ? "charger" : "melee",
          hp: Math.round(hero.maxHp * 1.05 * oppScale),
          atk: Math.round(hero.atk * 0.68 * oppScale),
          def: Math.round(oppCls.def + hero.def * 0.42),
          speed: oppCls.speed * 0.78,
          range: oppCls.atkRange * 0.85,
          scale: 1.06,
          role: i === 0 ? "boss" : "miniboss",
        }, 1, 1, hero.x + 420 + (i % 2) * 60, oy);
        opp.isPvp = true;
      }
      showBanner(`🆚 PvP ${pvpAllyCount} vs ${pvpEnemyCount}!`, true);
      if (wavePill) { wavePill.textContent = `🆚 PvP ${pvpAllyCount} vs ${pvpEnemyCount}`; wavePill.classList.add("boss"); }
      return;
    }

    const pickMilestoneBoss = (waveNum) => {
      if (waveNum > 0 && waveNum % 50 === 0) {
        return ENEMY_ROSTER.find((e) => e.isLastBoss) || null;
      }
      if (waveNum > 0 && waveNum % 10 === 0) {
        const exact = ENEMY_ROSTER.find((e) => e.milestoneBoss && e.milestoneWave === waveNum);
        if (exact) return exact;
        const mPool = ENEMY_ROSTER.filter((e) => e.milestoneBoss);
        if (mPool.length) return mPool[Math.floor(Math.random() * mPool.length)];
      }
      return null;
    };

    if (mode === "boss") {
      applyEnv(true);
      const bLvl = Math.max(1, profile.bossLevel || 1);
      battle.wave = bLvl;
      battle.dangerTier = bLvl;
      // Endless Boss Hunt: starts at 5 bosses (Lv.1) and scales +1 per level up to 20 bosses!
      const bossCount = Math.min(20, 5 + (bLvl - 1));
      const lastBossTpl = ENEMY_ROSTER.find((e) => e.isLastBoss) || null;
      const specialBoss = (bossCount >= 20 && lastBossTpl) ? lastBossTpl : pickMilestoneBoss(bLvl);
      const bosses = ENEMY_ROSTER.filter((e) => e.role === "boss" && !e.isLastBoss && !e.milestoneBoss);
      const subBossPool = ENEMY_ROSTER.filter((e) => (e.role === "boss" || e.role === "miniboss") && !e.isLastBoss && !e.milestoneBoss);
      const mainBoss = specialBoss || bosses[(bLvl - 1) % bosses.length];
      const hpSc = (1 + (bLvl - 1) * 0.25) * 0.56;
      const atkSc = 1 + (bLvl - 1) * 0.14;
      // Guarantee all 3 combat ranges (Melee + Mid-range + Long-range) in EVERY Boss Hunt wave!
      const rangeCycle = ["melee", "aoe", "ranged", "charger", "ranged"];
      const applyBossRange = (enemyObj, arch) => {
        enemyObj.archetype = arch;
        if (arch === "melee") enemyObj.range = 98;
        else if (arch === "ranged") enemyObj.range = 375;
        else enemyObj.range = 240;
      };
      const bx0 = Math.max(WALK_LEFT + 80, Math.min(WALK_RIGHT - 80, hero.x + 420));
      const firstBoss = spawnEnemy(mainBoss, hpSc * 1.15, atkSc, bx0, hero.y, "boss");
      applyBossRange(firstBoss, rangeCycle[0]);
      for (let i = 1; i < bossCount; i++) {
        const extraTpl = subBossPool[(bLvl + i) % subBossPool.length];
        const ring = Math.floor((i - 1) / 6);
        const ang = ((i % 2 === 1 ? 1 : -1) * (0.36 + (i % 6) * 0.24));
        const dist = 390 + ring * 130 + (i % 3) * 45;
        const ex = Math.max(WALK_LEFT + 80, Math.min(WALK_RIGHT - 80, hero.x + Math.cos(ang) * dist));
        const ey = Math.max(WALK_TOP + 60, Math.min(WALK_BOTTOM - 60, hero.y + Math.sin(ang) * 260));
        const subB = spawnEnemy(extraTpl, hpSc * 0.84, atkSc * 0.9, ex, ey, "boss");
        applyBossRange(subB, rangeCycle[i % rangeCycle.length]);
      }
      triggerBossAlert();
      const dropHint = bLvl >= 10 ? " · 👑 ปลดล็อกดรอปตำนานธาตุ!" : "";
      showBanner(
        mainBoss.isLastBoss
          ? `👑 ล่าบอส Lv.${bLvl} · ครูเดียวเดอะลาสบอส + ${bossCount - 1} บอส!${dropHint}`
          : `👑 ล่าบอส Lv.${bLvl} · ${bossCount} บอส (ใกล้/กลาง/ไกล)!${dropHint}`,
        true
      );
      if (wavePill) { wavePill.textContent = `👑 ล่าบอส Lv.${bLvl} (${bossCount} บอส)`; wavePill.classList.add("boss"); }
      return;
    }

    // Solo / Co-op Endless Wave (NON-STOP!)
    const milestoneBoss = pickMilestoneBoss(w);
    const isBossWave = Boolean(milestoneBoss) || w % 3 === 0;
    applyEnv(isBossWave);
    const coopBoost = mode === "coop" ? 1.32 : 1.0;
    const hpScale = (1 + (w - 1) * 0.18) * coopBoost;
    const atkScale = 1 + (w - 1) * 0.11;
    const count = Math.min(9, 3 + Math.floor(w * 0.9) + (mode === "coop" ? 1 : 0));

    const mobPool = w <= 2
      ? ENEMY_ROSTER.filter((e) => e.role === "mob" && e.line === "normal")
      : ENEMY_ROSTER.filter((e) => e.role === "mob");
    const miniPool = ENEMY_ROSTER.filter((e) => e.role === "miniboss");
    const bossPool = ENEMY_ROSTER.filter((e) => e.role === "boss" && !e.isLastBoss && !e.milestoneBoss);

    for (let i = 0; i < count; i++) {
      const tpl = mobPool[Math.floor(Math.random() * mobPool.length)];
      const side = Math.random() < 0.72 ? 1 : -1;
      const sx = side > 0 ? WALK_RIGHT + 30 + Math.random() * 140 : WALK_LEFT - 30 - Math.random() * 120;
      const sy = WALK_TOP + 30 + Math.random() * (WALK_BOTTOM - WALK_TOP - 60);
      spawnEnemy(tpl, hpScale, atkScale, sx, sy);
    }
    if (milestoneBoss) {
      const bx = Math.max(WALK_LEFT + 60, Math.min(WALK_RIGHT - 60, hero.x + (hero.facing >= 0 ? 480 : -480)));
      spawnEnemy(milestoneBoss, hpScale, atkScale * 1.08, bx, hero.y, "boss");
      battle.stageBossSpawned = true;
      triggerBossAlert();
      showBanner(
        milestoneBoss.isLastBoss
          ? "👑 ครูเดียวเดอะลาสบอสมาแล้ว !!!"
          : `👑 ${milestoneBoss.name} ปรากฏตัว!`,
        true
      );
      if (wavePill) { wavePill.textContent = milestoneBoss.isLastBoss ? `👑 LAST BOSS LV.${w}` : `👑 WAVE ${w} (BOSS)`; wavePill.classList.add("boss"); }
    } else if (isBossWave) {
      const bTpl = w >= 6 ? bossPool[Math.floor(w / 3) % bossPool.length] : miniPool[Math.floor(w / 3) % miniPool.length];
      spawnEnemy(bTpl, hpScale * 0.92, atkScale * 1.05, WALK_RIGHT + 80, 470);
      showBanner(`👑 BOSS WAVE ${w}!`, true);
      if (wavePill) { wavePill.textContent = `👑 WAVE ${w} (BOSS)`; wavePill.classList.add("boss"); }
    } else {
      showBanner(`🌊 WAVE ${w}`, false);
      if (wavePill) { wavePill.textContent = `🌊 WAVE ${w}`; wavePill.classList.remove("boss"); }
    }
  };

  const spawnSparks = (x, y, color = "#fde047", count = 8, speed = 180) => {
    if (!battle) return;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.45 + Math.random() * 0.85);
      battle.particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        r: 2.5 + Math.random() * 3.5,
        color,
        life: 0.28 + Math.random() * 0.22,
        maxLife: 0.5,
      });
    }
  };

  const addPopup = (x, y, text, color = "#fff", size = 18) => {
    battle.popups.push({ x, y, text, color, size, life: 0.75, vy: -52 });
  };

  const getHeroVision = () => {
    const nightMult = battle.isNight ? 0.8 : 1.0;
    const blindMult = hero.blindTimer > 0 ? 0.5 : 1.0;
    return hero.visionRadius * nightMult * blindMult * (battle.weather?.visionMult || 1);
  };

  const findNearestEnemy = (fromX, fromY, maxDist = 9999) => {
    let best = null, bestD = maxDist;
    for (const e of battle.enemies) {
      if (e.hp <= 0) continue;
      const d = Math.hypot(e.x - fromX, e.y - fromY);
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  };

  const hurtEnemy = (e, rawDmg, srcEl, srcLine, isCrit = false, knockX = 0, knockY = 0) => {
    if (!e || e.hp <= 0) return;
    const af = hStats.affixes || {};
    const mu = computeMatchup(srcEl, srcLine, e.element, e.line);
    const effDef = Math.max(0, e.def * (1 - Math.min(0.8, (af.pierce || 0) / 100)));
    const critMult = isCrit ? (1.55 + (af.critBurst || 0) / 100) : 1;
    const dmg = Math.max(4, Math.round((rawDmg * mu.mult - effDef) * critMult));
    e.hp -= dmg;
    if (roomMgr.getCode()) {
      if (e.isRemote && e.remoteId) {
        roomMgr.pushHit({ type: "pvp", targetId: e.remoteId, dmg });
      } else if (!roomMgr.getIsHost() && (mode === "coop" || mode === "boss")) {
        roomMgr.pushHit({ type: "pve", dmg });
      }
    }
    if (hero.lifesteal > 0 && hero.hp > 0) {
      hero.hp = Math.min(hero.maxHp, hero.hp + Math.max(1, Math.round(dmg * hero.lifesteal)));
      markStatus("lifesteal", 1.8);
    }
    if (isCrit) markStatus("critBurst", 1.6);
    if (af.pierce > 0) markStatus("pierce", 1.8);
    // Apply real weapon/gear special affixes!
    if (af.stun > 0 && e.role !== "boss" && Math.random() * 100 < af.stun) {
      e.stunTimer = Math.max(e.stunTimer || 0, 1.1);
      markStatus("stun", 1.6);
      addPopup(e.x, e.y - 98 * e.scale, "💫 STUN", "#fde047", 13);
    }
    if (af.chill > 0) {
      e.chillTimer = 2.5;
      e.chillMult = Math.max(0.45, 1 - af.chill / 100);
      markStatus("chill", 2.5);
    }
    if (af.poison > 0) {
      e.poisonTimer = 3.0;
      e.poisonDps = Math.max(e.poisonDps || 0, af.poison);
      markStatus("poison", 3.0);
    }
    if (af.burn > 0) {
      e.burnTimer = 3.0;
      e.burnDps = Math.max(e.burnDps || 0, af.burn);
      markStatus("burn", 3.0);
    }
    e.x = Math.max(WALK_LEFT, Math.min(WALK_RIGHT, e.x + knockX));
    e.y = Math.max(WALK_TOP, Math.min(WALK_BOTTOM, e.y + knockY));
    if (!(e.guardTimer > 0)) {
      e.state = "hurt";
      e.stateTimer = 0.22;
    }
    if (Math.hypot(e.x - hero.x, e.y - hero.y) <= getHeroVision()) {
      const color = isCrit ? "#fde047" : mu.label === "win" ? "#f87171" : mu.label === "lose" ? "#cbd5e1" : "#ffffff";
      spawnSparks(e.x, e.y - 36 * e.scale, color, isCrit ? 12 : 6, isCrit ? 240 : 155);
      addPopup(e.x + (Math.random() - 0.5) * 20, e.y - 78 * e.scale, `${isCrit ? "CRIT " : ""}-${dmg}`, color, isCrit ? 22 : 17);
    }
    if (e.hp <= 0) {
      e.hp = 0;
      e.state = "dead";
      e.deadTimer = 0.9;
      onEnemyKill(e);
    }
  };

  const hurtHero = (rawDmg, srcEl, srcLine, kbX = 0, attacker = null) => {
    if (hero.invuln > 0 || hero.dashTime > 0 || hero.hp <= 0) return;
    const mu = computeMatchup(srcEl, srcLine, hero.defElement, hero.defLine);
    const defBonus = hero.defBuffTimer > 0 ? 14 : 0;
    const totalDef = Math.max(0, hero.def + defBonus);
    // Percentage-based armor mitigation so DEF reduces damage meaningfully without making mobs deal 3 dmg!
    const defMult = 100 / (100 + totalDef * 3.2);
    const minPct = attacker?.role === "boss" ? 0.13 : attacker?.role === "miniboss" ? 0.085 : 0.045;
    const minFloor = Math.max(6, Math.round(hero.maxHp * minPct));
    const dmg = Math.max(minFloor, Math.round(rawDmg * 1.45 * mu.mult * defMult));
    hero.hp = Math.max(0, hero.hp - dmg);
    hero.invuln = 0.22;
    hero.state = "hurt";
    hero.stateTimer = 0.24;
    hero.x = Math.max(WALK_LEFT, Math.min(WALK_RIGHT, hero.x + kbX));
    battle.shake = attacker?.role === "boss" ? 16 : attacker?.role === "miniboss" ? 11 : 6;
    const refPct = hStats.affixes?.reflect || 0;
    if (refPct > 0 && attacker && attacker.hp > 0) {
      const rDmg = Math.max(2, Math.round(dmg * (refPct / 100)));
      markStatus("reflect", 1.8);
      hurtEnemy(attacker, rDmg, hero.defElement, hero.defLine, false, 0, 0);
    }
    // Apply Boss / Miniboss random combat status affixes (scaling with dangerTier!)
    if (attacker?.bossAffixes?.length) {
      const tier = battle.dangerTier || 1;
      for (const ba of attacker.bossAffixes) {
        if (ba === "lifesteal" && attacker.hp > 0) {
          attacker.hp = Math.min(attacker.maxHp, attacker.hp + Math.round(dmg * (0.12 + tier * 0.02)));
          markStatus("lifesteal", 1.6);
        } else if (ba === "stun" && Math.random() < Math.min(0.45, 0.14 + tier * 0.03)) {
          hero.stateTimer = Math.max(hero.stateTimer || 0, 0.55);
          markStatus("stun", 1.4);
          addPopup(hero.x, hero.y - 104, "💫 STUN", "#fde047", 14);
        } else if (ba === "poison") {
          hero.poisonTimer = 3.0;
          hero.poisonDps = 3 + tier * 1.5;
          markStatus("poison", 3.0);
        } else if (ba === "burn") {
          hero.burnTimer = 3.0;
          hero.burnDps = 4 + tier * 1.8;
          markStatus("burn", 3.0);
        } else if (ba === "chill") {
          hero.chillTimer = 2.2;
          markStatus("chill", 2.2);
        } else if (ba === "blind" && Math.random() < Math.min(0.55, 0.25 + tier * 0.02)) {
          hero.blindTimer = 4.5;
          markStatus("blind", 4.5);
          addPopup(hero.x, hero.y - 102, "🙈 ตาบอด!", "#94a3b8", 16);
        }
      }
    }
    addPopup(hero.x, hero.y - 84, `-${dmg}`, "#fca5a5", 20);
    if (hero.hp <= 0) {
      hero.state = "dead";
      finishBattle(false);
    }
  };

  const onEnemyKill = (e) => {
    battle.kills++;
    battle.waveKills = (battle.waveKills || 0) + 1;
    if (mode === "solo" || mode === "coop") {
      const wp = root.querySelector("#hud-wave-pill");
      const waveGoalNow = getWaveGoal(battle.dangerTier);
      if (wp) wp.textContent = `♾️ LV.${battle.dangerTier} · ${Math.min(battle.waveKills, waveGoalNow)}/${waveGoalNow}`;
    }
    const mult = mode === "coop" ? 1.4 : mode === "boss" ? 1.6 : 1.0;
    const vCoin = e.variant?.coinMult || 1.0;
    const vExp = e.variant?.expMult || 1.0;
    const baseCoin = e.role === "boss" ? 160 : e.role === "miniboss" ? 65 : 22;
    const nightReward = battle.isNight ? 1.25 : 1.0;
    const tierRewardScale = 1 + Math.max(0, (battle.dangerTier || 1) - 1) * 0.22;
    const coins = Math.round(baseCoin * mult * vCoin * nightReward * tierRewardScale);
    const expGain = Math.round((e.role === "boss" ? 120 : e.role === "miniboss" ? 55 : 22) * mult * vExp * (hero.expMult || 1) * nightReward * tierRewardScale);
    battle.score += Math.round((e.role === "boss" ? 280 : e.role === "miniboss" ? 120 : 40) * vCoin);
    // Diablo 2–style live EXP & Level Up!
    profile.exp = (profile.exp || 0) + expGain;
    let need = getExpForNextLevel(profile.level || 1);
    while (profile.exp >= need) {
      profile.exp -= need;
      profile.level = (profile.level || 1) + 1;
      hero.maxHp += 15; hero.hp = Math.min(hero.maxHp, hero.hp + Math.round(hero.maxHp * 0.25));
      hero.maxSp += 6; hero.sp = Math.min(hero.maxSp, hero.sp + Math.round(hero.maxSp * 0.4));
      hero.atk += 3;
      if (profile.level % 2 === 0) hero.def += 1;
      battle.slashFx.push({ x: hero.x, y: hero.y - 34, r: 120, color: "#fde047", life: 0.45, maxLife: 0.45 });
      spawnSparks(hero.x, hero.y - 40, "#fde047", 20, 260);
      showBanner(`⬆️ LEVEL UP! Lv.${profile.level}`, false);
      saveProfile();
      need = getExpForNextLevel(profile.level);
    }
    battle.loots.push({ x: e.x, y: e.y, type: "coin", val: coins, life: 30 });
    if (Math.random() < (e.role === "boss" ? 1 : e.role === "miniboss" ? 0.65 : 0.14)) {
      battle.loots.push({ x: e.x + 18, y: e.y + 8, type: "hp", val: Math.round(hero.maxHp * 0.18), life: 30 });
    }
    if (e.role === "boss" && (mode === "boss" || Math.random() < 0.7)) {
      battle.loots.push({ x: e.x - 20, y: e.y + 6, type: "ticket", val: 1, life: 30 });
    }
    const dropRolls = (mode === "boss" && e.role === "boss")
      ? (battle.wave >= 10 ? 3 : battle.wave >= 5 ? 2 : 1)
      : 1;
    for (let r = 0; r < dropRolls; r++) {
      const dropped = rollDrop(mode, battle.wave, e.role);
      if (dropped) {
        battle.loots.push({ x: e.x + (Math.random() - 0.5) * 48, y: e.y + (Math.random() - 0.5) * 24, type: "gear", gear: dropped, life: 35 });
      }
    }
  };

  const collectLoot = (l) => {
    if (l.type === "coin") {
      playSfx("coin");
      const cVal = hero.coinBuffTimer > 0 ? l.val * 2 : l.val;
      battle.runCoins += cVal;
      addPopup(hero.x, hero.y - 98, hero.coinBuffTimer > 0 ? `+${cVal}💰 ×2!` : `+${cVal}💰`, "#fde047", 15);
    } else if (l.type === "hp") {
      hero.hp = Math.min(hero.maxHp, hero.hp + l.val);
      addPopup(hero.x, hero.y - 98, `+${l.val} HP`, "#4ade80", 15);
    } else if (l.type === "ticket") {
      battle.runTickets += l.val;
      addPopup(hero.x, hero.y - 108, `+${l.val}🎟️ ตั๋วตีบวก!`, "#e879f9", 16);
    } else if (l.type === "gear" && l.gear && l.gear.slot !== "pet") {
      battle.runDrops.push(l.gear);
      addPopup(hero.x, hero.y - 114, `🎁 ${l.gear.name}`, TIER_COLORS[l.gear.tier]?.text || "#fde047", 15);
    }
  };

  const performAttack = (chargeRatio = 0) => {
    if (!battle?.running || hero.hp <= 0 || hero.atkCd > 0 || hero.stunTimer > 0) return;
    const charged = chargeRatio >= 0.35;
    const dmgMult = charged
      ? (hero.cls.id === "mage" ? (1.65 + chargeRatio * 1.25) : (1.45 + chargeRatio * 1.15))
      : 1.0;
    const atkBuff = hero.atkBuffTimer > 0 ? 1.25 : 1.0;
    const critBuff = hero.critBuffTimer > 0 ? 0.30 : 0;
    const isCrit = Math.random() < Math.min(0.95, hero.crit + critBuff + (charged ? 0.15 : 0));
    const dmg = hero.atk * dmgMult * atkBuff;

    // Auto-aim nearest visible enemy within wide lock range
    const vis = getHeroVision();
    const target = findNearestEnemy(hero.x, hero.y, Math.max(hero.atkRange + 60, vis));
    let dx = hero.facing, dy = 0;
    if (target) {
      const len = Math.hypot(target.x - hero.x, target.y - hero.y) || 1;
      dx = (target.x - hero.x) / len;
      dy = (target.y - hero.y) / len;
      hero.facing = dx >= 0 ? 1 : -1;
    }

    hero.atkCd = charged ? Math.max(0.85, hero.cls.atkCooldown * 1.4) : hero.cls.atkCooldown;
    hero.state = charged ? "skill" : "attack";
    hero.stateTimer = charged ? 0.55 : 0.22;
    hero.sp = Math.min(hero.maxSp, hero.sp + (charged ? 10 : 5));

    if (charged) {
      // Full-screen straight elemental charge beam — hero holds skill stance in place while firing!
      playSfx("beam");
      const beamDir = hero.facing >= 0 ? 1 : -1;
      const beamDur = 0.95 + chargeRatio * 0.55;
      const beamLen = 1380; // Full-screen beam reach!
      hero.beamLockTimer = beamDur * 0.82;
      hero.state = "skill";
      hero.stateTimer = beamDur * 0.85;
      const elKey = hero.atkElement || "";
      if (elKey && !battle.fxChargeBeamElem[elKey]) {
        loadBeamStrip1xN(`./assets/effects/combat/charge-beam-${elKey}.jpg`, 6).then((s) => {
          if (battle) battle.fxChargeBeamElem[elKey] = s;
        });
      }
      battle.chargeBeams.push({
        x: hero.x + beamDir * 24,
        y: hero.y - 40,
        dir: beamDir,
        len: beamLen,
        halfH: 74,
        life: beamDur,
        maxLife: beamDur,
        tickTimer: 0,
        tickInterval: 0.15,
        tickDmg: dmg * 0.34,
        isCrit,
        el: elKey,
        line: hero.atkLine,
        sheetObj: (elKey && battle.fxChargeBeamElem[elKey]) || battle.fxChargeBeam || null,
      });
      battle.shake = Math.max(battle.shake || 0, 8);
      return;
    }

    playSfx("atk");
    if (hero.cls.projectileSpeed > 0) {
      const sp = hero.cls.projectileSpeed * (charged ? 1.2 : 1);
      battle.projectiles.push({
        from: "player",
        isCharged: charged,
        x: hero.x + dx * 28,
        y: hero.y - 38 + dy * 14,
        vx: dx * sp,
        vy: dy * sp,
        dmg,
        isCrit,
        el: hero.atkElement,
        line: hero.atkLine,
        radius: charged ? (hero.cls.id === "mage" ? 26 : 16) : 11,
        pierce: charged && hero.cls.id === "archer" ? 3 : 1,
        hitIds: new Set(),
        color: charged ? "#fde047" : (ELEMENTS[hero.atkElement]?.color || hero.cls.color),
        life: Math.max(0.45, (hero.atkRange * (charged ? 1.25 : 1)) / sp),
      });
    } else {
      // Melee (Tank / Fighter) — slight forward lunge + arc slash VFX!
      const lunge = charged ? 72 : 16;
      hero.x = Math.max(WALK_LEFT, Math.min(WALK_RIGHT, hero.x + dx * lunge));
      hero.y = Math.max(WALK_TOP, Math.min(WALK_BOTTOM, hero.y + dy * lunge * 0.6));
      const range = hero.atkRange * (charged ? 1.4 : 1);
      battle.slashFx.push({ x: hero.x + dx * 48, y: hero.y - 38, r: range * 0.78, facing: dx >= 0 ? 1 : -1, el: hero.atkElement || "", life: 0.28, maxLife: 0.28 });
      for (const e of battle.enemies) {
        if (e.hp <= 0) continue;
        if (Math.hypot(e.x - hero.x, e.y - hero.y) <= range + 22 * e.scale) {
          hurtEnemy(e, dmg, hero.atkElement, hero.atkLine, isCrit, dx * (charged ? 36 : 14), dy * 8);
        }
      }
    }
  };

  const triggerDash = () => {
    if (!battle?.running || hero.dashCharges <= 0 || hero.dashGap > 0 || hero.hp <= 0) return;
    playSfx("dash");
    if (hStats.affixes?.stealth > 0) markStatus("stealth", Math.max(1.2, hStats.affixes.stealth));
    let dx = battle.joyX, dy = battle.joyY;
    if (battle.keys.w || battle.keys.arrowup) dy -= 1;
    if (battle.keys.s || battle.keys.arrowdown) dy += 1;
    if (battle.keys.a || battle.keys.arrowleft) dx -= 1;
    if (battle.keys.d || battle.keys.arrowright) dx += 1;
    if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1) { dx = hero.facing; dy = 0; }
    const len = Math.hypot(dx, dy) || 1;
    hero.dashDirX = dx / len;
    hero.dashDirY = dy / len;
    hero.dashTime = 0.2;
    hero.dashGap = 0.24;
    hero.dashCharges = Math.max(0, hero.dashCharges - 1);
    if (hero.dashCd <= 0) hero.dashCd = 2.2;
    hero.beamLockTimer = 0;
    hero.invuln = 0.28;
    hero.state = "dash";
    hero.stateTimer = 0.24;
    battle.slashFx.push({ x: hero.x - hero.dashDirX * 26, y: hero.y - 34, r: 58, facing: hero.dashDirX >= 0 ? 1 : -1, life: 0.22, maxLife: 0.22 });
  };

  const triggerJump = () => {
    if (!battle?.running || hero.jumpCd > 0 || hero.z > 0 || hero.hp <= 0) return;
    hero.vz = 420;
    hero.jumpCd = 1.1;
    hero.beamLockTimer = 0;
    hero.state = "jump";
    hero.stateTimer = 0.38;
  };

  const triggerGuardian = () => {
    if (!battle?.running || hero.standCd > 0 || hero.hp <= 0) return;
    if (hero.sp < guardian.spCost) { showToast(`SP ไม่พอ (ต้องใช้ ${guardian.spCost})`); return; }
    hero.sp -= guardian.spCost;
    const gLv = profile.guardianLevel || 1;
    hero.standCd = Math.max(4.0, 8.0 - (gLv - 1) * 0.5);
    hero.state = "skill";
    hero.stateTimer = 0.45;
    battle.guardianFx = { x: hero.x - hero.facing * 52, y: hero.y, life: 1.15, maxLife: 1.15, r: guardian.radius, color: guardian.color, powerStrip: battle.guardianPowerStrip || null };
    battle.shake = 10;
    if (guardian.healPct) {
      const h = Math.round(hero.maxHp * guardian.healPct);
      hero.hp = Math.min(hero.maxHp, hero.hp + h);
      addPopup(hero.x, hero.y - 96, `+${h} HP`, "#4ade80", 18);
    }
    const gDmg = (guardian.power + hero.atk * 1.3) * (1 + (gLv - 1) * 0.15);
    for (const e of battle.enemies) {
      if (e.hp <= 0) continue;
      if (Math.hypot(e.x - hero.x, e.y - hero.y) <= guardian.radius) {
        hurtEnemy(e, gDmg, hero.atkElement, hero.atkLine, true, (e.x >= hero.x ? 1 : -1) * 32, 0);
      }
    }
    showBanner(`🛡️ ${guardian.name} Lv.${gLv}: ${guardian.skill}!`, false);
  };

  const triggerPet = (isAutoSpirit = false) => {
    const pet = hStats.pet;
    const spirit = hStats.spirit || null;
    if (!battle?.running || (!pet && !spirit) || hero.hp <= 0) return;
    if (!isAutoSpirit && hero.petCd > 0) return;
    const active = spirit || pet;
    if (!isAutoSpirit) hero.petCd = (pet?.cd || spirit?.cd || 9);
    const pu = battle.petUnit;
    const pLv = spirit ? (hStats.spiritLv || 0) : (hStats.petLv || 0);
    const pMult = getUpgradeMult(pLv);
    // Physical pet plays its skill animation while Spirit Companion bursts out like Guardian Teacher!
    if (pu) { pu.skillAnim = 0.78; pu.state = "skill"; }
    const spiritR = Math.round((guardian?.radius || 200) * 0.5);
    const fxX = pu ? pu.x : hero.x + hero.facing * 48;
    const fxY = pu ? pu.y : hero.y - 12;
    battle.petFx = {
      x: fxX,
      y: fxY,
      life: 1.2,
      maxLife: 1.2,
      r: spiritR,
      img: loadSimpleImg((spirit || pet).img),
      spiritStrip: spirit ? (battle.petSpiritStrip || null) : null,
      isSpirit: Boolean(spirit),
      element: spirit?.element || "",
    };
    const healPct = (spirit?.healPct || 0) + (!isAutoSpirit ? (pet?.healPct || 0) : 0);
    if (healPct > 0) {
      const h = Math.round(hero.maxHp * healPct * (isAutoSpirit ? 0.55 : 1));
      hero.hp = Math.min(hero.maxHp, hero.hp + h);
      addPopup(hero.x, hero.y - 94, `🐾 +${h} HP`, "#4ade80", 17);
      if (spirit?.element === "light") {
        hero.poisonTimer = 0; hero.burnTimer = 0; hero.chillTimer = 0; hero.blindTimer = 0; hero.stunTimer = 0;
      }
    }
    const spRestore = (spirit?.spRestore || 0) + (!isAutoSpirit ? (pet?.spRestore || 0) : 0);
    if (spRestore > 0) {
      const spAdd = Math.round(spRestore * (isAutoSpirit ? 0.55 : 1));
      hero.sp = Math.min(hero.maxSp, hero.sp + spAdd);
      addPopup(hero.x, hero.y - 110, `🐾 +${spAdd} SP`, "#38bdf8", 16);
    }
    if (spirit?.defBuff || pet?.defBuff) hero.defBuffTimer = Math.max(hero.defBuffTimer || 0, 6.0);
    const skillPow = (spirit?.power || 0) + (pet?.power || 0) * (spirit ? 0.4 : 1);
    if (skillPow > 0) {
      const range = spirit ? spiritR : (active.mode === "aoe" ? 210 : 300);
      const cx = spirit ? fxX : hero.x;
      const cy = spirit ? fxY : hero.y;
      const targets = (spirit || active.mode === "aoe")
        ? battle.enemies.filter((e) => e.hp > 0 && Math.hypot(e.x - cx, e.y - cy) <= range + 32)
        : [findNearestEnemy(hero.x, hero.y, range)].filter(Boolean);
      const baseDmg = Math.round((skillPow * pMult + hero.atk * (spirit ? 0.85 : 0.65)) * (isAutoSpirit ? 0.72 : 1));
      let totalDealt = 0;
      for (const t of targets) {
        hurtEnemy(t, baseDmg, spirit?.element || hero.atkElement, active.line || hero.atkLine, Boolean(spirit), (t.x >= cx ? 1 : -1) * 16, 0);
        totalDealt += baseDmg;
        if (spirit) {
          if (spirit.spiritStatus === "burn") { t.burnTimer = Math.max(t.burnTimer || 0, 4.0); t.burnDps = Math.max(t.burnDps || 0, Math.round(14 * pMult)); }
          if (spirit.spiritStatus === "poison") { t.poisonTimer = Math.max(t.poisonTimer || 0, 4.5); t.poisonDps = Math.max(t.poisonDps || 0, Math.round(14 * pMult)); }
          if (spirit.spiritStatus === "chill") { t.chillTimer = Math.max(t.chillTimer || 0, 3.8); }
          if (spirit.spiritStatus === "stun") { t.stunTimer = Math.max(t.stunTimer || 0, 1.3); }
        }
      }
      if (spirit && totalDealt > 0 && (spirit.element === "dark" || spirit.element === "light")) {
        const lsHeal = Math.max(6, Math.round(totalDealt * 0.08));
        hero.hp = Math.min(hero.maxHp, hero.hp + lsHeal);
        addPopup(hero.x, hero.y - 124, `🩸 +${lsHeal}`, "#f472b6", 15);
      }
    }
  };

  const triggerLuangta = () => {
    if (!battle?.running || hero.hp <= 0) return;
    if (hero.luangtaCd > 0) { showToast(`หลวงตามหาเดียว คูลดาวน์ ${hero.luangtaCd.toFixed(1)} วิ`); return; }
    playSfx("luangta");
    hero.invuln = Math.max(hero.invuln, 3.2);
    hero.luangtaCd = 30.0;
    // Cleanse all negative status effects!
    hero.blindTimer = 0;
    hero.stunTimer = 0;
    hero.poisonTimer = 0;
    hero.burnTimer = 0;
    hero.chillTimer = 0;
    if (battle.statusTimers) {
      for (const deb of ["stun", "poison", "chill", "burn", "blind"]) delete battle.statusTimers[deb];
      battle.lastStatusKey = "__force__";
    }
    const heal = Math.round(hero.maxHp * 0.10);
    hero.hp = Math.min(hero.maxHp, hero.hp + heal);
    battle.shake = Math.max(battle.shake || 0, 9);
    // Scatter/knock back ALL enemies radially + deal holy damage + inflict Burn & Bleed!
    const ltDmg = Math.round(hero.atk * 1.85 + 45);
    const ltBurn = Math.max(10, Math.round(hero.atk * 0.28 + 10));
    const ltBleed = Math.max(8, Math.round(hero.atk * 0.24 + 8));
    for (const e of battle.enemies) {
      if (!e || e.hp <= 0) continue;
      const dx = e.x - hero.x;
      const dy = e.y - hero.y;
      const dist = Math.hypot(dx, dy) || 1;
      const knock = e.role === "boss" ? 130 : e.role === "miniboss" ? 190 : 260;
      e.x = Math.max(WALK_LEFT + 20, Math.min(WALK_RIGHT - 20, e.x + (dx / dist) * knock));
      e.y = Math.max(WALK_TOP + 20, Math.min(WALK_BOTTOM - 20, e.y + (dy / dist) * knock * 0.8));
      e.stunTimer = Math.max(e.stunTimer || 0, e.role === "boss" ? 0.5 : 0.9);
      e.burnTimer = Math.max(e.burnTimer || 0, 4.5);
      e.burnDps = Math.max(e.burnDps || 0, ltBurn);
      e.bleedTimer = Math.max(e.bleedTimer || 0, 4.5);
      e.bleedDps = Math.max(e.bleedDps || 0, ltBleed);
      hurtEnemy(e, ltDmg, "light", hero.atkLine, true, 0, 0);
    }
    markStatus("burn", 4.5);
    battle.guardianFx = { x: hero.x, y: hero.y, life: 0.95, maxLife: 0.95, r: 220, color: "#fde047", powerStrip: null, noGuardianSprite: true };
    battle.slashFx.push({ x: hero.x, y: hero.y - 36, r: 240, facing: 1, life: 0.42, maxLife: 0.42 });
    addPopup(hero.x, hero.y - 104, `🙏 อมตะ + เผาไหม้ + เลือดออก!`, "#fde047", 17);
    const fx = root?.querySelector("#aa-luangta-fx");
    if (fx) { fx.classList.remove("show"); void fx.offsetWidth; fx.classList.add("show"); }
  };

  const triggerItem = (slotNum = 1) => {
    if (!battle?.running || hero.hp <= 0) return;
    const id = slotNum === 2 ? profile.quickItem2 : profile.quickItem;
    const it = ITEM_CATALOG.find((x) => x.id === id);
    if (!it || (profile.items[id] || 0) <= 0) { showToast("ไอเทมหมดแล้ว — ซื้อได้ที่สหกรณ์"); return; }
    profile.items[id]--;
    saveProfile();
    if (it.healPct) {
      const h = Math.round(hero.maxHp * it.healPct);
      hero.hp = Math.min(hero.maxHp, hero.hp + h);
      addPopup(hero.x, hero.y - 96, `💚 +${h} HP`, "#4ade80", 18);
    }
    if (it.spRestore) {
      const spGain = Math.min(hero.maxSp - hero.sp, it.spRestore);
      hero.sp = Math.min(hero.maxSp, hero.sp + it.spRestore);
      if (spGain > 0) addPopup(hero.x, hero.y - 114, `💙 +${Math.round(spGain)} SP`, "#38bdf8", 16);
    }
    if (it.atkBuffSec) {
      hero.atkBuffTimer = Math.max(hero.atkBuffTimer || 0, it.atkBuffSec);
      addPopup(hero.x, hero.y - 128, `⚔️ ATK +25%!`, "#fb923c", 16);
    }
    if (it.defBuffSec) {
      hero.defBuffTimer = Math.max(hero.defBuffTimer || 0, it.defBuffSec);
      addPopup(hero.x, hero.y - 128, `🛡️ DEF +14!`, "#93c5fd", 16);
    }
    if (it.spdBuffSec) {
      hero.spdBuffTimer = Math.max(hero.spdBuffTimer || 0, it.spdBuffSec);
      addPopup(hero.x, hero.y - 138, `⚡ วิ่งไว +28%!`, "#fde047", 16);
    }
    if (it.critBuffSec) {
      hero.critBuffTimer = Math.max(hero.critBuffTimer || 0, it.critBuffSec);
      addPopup(hero.x, hero.y - 138, `💥 CRIT +30%!`, "#facc15", 16);
    }
    if (it.coinBuffSec) {
      hero.coinBuffTimer = Math.max(hero.coinBuffTimer || 0, it.coinBuffSec);
      addPopup(hero.x, hero.y - 138, `💰 เหรียญ ×2 (${it.coinBuffSec}วิ)!`, "#fde047", 16);
    }
    if (it.regenBuffSec) {
      hero.regenBuffTimer = Math.max(hero.regenBuffTimer || 0, it.regenBuffSec);
      addPopup(hero.x, hero.y - 132, `🌿 ฟื้นเลือดต่อเนื่อง!`, "#4ade80", 16);
    }
    if (it.invulnSec) {
      hero.invuln = Math.max(hero.invuln || 0, it.invulnSec);
      addPopup(hero.x, hero.y - 122, `✨ อมตะ ${it.invulnSec}วิ!`, "#fef08a", 16);
    }
    if (it.cleanseAll) {
      hero.poisonTimer = 0; hero.burnTimer = 0; hero.chillTimer = 0; hero.blindTimer = 0; hero.stunTimer = 0;
      addPopup(hero.x, hero.y - 144, `✨ ล้างสถานะทั้งหมด!`, "#e0f2fe", 15);
    } else if (it.cleanseBurn) {
      hero.burnTimer = 0;
    }
    if (it.resetDash) {
      hero.dashCharges = 2; hero.dashCd = 0; hero.dashGap = 0; hero.jumpCd = 0;
      addPopup(hero.x, hero.y - 118, `💨 รีเซ็ต Dash!`, "#7dd3fc", 15);
    }
    if (it.guardCdReduce) {
      hero.standCd = Math.max(0, (hero.standCd || 0) - it.guardCdReduce);
      addPopup(hero.x, hero.y - 126, `🛡️ คูลดาวน์ครู -${it.guardCdReduce}วิ!`, "#facc15", 15);
    }
    if (it.aoeDmgMult || it.aoeStun || it.aoeChill) {
      const r = 240;
      battle.slashFx.push({ x: hero.x, y: hero.y - 32, r: 150, facing: hero.facing, el: hero.atkElement || "", life: 0.32, maxLife: 0.32 });
      battle.shake = Math.max(battle.shake || 0, 7);
      for (const e of battle.enemies) {
        if (!e || e.hp <= 0) continue;
        const d = Math.hypot(e.x - hero.x, e.y - hero.y);
        if (d <= r) {
          const kb = (e.x >= hero.x ? 1 : -1) * 44;
          if (it.aoeDmgMult) hurtEnemy(e, Math.round(hero.atk * it.aoeDmgMult), hero.atkElement, hero.atkLine, false, kb, 0);
          if (it.aoeStun) e.stunTimer = Math.max(e.stunTimer || 0, it.aoeStun);
          if (it.aoeChill) e.chillTimer = Math.max(e.chillTimer || 0, it.aoeChill);
        }
      }
      addPopup(hero.x, hero.y - 134, it.aoeStun ? `💫 คลื่นสตั้น!` : it.aoeChill ? `🕸️ รัดสโลว์ศัตรู!` : `💥 คลื่นกระแทก!`, "#fde047", 17);
    }
    const qEl = root.querySelector("#hud-item-qty");
    if (qEl) qEl.textContent = `×${profile.items[profile.quickItem] || 0}`;
    const qEl2 = root.querySelector("#hud-item2-qty");
    if (qEl2) qEl2.textContent = `×${profile.items[profile.quickItem2] || 0}`;
  };

  const finishBattle = (victory, retreated = false) => {
    if (!battle || !battle.running) return;
    battle.running = false;
    // Magnet remaining coins/drops on retreat or win
    if (victory) {
      for (const l of battle.loots) collectLoot(l);
      battle.loots = [];
    }
    // Partial consolation in Boss Hunt on loss based on boss HP damaged!
    if (!victory && !retreated && mode === "boss") {
      const b = battle.enemies.find((e) => e.role === "boss");
      if (b) {
        const pct = Math.max(0.15, 1 - b.hp / Math.max(1, b.maxHp));
        battle.runCoins += Math.round(140 * pct);
      }
    }
    if (victory && mode === "boss") {
      profile.bossLevel++;
      profile.wins.boss = (profile.wins.boss || 0) + 1;
      battle.runTickets += 1;
    }
    if (victory && mode === "pvp") {
      profile.wins.pvp = (profile.wins.pvp || 0) + 1;
      battle.runCoins += 150;
      battle.score += 220;
    }
    if (mode === "solo" || mode === "coop") {
      profile.savedWave = profile.savedWave || { solo: 1, coop: 1 };
      if (retreated) {
        profile.savedWave[mode] = Math.max(1, battle.dangerTier || battle.wave || 1);
      } else if (!victory) {
        profile.savedWave[mode] = 1; // Only reset to Wave 1 on actual death!
      }
    }
    profile.coins += battle.runCoins;
    profile.tickets += battle.runTickets;
    for (const g of battle.runDrops) {
      const inst = createGearInstance(g.id, true);
      if (inst) {
        profile.gearBag.push(inst);
        unreadDrop = true;
      }
    }
    recordLb(mode, battle.score, battle.wave);

    const stage = root.querySelector("#aa-arena-stage");
    if (!stage) return;
    const modal = document.createElement("div");
    modal.className = "aa-modal-bg";
    modal.innerHTML = `
      <div class="aa-wood-panel aa-modal" data-ui-win="result">
        <h2 style="margin:0;color:${victory ? "#fde047" : "#fca5a5"};font-size:22px;">
          ${victory ? (mode === "pvp" ? "🏆 ชนะ PVP 1v1!" : `🏆 ชนะ${MODE_META[mode].name}!`) : retreated ? "🚪 ถอนตัวกลับสหกรณ์" : `💀 พ่ายแพ้ที่ WAVE ${battle.wave}`}
        </h2>
        <div style="font-size:13px;font-weight:800;color:#fef3c7;">
          กำจัด ${battle.kills} ตัว · คะแนน ${battle.score} · +${battle.runCoins} 💰${battle.runTickets ? ` · +${battle.runTickets} 🎟️` : ""}
        </div>
        ${battle.runDrops.length ? `
          <div class="aa-drop-chips">
            ${battle.runDrops.map((g) => `<span class="aa-drop-chip" style="border-color:${TIER_COLORS[g.tier].border};"><img src="${esc(g.img)}" alt="">${esc(g.name)}</span>`).join("")}
          </div>
        ` : `<div style="font-size:11px;color:#cbd5e1;">นำเงินกลับไปตีบวกอาวุธ/เกราะที่สหกรณ์แล้วลุยใหม่ได้เลย!</div>`}
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:4px;">
          <button type="button" id="res-coop" class="aa-img-btn aa-btn-green" style="height:44px;padding:0 22px;">🏫 กลับสหกรณ์ (อัปของ!)</button>
          <button type="button" id="res-mode" class="aa-img-btn aa-btn-yellow" style="height:44px;padding:0 18px;">🧭 เปลี่ยนโหมด</button>
        </div>
      </div>
    `;
    stage.appendChild(modal);
    modal.querySelector("#res-coop").onclick = () => {
      if (canAnyUpgrade() || unreadDrop) prepTab = "gear";
      renderPrepHub();
    };
    modal.querySelector("#res-mode").onclick = () => renderModeSelect();
  };

  /* ---- Input Wiring (Touch Virtual Joystick + Keyboard WASD/J/Shift/Space/U/I/O) ---- */
  const joyEl = root.querySelector("#aa-joy");
  const thumbEl = root.querySelector("#aa-joy-thumb");
  let joyPid = null;
  const updateJoy = (clientX, clientY) => {
    const r = joyEl.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const maxR = r.width * 0.36;
    let dx = clientX - cx, dy = clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
    battle.joyX = dx / maxR;
    battle.joyY = dy / maxR;
    thumbEl.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  };
  const resetJoy = (e) => {
    if (e && e.pointerId != null && joyPid != null && e.pointerId !== joyPid) return;
    joyPid = null;
    if (battle) { battle.joyX = 0; battle.joyY = 0; }
    thumbEl.style.transform = "translate(-50%, -50%)";
  };
  joyEl.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (joyPid != null) return;
    joyPid = e.pointerId;
    try { joyEl.setPointerCapture(e.pointerId); } catch {}
    updateJoy(e.clientX, e.clientY);
  });
  joyEl.addEventListener("pointermove", (e) => { if (e.pointerId === joyPid) updateJoy(e.clientX, e.clientY); });
  joyEl.addEventListener("pointerup", resetJoy);
  joyEl.addEventListener("pointercancel", resetJoy);

  const atkBtn = root.querySelector("#btn-act-atk");
  const startCharge = (e) => {
    e?.preventDefault();
    if (!battle) return;
    if (e?.pointerId != null) { try { atkBtn.setPointerCapture(e.pointerId); } catch {} }
    hero.isCharging = true;
    hero.chargeHold = 0;
  };
  const releaseCharge = (e) => {
    e?.preventDefault();
    if (!battle || !hero.isCharging) return;
    const ratio = Math.min(1, hero.chargeHold / 0.85);
    hero.isCharging = false;
    hero.chargeHold = 0;
    performAttack(ratio);
  };
  atkBtn.addEventListener("pointerdown", startCharge);
  atkBtn.addEventListener("pointerup", releaseCharge);
  atkBtn.addEventListener("pointercancel", releaseCharge);

  // Use instant multi-touch pointerdown so Dash / Jump / Skills fire simultaneously while steering the Joystick!
  const bindActionTap = (sel, fn) => {
    const el = root.querySelector(sel);
    if (!el) return;
    el.style.touchAction = "none";
    el.addEventListener("pointerdown", (ev) => { ev.preventDefault(); fn(); });
  };
  bindActionTap("#btn-act-dash", triggerDash);
  bindActionTap("#btn-act-jump", triggerJump);
  bindActionTap("#btn-act-stand", triggerGuardian);
  bindActionTap("#btn-act-pet", triggerPet);
  bindActionTap("#btn-act-item", () => triggerItem(1));
  bindActionTap("#btn-act-item2", () => triggerItem(2));
  bindActionTap("#btn-act-luangta", triggerLuangta);
  const triggerRallyAction = () => {
    if (!battle?.running || hero.hp <= 0) return;
    if (rallyTriggered) return;
    if (rallyCd > 0) { showToast(`รวมพล คูลดาวน์อีก ${Math.ceil(rallyCd)} วิ`); return; }
    rallyTriggered = true;
    rallyCount = 3.0;
    lastSeenRallyAt = Date.now() + 2000;
    root.querySelector("#btn-act-rally")?.classList.add("counting");
    if (roomMgr.getCode()) roomMgr.triggerRally();
    showBanner("🔥 รวมพล! 3...", true);
  };
  bindActionTap("#btn-act-rally", triggerRallyAction);
  root.querySelector("#aa-btn-exit").onclick = () => finishBattle(false, true);

  const onKeyDown = (e) => {
    if (!battle?.running) return;
    const k = e.key.toLowerCase();
    battle.keys[k] = true;
    if (k === "j" && !e.repeat) startCharge();
    if (k === "shift" || k === "k") triggerDash();
    if (k === " " || k === "l") triggerJump();
    if (k === "u" || k === "1") triggerGuardian();
    if (k === "i" || k === "2") triggerPet();
    if (k === "o" || k === "3") triggerItem(1);
    if (k === "p" || k === "4") triggerItem(2);
  };
  const onKeyUp = (e) => {
    if (!battle) return;
    const k = e.key.toLowerCase();
    battle.keys[k] = false;
    if (k === "j") releaseCharge();
  };
  const onBlur = () => {
    if (!battle) return;
    battle.keys = {};
    hero.isCharging = false;
    hero.chargeHold = 0;
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  activeCleanup = () => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
  };

  const triggerStageTransition = (nextTier) => {
    if (!battle || battle.stageTrans) return;
    battle.portal = null;
    hero.invuln = Math.max(hero.invuln, 1.4);
    battle.stageTrans = { phase: "closing", t: 0.45, nextTier };
    const trEl = root.querySelector("#aa-stage-trans");
    const trTxt = root.querySelector("#aa-stage-trans-txt");
    if (trTxt) {
      trTxt.textContent = nextTier % 50 === 0
        ? `👑 LV.${nextTier} · ครูเดียวเดอะลาสบอส!`
        : nextTier % 10 === 0
          ? `👑 เข้าสู่เวฟบอส · LV.${nextTier}`
          : `⚔️ เข้าสู่เวฟ LV.${nextTier}`;
    }
    if (trEl) trEl.classList.add("show");
  };

  /* ---- Update & Render Loop (60 FPS) ---- */
  applyEnv(false);

  const drawUnit = (u, scaleExtra = 1) => {
    const s = u.sheet;
    if (u._lastState !== u.state) {
      u._lastState = u.state;
      // Start one-shot/action rows cleanly from frame 0 for natural motion!
      if (u.state === "attack" || u.state === "skill" || u.state === "dash" || u.state === "jump" || u.state === "hurt" || u.state === "dead") {
        u.animT = 0;
      }
    }
    const rowMap = u.tpl?.rowMap || ROW_MAP;
    const row = rowMap[u.state] ?? 0;
    const frames = s?.framesByRow?.[row]?.length ? s.framesByRow[row] : s?.framesByRow?.[0];
    const fps = ROW_FPS[u.state] ?? 9;
    const rawIdx = Math.floor(u.animT * fps);
    const frameIdx = (u.state === "dead" && frames?.length) ? Math.min(frames.length - 1, rawIdx) : (rawIdx % (frames?.length || 1));
    const frame = frames?.length ? frames[frameIdx] : null;
    const sc = (u.scale || 1) * scaleExtra;
    const drawY = u.y - (u.z || 0);

    // Champion / Elite / Boss ground aura ring removed (no Canvas circle rings around characters)

    // Ground shadow
    ctx.fillStyle = "rgba(0,0,0,0.34)";
    ctx.beginPath();
    ctx.ellipse(u.x, u.y + 4, 28 * sc, 10 * sc, 0, 0, Math.PI * 2);
    ctx.fill();

    // Foot Aura Ring (4x2 glowing ring from assets/effects/auras/*.jpg with softer screen blend to prevent white blowout)
    const uEl = u.atkElement || u.element || u.defElement || "";
    const auraSheet = auraCache.get(uEl);
    if (auraSheet && u.hp > 0 && (u === hero || u.role === "boss" || u.role === "miniboss")) {
      const fList = auraSheet.frames || auraSheet.rowsOut[0];
      const fIdx = Math.floor(u.animT * (u.state === "run" || u.state === "dash" ? 11 : 7)) % fList.length;
      const af = fList[fIdx];
      const aw = 128 * sc;
      const ah = aw * (auraSheet.h / auraSheet.w);
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = u.state === "idle" ? 0.58 : 0.72;
      ctx.drawImage(af, u.x - aw / 2, drawY - ah * 0.56 + 6, aw, ah);
      ctx.restore();
    }

    // Charge Aura (8x1 black-bg strip): play all 8 frames smoothly, then hold last frame & jitter continuously until release!
    if (u === hero && hero.isCharging && battle.fxChargeAura?.frames?.length) {
      const ca = battle.fxChargeAura;
      const total = ca.frames.length;
      const ramp = Math.min(1, hero.chargeHold / 0.72);
      const nowT = performance.now();
      const fIdx = ramp >= 1 ? total - 1 : Math.min(total - 1, Math.floor(ramp * total));
      const wobbleX = Math.sin(nowT * 0.048) * (ramp >= 1 ? 5.5 : 2.5);
      const wobbleY = Math.cos(nowT * 0.058) * (ramp >= 1 ? 3.5 : 1.8);
      const scalePulse = (ramp >= 1 ? 1.04 : 0.92 + ramp * 0.1) + Math.sin(nowT * 0.036) * 0.06;
      const pf = ca.frames[fIdx];
      const cw = 185 * sc * scalePulse;
      const ch = cw * (ca.h / Math.max(1, ca.w));
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = Math.min(0.86, 0.48 + ramp * 0.38);
      ctx.drawImage(pf, u.x - cw / 2 + wobbleX, drawY - ch * 0.56 + 4 + wobbleY, cw, ch);
      ctx.restore();
    } else if (u === hero && hero.isCharging && auraSheet) {
      const r1 = auraSheet.rowsOut[1];
      const af1 = r1[Math.floor(u.animT * 10) % r1.length];
      const pw = 132 * sc;
      const ph = pw * (auraSheet.h / auraSheet.w);
      ctx.save();
      ctx.globalAlpha = Math.min(0.95, 0.45 + hero.chargeHold * 0.5);
      ctx.drawImage(af1, u.x - pw / 2, drawY - ph + 16, pw, ph);
      ctx.restore();
    }

    // Boss Charging Aura when a ครูเดียว boss is charging its mega beam!
    if (u.beamChargeTimer > 0 && battle.fxChargeAura?.frames?.length) {
      const ca = battle.fxChargeAura;
      const pf = ca.frames[Math.floor((performance.now() * 0.022) % ca.frames.length)];
      const cw = 215 * sc;
      const ch = cw * (ca.h / Math.max(1, ca.w));
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = 0.88;
      ctx.drawImage(pf, u.x - cw / 2, drawY - ch * 0.56 + 4, cw, ch);
      ctx.restore();
    }

    if (frame) {
      ctx.save();
      const isRun = u.state === "run";
      const isWalk = u.state === "walk";
      const runBob = isRun ? -Math.abs(Math.sin(u.animT * 14)) * 7 : isWalk ? -Math.abs(Math.sin(u.animT * 9)) * 3 : 0;
      const lean = isRun ? 0.085 * (u.facing >= 0 ? 1 : -1) : isWalk ? 0.03 * (u.facing >= 0 ? 1 : -1) : 0;
      const sqY = isRun ? 1 + Math.sin(u.animT * 28) * 0.045 : 1;
      const sqX = isRun ? 1 - Math.sin(u.animT * 28) * 0.032 : 1;
      ctx.translate(u.x, drawY + runBob);
      if (lean) ctx.rotate(lean);
      const flipSign = u.tpl?.flipFacing ? -1 : 1;
      ctx.scale((u.facing >= 0 ? sc : -sc) * flipSign * sqX, sc * sqY);
      ctx.drawImage(frame, -s.w / 2, -s.h + 14);
      ctx.restore();
    } else {
      // Soft translucent shimmer silhouette (no solid red placeholder box!)
      ctx.save();
      ctx.fillStyle = u === hero ? "rgba(250,204,21,0.22)" : "rgba(255,255,255,0.16)";
      ctx.fillRect(u.x - 16 * sc, drawY - 58 * sc, 32 * sc, 58 * sc);
      ctx.restore();
    }
  };

  const loop = (ts) => {
    if (!battle || !document.body.contains(canvas)) {
      if (activeCleanup) { activeCleanup(); activeCleanup = null; }
      return;
    }
    const dt = Math.min(0.05, (ts - battle.lastTs) / 1000);
    battle.lastTs = ts;

    if (battle.running) {
      // Cooldowns & timers
      hero.atkCd = Math.max(0, hero.atkCd - dt);
      hero.dashGap = Math.max(0, (hero.dashGap || 0) - dt);
      hero.beamLockTimer = Math.max(0, (hero.beamLockTimer || 0) - dt);
      if (hero.dashCharges < 2) {
        hero.dashCd = Math.max(0, hero.dashCd - dt);
        if (hero.dashCd <= 0) {
          hero.dashCharges = Math.min(2, hero.dashCharges + 1);
          if (hero.dashCharges < 2) hero.dashCd = 2.2;
        }
      } else {
        hero.dashCd = 0;
      }
      hero.jumpCd = Math.max(0, hero.jumpCd - dt);
      hero.standCd = Math.max(0, hero.standCd - dt);
      hero.petCd = Math.max(0, hero.petCd - dt);
      hero.luangtaCd = Math.max(0, hero.luangtaCd - dt);
      hero.invuln = Math.max(0, hero.invuln - dt);
      hero.atkBuffTimer = Math.max(0, hero.atkBuffTimer - dt);
      hero.defBuffTimer = Math.max(0, hero.defBuffTimer - dt);
      hero.spdBuffTimer = Math.max(0, (hero.spdBuffTimer || 0) - dt);
      hero.critBuffTimer = Math.max(0, (hero.critBuffTimer || 0) - dt);
      hero.coinBuffTimer = Math.max(0, (hero.coinBuffTimer || 0) - dt);
      if (hero.regenBuffTimer > 0 && hero.hp > 0) {
        hero.regenBuffTimer = Math.max(0, hero.regenBuffTimer - dt);
        hero.regenTick = (hero.regenTick || 0) + dt;
        if (hero.regenTick >= 1.0) {
          hero.regenTick = 0;
          const rh = Math.max(5, Math.round(hero.maxHp * 0.05));
          hero.hp = Math.min(hero.maxHp, hero.hp + rh);
          addPopup(hero.x, hero.y - 96, `🌿 +${rh}`, "#4ade80", 14);
        }
      }
      hero.blindTimer = Math.max(0, (hero.blindTimer || 0) - dt);
      hero.stunTimer = Math.max(0, (hero.stunTimer || 0) - dt);
      hero.chillTimer = Math.max(0, (hero.chillTimer || 0) - dt);
      if (hero.poisonTimer > 0 && hero.hp > 0) {
        hero.poisonTimer -= dt;
        hero.poisonTick = (hero.poisonTick || 0) + dt;
        if (hero.poisonTick >= 1.0) {
          hero.poisonTick = 0;
          const pd = Math.max(4, Math.round(hero.poisonDps || 6));
          hero.hp = Math.max(0, hero.hp - pd);
          addPopup(hero.x, hero.y - 96, `☠️ -${pd}`, "#86efac", 15);
          if (hero.hp <= 0) { hero.state = "dead"; finishBattle(false); }
        }
      }
      if (hero.burnTimer > 0 && hero.hp > 0) {
        hero.burnTimer -= dt;
        hero.burnTick = (hero.burnTick || 0) + dt;
        if (hero.burnTick >= 1.0) {
          hero.burnTick = 0;
          const bd = Math.max(5, Math.round(hero.burnDps || 8));
          hero.hp = Math.max(0, hero.hp - bd);
          addPopup(hero.x, hero.y - 96, `🔥 -${bd}`, "#fdba74", 15);
          if (hero.hp <= 0) { hero.state = "dead"; finishBattle(false); }
        }
      }
      battle.introRevealTimer = Math.max(0, (battle.introRevealTimer || 0) - dt);
      hero.stateTimer = Math.max(0, hero.stateTimer - dt);
      hero.sp = Math.min(hero.maxSp, hero.sp + dt * (hero.spRegen || 3.8));
      if (hero.hpRegen > 0 && hero.hp > 0) hero.hp = Math.min(hero.maxHp, hero.hp + hero.hpRegen * dt);
      if (hero.isCharging) hero.chargeHold = Math.min(1.0, hero.chargeHold + dt);

      if (battle.bannerTimer > 0) {
        battle.bannerTimer -= dt;
        if (battle.bannerTimer <= 0) root.querySelector("#aa-wave-banner")?.classList.remove("show");
      }
      // Tick & render active status icons under Exit button
      if (battle.statusTimers) {
        if (hStats.spRegen > 4.2 && hero.sp < hero.maxSp) battle.statusTimers.spRegen = Math.max(battle.statusTimers.spRegen || 0, 0.8);
        const activeIds = [];
        for (const k of Object.keys(battle.statusTimers)) {
          if (battle.statusTimers[k] > 0) {
            battle.statusTimers[k] -= dt;
            if (battle.statusTimers[k] > 0) activeIds.push(k);
          }
        }
        const stKey = activeIds.join(",");
        if (stKey !== battle.lastStatusKey) {
          battle.lastStatusKey = stKey;
          const stBar = root.querySelector("#aa-status-bar");
          if (stBar) {
            stBar.innerHTML = activeIds.map((id) => id === "blind"
              ? `<span class="aa-status-ico aa-status-blind" title="ตาบอด">🙈</span>`
              : `<img class="aa-status-ico" src="./assets/ui/status/${id}.png" alt="${id}">`).join("");
          }
        }
      }

      // Online Room Rally, Remote Players & Combat Hit Sync
      if (roomMgr.getCode()) {
        const rm = roomMgr.getRoom();
        const myRId = roomMgr.getMyId();
        if (rm?.rallyAt && rm.rallyAt > lastSeenRallyAt && !rallyTriggered && rallyCd <= 0) {
          lastSeenRallyAt = rm.rallyAt;
          rallyTriggered = true;
          rallyCount = 3.0;
          root.querySelector("#btn-act-rally")?.classList.add("counting");
          showBanner("🔥 เพื่อนกดรวมพล! 3...", true);
        }
        // Smoothly interpolate all remote allies & remote PvP opponents from Firebase room members!
        if (rm?.members) {
          for (const a of battle.allies) {
            if (!a.isRemote) continue;
            const m = rm.members[a.remoteId];
            if (!m) continue;
            a.x += ((m.x ?? a.x) - a.x) * Math.min(1, dt * 10);
            a.y += ((m.y ?? a.y) - a.y) * Math.min(1, dt * 10);
            a.facing = m.facing ?? a.facing;
            a.state = m.state || "idle";
            a.hp = Math.max(0, m.hp ?? a.hp);
            a.maxHp = m.maxHp ?? a.maxHp;
            a.animT += dt;
          }
          for (const e of battle.enemies) {
            if (!e.isRemote) continue;
            const m = rm.members[e.remoteId];
            if (!m) continue;
            e.x += ((m.x ?? e.x) - e.x) * Math.min(1, dt * 10);
            e.y += ((m.y ?? e.y) - e.y) * Math.min(1, dt * 10);
            e.facing = m.facing ?? e.facing;
            e.state = m.state || "idle";
            if (typeof m.hp === "number" && m.hp < e.hp) e.hp = Math.max(0, m.hp);
            if (e.hp <= 0 && e.deadTimer <= 0) { e.state = "dead"; e.deadTimer = 0.9; }
          }
        }
        // Process incoming online PvP / Co-op hit events
        if (rm?.hits && typeof rm.hits === "object") {
          for (const [hid, hit] of Object.entries(rm.hits)) {
            if (!hit || hit.from === myRId || processedHits.has(hid)) continue;
            if (hit.type === "pvp" && hit.targetId === myRId) {
              processedHits.add(hid);
              hurtHero(hit.dmg || 10, "", "normal", 0, null);
              roomMgr.clearHit(hid);
            } else if (hit.type === "pve" && roomMgr.getIsHost()) {
              processedHits.add(hid);
              const target = battle.enemies.find((x) => x.hp > 0 && x.role === "boss") || battle.enemies.find((x) => x.hp > 0);
              if (target) hurtEnemy(target, hit.dmg || 12, "", "normal", false, 0, 0);
              roomMgr.clearHit(hid);
            } else if (hit.type === "portal_enter" && roomMgr.getIsHost() && (mode === "coop" || mode === "boss")) {
              processedHits.add(hid);
              roomMgr.clearHit(hid);
              const nt = Math.max(battle.dangerTier + 1, Number(hit.nextTier) || (battle.dangerTier + 1));
              roomMgr.syncWorld({ wave: nt, waveKills: 0, portal: null });
              triggerStageTransition(nt);
            }
          }
        }
        // Sync wave kills, shared Flag portal, and stage transitions from Host to Guest in Co-op / Boss Hunt!
        if (!roomMgr.getIsHost() && rm?.world && (mode === "coop" || mode === "boss")) {
          if (typeof rm.world.waveKills === "number" && rm.world.waveKills > battle.waveKills) {
            battle.waveKills = rm.world.waveKills;
          }
          if (mode === "coop") {
            if (typeof rm.world.wave === "number" && rm.world.wave > battle.dangerTier && !battle.stageTrans) {
              triggerStageTransition(rm.world.wave);
            } else if (rm.world.portal && !battle.portal && !battle.stageTrans) {
              battle.enemies.length = 0;
              battle.waveKills = Math.max(battle.waveKills || 0, getWaveGoal(battle.dangerTier));
              battle.portal = { x: rm.world.portal.x, y: rm.world.portal.y, animT: 0 };
              showBanner("🚩 จงค้นหาธงผู้พิชิต! (ใครแตะก่อนก็ไปด่านถัดไปได้ทันที)", true);
            }
          } else if (mode === "boss") {
            if (typeof rm.world.wave === "number" && rm.world.wave > (profile.bossLevel || 1)) {
              profile.bossLevel = rm.world.wave;
              battle.enemies.length = 0;
              battle.bossNextDelay = 0;
              spawnWave(profile.bossLevel);
            }
          }
        }
        roomSyncTimer += dt;
        if (roomSyncTimer >= 0.18) {
          roomSyncTimer = 0;
          roomMgr.syncHero({ x: Math.round(hero.x), y: Math.round(hero.y), state: hero.state, facing: hero.facing, hp: Math.ceil(hero.hp), maxHp: hero.maxHp });
        }
        if (roomMgr.getIsHost() && (mode === "coop" || mode === "boss")) {
          worldSyncTimer += dt;
          if (worldSyncTimer >= 0.55) {
            worldSyncTimer = 0;
            roomMgr.syncWorld({
              wave: mode === "boss" ? (profile.bossLevel || 1) : battle.dangerTier,
              waveKills: battle.waveKills,
              portal: battle.portal ? { x: Math.round(battle.portal.x), y: Math.round(battle.portal.y) } : null,
            });
          }
        }
      }

      // Team Rally Countdown & Full-Arena Simultaneous Skill!
      if (rallyCd > 0) rallyCd = Math.max(0, rallyCd - dt);
      if (rallyTriggered) {
        rallyCount -= dt;
        const rTxt = root.querySelector("#aa-rally-txt");
        if (rTxt) rTxt.textContent = String(Math.max(1, Math.ceil(rallyCount)));
        if (rallyCount <= 0) {
          rallyTriggered = false;
          rallyCd = mode === "pvp" ? RALLY_COOLDOWN_PVP : RALLY_COOLDOWN_PVE;
          root.querySelector("#btn-act-rally")?.classList.remove("counting");
          showBanner("⚡ รวมพลปลดปล่อยสกิลทั้งทีม!!", true);
          battle.shake = 18;
          // Pull AI allies to hero for unified team strike!
          for (let ai = 0; ai < (battle.allies || []).length; ai++) {
            const al = battle.allies[ai];
            if (al && !al.isRemote && al.hp > 0) {
              al.x = Math.max(WALK_LEFT, Math.min(WALK_RIGHT, hero.x - hero.facing * (48 + ai * 26)));
              al.y = Math.max(WALK_TOP, Math.min(WALK_BOTTOM, hero.y + (ai % 2 === 0 ? -36 : 36)));
              al.state = "skill";
            }
          }
          battle.guardianFx = { x: hero.x - hero.facing * 48, y: hero.y, life: 1.3, maxLife: 1.3, r: 420, color: "#fde047", powerStrip: battle.guardianPowerStrip || null };
          const totalTeamDmg = (guardian.power + hero.atk * 2.1) * (1 + (battle.allies?.length || 0) * 0.45);
          for (const e of battle.enemies) {
            if (e.hp > 0) hurtEnemy(e, totalTeamDmg, hero.atkElement, hero.atkLine, true, (e.x >= hero.x ? 1 : -1) * 44, 0);
          }
          if (guardian.healPct) hero.hp = Math.min(hero.maxHp, hero.hp + Math.round(hero.maxHp * guardian.healPct));
        }
      } else {
        const rb = root.querySelector("#btn-act-rally");
        const rt = root.querySelector("#aa-rally-txt");
        if (rb && rt) {
          rb.classList.toggle("cooling", rallyCd > 0);
          rt.textContent = rallyCd > 0 ? String(Math.ceil(rallyCd)) : "รวมพล";
        }
      }

      // Render compact teammate HUD badges
      const allyHud = root.querySelector("#aa-ally-hud-list");
      if (allyHud && battle.allies?.length) {
        allyHud.innerHTML = battle.allies.map((a, i) => `
          <div class="aa-ally-hud-mini">
            <img src="${esc(a.cls.portrait)}" alt="">
            <div style="flex:1;min-width:0;">
              <div class="aa-ally-hud-name">${esc(a.cls.name)} #${i + 2}</div>
              <div class="aa-bar"><div class="aa-bar-fill aa-bar-hp" style="width:${Math.round((Math.max(0, a.hp) / Math.max(1, a.maxHp)) * 100)}%"></div></div>
            </div>
          </div>
        `).join("");
      }

      // Hero movement (Joystick + WASD)
      let mx = battle.joyX, my = battle.joyY;
      if (battle.keys.w || battle.keys.arrowup) my -= 1;
      if (battle.keys.s || battle.keys.arrowdown) my += 1;
      if (battle.keys.a || battle.keys.arrowleft) mx -= 1;
      if (battle.keys.d || battle.keys.arrowright) mx += 1;
      const mlen = Math.hypot(mx, my);
      if (mlen > 1) { mx /= mlen; my /= mlen; }

      const wSpd = (battle.weather?.spdMult || 1) * (hero.chillTimer > 0 ? 0.75 : 1.0) * (hero.spdBuffTimer > 0 ? 1.28 : 1.0);
      if (hero.stunTimer > 0) {
        hero.state = "hurt";
        hero.isCharging = false;
        hero.chargeHold = 0;
      } else if (hero.dashTime > 0) {
        hero.dashTime -= dt;
        // Allow real-time steering during Dash with Joystick or WASD!
        if (mlen > 0.12) {
          const blend = Math.min(1, dt * 14);
          hero.dashDirX += (mx - hero.dashDirX) * blend;
          hero.dashDirY += (my - hero.dashDirY) * blend;
          const dl = Math.hypot(hero.dashDirX, hero.dashDirY) || 1;
          hero.dashDirX /= dl;
          hero.dashDirY /= dl;
          if (Math.abs(hero.dashDirX) > 0.08) hero.facing = hero.dashDirX >= 0 ? 1 : -1;
        }
        hero.x += hero.dashDirX * 640 * dt;
        hero.y += hero.dashDirY * 440 * dt;
      } else if (hero.isCharging || hero.beamLockTimer > 0) {
        // Stationary charge & beam firing — hero stands firm in skill animation pose!
        if (hero.isCharging && Math.abs(mx) > 0.15) hero.facing = mx >= 0 ? 1 : -1;
        hero.state = "skill";
      } else {
        hero.x += mx * hero.speed * wSpd * dt;
        hero.y += my * hero.speed * 0.78 * wSpd * dt;
        if (Math.abs(mx) > 0.08) hero.facing = mx >= 0 ? 1 : -1;
      }
      hero.x = Math.max(WALK_LEFT, Math.min(WALK_RIGHT, hero.x));
      hero.y = Math.max(WALK_TOP, Math.min(WALK_BOTTOM, hero.y));
      // Soft collision push-out against school props (heavy always blocks, liftable can be jumped over!)
      for (const pr of battle.props || []) {
        if (!pr.isHeavy && hero.z > 28) continue;
        const dx = hero.x - pr.x, dy = hero.y - pr.y;
        const dist = Math.hypot(dx, dy) || 1;
        const minDist = pr.r + 22;
        if (dist < minDist) {
          hero.x = pr.x + (dx / dist) * minDist;
          hero.y = pr.y + (dy / dist) * minDist;
        }
      }

      // Jump physics
      if (hero.z > 0 || hero.vz !== 0) {
        hero.z += hero.vz * dt;
        hero.vz -= 1280 * dt;
        if (hero.z <= 0) { hero.z = 0; hero.vz = 0; }
      }
      if (hero.stateTimer <= 0 && hero.dashTime <= 0 && hero.z <= 0 && !hero.isCharging && hero.beamLockTimer <= 0) {
        hero.state = mlen > 0.12 ? "run" : "idle";
      }
      hero.animT += dt;

      // Always-present Immortal Companion Pet AI (follows hero, attacks for 25%..50% ATK, flinches on hit!)
      const pu = battle.petUnit;
      if (pu) {
        pu.animT += dt;
        pu.atkCd = Math.max(0, pu.atkCd - dt);
        pu.spiritCd = Math.max(0, (pu.spiritCd || 0) - dt);
        pu.atkAnim = Math.max(0, pu.atkAnim - dt);
        pu.skillAnim = Math.max(0, (pu.skillAnim || 0) - dt);
        pu.hurtTimer = Math.max(0, pu.hurtTimer - dt);
        pu.moving = false;
        if (pu.hurtTimer > 0) {
          pu.state = "hurt";
          pu.x = Math.max(WALK_LEFT, Math.min(WALK_RIGHT, pu.x + pu.vx * dt));
          pu.y = Math.max(WALK_TOP, Math.min(WALK_BOTTOM, pu.y + pu.vy * dt));
          pu.vx *= 0.88; pu.vy *= 0.88;
        } else {
          const threat = battle.enemies.find((e) => e.hp > 0 && Math.hypot(e.x - pu.x, e.y - pu.y) < 36 * e.scale);
          if (threat && threat.atkCd > 0.95) {
            pu.hurtTimer = 0.6;
            pu.state = "hurt";
            const kAng = Math.atan2(pu.y - threat.y, pu.x - threat.x);
            pu.vx = Math.cos(kAng) * 190;
            pu.vy = Math.sin(kAng) * 140;
          } else {
            const pTarget = findNearestEnemy(hero.x, hero.y, Math.min(280, getHeroVision()));
            const destX = pTarget ? pTarget.x + (pu.x >= pTarget.x ? 34 : -34) : hero.x - hero.facing * 64;
            const destY = pTarget ? pTarget.y + 8 : hero.y + 18;
            const pdx = destX - pu.x, pdy = destY - pu.y, pd = Math.hypot(pdx, pdy) || 1;
            if (pd > 12) {
              const pSpd = pd > 160 ? 270 : 195;
              pu.x += (pdx / pd) * pSpd * dt;
              pu.y += (pdy / pd) * pSpd * 0.82 * dt;
              pu.facing = pdx >= 0 ? 1 : -1;
              pu.moving = true;
            }
            if (pTarget && Math.hypot(pTarget.x - pu.x, pTarget.y - pu.y) < 58 && pu.atkCd <= 0) {
              pu.atkCd = 1.2;
              pu.facing = pTarget.x >= pu.x ? 1 : -1;
              if (hStats.spirit && pu.spiritCd <= 0) {
                pu.spiritCd = 6.0;
                triggerPet(true);
              } else {
                pu.atkAnim = 0.34;
                const petMult = 0.25 * getUpgradeMult(pu.lv); // 25% at +0, 50% at +10!
                const petDmg = Math.max(4, Math.round(hero.atk * petMult));
                battle.slashFx.push({ x: pTarget.x, y: pTarget.y - 26, r: 24, color: "#fde047", el: hStats.spirit?.element || hero.atkElement, facing: pu.facing, life: 0.16, maxLife: 0.16 });
                hurtEnemy(pTarget, petDmg, hStats.spirit?.element || hero.atkElement, hStats.pet?.line || hero.atkLine, false, pu.facing * 10, 0);
              }
            }
            pu.state = pu.skillAnim > 0 ? "skill" : pu.atkAnim > 0 ? "attack" : pu.moving ? (pd > 160 ? "run" : "walk") : "idle";
          }
        }
      }

      // AI Allies (Co-op & PvP teammates)
      for (const a of battle.allies || []) {
        if (!a || a.hp <= 0) continue;
        if (a.isRemote) continue;
        a.animT += dt;
        a.atkCd = Math.max(0, a.atkCd - dt);
        const t = findNearestEnemy(hero.x, hero.y, mode === "pvp" ? 999 : getHeroVision());
        if (t) {
          const dx = t.x - a.x, dy = t.y - a.y, d = Math.hypot(dx, dy) || 1;
          a.facing = dx >= 0 ? 1 : -1;
          if (d > a.atkRange * 0.85) {
            a.x += (dx / d) * a.speed * dt;
            a.y += (dy / d) * a.speed * 0.78 * dt;
            a.state = "run";
          } else if (a.atkCd <= 0) {
            a.atkCd = 0.65;
            a.state = "attack";
            hurtEnemy(t, a.atk, "", "normal", false, a.facing * 8, 0);
          }
        } else {
          a.state = "idle";
        }
      }

      // Tactical Squad Pattern rotates randomly every ~14s (pincer | blitz | outerRing | surround)
      const SQUAD_PATTERNS = ["pincer", "blitz", "outerRing", "surround"];
      if (!battle.squadPattern || (battle.squadPatternTimer = (battle.squadPatternTimer || 0) - dt) <= 0) {
        battle.squadPattern = SQUAD_PATTERNS[Math.floor(Math.random() * SQUAD_PATTERNS.length)];
        battle.squadPatternTimer = 14;
      }
      // System 3: Attack Token Queue — max 3 non-boss melee engagers rush up close at once; others flank/circle!
      const engagerSet = new Set();
      const meleeCands = [];
      for (let k = 0; k < battle.enemies.length; k++) {
        const ce = battle.enemies[k];
        if (!ce || ce.hp <= 0 || ce.isRemote) continue;
        if (ce.role === "boss" || ce.role === "miniboss" || ce.archetype === "ranged" || ce.archetype === "aoe") {
          engagerSet.add(ce);
        } else {
          meleeCands.push({ ce, d: Math.hypot(ce.x - hero.x, ce.y - hero.y) });
        }
      }
      meleeCands.sort((a, b) => a.d - b.d);
      const maxMeleeActive = battle.squadPattern === "blitz" ? 2 : 3;
      for (let k = 0; k < Math.min(maxMeleeActive, meleeCands.length); k++) engagerSet.add(meleeCands[k].ce);
      const heroBeamThreat = (hero.isCharging && hero.chargeHold > 0.22) || (battle.chargeBeams?.length > 0);
      let activeBlitzers = battle.enemies.filter((x) => x && x.hp > 0 && x.chargeTime > 0).length;

      // Enemies AI (Flank Slots + 4 Squad Patterns + Charge Scatter Dodge + Attack Queue!)
      for (let i = battle.enemies.length - 1; i >= 0; i--) {
        const e = battle.enemies[i];
        e.animT += dt;
        if (e.hp <= 0) {
          e.deadTimer -= dt;
          if (e.deadTimer <= 0) battle.enemies.splice(i, 1);
          continue;
        }
        if (e.isRemote) continue;
        e.stateTimer = Math.max(0, e.stateTimer - dt);
        e.atkCd = Math.max(0, e.atkCd - dt);
        if (e.beamCd > 0) e.beamCd = Math.max(0, e.beamCd - dt);

        // ครูเดียว Boss Mega-Beam Charge Phase (1.3s warning so player can Dash / Jump / Luangta!)
        if (e.beamChargeTimer > 0) {
          e.beamChargeTimer -= dt;
          e.state = "skill";
          e.facing = hero.x >= e.x ? 1 : -1;
          if (e.beamChargeTimer <= 0) {
            const isLast = Boolean(e.tpl?.isLastBoss);
            const isDeaw = Boolean(e.tpl?.isDeawBoss);
            const bDir = e.facing >= 0 ? 1 : -1;
            const bDur = isLast ? 1.55 : isDeaw ? 1.15 : 0.95;
            battle.bossBeams.push({
              owner: e,
              x: e.x + bDir * 36 * e.scale,
              y: e.y - 46 * e.scale,
              dir: bDir,
              len: isLast ? 1200 : isDeaw ? 920 : 760,
              halfH: isLast ? 132 : isDeaw ? 84 : 68,
              life: bDur,
              maxLife: bDur,
              isLastBoss: isLast,
              isDeawBoss: isDeaw,
              sheetObj: e.beamSheetObj || battle.fxChargeBeam || null,
              hitHero: false,
              dodgedHero: false,
            });
            battle.shake = Math.max(battle.shake || 0, isLast ? 18 : isDeaw ? 12 : 9);
          }
          continue;
        }

        // Status DoTs (poison / burn) & crowd control (chill / stun)
        if (e.poisonTimer > 0) {
          e.poisonTimer -= dt;
          e.poisonTick = (e.poisonTick || 0) + dt;
          if (e.poisonTick >= 1.0) {
            e.poisonTick = 0;
            const pd = Math.max(2, Math.round(e.poisonDps || 4));
            e.hp = Math.max(0, e.hp - pd);
            addPopup(e.x, e.y - 68 * e.scale, `☠️ -${pd}`, "#86efac", 13);
            if (e.hp <= 0) { e.state = "dead"; e.deadTimer = 0.9; onEnemyKill(e); continue; }
          }
        }
        if (e.burnTimer > 0) {
          e.burnTimer -= dt;
          e.burnTick = (e.burnTick || 0) + dt;
          if (e.burnTick >= 1.0) {
            e.burnTick = 0;
            const bd = Math.max(2, Math.round(e.burnDps || 5));
            e.hp = Math.max(0, e.hp - bd);
            addPopup(e.x, e.y - 68 * e.scale, `🔥 -${bd}`, "#fdba74", 13);
            if (e.hp <= 0) { e.state = "dead"; e.deadTimer = 0.9; onEnemyKill(e); continue; }
          }
        }
        if (e.bleedTimer > 0) {
          e.bleedTimer -= dt;
          e.bleedTick = (e.bleedTick || 0) + dt;
          if (e.bleedTick >= 1.0) {
            e.bleedTick = 0;
            const bl = Math.max(2, Math.round(e.bleedDps || 5));
            e.hp = Math.max(0, e.hp - bl);
            addPopup(e.x + 12, e.y - 82 * e.scale, `🩸 -${bl}`, "#fb7185", 13);
            if (e.hp <= 0) { e.state = "dead"; e.deadTimer = 0.9; onEnemyKill(e); continue; }
          }
        }
        if (e.chillTimer > 0) e.chillTimer -= dt;
        if (e.guardTimer > 0) {
          e.guardTimer -= dt;
          e.state = "guard";
          continue;
        }
        if (e.stunTimer > 0) {
          e.stunTimer -= dt;
          e.state = "hurt";
          continue;
        }
        const effSpeed = e.speed * (e.archetype === "charger" ? 1.42 : 1.0) * (e.chillTimer > 0 ? (e.chillMult || 0.72) : 1.0);
        e.dodgeCd = Math.max(0, (e.dodgeCd || 0) - dt);
        e.blitzCd = Math.max(0, (e.blitzCd || 0) - dt);

        // Charge Scatter / Vertical Beam Dodge when player charges or fires straight beam!
        if (e.dodgeTime > 0) {
          e.dodgeTime -= dt;
          e.y = Math.max(WALK_TOP, Math.min(WALK_BOTTOM, e.y + e.dodgeVy * dt));
          e.x = Math.max(WALK_LEFT, Math.min(WALK_RIGHT, e.x + (e.orbitDir || 1) * 70 * dt));
          e.state = "jump";
          continue;
        }
        if (heroBeamThreat && e.dodgeCd <= 0 && e.chargeTime <= 0 && e.beamChargeTimer <= 0) {
          const inFront = (e.x - hero.x) * hero.facing > 15 && Math.abs(e.x - hero.x) < 480;
          if (inFront && Math.abs(e.y - hero.y) < 76) {
            const dodgeChance = e.role === "boss" ? 0.55 : 0.68;
            e.dodgeCd = 3.6 + Math.random() * 1.4;
            if (Math.random() < dodgeChance) {
              const dirY = e.y >= hero.y ? (e.y < WALK_BOTTOM - 70 ? 1 : -1) : (e.y > WALK_TOP + 70 ? -1 : 1);
              e.dodgeVy = dirY * 330;
              e.dodgeTime = 0.34;
              e.state = "jump";
              continue;
            }
          }
        }

        if (e.chargeTime > 0) {
          e.chargeTime -= dt;
          e.x = Math.max(WALK_LEFT, Math.min(WALK_RIGHT, e.x + e.chargeVx * dt));
          e.y = Math.max(WALK_TOP, Math.min(WALK_BOTTOM, e.y + e.chargeVy * dt));
          e.state = "dash";
          if (hero.z < 34 && Math.hypot(e.x - hero.x, e.y - hero.y) < 44 * e.scale) {
            hurtHero(e.atk * 1.25, e.element, e.line, e.chargeVx >= 0 ? 36 : -36, e);
            e.chargeTime = 0;
          }
          continue;
        }

        // Stronger enemy separation (prevents conga lines & stacking into one blob!)
        for (let j = i - 1; j >= 0; j--) {
          const o = battle.enemies[j];
          if (!o || o.hp <= 0) continue;
          const sx = e.x - o.x, sy = e.y - o.y;
          const sd = Math.hypot(sx, sy);
          if (sd > 0 && sd < 58) {
            const push = (58 - sd) * 0.28;
            e.x += (sx / sd) * push;
            e.y += (sy / sd) * push;
            o.x -= (sx / sd) * push;
            o.y -= (sy / sd) * push;
          }
        }

        const dx = hero.x - e.x, dy = hero.y - e.y, d = Math.hypot(dx, dy) || 1;
        e.facing = dx >= 0 ? 1 : -1;

        // Out-of-Light Loading Hold: keep enemies outside the visible light circle until their sprite sheet is 100% ready!
        if (!e.sheet && d > LIGHT_OUTER_RADIUS * 0.85) {
          e.state = "idle";
          continue;
        }

        // Slowly rotate personal flank slot so enemies continuously weave & surround!
        e.slotAngle = (e.slotAngle || 0) + (e.orbitDir || 1) * 0.42 * dt;
        const pat = battle.squadPattern || "surround";
        const hasToken = engagerSet.has(e);

        // Compute tactical target coordinates instead of marching straight at (hero.x, hero.y)!
        let targetAngle = e.slotAngle;
        if (pat === "pincer") {
          // Bias to left/right flanking arcs (+top/bottom offset so they pinch from 2 sides!)
          const sideBase = Math.cos(e.slotAngle) >= 0 ? 0 : Math.PI;
          targetAngle = sideBase + (e.orbitDir || 1) * (0.48 + 0.25 * Math.sin(e.animT * 1.3));
        } else if (pat === "outerRing" && (e.archetype === "ranged" || e.archetype === "aoe")) {
          // Spread ranged/AoE cleanly to the 4 outer diagonal corners!
          const cornerIdx = Math.abs(Math.round(e.slotAngle / (Math.PI / 2))) % 4;
          targetAngle = (cornerIdx * Math.PI / 2) + Math.PI / 4;
        }

        // Pattern: Scatter & Blitz — ONLY miniboss/boss/Last Boss can charge-ram!
        if (pat === "blitz" && !hasToken && e.blitzCd <= 0 && activeBlitzers < 2 && d > 130 && d < 360 && (e.role === "miniboss" || e.role === "boss")) {
          e.blitzCd = 4.2 + Math.random() * 2.0;
          activeBlitzers++;
          e.chargeVx = (dx / d) * 620;
          e.chargeVy = (dy / d) * 480;
          e.chargeTime = 0.36;
          e.state = "dash";
          continue;
        }

        if (e.archetype === "ranged" && d < 185) {
          // Kite backward + strafe sideways to hold outer shooting perimeter!
          const kx = -(dx / d) * 0.78 + (-dy / d) * (e.orbitDir || 1) * 0.52;
          const ky = -(dy / d) * 0.68 + (dx / d) * (e.orbitDir || 1) * 0.52;
          e.x = Math.max(WALK_LEFT, Math.min(WALK_RIGHT, e.x + kx * effSpeed * dt));
          e.y = Math.max(WALK_TOP, Math.min(WALK_BOTTOM, e.y + ky * effSpeed * 0.82 * dt));
          if (e.stateTimer <= 0) e.state = "walk";
        } else if (e.archetype === "ranged" && d > 210 && e.atkCd > 0.35) {
          // Orbit toward personal outer corner while reloading!
          const desiredR = Math.min(320, e.range * 0.92);
          const gx = hero.x + Math.cos(targetAngle) * desiredR;
          const gy = hero.y + Math.sin(targetAngle) * desiredR * 0.72;
          const gdx = gx - e.x, gdy = gy - e.y, gd = Math.hypot(gdx, gdy) || 1;
          if (gd > 26) {
            e.x = Math.max(WALK_LEFT, Math.min(WALK_RIGHT, e.x + (gdx / gd) * effSpeed * 0.85 * dt));
            e.y = Math.max(WALK_TOP, Math.min(WALK_BOTTOM, e.y + (gdy / gd) * effSpeed * 0.72 * dt));
            if (e.stateTimer <= 0) e.state = "walk";
          }
        } else if (e.archetype === "aoe" && d < 215 && e.atkCd > 0.4) {
          // Strafe / orbit outside while preparing AoE!
          e.x = Math.max(WALK_LEFT, Math.min(WALK_RIGHT, e.x + (-dy / d) * (e.orbitDir || 1) * effSpeed * 0.72 * dt));
          e.y = Math.max(WALK_TOP, Math.min(WALK_BOTTOM, e.y + (dx / d) * (e.orbitDir || 1) * effSpeed * 0.58 * dt));
          if (e.stateTimer <= 0) e.state = "walk";
        } else if (!hasToken) {
          // Waiting in Attack Queue: circle & weave at outer ring (185-245px) ready to flank!
          const holdR = pat === "blitz" ? 245 : 195;
          const gx = hero.x + Math.cos(targetAngle) * holdR;
          const gy = hero.y + Math.sin(targetAngle) * holdR * 0.72;
          const gdx = gx - e.x, gdy = gy - e.y, gd = Math.hypot(gdx, gdy) || 1;
          e.x = Math.max(WALK_LEFT, Math.min(WALK_RIGHT, e.x + (gdx / gd) * effSpeed * 0.88 * dt));
          e.y = Math.max(WALK_TOP, Math.min(WALK_BOTTOM, e.y + (gdy / gd) * effSpeed * 0.75 * dt));
          if (e.stateTimer <= 0) e.state = "walk";
        } else if (d > e.range) {
          // Active engager curves toward its personal flank slot around hero (never straight conga line!)
          const slotR = Math.max(36, e.range * 0.75);
          const gx = hero.x + Math.cos(targetAngle) * slotR;
          const gy = hero.y + Math.sin(targetAngle) * slotR * 0.65;
          const gdx = gx - e.x, gdy = gy - e.y, gd = Math.hypot(gdx, gdy) || 1;
          e.x = Math.max(WALK_LEFT, Math.min(WALK_RIGHT, e.x + (gdx / gd) * effSpeed * dt));
          e.y = Math.max(WALK_TOP, Math.min(WALK_BOTTOM, e.y + (gdy / gd) * effSpeed * 0.82 * dt));
          if (e.stateTimer <= 0) e.state = "walk";
        } else if (e.atkCd <= 0) {
          if (e.archetype === "melee") {
            e.atkCd = 1.25;
            e.state = "attack"; e.stateTimer = 0.3;
            if (hero.z < 30 && d <= e.range + 24) hurtHero(e.atk, e.element, e.line, e.facing * 20, e);
          } else if (e.archetype === "ranged") {
            e.atkCd = 1.9;
            e.state = "attack"; e.stateTimer = 0.3;
            battle.projectiles.push({
              from: "enemy",
              x: e.x + e.facing * 24, y: e.y - 36,
              vx: (dx / d) * 300, vy: (dy / d) * 300,
              dmg: e.atk, el: e.element, line: e.line, radius: 10,
              pierce: 1, hitIds: new Set(), color: "#fb7185", life: 2.2, owner: e,
            });
          } else if (e.role === "boss" || e.role === "miniboss") {
            // ครูเดียว Bosses always charge & fire their elemental mega-beam; regular Bosses occasionally fire the rainbow beam!
            if (e.role === "boss" && e.beamCd <= 0 && Math.abs(hero.y - e.y) < 220) {
              if (e.tpl?.isDeawBoss || Math.random() < 0.45) {
                e.beamCd = e.tpl?.isLastBoss ? 8.5 : e.tpl?.isDeawBoss ? 10.5 : 14.0;
                e.beamChargeTimer = e.tpl?.isLastBoss ? 1.35 : 1.2;
                e.state = "skill";
                e.stateTimer = e.beamChargeTimer;
                triggerBossAlert();
                showBanner(`⚡ ${e.tpl.name} กำลังชาร์จลำแสง! แดช/กระโดด/ใช้หลวงตาหลบ!`, true);
                continue;
              } else {
                e.beamCd = 4.5;
              }
            }
            // Randomly pick between charge slam, radial energy burst, or AoE circle!
            const roll = Math.random();
            e.atkCd = e.tpl?.isLastBoss ? 1.85 : e.role === "boss" ? 2.25 : 2.65;
            e.state = "skill"; e.stateTimer = 0.52;
            if (roll < 0.34) {
              // Charge dash toward hero
              battle.telegraphs.push({ type: "line", x: e.x, y: e.y, dx: dx / d, dy: dy / d, len: e.tpl?.isLastBoss ? 370 : 320, t: 0.58, maxT: 0.58, dmg: e.atk * 1.25, el: e.element, line: e.line, owner: e });
              battle.slashFx.push({ x: e.x + e.facing * 42, y: e.y - 36, r: 115, isEnemy: true, facing: e.facing, life: 0.32, maxLife: 0.32 });
            } else if (roll < 0.68) {
              // Radial energy burst projectiles
              const pCount = e.tpl?.isLastBoss ? 10 : e.role === "boss" ? 6 : 4;
              for (let k = 0; k < pCount; k++) {
                const a = (Math.PI * 2 * k) / pCount + e.animT;
                battle.projectiles.push({
                  from: "enemy", x: e.x, y: e.y - 44,
                  vx: Math.cos(a) * 260, vy: Math.sin(a) * 225,
                  dmg: e.atk * 0.78, el: e.element, line: e.line, radius: 12,
                  pierce: 1, hitIds: new Set(), color: e.tpl?.isLastBoss ? "#facc15" : "#c084fc", life: 2.5, owner: e,
                });
              }
              battle.slashFx.push({ x: e.x, y: e.y - 40, r: 120, isEnemy: true, facing: e.facing, life: 0.34, maxLife: 0.34 });
            } else {
              // Targeted AoE slam
              battle.telegraphs.push({ type: "circle", x: hero.x, y: hero.y, r: e.tpl?.isLastBoss ? 155 : e.role === "boss" ? 130 : 92, t: 0.72, maxT: 0.72, dmg: e.atk * 1.22, el: e.element, line: e.line, owner: e });
            }
          } else if (e.archetype === "aoe") {
            e.atkCd = e.role === "boss" ? 2.4 : 2.8;
            e.state = "skill"; e.stateTimer = 0.55;
            battle.telegraphs.push({ type: "circle", x: hero.x, y: hero.y, r: e.role === "boss" ? 130 : 85, t: 0.78, maxT: 0.78, dmg: e.atk * 1.2, el: e.element, line: e.line, owner: e });
            if (e.role === "boss") {
              // Extra radial projectile burst FX for epic boss fights!
              for (let k = 0; k < 6; k++) {
                const a = (Math.PI * 2 * k) / 6 + e.animT;
                battle.projectiles.push({
                  from: "enemy", x: e.x, y: e.y - 44,
                  vx: Math.cos(a) * 250, vy: Math.sin(a) * 220,
                  dmg: e.atk * 0.75, el: e.element, line: e.line, radius: 12,
                  pierce: 1, hitIds: new Set(), color: "#c084fc", life: 2.4, owner: e,
                });
              }
              battle.slashFx.push({ x: e.x, y: e.y - 40, r: 120, isEnemy: true, facing: e.facing, life: 0.34, maxLife: 0.34 });
            }
          } else if (e.archetype === "charger") {
            if (e.role === "miniboss" || e.role === "boss") {
              e.atkCd = e.role === "boss" ? 2.0 : 2.3;
              e.state = "skill"; e.stateTimer = 0.36;
              battle.telegraphs.push({ type: "line", x: e.x, y: e.y, dx: dx / d, dy: dy / d, len: 360, t: 0.42, maxT: 0.42, dmg: e.atk * 1.25, el: e.element, line: e.line, owner: e });
              if (e.role === "boss") {
                battle.slashFx.push({ x: e.x + e.facing * 40, y: e.y - 36, r: 110, isEnemy: true, facing: e.facing, life: 0.32, maxLife: 0.32 });
              }
            } else {
              // Regular mobs do not charge-ram; they perform a normal melee strike
              e.atkCd = 1.25;
              e.state = "attack"; e.stateTimer = 0.3;
              if (hero.z < 30 && d <= e.range + 24) hurtHero(e.atk, e.element, e.line, e.facing * 20, e);
            }
          }
        } else if (e.stateTimer <= 0) {
          e.state = "idle";
        }
      }

      // Telegraphs (strict Fog of War applies during render!)
      for (let i = battle.telegraphs.length - 1; i >= 0; i--) {
        const tg = battle.telegraphs[i];
        tg.t -= dt;
        if (tg.t <= 0) {
          if (tg.type === "circle") {
            battle.slashFx.push({ x: tg.x, y: tg.y, r: tg.r, isEnemy: true, facing: 1, life: 0.28, maxLife: 0.28 });
            if (hero.z < 36 && Math.hypot(hero.x - tg.x, hero.y - tg.y) <= tg.r) {
              hurtHero(tg.dmg, tg.el, tg.line, 0, tg.owner);
            }
          } else if (tg.type === "line" && tg.owner && tg.owner.hp > 0) {
            tg.owner.chargeVx = tg.dx * 820;
            tg.owner.chargeVy = tg.dy * 640;
            tg.owner.chargeTime = 0.42;
          }
          battle.telegraphs.splice(i, 1);
        }
      }

      // Update active hero straight charge beams (sustained multi-hit damage + forced guard pose!)
      for (let i = battle.chargeBeams.length - 1; i >= 0; i--) {
        const bm = battle.chargeBeams[i];
        bm.life -= dt;
        bm.x = hero.x + bm.dir * 24;
        bm.y = hero.y - 40;
        if (bm.life <= 0) {
          battle.chargeBeams.splice(i, 1);
          continue;
        }
        bm.tickTimer -= dt;
        if (bm.tickTimer <= 0) {
          bm.tickTimer = bm.tickInterval;
          battle.shake = Math.max(battle.shake || 0, 4.5);
          for (const e of battle.enemies) {
            if (e.hp <= 0) continue;
            const relX = (e.x - bm.x) * bm.dir;
            const relY = Math.abs((e.y - 34 * e.scale) - bm.y);
            if (relX >= -24 && relX <= bm.len && relY <= bm.halfH + 26 * e.scale) {
              e.guardTimer = 0.28;
              e.state = "guard";
              e.stateTimer = 0.28;
              e.facing = -bm.dir;
              hurtEnemy(e, bm.tickDmg, bm.el, bm.line, bm.isCrit && Math.random() < 0.45, bm.dir * 8, 0);
            }
          }
        }
      }

      // Update active ครูเดียว Boss Mega-Beams (Dodge via Dash / Jump / Luangta invuln!)
      for (let i = battle.bossBeams.length - 1; i >= 0; i--) {
        const bm = battle.bossBeams[i];
        bm.life -= dt;
        if (bm.owner && bm.owner.hp > 0) {
          bm.x = bm.owner.x + bm.dir * 36 * bm.owner.scale;
          bm.y = bm.owner.y - 46 * bm.owner.scale;
        }
        if (bm.life <= 0) {
          battle.bossBeams.splice(i, 1);
          continue;
        }
        if (!bm.hitHero && hero.hp > 0) {
          const relX = (hero.x - bm.x) * bm.dir;
          const relY = Math.abs((hero.y - 34) - bm.y);
          if (relX >= -20 && relX <= bm.len && relY <= bm.halfH) {
            if (hero.dashTime > 0 || hero.z >= 26 || hero.invuln > 0) {
              if (!bm.dodgedHero) {
                bm.dodgedHero = true;
                addPopup(hero.x, hero.y - 108, "💨 หลบพลังชาร์จได้!", "#fde047", 18);
              }
            } else {
              bm.hitHero = true;
              const prevHp = hero.hp;
              if (bm.isLastBoss) {
                const targetHp = Math.max(1, Math.round(hero.maxHp * 0.05));
                hero.hp = prevHp > targetHp ? targetHp : 0;
                battle.shake = 24;
              } else if (bm.isDeawBoss) {
                const heavyDmg = Math.round(hero.maxHp * 0.625);
                hero.hp = Math.max(0, hero.hp - heavyDmg);
                battle.shake = 18;
              } else {
                const bossBeamDmg = Math.round(hero.maxHp * 0.4);
                hero.hp = Math.max(0, hero.hp - bossBeamDmg);
                battle.shake = 13;
              }
              const taken = Math.max(1, prevHp - hero.hp);
              hero.invuln = 0.65;
              hero.state = "hurt";
              hero.stateTimer = 0.35;
              hero.x = Math.max(WALK_LEFT, Math.min(WALK_RIGHT, hero.x + bm.dir * 48));
              addPopup(hero.x, hero.y - 110, `💥 -${taken}`, "#ff3b5c", 24);
              if (hero.hp <= 0) {
                hero.state = "dead";
                finishBattle(false);
              }
            }
          }
        }
      }

      // Projectiles
      for (let i = battle.projectiles.length - 1; i >= 0; i--) {
        const pr = battle.projectiles[i];
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        pr.life -= dt;
        if (pr.life <= 0) { battle.projectiles.splice(i, 1); continue; }
        if (pr.from === "player") {
          for (const e of battle.enemies) {
            if (e.hp <= 0 || pr.hitIds.has(e.id)) continue;
            if (Math.hypot(e.x - pr.x, (e.y - 36) - pr.y) <= pr.radius + 28 * e.scale) {
              pr.hitIds.add(e.id);
              hurtEnemy(e, pr.dmg, pr.el, pr.line, pr.isCrit, Math.sign(pr.vx) * 14, 0);
              pr.pierce--;
              if (pr.pierce <= 0) { battle.projectiles.splice(i, 1); break; }
            }
          }
        } else {
          if (hero.z < 36 && Math.hypot(hero.x - pr.x, (hero.y - 36) - pr.y) <= pr.radius + 24) {
            hurtHero(pr.dmg, pr.el, pr.line, Math.sign(pr.vx) * 14, pr.owner);
            battle.projectiles.splice(i, 1);
          }
        }
      }

      // Loot pickup + magnet
      for (let i = battle.loots.length - 1; i >= 0; i--) {
        const l = battle.loots[i];
        const d = Math.hypot(hero.x - l.x, hero.y - l.y);
        if (d < 130) {
          l.x += ((hero.x - l.x) / (d || 1)) * 340 * dt;
          l.y += ((hero.y - l.y) / (d || 1)) * 340 * dt;
        }
        if (d < 34) { collectLoot(l); battle.loots.splice(i, 1); }
      }

      // FX updates
      if (battle.guardianFx) { battle.guardianFx.life -= dt; if (battle.guardianFx.life <= 0) battle.guardianFx = null; }
      if (battle.petFx) { battle.petFx.life -= dt; if (battle.petFx.life <= 0) battle.petFx = null; }
      for (let i = battle.slashFx.length - 1; i >= 0; i--) { battle.slashFx[i].life -= dt; if (battle.slashFx[i].life <= 0) battle.slashFx.splice(i, 1); }
      for (let i = battle.particles.length - 1; i >= 0; i--) {
        const pt = battle.particles[i];
        pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 320 * dt; pt.life -= dt;
        if (pt.life <= 0) battle.particles.splice(i, 1);
      }
      for (const m of battle.motes) {
        m.x += m.vx * dt; m.y += m.vy * dt;
        if (m.x < -10) m.x = ARENA_W + 10;
        if (m.y > ARENA_H + 10) m.y = -10;
      }
      for (let i = battle.popups.length - 1; i >= 0; i--) {
        battle.popups[i].y += battle.popups[i].vy * dt;
        battle.popups[i].life -= dt;
        if (battle.popups[i].life <= 0) battle.popups.splice(i, 1);
      }

      // Endless Boss Hunt (Bosses ONLY, infinite scaling!) / PvP / Endless Wave Progression
      if (mode === "pvp") {
        if (battle.enemies.filter((e) => e.hp > 0).length === 0) finishBattle(true);
      } else if (mode === "boss") {
        const aliveBosses = battle.enemies.filter((e) => e.hp > 0).length;
        if (aliveBosses === 0) {
          if (!battle.bossNextDelay) {
            // Auto-collect all boss loots, advance Boss Level, heal +25%, and prepare next stronger boss wave!
            for (const l of battle.loots) collectLoot(l);
            battle.loots = [];
            const clearedLv = profile.bossLevel || 1;
            profile.bossLevel = clearedLv + 1;
            profile.wins.boss = (profile.wins.boss || 0) + 1;
            battle.runTickets += 1;
            hero.hp = Math.min(hero.maxHp, hero.hp + Math.round(hero.maxHp * 0.25));
            saveProfile();
            battle.bossNextDelay = 1.8;
            showBanner(`🏆 ชนะบอส Lv.${clearedLv}! +1🎟️ · เตรียมพบบอส Lv.${profile.bossLevel}!`, true);
          } else {
            battle.bossNextDelay -= dt;
            if (battle.bossNextDelay <= 0) {
              battle.bossNextDelay = 0;
              spawnWave(profile.bossLevel);
            }
          }
        }
      } else {
        battle.elapsed += dt;
        const aliveCount = battle.enemies.filter((e) => e.hp > 0).length;
        const waveGoal = getWaveGoal(battle.dangerTier);

        // If wave kill goal FOR THIS STAGE reached, stop spawning & wait until remaining enemies are cleared
        if (!battle.stageTrans) {
          if ((battle.waveKills || 0) >= waveGoal) {
            battle.waveClearReady = true;
            if (aliveCount === 0 && !battle.portal) {
              const px = WALK_LEFT + 140 + Math.random() * (WALK_RIGHT - WALK_LEFT - 280);
              const py = WALK_TOP + 120 + Math.random() * (WALK_BOTTOM - WALK_TOP - 240);
              battle.portal = { x: px, y: py, animT: 0 };
              if (roomMgr.getCode() && roomMgr.getIsHost()) {
                roomMgr.syncWorld({ wave: battle.dangerTier, waveKills: battle.waveKills, portal: { x: Math.round(px), y: Math.round(py) } });
              }
              showBanner("🚩 จงค้นหาธงผู้พิชิต!", true);
            }
          } else {
          const targetAlive = Math.min(34, 20 + (battle.dangerTier - 1) * 4 + (mode === "coop" ? 2 : 0));
          battle.spawnTimer -= dt;
          if (aliveCount < targetAlive && battle.spawnTimer <= 0) {
            battle.spawnTimer = Math.max(0.45, 1.0 - battle.dangerTier * 0.08);
            const coopBoost = mode === "coop" ? 1.25 : 1.0;
            const hpScale = (1 + (battle.dangerTier - 1) * 0.16) * coopBoost;
            const atkScale = 1 + (battle.dangerTier - 1) * 0.18;
            const pool = battle.dangerTier <= 1
              ? ENEMY_ROSTER.filter((e) => e.role === "mob")
              : ENEMY_ROSTER.filter((e) => e.role === "mob");
            const packSize = Math.min(targetAlive - aliveCount, 3 + Math.floor(Math.random() * 2));
            const baseAng = Math.random() * Math.PI * 2;
            const baseDist = Math.max(hero.visionRadius + 70, 380) + Math.random() * 180;
            const packX = Math.max(WALK_LEFT + 80, Math.min(WALK_RIGHT - 80, hero.x + Math.cos(baseAng) * baseDist));
            const packY = Math.max(WALK_TOP + 80, Math.min(WALK_BOTTOM - 80, hero.y + Math.sin(baseAng) * baseDist * 0.72));
            for (let k = 0; k < packSize; k++) {
              const tpl = pool[Math.floor(Math.random() * pool.length)];
              const sx = Math.max(WALK_LEFT + 30, Math.min(WALK_RIGHT - 30, packX + (Math.random() - 0.5) * 140));
              const sy = Math.max(WALK_TOP + 30, Math.min(WALK_BOTTOM - 30, packY + (Math.random() - 0.5) * 110));
              const vr = Math.random();
              const vKey = battle.dangerTier >= 2 && vr > 0.88 ? "elite" : vr > 0.72 ? "champion" : "normal";
              spawnEnemy(tpl, hpScale, atkScale, sx, sy, vKey);
            }
          }
          if (battle.kills >= battle.nextBossKill) {
            battle.nextBossKill += 32 + battle.dangerTier * 4;
            const bPool = ENEMY_ROSTER.filter((e) => (e.role === "boss" || e.role === "miniboss") && !e.isLastBoss && !e.milestoneBoss);
            const lionBoss = ENEMY_ROSTER.find((e) => e.id === "boss_winged_lion");
            const bTpl = (!battle.stageBossSpawned && lionBoss) ? lionBoss : bPool[Math.floor(Math.random() * bPool.length)];
            battle.stageBossSpawned = true;
            const bHp = (1 + battle.dangerTier * 0.16) * (mode === "coop" ? 1.25 : 1.0);
            const bx = Math.max(WALK_LEFT + 40, Math.min(WALK_RIGHT - 40, hero.x + (hero.facing >= 0 ? 480 : -480)));
            spawnEnemy(bTpl, bHp, 1 + battle.dangerTier * 0.09, bx, hero.y, "boss");
            triggerBossAlert();
            showBanner(`👑 ${bTpl.name} บุกเข้ามาแล้ว!`, true);
          }
          }
        }

        // Update active portal & trigger smooth Spotlight Wave Transition when ANY player touches Flag!
        if (battle.portal && !battle.stageTrans) {
          battle.portal.animT += dt;
          if (Math.hypot(hero.x - battle.portal.x, hero.y - battle.portal.y) < 82) {
            const nextTier = battle.dangerTier + 1;
            if (roomMgr.getCode()) {
              if (roomMgr.getIsHost()) {
                roomMgr.syncWorld({ wave: nextTier, waveKills: 0, portal: null });
              } else {
                roomMgr.pushHit({ type: "portal_enter", nextTier });
              }
            }
            triggerStageTransition(nextTier);
          }
        }
        if (battle.stageTrans) {
          const st = battle.stageTrans;
          st.t -= dt;
          if (st.phase === "closing" && st.t <= 0) {
            st.phase = "hold";
            st.t = 0.25;
            battle.portal = null;
            battle.waveClearReady = false;
            battle.dangerTier = st.nextTier;
            battle.wave = battle.dangerTier;
            if (mode === "solo" || mode === "coop") {
              profile.savedWave = profile.savedWave || { solo: 1, coop: 1 };
              profile.savedWave[mode] = battle.dangerTier;
              saveProfile();
            }
            battle.waveKills = 0;
            battle.stageBossSpawned = false;
            battle.spawnTimer = 0;
            battle.enemies.length = 0;
            battle.projectiles.length = 0;
            battle.telegraphs.length = 0;
            const wavePill = root.querySelector("#hud-wave-pill");
            const nextGoal = getWaveGoal(battle.dangerTier);
            if (wavePill) wavePill.textContent = `♾️ LV.${battle.dangerTier} · 0/${nextGoal}`;
            applyEnv(true);
            hero.x = (WALK_LEFT + WALK_RIGHT) / 2;
            hero.y = (WALK_TOP + WALK_BOTTOM) / 2;
            spawnWave(battle.dangerTier);
            const ht = root.querySelector("#hud-hero-title");
            if (ht) ht.textContent = `[${getHeroTitle()}]`;
          } else if (st.phase === "hold" && st.t <= 0) {
            root.querySelector("#aa-stage-trans")?.classList.remove("show");
            battle.stageTrans = null;
            battle.lightScale = 0.42;
            battle.introRevealTimer = 1.55;
            if (battle.dangerTier % 10 !== 0) {
              const tod = battle.isNight ? "🌙 กลางคืน · มอนโหด+25%" : "☀️ กลางวัน";
              showBanner(`🗺️ LV.${battle.dangerTier} (${battle.bgIsOutdoor ? "ภายนอก" : "ภายใน"} · ${tod})`, battle.isNight);
            }
          }
        }
      }
    }

    // Smoothly lerp spotlight scale (Wave Transition close -> Blind 50% (half!) -> Intro 50% -> Full 100%)
    const isBlinded = hero.blindTimer > 0;
    const targetLightScale = battle.stageTrans
      ? 0.0
      : isBlinded
        ? 0.50
        : battle.introRevealTimer > 0
          ? 0.50
          : 1.0;
    const lerpSpd = battle.stageTrans ? 9.5 : 4.5;
    battle.lightScale += (targetLightScale - battle.lightScale) * Math.min(1, dt * lerpSpd);

    /* ---- Render 2.5D World on Canvas with HERO-CENTERED CAMERA ---- */
    const vis = getHeroVision();
    const camX = Math.max(0, Math.min(WORLD_W - ARENA_W, hero.x - ARENA_W / 2));
    const camY = Math.max(0, Math.min(WORLD_H - ARENA_H, hero.y - ARENA_H / 2));
    ctx.fillStyle = "#141418";
    ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    const flicker = Math.sin(ts * 0.0032) * LIGHT_FLICKER_AMP;
    const isDayClear = !battle.isNight && !battle.stageTrans && !isBlinded && !(battle.introRevealTimer > 0) && battle.lightScale > 0.96;
    const dayNightScale = battle.isNight ? 0.92 : 1.0;
    const outerR = Math.round(Math.max(0, (LIGHT_OUTER_RADIUS + flicker) * battle.lightScale * dayNightScale));
    const inLight = (x, y, pad = 20) => isDayClear || Math.hypot(x - hero.x, y - hero.y) <= outerR * 0.94 + pad;
    const lightFade = (x, y) => {
      if (isDayClear) return 1;
      const d = Math.hypot(x - hero.x, y - hero.y);
      const fadeStart = outerR * 0.62;
      const fadeEnd = outerR * 0.92;
      if (d <= fadeStart) return 1;
      if (d >= fadeEnd) return 0;
      return 1 - (d - fadeStart) / Math.max(1, fadeEnd - fadeStart);
    };
    const inView = (x, y, m = 160) => x >= camX - m && x <= camX + ARENA_W + m && y >= camY - m && y <= camY + ARENA_H + m;
    ctx.save();
    if (battle.shake > 0) {
      ctx.translate((Math.random() - 0.5) * battle.shake, (Math.random() - 0.5) * battle.shake);
      battle.shake = Math.max(0, battle.shake - dt * 28);
    }
    ctx.translate(-camX, -camY);

    // Draw LARGE 2x2 grid of exact native 1280x720 stage tiles (ZERO zoom / ZERO stretch!)
    const bgSrc = battle.bgSrc || SEAMLESS_BG_TILE || STAGE_BGS[0];
    const bgImg = loadSimpleImg(bgSrc);
    if (bgImg?.complete && bgImg.naturalWidth > 0) {
      const tileW = ARENA_W;
      const tileH = ARENA_H;
      for (let ty = 0; ty < 2; ty++) {
        for (let tx = 0; tx < 2; tx++) {
          ctx.save();
          const fx = tx === 1;
          const fy = ty === 1;
          const dx = tx * tileW;
          const dy = ty * tileH;
          ctx.translate(dx + (fx ? tileW : 0), dy + (fy ? tileH : 0));
          ctx.scale(fx ? -1 : 1, fy ? -1 : 1);
          ctx.drawImage(bgImg, 0, 0, tileW, tileH);
          ctx.restore();
        }
      }
    }
    // Canvas dashed arena boundary line & charge telegraph lines removed for clean, flicker-free rendering!

    // Loots on ground — bobbing + tier glow (revealed naturally by light radius)
    const bob = Math.sin(ts * 0.006) * 4;
    for (const l of battle.loots) {
      if (!inView(l.x, l.y, 64) || !inLight(l.x, l.y, 0)) continue;
      if (l.type === "gear" && l.gear) {
        const gi = loadSimpleImg(l.gear.img);
        const tc = TIER_COLORS[l.gear.tier] || TIER_COLORS[1];
        ctx.save();
        ctx.fillStyle = tc.bg;
        ctx.beginPath(); ctx.arc(l.x, l.y - 12 + bob, 20, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = tc.border; ctx.lineWidth = 2; ctx.stroke();
        if (gi?.complete) ctx.drawImage(gi, l.x - 16, l.y - 28 + bob, 32, 32);
        ctx.restore();
      } else {
        ctx.save();
        ctx.font = "22px sans-serif"; ctx.textAlign = "center";
        ctx.fillText(l.type === "coin" ? "💰" : l.type === "ticket" ? "🎟️" : "💚", l.x, l.y + bob);
        ctx.restore();
      }
    }

    // Depth-sorted actors (draw ALL enemies normally so smooth darkness overlay gradually reveals them)
    const drawList = [{ y: hero.y, draw: () => drawUnit(hero, 0.72) }];
    for (const pr of battle.props || []) {
      if (!inView(pr.x, pr.y, 180)) continue;
      const pSet = pr.isHeavy ? battle.heavyProps : battle.liftProps;
      const pImg = pSet?.list?.[pr.idx % (pSet.list.length || 1)];
      if (!pImg) continue;
      drawList.push({
        y: pr.y,
        draw: () => {
          const pw = pSet.w * pr.scale;
          const ph = pSet.h * pr.scale;
          ctx.save();
          ctx.drawImage(pImg, pr.x - pw / 2, pr.y - ph + 14, pw, ph);
          ctx.restore();
        },
      });
    }
    if (battle.petUnit) {
      const pu = battle.petUnit;
      drawList.push({
        y: pu.y,
        draw: () => {
          if (pu.sheet) {
            if (pu._lastState !== pu.state) {
              pu._lastState = pu.state;
              if (pu.state === "attack" || pu.state === "skill" || pu.state === "hurt") pu.animT = 0;
            }
            const row = ROW_MAP[pu.state] ?? 0;
            const frames = pu.sheet.framesByRow?.[row]?.length ? pu.sheet.framesByRow[row] : pu.sheet.framesByRow?.[0];
            const fps = ROW_FPS[pu.state] ?? 8;
            const fIdx = Math.floor(pu.animT * fps) % (frames?.length || 1);
            const pf = frames?.[fIdx];
            if (pf) {
              ctx.save();
              ctx.fillStyle = "rgba(0,0,0,0.28)";
              ctx.beginPath(); ctx.ellipse(pu.x, pu.y + 4, 22, 8, 0, 0, Math.PI * 2); ctx.fill();
              ctx.translate(pu.x, pu.y);
              ctx.scale(pu.facing >= 0 ? 0.48 : -0.48, 0.48);
              ctx.drawImage(pf, -pu.sheet.w / 2, -pu.sheet.h + 14);
              ctx.restore();
              return;
            }
          }
          if (pu.img?.complete && pu.img.naturalWidth > 0) {
            const isAtk = pu.atkAnim > 0;
            const lungeX = isAtk ? pu.facing * Math.sin((pu.atkAnim / 0.28) * Math.PI) * 14 : 0;
            const waddle = pu.moving ? Math.sin(pu.animT * 15) * 0.11 : 0;
            const strideY = pu.moving ? -Math.abs(Math.sin(pu.animT * 15)) * 1.8 : 0;
            const tilt = isAtk ? pu.facing * 0.24 : waddle;
            const breathY = (!pu.moving && !isAtk) ? 1 + Math.sin(pu.animT * 3.5) * 0.025 : 1;
            ctx.save();
            ctx.fillStyle = "rgba(0,0,0,0.28)";
            ctx.beginPath(); ctx.ellipse(pu.x + lungeX * 0.5, pu.y + 3, 18, 7, 0, 0, Math.PI * 2); ctx.fill();
            if (pu.hurtTimer > 0 && Math.floor(pu.hurtTimer * 18) % 2 === 0) ctx.globalAlpha = 0.52;
            ctx.translate(pu.x + lungeX, pu.y + strideY);
            if (tilt) ctx.rotate(tilt);
            ctx.scale(pu.facing >= 0 ? 1 : -1, breathY);
            ctx.drawImage(pu.img, -24, -44, 48, 48);
            ctx.restore();
          }
        },
      });
    }
    for (const a of battle.allies || []) {
      if (a && a.hp > 0 && inView(a.x, a.y, 160)) drawList.push({ y: a.y, draw: () => drawUnit(a, 0.78) });
    }
    for (const e of battle.enemies) {
      if (!inView(e.x, e.y, 180)) continue;
      if (!e.sheet && !inLight(e.x, e.y, 12)) continue;
      const eFade = lightFade(e.x, e.y);
      drawList.push({
        y: e.y,
        draw: () => {
          ctx.save();
          // Draw enemy body fully so the semi-transparent dark shadow overlay naturally turns outer enemies into faint silhouettes!
          drawUnit(e, 0.86);
          if (e.hp > 0 && e.role !== "boss" && eFade > 0.15) {
            ctx.globalAlpha = eFade;
            const bw = 48 * e.scale, bx = e.x - bw / 2, by = e.y - 90 * e.scale;
            ctx.fillStyle = "rgba(0,0,0,0.68)"; ctx.fillRect(bx, by, bw, 6);
            ctx.fillStyle = e.role === "miniboss" ? "#f97316" : "#ef4444";
            ctx.fillRect(bx, by, bw * (e.hp / Math.max(1, e.maxHp)), 6);
            if (e.role === "miniboss") {
              ctx.font = "14px sans-serif";
              ctx.textAlign = "right";
              ctx.fillText("👑", bx - 3, by + 8);
            }
          }
          ctx.restore();
        },
      });
    }
    drawList.sort((a, b) => a.y - b.y);
    for (const item of drawList) item.draw();

    // Guardian Summon FX (ZERO Canvas ellipse — uses real expanding golden burst-slash 4x1 strip!)
    if (battle.guardianFx) {
      const gf = battle.guardianFx;
      ctx.save();
      ctx.globalAlpha = Math.min(1, gf.life / 0.4);
      const bs = battle.fxBurstSlash;
      if (bs?.frames?.length) {
        const bProg = Math.min(0.999, Math.max(0, 1 - gf.life / gf.maxLife));
        const bf = bs.frames[Math.floor(bProg * bs.frames.length)];
        const bw = (gf.r * 2.1 + bProg * 520);
        const bh = bw * (bs.h / Math.max(1, bs.w));
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = Math.min(0.75, (gf.life / gf.maxLife) * 1.1);
        ctx.drawImage(bf, hero.x - bw / 2, hero.y - bh * 0.55, bw, bh);
        ctx.restore();
      }
      const gs = !gf.noGuardianSprite ? (battle.guardianSheet?.framesByRow?.[4]?.[2] || battle.guardianSheet?.framesByRow?.[0]?.[0]) : null;
      if (gs) {
        ctx.save();
        ctx.translate(gf.x, gf.y);
        ctx.scale(hero.facing >= 0 ? 1.4 : -1.4, 1.4);
        ctx.drawImage(gs, -gs.width / 2, -gs.height);
        ctx.restore();
      }
      const ps = gf.powerStrip;
      if (ps?.frames?.length) {
        const prog = Math.min(0.999, Math.max(0, 1 - gf.life / gf.maxLife));
        const fIdx = Math.floor(prog * ps.frames.length);
        const pf = ps.frames[fIdx];
        ctx.save();
        ctx.globalCompositeOperation = ps.blend || "source-over";
        const pScale = 1.05 + prog * 0.35;
        ctx.globalAlpha = Math.min(1, gf.life / 0.35);
        ctx.translate(hero.x + hero.facing * 95, hero.y - 46);
        ctx.scale(hero.facing >= 0 ? pScale : -pScale, pScale);
        ctx.drawImage(pf, -96, -96, 192, 192);
        ctx.restore();
      }
      ctx.restore();
    }
    if (battle.petFx) {
      const pf = battle.petFx;
      const prog = Math.min(0.999, Math.max(0, 1 - pf.life / Math.max(0.1, pf.maxLife || 1.1)));
      const fade = Math.min(1, pf.life / 0.35);
      ctx.save();
      // Spirit Companion elemental 4x1 vortex FX (half Guardian Teacher radius!)
      if (pf.spiritStrip?.frames?.length) {
        const sf = pf.spiritStrip.frames[Math.floor(prog * pf.spiritStrip.frames.length)];
        const diam = (pf.r || 100) * (2.25 + prog * 0.45);
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = fade * 0.92;
        ctx.drawImage(sf, pf.x - diam / 2, pf.y - diam * 0.56, diam, diam);
        ctx.restore();
      }
      if (pf.img?.complete && pf.img.naturalWidth > 0) {
        const popScale = pf.isSpirit ? (0.9 + Math.sin(Math.min(1, prog * 2.2) * Math.PI * 0.5) * 0.42) : 1.0;
        const sz = Math.round((pf.isSpirit ? 76 : 56) * popScale);
        const floatY = pf.isSpirit ? -26 - prog * 18 : -24;
        ctx.globalAlpha = fade;
        ctx.drawImage(pf.img, pf.x - sz / 2, pf.y + floatY - sz / 2, sz, sz);
      }
      ctx.restore();
    }

    // Real-image Melee Slash / Elemental Attack FX (capped & viewport-culled for zero GPU flicker!)
    if (battle.slashFx.length > 16) battle.slashFx.splice(0, battle.slashFx.length - 16);
    for (const fx of battle.slashFx) {
      if (!inView(fx.x, fx.y, 180)) continue;
      const prog = Math.min(0.999, Math.max(0, 1 - fx.life / fx.maxLife));
      const eRow = fx.el && Object.hasOwn(ELEM_FX_ROW, fx.el) ? ELEM_FX_ROW[fx.el] : -1;
      const useElem = eRow >= 0 && battle.fxElemProj?.rowsOut?.[eRow]?.length;
      const set = useElem ? battle.fxElemProj : (fx.isEnemy ? (battle.fxMonsterSlash || battle.fxPunch) : battle.fxPunch);
      const frames = useElem ? battle.fxElemProj.rowsOut[eRow] : set?.rowsOut?.[0];
      if (frames?.length) {
        const pf = frames[Math.floor(prog * frames.length)];
        const drawW = Math.max(useElem ? 124 : 96, fx.r * (useElem ? 2.3 : 2.1));
        const drawH = drawW * (set.h / Math.max(1, set.w));
        ctx.save();
        ctx.globalAlpha = Math.min(0.95, (fx.life / fx.maxLife) * 1.25);
        ctx.translate(fx.x, fx.y);
        ctx.scale(fx.facing != null ? fx.facing : 1, 1);
        ctx.drawImage(pf, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      }
    }

    // Canvas-drawn spark particles disabled (prevents GPU shadowBlur/flicker on mobile!)
    if (battle.particles.length) battle.particles.length = 0;

    // Real-image Hero Straight Elemental Charge Beams (Feathered + Dynamic Extension + Muzzle Glow!)
    if (battle.chargeBeams?.length) {
      for (const bm of battle.chargeBeams) {
        const cb = (bm.el && battle.fxChargeBeamElem?.[bm.el]) || bm.sheetObj || battle.fxChargeBeam;
        if (!cb?.frames?.length) continue;
        const elapsed = Math.max(0, bm.maxLife - bm.life);
        const prog = Math.min(0.999, elapsed / Math.max(0.1, bm.maxLife));
        // Rapidly extend from hand -> full screen in 0.12s + subtle living pulse!
        const extT = Math.min(1, elapsed / 0.12);
        const easeExt = 0.2 + 0.8 * (1 - (1 - extT) * (1 - extT));
        const pulseY = 1 + Math.sin(ts * 0.038 + bm.x * 0.01) * 0.085;
        // Use full-reach beam frames (0 -> 1 -> 4 <-> 5) so beam stays full-screen without mid-stop cuts!
        const fIdx = prog < 0.10 ? 0 : prog < 0.22 ? 1 : (Math.floor(ts * 0.022) % 2 === 0 ? 4 : 5);
        const pf = cb.frames[fIdx] || cb.frames[cb.frames.length - 1];
        const drawW = bm.len * easeExt;
        const drawH = Math.max(150, bm.halfH * 2.35) * pulseY;
        const fade = bm.life < 0.22 ? Math.max(0, bm.life / 0.22) : 1;
        const elCol = (bm.el && ELEMENTS[bm.el]?.color) || "#fde047";
        ctx.save();
        ctx.globalCompositeOperation = cb.blend || "screen";
        ctx.globalAlpha = 0.96 * fade;
        ctx.translate(bm.x, bm.y);
        ctx.scale(bm.dir, 1);
        ctx.drawImage(pf, -28, -drawH / 2, drawW + 28, drawH);
        // Smooth radial Muzzle Glow at hero's hands to blend the beam origin seamlessly!
        const mr = (46 + Math.sin(ts * 0.045) * 6) * fade;
        const mg = ctx.createRadialGradient(4, 0, 2, 4, 0, mr);
        mg.addColorStop(0, "rgba(255,255,255,0.95)");
        mg.addColorStop(0.42, elCol);
        mg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(4, 0, mr, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Real-image ครูเดียว Boss Mega-Beams (feathered + smooth extension + muzzle burst!)
    if (battle.bossBeams?.length) {
      for (const bm of battle.bossBeams) {
        const cb = bm.sheetObj || battle.fxChargeBeam;
        if (!cb?.frames?.length) continue;
        const elapsed = Math.max(0, bm.maxLife - bm.life);
        const prog = Math.min(0.999, elapsed / Math.max(0.1, bm.maxLife));
        const extT = Math.min(1, elapsed / 0.14);
        const easeExt = 0.2 + 0.8 * (1 - (1 - extT) * (1 - extT));
        const pulseY = 1 + Math.sin(ts * 0.036) * 0.08;
        const fIdx = prog < 0.10 ? 0 : prog < 0.22 ? 1 : (Math.floor(ts * 0.022) % 2 === 0 ? 4 : 5);
        const pf = cb.frames[fIdx] || cb.frames[cb.frames.length - 1];
        const drawW = bm.len * easeExt;
        const drawH = (bm.isLastBoss ? Math.max(265, bm.halfH * 2.45) : Math.max(176, bm.halfH * 2.3)) * pulseY;
        const fade = bm.life < 0.22 ? Math.max(0, bm.life / 0.22) : 1;
        ctx.save();
        ctx.globalCompositeOperation = cb.blend || "screen";
        ctx.globalAlpha = 0.98 * fade;
        ctx.translate(bm.x, bm.y);
        ctx.scale(bm.dir, 1);
        ctx.drawImage(pf, -30, -drawH / 2, drawW + 30, drawH);
        const mr = (bm.isLastBoss ? 68 : 48) * fade;
        const mg = ctx.createRadialGradient(4, 0, 2, 4, 0, mr);
        mg.addColorStop(0, "rgba(255,255,255,0.92)");
        mg.addColorStop(0.45, bm.isLastBoss ? "#ef4444" : "#facc15");
        mg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(4, 0, mr, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Real-image Projectiles (capped & viewport-culled!)
    if (battle.projectiles.length > 40) battle.projectiles.splice(0, battle.projectiles.length - 40);
    for (const pr of battle.projectiles) {
      if (!inView(pr.x, pr.y, 160) || (pr.from !== "player" && !inLight(pr.x, pr.y, 10))) continue;
      const ang = Math.atan2(pr.vy, pr.vx);
      if (pr.isCharged && battle.fxChargeBlast?.frames?.length) {
        const cb = battle.fxChargeBlast;
        const pf = cb.frames[Math.floor((ts * 0.016) % cb.frames.length)];
        const drawW = Math.max(120, pr.radius * 7.2);
        const drawH = drawW * (cb.h / Math.max(1, cb.w));
        ctx.save();
        ctx.globalCompositeOperation = cb.blend || "screen";
        ctx.translate(pr.x, pr.y);
        ctx.rotate(ang);
        ctx.drawImage(pf, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
        continue;
      }
      const eRow = pr.el && Object.hasOwn(ELEM_FX_ROW, pr.el) ? ELEM_FX_ROW[pr.el] : -1;
      const useElem = eRow >= 0 && battle.fxElemProj?.rowsOut?.[eRow]?.length;
      if (!useElem && pr.from === "player" && hero.cls.id === "mage" && battle.fxMageOrb?.frames?.length) {
        const mo = battle.fxMageOrb;
        const pf = mo.frames[Math.floor((ts * 0.012) % mo.frames.length)];
        const drawW = Math.max(76, pr.radius * 6.2);
        const drawH = drawW * (mo.h / Math.max(1, mo.w));
        ctx.save();
        ctx.globalCompositeOperation = mo.blend || "screen";
        ctx.translate(pr.x, pr.y);
        ctx.rotate(ang);
        ctx.drawImage(pf, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
        continue;
      }
      if (!useElem && pr.from === "player" && hero.cls.id === "archer" && battle.fxArcherArrow?.frames?.length) {
        const aa = battle.fxArcherArrow;
        const pf = aa.frames[Math.floor((ts * 0.012) % aa.frames.length)];
        const drawW = Math.max(82, pr.radius * 6.4);
        const drawH = drawW * (aa.h / Math.max(1, aa.w));
        ctx.save();
        ctx.globalCompositeOperation = aa.blend || "screen";
        ctx.translate(pr.x, pr.y);
        ctx.rotate(ang);
        ctx.drawImage(pf, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
        continue;
      }
      const fxSet = useElem ? battle.fxElemProj : battle.fxPunch;
      const frames = useElem ? battle.fxElemProj.rowsOut[eRow] : fxSet?.rowsOut?.[0];
      if (frames?.length) {
        const fIdx = Math.floor(((ts * 0.012) % frames.length));
        const pf = frames[fIdx];
        const drawW = Math.max(56, pr.radius * 4.6);
        const drawH = drawW * (fxSet.h / Math.max(1, fxSet.w));
        ctx.save();
        ctx.translate(pr.x, pr.y);
        ctx.rotate(ang);
        ctx.drawImage(pf, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      }
    }

    ctx.restore();

    // Cached Radial Light Circle with Deep Black Surround (Day = clear; Night & Blind = crisp light circle + black surround, Blind = 50% radius!)
    const hx = hero.x - camX;
    const hy = hero.y - camY - 24;
    if (!isDayClear) {
      if (Math.abs(hx - lastLightX) > 4 || Math.abs(hy - lastLightY) > 4 || Math.abs(outerR - lastLightR) > 3 || lastLightNight !== battle.isNight || lastLightBlind !== isBlinded) {
        lastLightX = hx;
        lastLightY = hy;
        lastLightR = outerR;
        lastLightNight = battle.isNight;
        lastLightBlind = isBlinded;
        lightCtx.clearRect(0, 0, ARENA_W, ARENA_H);
        if (outerR < 8) {
          lightCtx.fillStyle = "rgba(4, 4, 8, 1)";
        } else {
          const lg = lightCtx.createRadialGradient(hx, hy, 0, hx, hy, outerR);
          lg.addColorStop(0.0, "rgba(4, 4, 8, 0)");
          lg.addColorStop(0.42, "rgba(4, 4, 8, 0.04)");
          lg.addColorStop(0.68, "rgba(4, 4, 8, 0.56)");
          lg.addColorStop(0.88, isBlinded ? "rgba(4, 4, 8, 0.94)" : "rgba(4, 4, 8, 0.88)");
          lg.addColorStop(1.0, isBlinded ? "rgba(4, 4, 8, 0.98)" : "rgba(4, 4, 8, 0.95)");
          lightCtx.fillStyle = lg;
        }
        lightCtx.fillRect(0, 0, ARENA_W, ARENA_H);
      }
      ctx.drawImage(lightCanvas, 0, 0);
    }

    // Update Golden Compass Arrow pointing toward Conqueror Flag!
    const flagArrow = root.querySelector("#aa-flag-arrow");
    if (flagArrow) {
      if (battle.portal && !battle.stageTrans) {
        const fdx = battle.portal.x - hero.x;
        const fdy = battle.portal.y - hero.y;
        const fDist = Math.hypot(fdx, fdy);
        if (fDist > 90) {
          const ang = Math.atan2(fdy, fdx);
          const rad = 110;
          const axPct = Math.max(10, Math.min(90, ((hx + Math.cos(ang) * rad) / ARENA_W) * 100));
          const ayPct = Math.max(14, Math.min(82, ((hy + Math.sin(ang) * rad) / ARENA_H) * 100));
          flagArrow.style.display = "flex";
          flagArrow.style.left = `${axPct}%`;
          flagArrow.style.top = `${ayPct}%`;
          const dirEl = root.querySelector("#aa-flag-arrow-dir");
          if (dirEl) dirEl.style.transform = `rotate(${(ang * 180) / Math.PI}deg)`;
          const distEl = root.querySelector("#aa-flag-arrow-dist");
          if (distEl) distEl.textContent = `🚩 ${Math.max(1, Math.round(fDist / 10))}ม.`;
        } else {
          flagArrow.style.display = "none";
        }
      } else {
        flagArrow.style.display = "none";
      }
    }

    // Render Solid Prop-Sized Conqueror Flag when wave is cleared
    if (battle.portal && !battle.stageTrans) {
      const pt = battle.portal;
      const pfSet = battle.fxPortal;
      if (pfSet?.frames?.length) {
        const fIdx = Math.floor(pt.animT * 4.5) % pfSet.frames.length;
        const pf = pfSet.frames[fIdx];
        const pw = 118;
        const ph = pw * (pfSet.h / Math.max(1, pfSet.w));
        ctx.save();
        ctx.globalCompositeOperation = "source-over";
        ctx.drawImage(pf, pt.x - camX - pw / 2, pt.y - camY - ph * 0.85, pw, ph);
        ctx.restore();
      }
      ctx.save();
      ctx.font = "900 12px 'Segoe UI', Tahoma, sans-serif";
      ctx.textAlign = "center";
      ctx.strokeStyle = "rgba(0,0,0,0.9)"; ctx.lineWidth = 3.5;
      ctx.strokeText("🚩 ธงผู้พิชิต", pt.x - camX, pt.y - camY - 96);
      ctx.fillStyle = "#fde047";
      ctx.fillText("🚩 ธงผู้พิชิต", pt.x - camX, pt.y - camY - 96);
      ctx.restore();
    }

    // Damage popups with crisp pop-in bounce (drawn ABOVE darkness overlay)
    for (const pp of battle.popups) {
      const age = 1 - Math.max(0, pp.life / 0.75);
      const popScale = age < 0.16 ? (0.75 + age * 2.8) : 1.0;
      ctx.save();
      ctx.globalAlpha = Math.max(0, pp.life / 0.75);
      ctx.translate(pp.x - camX, pp.y - camY);
      ctx.scale(popScale, popScale);
      ctx.font = `900 ${pp.size}px "Segoe UI", Tahoma, sans-serif`;
      ctx.textAlign = "center";
      ctx.strokeStyle = "rgba(0,0,0,0.9)"; ctx.lineWidth = 4.5; ctx.strokeText(pp.text, 0, 0);
      ctx.fillStyle = pp.color; ctx.fillText(pp.text, 0, 0);
      ctx.restore();
    }

    // Screen-space atmospheric motes (soft sunlit dust / petals / frost)
    ctx.save();
    const moteColor = battle.weather?.id === "blossom" ? "#fbcfe8" : battle.weather?.id === "frost" ? "#e0f2fe" : battle.isNight ? "#fef08a" : "#ffffff";
    for (const m of battle.motes) {
      ctx.globalAlpha = m.a * (battle.isNight ? 0.6 : 0.45);
      ctx.fillStyle = moteColor;
      ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // Update HTML/DOM HUD bars & cooldown masks
    root.querySelector("#hud-hp-fill").style.width = `${Math.round((hero.hp / Math.max(1, hero.maxHp)) * 100)}%`;
    root.querySelector("#hud-hp-txt").textContent = `${Math.ceil(hero.hp)}/${hero.maxHp}`;
    root.querySelector("#hud-sp-fill").style.width = `${Math.round((hero.sp / Math.max(1, hero.maxSp)) * 100)}%`;
    root.querySelector("#hud-sp-txt").textContent = `${Math.floor(hero.sp)}/${hero.maxSp}`;
    const expFill = root.querySelector("#hud-exp-fill");
    const lvTxt = root.querySelector("#hud-lv-txt");
    if (expFill) expFill.style.width = `${Math.min(100, Math.round(((profile.exp || 0) / getExpForNextLevel(profile.level || 1)) * 100))}%`;
    if (lvTxt) lvTxt.textContent = String(profile.level || 1);
    root.querySelector("#hud-run-coins").textContent = `💰 ${battle.runCoins}${battle.runTickets ? ` · 🎟️${battle.runTickets}` : ""}`;

    const setCd = (btnId, maskId, val) => {
      const btn = root.querySelector(btnId);
      const mask = root.querySelector(maskId);
      if (!btn || !mask) return;
      btn.classList.toggle("cooling", val > 0);
      mask.style.display = val > 0 ? "flex" : "none";
      mask.textContent = val > 0 ? val.toFixed(val < 1 ? 1 : 0) : "";
    };
    setCd("#btn-act-dash", "#cd-dash", hero.dashCharges <= 0 ? hero.dashCd : 0);
    setCd("#btn-act-jump", "#cd-jump", hero.jumpCd);
    setCd("#btn-act-stand", "#cd-stand", hero.standCd);
    setCd("#btn-act-pet", "#cd-pet", hero.petCd);
    setCd("#btn-act-luangta", "#cd-luangta", hero.luangtaCd);

    const ring = root.querySelector("#aa-charge-ring");
    const ringFill = root.querySelector("#aa-charge-fill");
    if (ring && ringFill) {
      const active = hero.isCharging && hero.chargeHold > 0.04;
      const pct = Math.min(1, hero.chargeHold / 0.85);
      const ready = hero.isCharging && hero.chargeHold >= 0.35;
      ring.classList.toggle("active", active);
      ring.classList.toggle("ready", ready);
      ringFill.style.strokeDashoffset = (289.03 * (1 - (active ? pct : 0))).toFixed(1);
      const elCol = (hero.atkElement && ELEMENTS[hero.atkElement]?.color) || "#38bdf8";
      ringFill.style.stroke = pct >= 0.98 ? "#fde047" : ready ? elCol : "#38bdf8";
    }

    const boss = battle.enemies.find((e) => e.hp > 0 && (e.role === "boss" || e.role === "miniboss") && Math.hypot(e.x - hero.x, e.y - hero.y) <= vis);
    const bWrap = root.querySelector("#hud-boss-wrap");
    if (bWrap) {
      if (boss) {
        bWrap.style.display = "block";
        root.querySelector("#hud-boss-name").textContent = `👑 ${LINES[boss.line].icon}${ELEMENTS[boss.element].icon} ${boss.name}`;
        root.querySelector("#hud-boss-hp-txt").textContent = `${Math.ceil(boss.hp)}/${boss.maxHp}`;
        root.querySelector("#hud-boss-fill").style.width = `${Math.round((boss.hp / Math.max(1, boss.maxHp)) * 100)}%`;
      } else {
        bWrap.style.display = "none";
      }
    }

    rafId = requestAnimationFrame(loop);
  };

  // Run skeleton loader while core sheets decode (instant if already preloaded in Prep Hub!)
  const loaderEl = root.querySelector("#aa-loader");
  const loaderBar = root.querySelector("#aa-loader-bar");
  const loaderTxt = root.querySelector("#aa-loader-txt");
  let doneCount = 0;
  const totalBoot = Math.max(1, bootTasks.length);
  const updateLoader = () => {
    const pct = Math.min(100, Math.round((doneCount / totalBoot) * 100));
    if (loaderBar) loaderBar.style.width = `${Math.max(8, pct)}%`;
    if (loaderTxt) loaderTxt.textContent = `กำลังเตรียมตัวละครและฉาก... ${pct}%`;
  };
  const tracked = bootTasks.map((p) => Promise.resolve(p).finally(() => { doneCount++; updateLoader(); }));
  Promise.race([
    Promise.all(tracked),
    new Promise((res) => setTimeout(res, 4500)),
  ]).finally(() => {
    if (!battle) return;
    if (loaderBar) loaderBar.style.width = "100%";
    if (loaderTxt) loaderTxt.textContent = "พร้อมลุย! 100%";
    if (loaderEl) {
      loaderEl.classList.add("hide");
      setTimeout(() => loaderEl.remove(), 300);
    }
    spawnWave(startWave);
    battle.lastTs = performance.now();
    rafId = requestAnimationFrame(loop);
  });
}

function checkExternalBrowserGate() {
  try {
    const ua = navigator.userAgent || "";
    const isLine = /Line\//i.test(ua);
    const isFb = /FBAN|FBAV|FB_IAB|Messenger/i.test(ua);
    const isIg = /Instagram/i.test(ua);
    const isTikTok = /Musical_ly|TikTok|BytedanceWebview/i.test(ua);
    const isOtherInApp = /MicroMessenger|Twitter|Snapchat|KAKAOTALK|Zalo/i.test(ua);
    const isWv = /; wv\)/i.test(ua);
    const isAndroid = /Android/i.test(ua);
    const isIOS = /iPhone|iPad|iPod/i.test(ua);
    const params = new URLSearchParams(location.search);
    const preview = params.get("previewGate") === "1";
    const isInApp = preview || isLine || isFb || isIg || isTikTok || isOtherInApp || isWv;
    if (!isInApp) return false;

    const cleanUrlObj = new URL(location.href);
    cleanUrlObj.searchParams.delete("previewGate");
    const cleanUrl = cleanUrlObj.toString();

    // LINE natively jumps to Chrome/Safari when ?openExternalBrowser=1 is set!
    if (isLine && !params.has("openExternalBrowser")) {
      cleanUrlObj.searchParams.set("openExternalBrowser", "1");
      location.replace(cleanUrlObj.toString());
      return true;
    }

    const hostPath = `${cleanUrlObj.host}${cleanUrlObj.pathname}${cleanUrlObj.search}${cleanUrlObj.hash}`;
    const androidIntent = `intent://${hostPath}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(cleanUrl)};end`;
    const iosChromeUrl = `googlechromes://${hostPath}`;
    const lineExtUrl = (() => {
      const u = new URL(cleanUrl);
      u.searchParams.set("openExternalBrowser", "1");
      return u.toString();
    })();

    // On Android In-App browsers, immediately try jumping to Chrome once
    if (isAndroid && !preview) {
      setTimeout(() => { try { location.href = androidIntent; } catch {} }, 120);
    }

    const appLabel = isLine ? "LINE" : isFb ? "Facebook / Messenger" : isIg ? "Instagram" : isTikTok ? "TikTok" : "เบราว์เซอร์ในแอป";
    const primaryHref = isLine ? lineExtUrl : isAndroid ? androidIntent : iosChromeUrl;
    const primaryText = isAndroid ? "🚀 เปิดใน Google Chrome (เต็มจอ)" : isLine ? "🚀 เปิดในเบราว์เซอร์ภายนอก (เต็มจอ)" : "🚀 เปิดใน Google Chrome";

    root.innerHTML = `
      <div class="aa-ext-gate" id="aa-ext-gate">
        <div class="aa-ext-card">
          <img class="aa-ext-logo" src="./assets/branding/game-logo-highschool.jpg" alt="High School Fighter">
          <h2 class="aa-ext-title">เปิดเกมในเบราว์เซอร์ภายนอก</h2>
          <p class="aa-ext-desc">คุณกำลังเปิดจาก <b>${esc(appLabel)}</b> ซึ่งอาจบังหน้าจอและไม่รองรับ Fullscreen แนะนำให้เปิดผ่าน <b>Chrome / Safari</b> เพื่อความลื่นและเต็มจอครับ</p>
          <a class="aa-ext-btn aa-ext-primary" id="btn-ext-open" href="${esc(primaryHref)}">${primaryText}</a>
          ${isIOS ? `<button type="button" class="aa-ext-btn aa-ext-copy" id="btn-ext-copy">📋 คัดลอกลิงก์ไปเปิดใน Safari</button>
          <div class="aa-ext-hint">หรือแตะจุด 3 จุด (<b>⋯</b>) มุมบนขวา → เลือก <b>"เปิดในเบราว์เซอร์"</b></div>` : ""}
          <button type="button" class="aa-ext-skip" id="btn-ext-skip">เล่นในแอปนี้ต่อ (ไม่เต็มจอ)</button>
        </div>
      </div>
    `;

    root.querySelector("#btn-ext-copy")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      try {
        await navigator.clipboard.writeText(cleanUrl);
        btn.textContent = "✅ คัดลอกลิงก์แล้ว! นำไปวางใน Safari ได้เลย";
      } catch {
        prompt("คัดลอกลิงก์นี้ไปเปิดใน Safari / Chrome:", cleanUrl);
      }
    });
    root.querySelector("#btn-ext-skip")?.addEventListener("click", () => {
      tryFullscreen(false);
      renderLogin();
    });
    return true;
  } catch {
    return false;
  }
}

export function initActionArena(targetEl) {
  root = targetEl || document.getElementById("app") || document.body;
  applyAdminOverrides(loadLocalAdminConfig());
  fetchAdminConfig().then(applyAdminOverrides).catch(() => {});
  bindAutoFullscreen();
  if (!checkExternalBrowserGate()) {
    renderLogin();
  }
}

initActionArena();
