// Deaw Fighter — Real-Time Side-View Wave Combat Engine (Pure Simulation, Zero <canvas>)
// Supports: solo (5-wave stage), pvp (1v1 duel), boss (boss hunt).
// Uses baseline IDs, stats, monsters, bosses, guardians, and elements from ../data.js and ../elemental.js.

import {
  CLASSES,
  STANDS,
  ITEMS,
  MONSTERS,
  BOSSES,
  STAGES,
  DEFAULTS,
  byId,
  clone,
  itemStats,
  level as profileLevel,
} from "../data.js";
import { STONE_ELEMENTS } from "../elemental.js";

export const CACHE_BUST = "20261229a";

export const GAME_MODES = ["solo", "pvp", "boss"];
export const DEFAULT_TOTAL_WAVES = 5;

export const ARENA = {
  width: 1280,
  height: 720,
  minX: 64,
  maxX: 1216,
  groundY: 585,
  laneMinY: 470,
  laneMaxY: 635,
};

export const PHYSICS = {
  gravity: 1850,
  jumpVelocity: 690,
  dashSpeed: 780,
  dashDuration: 0.22,
  dashCooldown: 2.0,
  dashIframeDuration: 0.26,
  maxSp: 100,
  spRegenPerSec: 8,
  spOnHit: 6,
  spOnKill: 12,
  maxDt: 0.05,
  waveClearDelay: 1.25,
  comboResetTime: 2.8,
  hurtLockDuration: 0.16,
};

export const SPRITE_GRIDS = {
  player: { cols: 6, rows: 4 },
  monsterCustom: { cols: 8, rows: 7 },
  monsterLegacy: { cols: 4, rows: 6 },
  bossLord: { cols: 4, rows: 1 },
  teacher: { cols: 1, rows: 1 },
};

// Lowercase asset paths with exact baseline folder casing for Kru/Sport
export const KRU_FOLDER_MAP = {
  math: "math",
  science: "science",
  thai: "thai",
  social: "social",
  pe: "Sport",
  sport: "Sport",
  art: "art",
  career: "vines",
  vines: "vines",
  language: "language",
  computer: "computer",
};

// Element icon & color metadata aligned with js/elemental.js
export const ELEMENTS = {
  earth: { id: "earth", name: "ดิน", icon: "🟤", color: "#c2935c", stoneName: STONE_ELEMENTS.earth },
  water: { id: "water", name: "น้ำ", icon: "💧", color: "#4ab3f4", stoneName: STONE_ELEMENTS.water },
  wind: { id: "wind", name: "ลม", icon: "💎", color: "#6ee7b7", stoneName: STONE_ELEMENTS.wind },
  fire: { id: "fire", name: "ไฟ", icon: "🔥", color: "#f97316", stoneName: STONE_ELEMENTS.fire },
  light: { id: "light", name: "แสง", icon: "☀️", color: "#facc15", stoneName: STONE_ELEMENTS.light },
  dark: { id: "dark", name: "มืด", icon: "🔮", color: "#a855f7", stoneName: STONE_ELEMENTS.dark },
  neutral: { id: "neutral", name: "ไร้ธาตุ", icon: "⚪", color: "#cbd5e1", stoneName: "หินไร้ธาตุบริสุทธิ์" },
};

// Elemental advantage cycle: fire > wind > earth > water > fire; light <-> dark
export const ELEMENT_CYCLE = {
  fire: { strongAgainst: ["wind"], weakAgainst: ["water"] },
  wind: { strongAgainst: ["earth"], weakAgainst: ["fire"] },
  earth: { strongAgainst: ["water"], weakAgainst: ["wind"] },
  water: { strongAgainst: ["fire"], weakAgainst: ["earth"] },
  light: { strongAgainst: ["dark"], weakAgainst: ["dark"] },
  dark: { strongAgainst: ["light"], weakAgainst: ["light"] },
  neutral: { strongAgainst: [], weakAgainst: [] },
};

// Guardian / Teacher element and SP cost defaults (9 subjects)
export const GUARDIAN_SKILL_META = {
  math: { element: "light", spCost: 30, effect: "area", duration: 0.9, range: 360, knockback: 180 },
  science: { element: "fire", spCost: 35, effect: "area", duration: 1.0, range: 390, knockback: 220 },
  thai: { element: "wind", spCost: 30, effect: "stun", duration: 1.8, range: 320, knockback: 120 },
  social: { element: "earth", spCost: 35, effect: "heal", duration: 0.8, range: 0, knockback: 0 },
  pe: { element: "fire", spCost: 25, effect: "buff", duration: 8.0, range: 0, knockback: 0 },
  art: { element: "water", spCost: 30, effect: "area", duration: 1.0, range: 360, knockback: 160 },
  career: { element: "earth", spCost: 30, effect: "shield", duration: 6.0, range: 0, knockback: 0 },
  language: { element: "wind", spCost: 30, effect: "area", duration: 0.95, range: 370, knockback: 170 },
  computer: { element: "dark", spCost: 35, effect: "area", duration: 1.05, range: 410, knockback: 200 },
};

const PLAYER_FILE_PREFIX = {
  archer: "acher",
  sword: "fighter",
  fighter: "fighter",
  mage: "mage",
  guardian: "tank",
  tank: "tank",
};

const CLASS_DEFAULT_ELEMENT = {
  archer: "wind",
  sword: "fire",
  mage: "water",
  guardian: "earth",
};

const PET_ASSIST_CONFIG = {
  dog: { interval: 4.5, type: "attack", range: 260, powerMult: 0.9, element: "earth" },
  cat: { interval: 3.8, type: "attack", range: 230, powerMult: 0.75, element: "wind" },
  bird: { interval: 3.4, type: "ranged", range: 420, powerMult: 0.8, element: "wind" },
  turtle: { interval: 7.0, type: "shield", range: 0, powerMult: 1.0, element: "water" },
  rabbit: { interval: 6.5, type: "heal", range: 0, powerMult: 0.1, element: "light" },
  monkey: { interval: 4.2, type: "ranged", range: 380, powerMult: 0.85, element: "fire" },
};

const MINI_BOSS_FALLBACK_NAMES = [
  "หัวโจกประจำห้อง",
  "แอดมินบัตรเติมเงิน",
  "หัวหน้าแก๊งท่อดัง",
  "เจ้าพ่อรถเข็น",
  "ดีเจหน้าเสาธง",
  "รองหัวหน้าแก๊งโดดเรียน",
];

// ── Utility helpers ──────────────────────────────────────────────────────────

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function dist2D(a, b) {
  const dx = a.x - b.x;
  const dy = (a.y - b.y) * 1.4;
  return Math.hypot(dx, dy);
}

function normalizeElement(el) {
  const key = String(el || "neutral").toLowerCase();
  return Object.hasOwn(ELEMENTS, key) ? key : "neutral";
}

function normalizeClassKey(cls) {
  const key = String(cls || "sword").toLowerCase();
  if (key === "fighter") return "sword";
  if (key === "tank") return "guardian";
  if (key === "acher") return "archer";
  return ["archer", "sword", "mage", "guardian"].includes(key) ? key : "sword";
}

function normalizeGuardianKey(id) {
  const key = String(id || "science").toLowerCase();
  if (key === "sport") return "pe";
  if (key === "vines" || key === "agriculture") return "career";
  return Object.hasOwn(KRU_FOLDER_MAP, key) ? key : "science";
}

export function withCacheBust(path) {
  if (!path) return "";
  if (/[?&]v=/.test(path)) return path;
  return `${path}${path.includes("?") ? "&" : "?"}v=${CACHE_BUST}`;
}

export function getElementMeta(element) {
  const id = normalizeElement(element);
  return { ...ELEMENTS[id] };
}

export function getElementRelation(attackerEl, defenderEl) {
  const atk = normalizeElement(attackerEl);
  const def = normalizeElement(defenderEl);
  if (atk === "neutral" || def === "neutral") return "neutral";
  const rule = ELEMENT_CYCLE[atk];
  if (!rule) return "neutral";
  if (rule.strongAgainst.includes(def)) return "strong";
  if (rule.weakAgainst.includes(def)) return "weak";
  return "neutral";
}

export function getElementMultiplier(attackerEl, defenderEl, settings = DEFAULTS.settings) {
  const strong = Number(settings?.strong) || 1.3;
  const weak = Number(settings?.weak) || 0.7;
  const rel = getElementRelation(attackerEl, defenderEl);
  if (rel === "strong") return strong;
  if (rel === "weak") return weak;
  return 1.0;
}

// ── Sprite path & frame helpers (Pure math, NO canvas) ───────────────────────

export function getPlayerSpritePath(cls, animState = "idle") {
  const prefix = PLAYER_FILE_PREFIX[normalizeClassKey(cls)] || "fighter";
  const allowed = ["idle", "walk", "run", "jump", "dash", "attack", "hurt"];
  const state = allowed.includes(animState) ? animState : "idle";
  return withCacheBust(`./assets/characters/player/${prefix}%20${state}.png`);
}

export function getGuardianSpritePath(guardianId) {
  const key = normalizeGuardianKey(guardianId);
  const folder = KRU_FOLDER_MAP[key] || "science";
  return withCacheBust(`./assets/teachers/Kru/${folder}/1.png`);
}

export function getBossSpriteInfo(boss, animState = "idle") {
  const isLord = boss?.id === "b1" || boss?.id === "b6" || boss?.useLordSheet;
  if (isLord) {
    const file =
      animState === "attack" || animState === "hurt" || animState === "dash"
        ? "lord-action.png"
        : animState === "walk" || animState === "run"
          ? "lord-walk.png"
          : "lord-idle.png";
    return {
      src: withCacheBust(`./assets/monsters/boss/${file}`),
      cols: SPRITE_GRIDS.bossLord.cols,
      rows: SPRITE_GRIDS.bossLord.rows,
    };
  }
  const idx = Math.max(0, BOSSES.findIndex((b) => b.id === boss?.id));
  const fallback = `./assets/monsters/boss/${((idx > 0 ? idx - 1 : 0) % 8) + 1}.png`;
  return {
    src: withCacheBust(boss?.sprite || fallback),
    cols: Number(boss?.cols) || 1,
    rows: Number(boss?.rows) || 1,
  };
}

export function getMonsterSpriteInfo(monster) {
  if (!monster) {
    return {
      src: withCacheBust("./assets/enemies/mob-01.png"),
      cols: 1,
      rows: 1,
    };
  }
  const raw = String(monster.sprite || monster.portrait || "");
  if (raw) {
    const isCustom8x7 =
      /\/assets\/mobs\/custom\/street-/i.test(raw) ||
      /\/assets\/monsters\/mon1\//i.test(raw) ||
      (Number(monster.cols) === 8 && Number(monster.rows) === 7);
    return {
      src: withCacheBust(raw),
      cols: isCustom8x7 ? 8 : Number(monster.cols) || 1,
      rows: isCustom8x7 ? 7 : Number(monster.rows) || 1,
    };
  }
  const idx = Math.max(0, MONSTERS.findIndex((m) => m.id === monster.id));
  const fallback = `./assets/enemies/mob-${String((idx % 10) + 1).padStart(2, "0")}.png`;
  return { src: withCacheBust(fallback), cols: 1, rows: 1 };
}

export function computeSpriteFrame(unit, fps = 10) {
  if (!unit) return null;
  const cols = Math.max(1, Number(unit.spriteCols) || 1);
  const rows = Math.max(1, Number(unit.spriteRows) || 1);
  const frameCount = cols * rows;
  const t = Number(unit.animTime) || 0;

  let row = 0;
  let col = 0;
  let frameIndex = 0;

  if (unit.kind === "player" || unit.kind === "opponent") {
    // 6x4 player sprite sheet: cycle frames on active row
    const speed = unit.anim === "run" || unit.anim === "dash" ? fps * 1.4 : unit.anim === "attack" ? fps * 1.5 : fps * 0.8;
    const activeFrames = cols;
    col = Math.floor(t * speed) % activeFrames;
    row = unit.anim === "attack" ? 1 : unit.anim === "walk" || unit.anim === "run" ? 0 : 0;
    frameIndex = row * cols + col;
  } else if (cols === 8 && rows === 7) {
    // 8x7 monster sprite sheet: map animation state to row
    const rowMap = { idle: 0, walk: 1, run: 1, attack: 2, hurt: 4, dead: 6 };
    row = rowMap[unit.anim] ?? 0;
    col = Math.floor(t * (unit.anim === "attack" ? fps * 1.25 : fps * 0.9)) % cols;
    frameIndex = row * cols + col;
  } else if (cols === 4 && rows === 1) {
    // 4x1 boss lord sprite sheet
    row = 0;
    col = Math.floor(t * (unit.anim === "attack" ? fps * 1.1 : fps * 0.7)) % cols;
    frameIndex = col;
  } else {
    frameIndex = frameCount > 1 ? Math.floor(t * fps) % frameCount : 0;
    row = Math.floor(frameIndex / cols);
    col = frameIndex % cols;
  }

  const posX = cols > 1 ? (col / (cols - 1)) * 100 : 0;
  const posY = rows > 1 ? (row / (rows - 1)) * 100 : 0;

  return {
    src: unit.spriteSrc || "",
    cols,
    rows,
    col,
    row,
    frameIndex,
    frameCount,
    flipX: unit.facing < 0,
    css: {
      backgroundImage: unit.spriteSrc ? `url("${unit.spriteSrc}")` : "none",
      backgroundSize: `${cols * 100}% ${rows * 100}%`,
      backgroundPosition: `${posX.toFixed(2)}% ${posY.toFixed(2)}%`,
      transform: unit.facing < 0 ? "scaleX(-1)" : "none",
    },
  };
}

// ── Entity & Wave factories ──────────────────────────────────────────────────

function makeUnitElementFields(element) {
  const meta = getElementMeta(element);
  return {
    element: meta.id,
    elementMeta: meta,
  };
}

function resolveStage(stageOrId, config = DEFAULTS) {
  const stages = config?.stages || STAGES;
  if (typeof stageOrId === "object" && stageOrId?.id) return stageOrId;
  return byId(stages, stageOrId) || stages[0];
}

function resolveBoss(stage, bossId, config = DEFAULTS) {
  const bosses = config?.bosses || BOSSES;
  if (bossId) return byId(bosses, bossId) || bosses[0];
  return byId(bosses, stage?.boss) || bosses[0];
}

function createMonsterUnit(base, opts = {}) {
  const {
    id,
    x,
    y,
    tier = "normal", // "normal" | "mini" | "boss"
    hpMult = 1,
    atkMult = 1,
    defMult = 1,
    displayName = "",
    element = null,
    skill1 = "",
    skill2 = "",
    facing = -1,
  } = opts;

  const isBoss = tier === "boss";
  const isMini = tier === "mini";
  const showName = isBoss || isMini;
  const spriteInfo = isBoss ? getBossSpriteInfo(base, "idle") : getMonsterSpriteInfo(base);

  const maxHp = Math.round((Number(base?.hp) || 50) * hpMult);
  const atk = Math.round((Number(base?.atk) || 10) * atkMult);
  const def = Math.round((Number(base?.def) || 2) * defMult);
  const speed = Math.round((Number(base?.speed) || 75) * (isBoss ? 1.05 : isMini ? 1.08 : 1.0));
  const el = normalizeElement(element || base?.element || "earth");

  return {
    id,
    kind: "enemy",
    tier,
    isNormal: tier === "normal",
    isMiniBoss: isMini,
    isBoss,
    templateId: base?.id || "villager",
    // Name visibility rule: normal mobs hide name; mini-boss & boss show Thai name
    showName,
    name: showName ? (displayName || base?.name || "หัวโจก") : "",
    internalName: displayName || base?.name || "",
    ...makeUnitElementFields(el),
    x: clamp(x, ARENA.minX, ARENA.maxX),
    y: clamp(y, ARENA.laneMinY, ARENA.laneMaxY),
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    facing,
    scale: isBoss ? 1.65 : isMini ? 1.32 : clamp(Number(base?.scale) || 1, 0.85, 1.25),
    hp: maxHp,
    maxHp,
    shield: 0,
    atk,
    def,
    speed,
    style: base?.style || "melee",
    attackRange: base?.style === "ranged" ? 310 : isBoss ? 128 : isMini ? 112 : 92,
    attackCooldown: isBoss ? 1.5 : isMini ? 1.65 : 1.9,
    attackTimer: 0.45 + Math.random() * 0.5,
    specialCooldown: isBoss ? 6.5 : isMini ? 8.0 : 99,
    specialTimer: isBoss ? 4.2 : isMini ? 5.5 : 99,
    skill1: skill1 || base?.skill1 || "",
    skill2: skill2 || base?.skill2 || "",
    stunTimer: 0,
    hurtTimer: 0,
    anim: "idle",
    animTime: Math.random() * 2,
    spriteSrc: spriteInfo.src,
    spriteCols: spriteInfo.cols,
    spriteRows: spriteInfo.rows,
    alive: true,
    rewardCoins: isBoss ? 320 : isMini ? 120 : 28,
    rewardExp: isBoss ? 220 : isMini ? 95 : 22,
    rewardScore: isBoss ? 600 : isMini ? 240 : 50,
  };
}

export function generateWaveSpawns(stageOrId, waveNumber = 1, options = {}) {
  const config = options.config || DEFAULTS;
  const mode = GAME_MODES.includes(options.mode) ? options.mode : "solo";
  const stage = resolveStage(stageOrId, config);
  const diff = Number(stage?.difficulty) || 1;
  const rng = typeof options.rng === "function" ? options.rng : Math.random;
  const monsters = config?.monsters || MONSTERS;

  const poolIds = Array.isArray(stage?.pool) && stage.pool.length && !stage.pool.includes("all")
    ? stage.pool
    : monsters.map((m) => m.id);
  const pool = poolIds.map((id) => byId(monsters, id)).filter(Boolean);
  const pickMob = () => pool[Math.floor(rng() * pool.length)] || monsters[0];

  const spawns = [];
  let seq = 0;
  const nextId = (prefix) => `${prefix}_w${waveNumber}_${++seq}`;

  if (mode === "boss") {
    const boss = resolveBoss(stage, options.bossId, config);
    spawns.push(
      createMonsterUnit(boss, {
        id: nextId("boss"),
        x: ARENA.maxX - 190,
        y: (ARENA.laneMinY + ARENA.laneMaxY) / 2,
        tier: "boss",
        hpMult: 1.2 * diff,
        atkMult: 1.05 * diff,
        defMult: diff,
        displayName: boss.name,
        element: boss.element,
        skill1: boss.skill1,
        skill2: boss.skill2,
      })
    );
    const escortCount = options.escortCount ?? 2;
    for (let i = 0; i < escortCount; i++) {
      const m = pickMob();
      spawns.push(
        createMonsterUnit(m, {
          id: nextId("mob"),
          x: ARENA.maxX - 110 - i * 90,
          y: ARENA.laneMinY + 35 + i * 95,
          tier: "normal",
          hpMult: 1.0 * diff,
          atkMult: 0.9 * diff,
        })
      );
    }
    return spawns;
  }

  // Solo 5-wave progression
  const totalWaves = Number(options.totalWaves) || Number(stage?.waves) || DEFAULT_TOTAL_WAVES;
  const wave = clamp(Math.floor(waveNumber), 1, totalWaves);

  if (wave === 1) {
    const count = 3;
    for (let i = 0; i < count; i++) {
      const m = pickMob();
      spawns.push(
        createMonsterUnit(m, {
          id: nextId("mob"),
          x: ARENA.maxX - 90 - i * 110,
          y: ARENA.laneMinY + 25 + i * 55,
          tier: "normal",
          hpMult: 0.95 * diff,
          atkMult: 0.85 * diff,
        })
      );
    }
  } else if (wave === 2) {
    const count = 4;
    for (let i = 0; i < count; i++) {
      const m = pickMob();
      spawns.push(
        createMonsterUnit(m, {
          id: nextId("mob"),
          x: ARENA.maxX - 70 - i * 95,
          y: ARENA.laneMinY + 18 + (i % 3) * 60,
          tier: "normal",
          hpMult: 1.1 * diff,
          atkMult: 0.95 * diff,
        })
      );
    }
  } else if (wave === 3) {
    // Normal mobs + named mini-boss
    for (let i = 0; i < 3; i++) {
      const m = pickMob();
      spawns.push(
        createMonsterUnit(m, {
          id: nextId("mob"),
          x: ARENA.maxX - 75 - i * 90,
          y: ARENA.laneMinY + 15 + i * 62,
          tier: "normal",
          hpMult: 1.15 * diff,
          atkMult: 1.0 * diff,
        })
      );
    }
    const stageIdx = Math.max(0, STAGES.findIndex((s) => s.id === stage?.id));
    const miniName = stage?.mini || MINI_BOSS_FALLBACK_NAMES[stageIdx % MINI_BOSS_FALLBACK_NAMES.length];
    const miniBase = pickMob();
    spawns.push(
      createMonsterUnit(miniBase, {
        id: nextId("mini"),
        x: ARENA.maxX - 210,
        y: (ARENA.laneMinY + ARENA.laneMaxY) / 2,
        tier: "mini",
        hpMult: 3.1 * diff,
        atkMult: 1.45 * diff,
        defMult: 1.4 * diff,
        displayName: miniName,
        element: miniBase.element,
      })
    );
  } else if (wave === 4) {
    // Tougher wave of normal mobs
    const count = 5;
    for (let i = 0; i < count; i++) {
      const m = pickMob();
      spawns.push(
        createMonsterUnit(m, {
          id: nextId("mob"),
          x: ARENA.maxX - 60 - i * 82,
          y: ARENA.laneMinY + 15 + (i % 4) * 44,
          tier: "normal",
          hpMult: 1.38 * diff,
          atkMult: 1.18 * diff,
          defMult: 1.15 * diff,
        })
      );
    }
  } else {
    // Wave 5 (final wave): named Boss + optional escort mobs
    const boss = resolveBoss(stage, options.bossId, config);
    spawns.push(
      createMonsterUnit(boss, {
        id: nextId("boss"),
        x: ARENA.maxX - 210,
        y: (ARENA.laneMinY + ARENA.laneMaxY) / 2,
        tier: "boss",
        hpMult: 1.15 * diff,
        atkMult: 1.05 * diff,
        defMult: diff,
        displayName: boss.name,
        element: boss.element,
        skill1: boss.skill1,
        skill2: boss.skill2,
      })
    );
    const escortCount = options.escortCount ?? 2;
    for (let i = 0; i < escortCount; i++) {
      const m = pickMob();
      spawns.push(
        createMonsterUnit(m, {
          id: nextId("mob"),
          x: ARENA.maxX - 95 - i * 75,
          y: ARENA.laneMinY + 28 + i * 98,
          tier: "normal",
          hpMult: 1.2 * diff,
          atkMult: 1.05 * diff,
        })
      );
    }
  }

  return spawns;
}

function buildGuardianSlots(profile, config = DEFAULTS, overrideGuardians = null) {
  const stands = config?.stands || STANDS;
  const rawList = Array.isArray(overrideGuardians) && overrideGuardians.length
    ? overrideGuardians
    : Array.isArray(profile?.stands) && profile.stands.length
      ? profile.stands
      : profile?.stand
        ? [profile.stand]
        : ["science"];

  return rawList.slice(0, 3).map((rawId, slotIndex) => {
    const id = normalizeGuardianKey(rawId);
    const stand = byId(stands, id) || stands[0];
    const meta = GUARDIAN_SKILL_META[id] || GUARDIAN_SKILL_META.science;
    const elementMeta = getElementMeta(meta.element);
    return {
      slotIndex,
      id: stand.id,
      name: stand.name,
      skill: stand.skill,
      icon: stand.icon,
      color: stand.color,
      power: Number(stand.power) || 45,
      cooldown: Number(stand.cooldown) || 15,
      cooldownTimer: 0,
      spCost: meta.spCost,
      effect: meta.effect,
      duration: meta.duration,
      range: meta.range,
      knockback: meta.knockback,
      element: elementMeta.id,
      elementMeta,
      spriteSrc: getGuardianSpritePath(stand.id),
    };
  });
}

function resolvePlayerStats(options, config) {
  const clsKey = normalizeClassKey(options.cls || options.profile?.cls || "sword");
  const clsDef = byId(config?.classes || CLASSES, clsKey) || CLASSES[1];
  const weapon = options.weapon || byId(config?.items || ITEMS, options.profile?.equipped?.weapon) || null;
  const petItem = options.pet || byId(config?.items || ITEMS, options.profile?.equipped?.pet) || null;

  let stats;
  if (options.profile && options.profile.equipped) {
    try {
      stats = itemStats({ ...options.profile, cls: clsKey }, config);
    } catch {
      stats = {
        hp: clsDef.hp,
        atk: clsDef.atk,
        def: clsDef.def,
        speed: clsDef.speed,
        aspd: 0,
        crit: 0.08,
        pierce: 0,
        lifesteal: 0,
        knockbackResist: 0,
        hpRegen: 0,
        energyRegen: 0,
      };
    }
  } else {
    const lv = Math.max(1, Number(options.level) || 1);
    const scale = 1 + 0.04 * (lv - 1);
    stats = {
      hp: Math.round(clsDef.hp * scale),
      atk: Math.round(clsDef.atk * scale),
      def: Math.round(clsDef.def * scale),
      speed: clsDef.speed,
      aspd: 0,
      crit: 0.1,
      pierce: 0,
      lifesteal: 0,
      knockbackResist: 0,
      hpRegen: 0,
      energyRegen: 0,
    };
  }

  const weaponElement =
    options.element ||
    options.profile?.gear?.[options.profile?.equipped?.weapon]?.element ||
    CLASS_DEFAULT_ELEMENT[clsKey];

  return { clsKey, clsDef, weapon, petItem, stats, element: normalizeElement(weaponElement) };
}

function createFighterUnit(kind, options, config) {
  const isOpponent = kind === "opponent";
  const resolved = resolvePlayerStats(options, config);
  const { clsKey, clsDef, weapon, petItem, stats, element } = resolved;
  const style = weapon?.style || clsDef.style || "melee";
  const range = Number(weapon?.range) || (style === "ranged" ? 410 : style === "magic" ? 350 : style === "guard" ? 120 : 112);
  const attackCooldown = Math.max(0.24, (style === "ranged" ? 0.42 : style === "magic" ? 0.48 : style === "guard" ? 0.46 : 0.36) * (1 - (stats.aspd || 0)));

  const x = isOpponent ? ARENA.maxX - 220 : 210;
  const y = (ARENA.laneMinY + ARENA.laneMaxY) / 2;
  const lv = options.profile ? profileLevel(options.profile) : Math.max(1, Number(options.level) || 1);

  return {
    id: isOpponent ? "pvp_opponent" : "player",
    kind,
    showName: true,
    name: options.name || options.profile?.nickname || (isOpponent ? "คู่ดวล" : clsDef.name),
    cls: clsKey,
    clsName: clsDef.name,
    style,
    level: lv,
    ...makeUnitElementFields(element),
    x,
    y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    facing: isOpponent ? -1 : 1,
    scale: 1,
    hp: stats.hp,
    maxHp: stats.hp,
    sp: PHYSICS.maxSp,
    maxSp: PHYSICS.maxSp,
    shield: 0,
    atk: stats.atk,
    def: stats.def,
    speed: stats.speed,
    crit: Math.max(0.08, stats.crit || 0.08),
    pierce: stats.pierce || 0,
    lifesteal: stats.lifesteal || 0,
    hpRegen: stats.hpRegen || 0,
    energyRegen: stats.energyRegen || 0,
    attackRange: range,
    attackCooldown,
    attackTimer: 0,
    comboStep: 0,
    comboResetTimer: 0,
    dashTimer: 0,
    dashCooldownTimer: 0,
    dashDirX: isOpponent ? -1 : 1,
    dashDirY: 0,
    iFramesTimer: 0,
    atkBuffMult: 1,
    atkBuffTimer: 0,
    speedBuffMult: 1,
    speedBuffTimer: 0,
    defBuffBonus: 0,
    defBuffTimer: 0,
    stunTimer: 0,
    hurtTimer: 0,
    onGround: true,
    anim: "idle",
    animTime: 0,
    spriteSrc: getPlayerSpritePath(clsKey, "idle"),
    spriteCols: SPRITE_GRIDS.player.cols,
    spriteRows: SPRITE_GRIDS.player.rows,
    guardians: buildGuardianSlots(options.profile, config, options.guardians || (options.guardianId ? [options.guardianId] : null)),
    pet: petItem
      ? {
          id: petItem.id,
          name: petItem.name,
          icon: petItem.icon || "🐾",
          image: withCacheBust(petItem.image || `./assets/pets/${petItem.id}.png`),
          atk: Number(petItem.atk) || 5,
          def: Number(petItem.def) || 0,
          timer: 2.2,
          ...(PET_ASSIST_CONFIG[petItem.id] || PET_ASSIST_CONFIG.dog),
          ...makeUnitElementFields((PET_ASSIST_CONFIG[petItem.id] || PET_ASSIST_CONFIG.dog).element),
          x: x + (isOpponent ? 54 : -54),
          y: y - 16,
          facing: isOpponent ? -1 : 1,
        }
      : null,
    quick: Array.isArray(options.profile?.quick) ? [...options.profile.quick] : ["juice", "snack"],
    alive: true,
  };
}

// ── Engine Factory ───────────────────────────────────────────────────────────

export function createWaveCombatEngine(options = {}) {
  const config = options.config || DEFAULTS;
  const rng = typeof options.rng === "function" ? options.rng : Math.random;
  const mode = GAME_MODES.includes(options.mode) ? options.mode : "solo";
  const stage = resolveStage(options.stageId || options.stage, config);
  const totalWaves = mode === "solo" ? (Number(options.totalWaves) || Number(stage?.waves) || DEFAULT_TOTAL_WAVES) : 1;

  const state = {
    mode,
    phase: "fighting", // "fighting" | "wave_clear" | "victory" | "defeat" | "paused"
    paused: false,
    prevPhase: "fighting",
    stage: {
      id: stage.id,
      name: stage.name,
      theme: stage.theme,
      background: withCacheBust(stage.background || "./assets/stages/001.jpeg"),
      boss: stage.boss,
      difficulty: stage.difficulty,
    },
    wave: 1,
    totalWaves,
    waveClearTimer: 0,
    time: 0,
    score: 0,
    coinsEarned: 0,
    expEarned: 0,
    kills: 0,
    combo: 0,
    maxCombo: 0,
    comboTimer: 0,
    moveInput: { x: 0, y: 0 },
    player: createFighterUnit("player", options, config),
    enemies: [],
    projectiles: [],
    floatingTexts: [],
    activeGuardian: null,
    banner: null,
    result: null,
    _nextId: 1,
  };

  function pushText(text, x, y, color = "#ffffff", kind = "damage") {
    state.floatingTexts.push({
      id: state._nextId++,
      text: String(text),
      x,
      y,
      color,
      kind,
      ttl: kind === "crit" || kind === "element" ? 1.0 : 0.78,
      vy: -58,
    });
    if (state.floatingTexts.length > 40) state.floatingTexts.shift();
  }

  function setBanner(title, subtitle = "", ttl = 2.0) {
    state.banner = { title, subtitle, ttl };
  }

  function syncPlayerSprite(unit) {
    let anim = "idle";
    if (!unit.alive || unit.hurtTimer > 0) anim = "hurt";
    else if (unit.dashTimer > 0) anim = "dash";
    else if (!unit.onGround) anim = "jump";
    else if (unit.attackTimer > unit.attackCooldown * 0.45) anim = "attack";
    else if (Math.hypot(unit.vx, unit.vy) > 120) anim = "run";
    else if (Math.hypot(unit.vx, unit.vy) > 12) anim = "walk";

    if (unit.anim !== anim) {
      unit.anim = anim;
      unit.spriteSrc = getPlayerSpritePath(unit.cls, anim);
    }
  }

  function syncEnemySprite(e) {
    if (!e.alive) {
      e.anim = "hurt";
    } else if (e.hurtTimer > 0) {
      e.anim = "hurt";
    } else if (Math.hypot(e.vx, e.vy) > 14) {
      e.anim = "walk";
    } else if (e.attackTimer > e.attackCooldown * 0.7) {
      e.anim = "attack";
    } else {
      e.anim = "idle";
    }
    if (e.isBoss) {
      const info = getBossSpriteInfo(byId(config.bosses || BOSSES, e.templateId) || { id: e.templateId }, e.anim);
      e.spriteSrc = info.src;
      e.spriteCols = info.cols;
      e.spriteRows = info.rows;
    }
  }

  function calcDamage(attacker, defender, basePower, elementOverride = null) {
    const atkElement = normalizeElement(elementOverride || attacker.element);
    const defElement = normalizeElement(defender.element);
    const elemMult = getElementMultiplier(atkElement, defElement, config.settings);
    const relation = getElementRelation(atkElement, defElement);

    const effAtk = basePower * (attacker.atkBuffMult || 1);
    const effDef = Math.max(0, (defender.def || 0) + (defender.defBuffBonus || 0)) * (1 - (attacker.pierce || 0));
    const raw = Math.max(4, effAtk - effDef * 0.42);

    const isCrit = rng() < (attacker.crit || 0.05);
    const critMult = isCrit ? 1.55 : 1.0;
    const damage = Math.max(1, Math.round(raw * elemMult * critMult));

    return { damage, isCrit, elemMult, relation, atkElement };
  }

  function applyDamage(target, amount, meta = {}) {
    if (!target || !target.alive) return 0;
    if (target.iFramesTimer > 0 && !meta.ignoreIframes) {
      pushText("หลบ!", target.x, target.y - target.z - 68, "#93c5fd", "dodge");
      return 0;
    }

    let remaining = amount;
    if (target.shield > 0) {
      const absorbed = Math.min(target.shield, remaining);
      target.shield -= absorbed;
      remaining -= absorbed;
      if (absorbed > 0) pushText(`-${Math.round(absorbed)} โล่`, target.x, target.y - target.z - 80, "#60a5fa", "shield");
    }

    target.hp = Math.max(0, target.hp - remaining);
    target.hurtTimer = PHYSICS.hurtLockDuration;

    if (meta.knockback) {
      const dir = meta.dir || 1;
      const kbResist = target.isBoss ? 0.65 : target.isMiniBoss ? 0.4 : 0;
      target.x = clamp(target.x + dir * meta.knockback * (1 - kbResist), ARENA.minX, ARENA.maxX);
    }

    const label = meta.isCrit ? `${remaining}!` : `${remaining}`;
    const color =
      meta.relation === "strong"
        ? "#facc15"
        : meta.relation === "weak"
          ? "#94a3b8"
          : meta.isCrit
            ? "#fb923c"
            : "#ffffff";
    pushText(label, target.x, target.y - target.z - 54, color, meta.isCrit ? "crit" : meta.relation === "strong" ? "element" : "damage");

    if (meta.attacker?.kind === "player" && target.kind !== "player") {
      state.combo++;
      state.maxCombo = Math.max(state.maxCombo, state.combo);
      state.comboTimer = PHYSICS.comboResetTime;
      meta.attacker.sp = Math.min(meta.attacker.maxSp, meta.attacker.sp + PHYSICS.spOnHit);

      if (meta.attacker.lifesteal > 0 && remaining > 0) {
        const heal = Math.round(remaining * meta.attacker.lifesteal);
        if (heal > 0) {
          meta.attacker.hp = Math.min(meta.attacker.maxHp, meta.attacker.hp + heal);
          pushText(`+${heal}`, meta.attacker.x, meta.attacker.y - 68, "#4ade80", "heal");
        }
      }
    }

    if (target.hp <= 0) {
      target.alive = false;
      if (target.kind === "enemy" || target.kind === "opponent") {
        state.kills++;
        state.score += target.rewardScore || 100;
        state.coinsEarned += target.rewardCoins || 30;
        state.expEarned += target.rewardExp || 25;
        state.player.sp = Math.min(state.player.maxSp, state.player.sp + PHYSICS.spOnKill);
      }
    }

    return remaining;
  }

  function spawnWave(waveNum) {
    state.wave = waveNum;
    state.projectiles = [];
    if (mode === "pvp") {
      const oppOpts = options.opponent || {
        cls: ["archer", "sword", "mage", "guardian"][Math.floor(rng() * 4)],
        name: "คู่ดวล AI",
        level: state.player.level,
        guardianId: STANDS[Math.floor(rng() * STANDS.length)].id,
      };
      const rival = createFighterUnit("opponent", oppOpts, config);
      state.enemies = [rival];
      setBanner("PVP 1v1", `${state.player.name} VS ${rival.name}`, 2.2);
      return;
    }

    state.enemies = generateWaveSpawns(stage, waveNum, {
      config,
      mode,
      totalWaves,
      bossId: options.bossId,
      escortCount: options.escortCount,
      rng,
    });

    const boss = state.enemies.find((e) => e.isBoss);
    const mini = state.enemies.find((e) => e.isMiniBoss);
    if (boss) {
      setBanner(`WAVE ${waveNum}/${totalWaves} • BOSS`, boss.name, 2.6);
    } else if (mini) {
      setBanner(`WAVE ${waveNum}/${totalWaves} • MINI-BOSS`, mini.name, 2.4);
    } else {
      setBanner(`WAVE ${waveNum}/${totalWaves}`, stage.name, 1.8);
    }
  }

  // ── Player Actions ─────────────────────────────────────────────────────────

  function setMoveInput(mx = 0, my = 0) {
    state.moveInput.x = clamp(Number(mx) || 0, -1, 1);
    state.moveInput.y = clamp(Number(my) || 0, -1, 1);
    if (Math.abs(state.moveInput.x) > 0.05 && state.player.dashTimer <= 0 && state.player.alive) {
      state.player.facing = state.moveInput.x >= 0 ? 1 : -1;
    }
  }

  function jump() {
    const p = state.player;
    if (!p.alive || state.paused || state.phase !== "fighting" || p.stunTimer > 0) return false;
    if (!p.onGround) return false;
    p.vz = PHYSICS.jumpVelocity;
    p.onGround = false;
    syncPlayerSprite(p);
    return true;
  }

  function dash() {
    const p = state.player;
    if (!p.alive || state.paused || state.phase !== "fighting" || p.stunTimer > 0) return false;
    if (p.dashCooldownTimer > 0 || p.dashTimer > 0) return false;

    const dirX = Math.abs(state.moveInput.x) > 0.05 ? state.moveInput.x : p.facing;
    const dirY = state.moveInput.y * 0.45;
    const len = Math.hypot(dirX, dirY) || 1;
    p.dashDirX = dirX / len;
    p.dashDirY = dirY / len;
    p.facing = p.dashDirX >= 0 ? 1 : -1;
    p.dashTimer = PHYSICS.dashDuration;
    p.dashCooldownTimer = PHYSICS.dashCooldown;
    p.iFramesTimer = PHYSICS.dashIframeDuration;
    syncPlayerSprite(p);
    return true;
  }

  function attack() {
    const p = state.player;
    if (!p.alive || state.paused || state.phase !== "fighting" || p.stunTimer > 0) return { hit: false, hits: [] };
    if (p.attackTimer > 0) return { hit: false, hits: [] };

    p.attackTimer = p.attackCooldown;
    p.comboStep = (p.comboStep % 3) + 1;
    p.comboResetTimer = 1.1;
    const comboMult = p.comboStep === 3 ? 1.28 : p.comboStep === 2 ? 1.12 : 1.0;
    const basePower = p.atk * comboMult;
    const hits = [];

    if (p.style === "ranged" || p.style === "magic") {
      state.projectiles.push({
        id: state._nextId++,
        owner: "player",
        x: p.x + p.facing * 28,
        y: p.y,
        z: p.z + 24,
        vx: p.facing * (p.style === "ranged" ? 680 : 540),
        rangeLeft: p.attackRange,
        power: basePower,
        ...makeUnitElementFields(p.element),
        style: p.style,
        ttl: 1.4,
      });
      syncPlayerSprite(p);
      return { hit: true, projectile: true, comboStep: p.comboStep, hits };
    }

    // Melee / Guard arc attack
    const aliveEnemies = state.enemies.filter((e) => e.alive);
    for (const e of aliveEnemies) {
      const dx = e.x - p.x;
      const dy = Math.abs(e.y - p.y);
      const inFront = p.facing > 0 ? dx >= -28 && dx <= p.attackRange : dx <= 28 && dx >= -p.attackRange;
      if (inFront && dy <= 76) {
        const res = calcDamage(p, e, basePower, p.element);
        const dealt = applyDamage(e, res.damage, {
          attacker: p,
          isCrit: res.isCrit,
          relation: res.relation,
          knockback: p.style === "guard" ? 54 : 36,
          dir: p.facing,
        });
        hits.push({ targetId: e.id, damage: dealt, ...res });
      }
    }

    syncPlayerSprite(p);
    return { hit: hits.length > 0, comboStep: p.comboStep, hits };
  }

  function useGuardian(guardianIdOrSlot = 0) {
    const p = state.player;
    if (!p.alive || state.paused || state.phase !== "fighting" || p.stunTimer > 0) {
      return { ok: false, reason: "unavailable" };
    }

    let g = null;
    if (typeof guardianIdOrSlot === "number") {
      g = p.guardians[guardianIdOrSlot] || p.guardians[0];
    } else {
      const norm = normalizeGuardianKey(guardianIdOrSlot);
      g = p.guardians.find((x) => normalizeGuardianKey(x.id) === norm) || null;
      if (!g) {
        // Allow triggering by ID even if not in equipped 3 slots (fallback lookup)
        g = buildGuardianSlots(null, config, [norm])[0];
      }
    }

    if (!g) return { ok: false, reason: "not_found" };
    if (g.cooldownTimer > 0) return { ok: false, reason: "cooldown", remaining: g.cooldownTimer };
    if (p.sp < g.spCost) return { ok: false, reason: "sp", needed: g.spCost };

    p.sp = Math.max(0, p.sp - g.spCost);
    g.cooldownTimer = g.cooldown;

    state.activeGuardian = {
      id: g.id,
      name: g.name,
      skill: g.skill,
      icon: g.icon,
      color: g.color,
      spriteSrc: g.spriteSrc,
      element: g.element,
      elementMeta: g.elementMeta,
      x: p.x + p.facing * 58,
      y: p.y - 24,
      facing: p.facing,
      ttl: Math.min(1.4, Math.max(0.75, g.duration)),
    };

    const hits = [];
    if (g.effect === "heal") {
      const heal = Math.round(p.maxHp * 0.28 + g.power * 0.9);
      p.hp = Math.min(p.maxHp, p.hp + heal);
      pushText(`+${heal} HP`, p.x, p.y - 84, "#4ade80", "heal");
    } else if (g.effect === "shield") {
      const shieldAmt = Math.round(g.power * 2.2 + p.def * 1.4);
      p.shield = Math.max(p.shield, shieldAmt);
      pushText(`+${shieldAmt} เกราะ`, p.x, p.y - 84, "#60a5fa", "shield");
    } else if (g.effect === "buff") {
      p.atkBuffMult = 1.4;
      p.atkBuffTimer = g.duration;
      p.speedBuffMult = 1.25;
      p.speedBuffTimer = g.duration;
      pushText("ATK UP!", p.x, p.y - 84, "#facc15", "buff");
    } else {
      // Offensive area / stun skill
      const basePower = p.atk * 1.65 + g.power * 1.4;
      for (const e of state.enemies) {
        if (!e.alive) continue;
        if (dist2D(p, e) <= g.range) {
          const res = calcDamage(p, e, basePower, g.element);
          const dealt = applyDamage(e, res.damage, {
            attacker: p,
            isCrit: res.isCrit,
            relation: res.relation,
            knockback: g.knockback,
            dir: e.x >= p.x ? 1 : -1,
          });
          if (g.effect === "stun" && e.alive) {
            e.stunTimer = Math.max(e.stunTimer, e.isBoss ? 1.1 : g.duration);
            pushText("ชะงัก!", e.x, e.y - 86, "#f472b6", "status");
          }
          hits.push({ targetId: e.id, damage: dealt, ...res });
        }
      }
    }

    setBanner(`${g.icon} ${g.name}`, g.skill, 1.3);
    return { ok: true, guardian: g.id, skill: g.skill, element: g.element, effect: g.effect, hits };
  }

  function useSkill(slotIndex = 0) {
    // Guardian IS the skill
    return useGuardian(slotIndex);
  }

  function useQuickItem(slotIndex = 0) {
    const p = state.player;
    if (!p.alive || state.paused || state.phase !== "fighting") return { ok: false };
    const id = p.quick[slotIndex];
    const it = byId(config.items || ITEMS, id);
    if (!it) return { ok: false };

    if (it.effect === "heal") {
      const amt = Number(it.power) || 40;
      p.hp = Math.min(p.maxHp, p.hp + amt);
      pushText(`+${amt}`, p.x, p.y - 78, "#4ade80", "heal");
    } else if (it.effect === "attack") {
      p.atkBuffMult = Math.max(p.atkBuffMult, Number(it.power) || 1.4);
      p.atkBuffTimer = Math.max(p.atkBuffTimer, Number(it.duration) || 15);
      pushText("ATK+", p.x, p.y - 78, "#fb923c", "buff");
    } else if (it.effect === "defense") {
      p.defBuffBonus = Math.max(p.defBuffBonus, Number(it.power) || 15);
      p.defBuffTimer = Math.max(p.defBuffTimer, Number(it.duration) || 15);
      pushText("DEF+", p.x, p.y - 78, "#60a5fa", "buff");
    } else if (it.effect === "speed") {
      p.speedBuffMult = Math.max(p.speedBuffMult, Number(it.power) || 1.35);
      p.speedBuffTimer = Math.max(p.speedBuffTimer, Number(it.duration) || 12);
      pushText("SPD+", p.x, p.y - 78, "#facc15", "buff");
    } else if (it.effect === "cleanse") {
      p.stunTimer = 0;
      p.hp = Math.min(p.maxHp, p.hp + Math.round(p.maxHp * 0.15));
      pushText("ล้างสถานะ", p.x, p.y - 78, "#c084fc", "buff");
    }
    return { ok: true, itemId: it.id };
  }

  function triggerPetAssist() {
    const p = state.player;
    const pet = p.pet;
    if (!pet || !p.alive) return { ok: false };
    pet.timer = pet.interval;

    if (pet.type === "heal") {
      const heal = Math.max(8, Math.round(p.maxHp * pet.powerMult));
      p.hp = Math.min(p.maxHp, p.hp + heal);
      pushText(`+${heal}`, p.x, p.y - 68, "#4ade80", "heal");
      return { ok: true, type: "heal", value: heal };
    }
    if (pet.type === "shield") {
      const shield = Math.max(12, pet.def * 2);
      p.shield = Math.max(p.shield, shield);
      pushText(`+${shield} โล่`, p.x, p.y - 68, "#60a5fa", "shield");
      return { ok: true, type: "shield", value: shield };
    }

    const target = state.enemies.filter((e) => e.alive).sort((a, b) => dist2D(p, a) - dist2D(p, b))[0];
    if (!target || dist2D(p, target) > pet.range) return { ok: false, reason: "out_of_range" };
    const power = (pet.atk + p.atk * 0.35) * pet.powerMult;
    const res = calcDamage(p, target, power, pet.element);
    const dealt = applyDamage(target, res.damage, { attacker: p, isCrit: res.isCrit, relation: res.relation, knockback: 18, dir: target.x >= p.x ? 1 : -1 });
    return { ok: true, type: "attack", targetId: target.id, damage: dealt };
  }

  function setPaused(val) {
    state.paused = Boolean(val);
    if (state.paused && state.phase !== "paused") {
      state.prevPhase = state.phase;
      state.phase = "paused";
    } else if (!state.paused && state.phase === "paused") {
      state.phase = state.prevPhase || "fighting";
    }
  }

  function togglePause() {
    setPaused(!state.paused);
    return state.paused;
  }

  // ── Simulation Step ────────────────────────────────────────────────────────

  function stepTimers(unit, dt) {
    unit.animTime = (unit.animTime || 0) + dt;
    if (unit.attackTimer > 0) unit.attackTimer = Math.max(0, unit.attackTimer - dt);
    if (unit.hurtTimer > 0) unit.hurtTimer = Math.max(0, unit.hurtTimer - dt);
    if (unit.stunTimer > 0) unit.stunTimer = Math.max(0, unit.stunTimer - dt);
    if (unit.iFramesTimer > 0) unit.iFramesTimer = Math.max(0, unit.iFramesTimer - dt);
    if (unit.dashCooldownTimer > 0) unit.dashCooldownTimer = Math.max(0, unit.dashCooldownTimer - dt);
    if (unit.comboResetTimer > 0) {
      unit.comboResetTimer = Math.max(0, unit.comboResetTimer - dt);
      if (unit.comboResetTimer === 0) unit.comboStep = 0;
    }
    if (unit.atkBuffTimer > 0) {
      unit.atkBuffTimer = Math.max(0, unit.atkBuffTimer - dt);
      if (unit.atkBuffTimer === 0) unit.atkBuffMult = 1;
    }
    if (unit.speedBuffTimer > 0) {
      unit.speedBuffTimer = Math.max(0, unit.speedBuffTimer - dt);
      if (unit.speedBuffTimer === 0) unit.speedBuffMult = 1;
    }
    if (unit.defBuffTimer > 0) {
      unit.defBuffTimer = Math.max(0, unit.defBuffTimer - dt);
      if (unit.defBuffTimer === 0) unit.defBuffBonus = 0;
    }
  }

  function step(rawDt = 1 / 60) {
    const dt = clamp(Number(rawDt) || 0, 0, PHYSICS.maxDt);
    if (state.paused || state.phase === "victory" || state.phase === "defeat") {
      return getSnapshot();
    }

    state.time += dt;

    if (state.banner) {
      state.banner.ttl -= dt;
      if (state.banner.ttl <= 0) state.banner = null;
    }
    if (state.activeGuardian) {
      state.activeGuardian.ttl -= dt;
      if (state.activeGuardian.ttl <= 0) state.activeGuardian = null;
    }
    if (state.comboTimer > 0) {
      state.comboTimer = Math.max(0, state.comboTimer - dt);
      if (state.comboTimer === 0) state.combo = 0;
    }

    // Floating texts
    for (const ft of state.floatingTexts) {
      ft.y += ft.vy * dt;
      ft.ttl -= dt;
    }
    state.floatingTexts = state.floatingTexts.filter((ft) => ft.ttl > 0);

    // Wave clear transition
    if (state.phase === "wave_clear") {
      state.waveClearTimer -= dt;
      if (state.waveClearTimer <= 0) {
        state.phase = "fighting";
        spawnWave(state.wave + 1);
      }
      return getSnapshot();
    }

    // Player update
    const p = state.player;
    stepTimers(p, dt);
    for (const g of p.guardians) {
      if (g.cooldownTimer > 0) g.cooldownTimer = Math.max(0, g.cooldownTimer - dt);
    }

    if (p.alive) {
      p.sp = Math.min(p.maxSp, p.sp + (PHYSICS.spRegenPerSec + (p.energyRegen || 0) * 10) * dt);
      if (p.hpRegen > 0 && p.hp < p.maxHp) {
        p.hp = Math.min(p.maxHp, p.hp + p.hpRegen * dt);
      }

      if (p.dashTimer > 0) {
        p.dashTimer = Math.max(0, p.dashTimer - dt);
        p.vx = p.dashDirX * PHYSICS.dashSpeed;
        p.vy = p.dashDirY * PHYSICS.dashSpeed * 0.65;
      } else if (p.stunTimer > 0) {
        p.vx = 0;
        p.vy = 0;
      } else {
        const moveSpeed = p.speed * (p.speedBuffMult || 1);
        p.vx = state.moveInput.x * moveSpeed;
        p.vy = state.moveInput.y * moveSpeed * 0.68;
      }

      p.x = clamp(p.x + p.vx * dt, ARENA.minX, ARENA.maxX);
      p.y = clamp(p.y + p.vy * dt, ARENA.laneMinY, ARENA.laneMaxY);

      // Vertical jump physics
      if (!p.onGround || p.vz > 0) {
        p.z += p.vz * dt;
        p.vz -= PHYSICS.gravity * dt;
        if (p.z <= 0) {
          p.z = 0;
          p.vz = 0;
          p.onGround = true;
        }
      }

      // Pet follow & assist
      if (p.pet) {
        p.pet.x += (p.x - p.facing * 52 - p.pet.x) * Math.min(1, dt * 6);
        p.pet.y += (p.y - 14 - p.pet.y) * Math.min(1, dt * 6);
        p.pet.facing = p.facing;
        p.pet.timer -= dt;
        if (p.pet.timer <= 0) triggerPetAssist();
      }
    }
    syncPlayerSprite(p);

    // Projectiles update
    for (const proj of state.projectiles) {
      const dx = proj.vx * dt;
      proj.x += dx;
      proj.rangeLeft -= Math.abs(dx);
      proj.ttl -= dt;

      const targets = proj.owner === "player" ? state.enemies : [p];
      for (const t of targets) {
        if (!t.alive) continue;
        if (Math.abs(proj.x - t.x) <= 38 && Math.abs(proj.y - t.y) <= 58) {
          const attacker = proj.owner === "player" ? p : proj;
          const res = calcDamage(attacker, t, proj.power, proj.element);
          applyDamage(t, res.damage, {
            attacker,
            isCrit: res.isCrit,
            relation: res.relation,
            knockback: 26,
            dir: proj.vx >= 0 ? 1 : -1,
          });
          proj.ttl = 0;
          break;
        }
      }
    }
    state.projectiles = state.projectiles.filter(
      (pr) => pr.ttl > 0 && pr.rangeLeft > 0 && pr.x >= ARENA.minX - 60 && pr.x <= ARENA.maxX + 60
    );

    // Enemies / PvP opponent AI update
    for (const e of state.enemies) {
      stepTimers(e, dt);
      if (!e.alive) {
        e.vx = 0;
        e.vy = 0;
        syncEnemySprite(e);
        continue;
      }

      if (e.stunTimer > 0) {
        e.vx = 0;
        e.vy = 0;
        syncEnemySprite(e);
        continue;
      }

      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      e.facing = dx >= 0 ? 1 : -1;

      if (absX > e.attackRange * 0.88 || absY > 44) {
        const len = Math.hypot(dx, dy) || 1;
        e.vx = (dx / len) * e.speed;
        e.vy = (dy / len) * e.speed * 0.7;
        e.x = clamp(e.x + e.vx * dt, ARENA.minX, ARENA.maxX);
        e.y = clamp(e.y + e.vy * dt, ARENA.laneMinY, ARENA.laneMaxY);
      } else {
        e.vx = 0;
        e.vy = 0;
        if (e.attackTimer <= 0 && p.alive) {
          e.attackTimer = e.attackCooldown;
          if (e.style === "ranged" || e.style === "magic") {
            state.projectiles.push({
              id: state._nextId++,
              owner: "enemy",
              x: e.x + e.facing * 24,
              y: e.y,
              z: 22,
              vx: e.facing * 430,
              rangeLeft: e.attackRange + 80,
              power: e.atk,
              ...makeUnitElementFields(e.element),
              style: e.style,
              ttl: 1.5,
            });
          } else {
            const res = calcDamage(e, p, e.atk, e.element);
            applyDamage(p, res.damage, {
              attacker: e,
              isCrit: res.isCrit,
              relation: res.relation,
              knockback: e.isBoss ? 52 : 24,
              dir: e.facing,
            });
          }
        }
      }

      // Boss / mini-boss periodic special skill
      if ((e.isBoss || e.isMiniBoss) && p.alive) {
        e.specialTimer -= dt;
        if (e.specialTimer <= 0) {
          e.specialTimer = e.specialCooldown;
          if (dist2D(e, p) <= (e.isBoss ? 250 : 190)) {
            const res = calcDamage(e, p, e.atk * 1.45, e.element);
            applyDamage(p, res.damage, {
              attacker: e,
              isCrit: res.isCrit,
              relation: res.relation,
              knockback: 78,
              dir: e.facing,
            });
            setBanner(e.name, e.skill1 || "โจมตีหนัก!", 1.1);
          }
        }
      }

      syncEnemySprite(e);
    }

    // Check defeat
    if (!p.alive) {
      state.phase = "defeat";
      state.result = {
        outcome: "defeat",
        mode: state.mode,
        stageId: state.stage.id,
        wave: state.wave,
        totalWaves: state.totalWaves,
        score: state.score,
        kills: state.kills,
        maxCombo: state.maxCombo,
        coinsEarned: state.coinsEarned,
        expEarned: state.expEarned,
        time: Number(state.time.toFixed(2)),
      };
      setBanner("พ่ายแพ้", `WAVE ${state.wave}/${state.totalWaves}`, 99);
      return getSnapshot();
    }

    // Check wave / match clear
    const aliveCount = state.enemies.filter((e) => e.alive).length;
    if (aliveCount === 0) {
      if (state.mode === "solo" && state.wave < state.totalWaves) {
        state.phase = "wave_clear";
        state.waveClearTimer = PHYSICS.waveClearDelay;
        setBanner(`ผ่าน WAVE ${state.wave}!`, "เตรียมพบศัตรูชุดถัดไป", PHYSICS.waveClearDelay);
      } else {
        state.phase = "victory";
        state.result = {
          outcome: "victory",
          mode: state.mode,
          stageId: state.stage.id,
          wave: state.wave,
          totalWaves: state.totalWaves,
          score: state.score,
          kills: state.kills,
          maxCombo: state.maxCombo,
          coinsEarned: state.coinsEarned,
          expEarned: state.expEarned,
          time: Number(state.time.toFixed(2)),
        };
        setBanner("ชัยชนะ!", state.mode === "pvp" ? "เอาชนะคู่ดวลได้สำเร็จ" : `เคลียร์ ${state.stage.name}`, 99);
      }
    }

    return getSnapshot();
  }

  function serializeUnit(u) {
    return {
      ...clone(u),
      frame: computeSpriteFrame(u),
    };
  }

  function getSnapshot() {
    return {
      mode: state.mode,
      phase: state.phase,
      paused: state.paused,
      stage: { ...state.stage },
      wave: state.wave,
      totalWaves: state.totalWaves,
      time: Number(state.time.toFixed(2)),
      score: state.score,
      kills: state.kills,
      combo: state.combo,
      maxCombo: state.maxCombo,
      coinsEarned: state.coinsEarned,
      expEarned: state.expEarned,
      player: serializeUnit(state.player),
      enemies: state.enemies.map(serializeUnit),
      projectiles: clone(state.projectiles),
      floatingTexts: clone(state.floatingTexts),
      activeGuardian: state.activeGuardian ? { ...state.activeGuardian } : null,
      banner: state.banner ? { ...state.banner } : null,
      result: state.result ? { ...state.result } : null,
      arena: { ...ARENA },
    };
  }

  function restart(nextOptions = {}) {
    const nextStage = nextOptions.stageId || nextOptions.stage
      ? resolveStage(nextOptions.stageId || nextOptions.stage, config)
      : stage;
    state.stage = {
      id: nextStage.id,
      name: nextStage.name,
      theme: nextStage.theme,
      background: withCacheBust(nextStage.background || "./assets/stages/001.jpeg"),
      boss: nextStage.boss,
      difficulty: nextStage.difficulty,
    };
    state.phase = "fighting";
    state.paused = false;
    state.wave = 1;
    state.waveClearTimer = 0;
    state.time = 0;
    state.score = 0;
    state.coinsEarned = 0;
    state.expEarned = 0;
    state.kills = 0;
    state.combo = 0;
    state.maxCombo = 0;
    state.comboTimer = 0;
    state.moveInput = { x: 0, y: 0 };
    state.projectiles = [];
    state.floatingTexts = [];
    state.activeGuardian = null;
    state.result = null;
    state.player = createFighterUnit("player", { ...options, ...nextOptions }, config);
    spawnWave(1);
    return getSnapshot();
  }

  // Initial spawn
  spawnWave(1);

  return {
    setMoveInput,
    attack,
    jump,
    dash,
    useSkill,
    useGuardian,
    useQuickItem,
    triggerPetAssist,
    setPaused,
    togglePause,
    step,
    spawnWave,
    restart,
    getState: getSnapshot,
    getSnapshot,
    constants: { ARENA, PHYSICS, SPRITE_GRIDS, CACHE_BUST },
  };
}
