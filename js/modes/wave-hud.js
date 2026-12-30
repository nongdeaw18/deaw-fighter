// Deaw Fighter — Real-Time Wave Battle HUD & RoV Controls (Zero <canvas>)
// Mounts inside a 16:9 viewport container and drives wave-combat.js at 60fps via DOM + CSS transforms.

import {
  createWaveCombatEngine,
  computeSpriteFrame,
  getElementMeta,
  withCacheBust,
  CACHE_BUST,
  ARENA,
} from "./wave-combat.js?v=20261229a";

const MODE_LABELS = {
  solo: "เล่นคนเดียว",
  pvp: "PVP",
  boss: "ล่าบอส",
};

const GUARDIAN_KEYS = [
  ["1", "Q"],
  ["2", "E"],
  ["3", "R"],
];

function esc(s) {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
}

function createSfxPlayer(initialMuted = false) {
  let muted = Boolean(initialMuted);
  let ctx = null;

  function ensureCtx() {
    if (muted) return null;
    if (!ctx && typeof window !== "undefined") {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        try { ctx = new AC(); } catch { ctx = null; }
      }
    }
    if (ctx && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(freq, endFreq, dur, type = "triangle", gain = 0.06) {
    const ac = ensureCtx();
    if (!ac) return;
    try {
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq && endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + dur);
      }
      g.gain.setValueAtTime(gain, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(now);
      osc.stop(now + dur);
    } catch {}
  }

  return {
    isMuted: () => muted,
    toggleMute: () => {
      muted = !muted;
      return muted;
    },
    attack: () => tone(280, 120, 0.09, "sawtooth", 0.05),
    hit: () => tone(190, 85, 0.11, "square", 0.055),
    strongHit: () => {
      tone(520, 780, 0.12, "triangle", 0.06);
      tone(260, 140, 0.14, "sawtooth", 0.045);
    },
    jump: () => tone(240, 480, 0.13, "sine", 0.05),
    dash: () => tone(420, 160, 0.14, "triangle", 0.055),
    skill: () => tone(330, 660, 0.24, "triangle", 0.07),
    victory: () => {
      tone(523, 523, 0.16, "triangle", 0.065);
      setTimeout(() => tone(659, 659, 0.16, "triangle", 0.065), 130);
      setTimeout(() => tone(784, 784, 0.28, "triangle", 0.075), 260);
    },
    defeat: () => {
      tone(310, 180, 0.25, "sawtooth", 0.06);
      setTimeout(() => tone(180, 110, 0.35, "sawtooth", 0.055), 220);
    },
    dispose: () => {
      try { ctx?.close?.(); } catch {}
      ctx = null;
    },
  };
}

function makeElBadge(elementId, sizeClass = "") {
  const meta = getElementMeta(elementId);
  const el = document.createElement("span");
  el.className = `wf-el-badge ${sizeClass}`.trim();
  el.style.borderColor = meta.color;
  el.title = `ธาตุ${meta.name}`;
  el.textContent = meta.icon;
  return el;
}

function syncElBadge(el, elementId) {
  if (!el) return;
  const key = String(elementId || "neutral");
  if (el.dataset.el === key) return;
  const meta = getElementMeta(key);
  el.dataset.el = key;
  el.style.borderColor = meta.color;
  el.title = `ธาตุ${meta.name}`;
  el.textContent = meta.icon;
}

function createUnitNode(unit) {
  const node = document.createElement("div");
  const classes = ["wf-unit"];
  if (unit.kind === "player") classes.push("is-player");
  else if (unit.kind === "opponent") classes.push("is-opponent");
  else classes.push("is-enemy");
  if (unit.isMiniBoss) classes.push("is-mini");
  if (unit.isBoss) classes.push("is-boss");
  node.className = classes.join(" ");

  const shadow = document.createElement("div");
  shadow.className = "wf-shadow";
  node.appendChild(shadow);

  const spriteWrap = document.createElement("div");
  spriteWrap.className = "wf-sprite-wrap";
  const sprite = document.createElement("div");
  sprite.className = "wf-sprite";
  spriteWrap.appendChild(sprite);
  node.appendChild(spriteWrap);

  const overhead = document.createElement("div");
  overhead.className = "wf-overhead";

  // STRICT RULE: Normal monsters show NO name; mini-boss & boss show Thai name.
  if (unit.kind !== "player" && unit.showName && unit.name) {
    const nameEl = document.createElement("div");
    nameEl.className = "wf-overhead-name";
    nameEl.textContent = unit.name;
    overhead.appendChild(nameEl);
  }

  const row = document.createElement("div");
  row.className = "wf-overhead-row";

  const elBadge = makeElBadge(unit.element, unit.isBoss ? "" : "sm");
  elBadge.dataset.el = String(unit.element || "neutral");
  row.appendChild(elBadge);

  const hpBox = document.createElement("div");
  hpBox.className = "wf-overhead-hp";
  const hpFill = document.createElement("div");
  hpFill.className = "wf-overhead-hp-fill";
  hpFill.style.width = "100%";
  hpBox.appendChild(hpFill);
  row.appendChild(hpBox);

  overhead.appendChild(row);
  node.appendChild(overhead);

  return { node, spriteWrap, sprite, overhead, elBadge, hpFill, lastId: unit.id };
}

export function mountWaveBattle(container, options = {}) {
  if (!container) throw new Error("mountWaveBattle requires a container element");

  const engine = createWaveCombatEngine(options);
  const sfx = createSfxPlayer(options.muted);
  const initialSnap = engine.getSnapshot();
  const mode = initialSnap.mode;
  const stageBg = withCacheBust(options.stageBg || initialSnap.stage.background || "./assets/stages/001.jpeg");
  const avatarUrl = options.avatar || "";
  const guardians = initialSnap.player.guardians || [];
  const hasPet = Boolean(initialSnap.player.pet);

  // Build static battle DOM shell (ZERO <canvas>)
  container.innerHTML = `
    <div class="vp-outer">
      <div class="vp-16x9 wf-root" id="wf-root">
        <img class="wf-stage-bg" src="${esc(stageBg)}" alt="" onerror="this.src='./assets/stages/001.jpeg?v=${CACHE_BUST}'" />
        <div class="wf-stage-vignette"></div>

        <div class="wf-arena" id="wf-arena"></div>
        <div class="wf-ft-layer" id="wf-ft-layer"></div>

        <!-- Top HUD -->
        <div class="wf-hud-top">
          <!-- Top-left Player HUD -->
          <div class="wf-player-hud">
            <div class="wf-portrait-wrap">
              ${
                avatarUrl && avatarUrl.startsWith("data:")
                  ? `<img class="wf-portrait-img" src="${esc(avatarUrl)}" alt="" />`
                  : `<div class="wf-portrait-sprite" id="wf-player-portrait"></div>`
              }
              <span class="wf-lv-badge" id="wf-player-lv">LV.${initialSnap.player.level}</span>
            </div>
            <div class="wf-p-bars">
              <div class="wf-p-name-row">
                <span class="wf-p-name" id="wf-player-name">${esc(initialSnap.player.name)}</span>
                <span class="wf-shield-pill wf-hidden" id="wf-player-shield">🛡️ 0</span>
              </div>
              <div class="wf-bar-row">
                <div class="wf-bar">
                  <div class="wf-bar-fill hp" id="wf-player-hp-fill" style="width:100%"></div>
                  <div class="wf-bar-text" id="wf-player-hp-text">${initialSnap.player.hp}/${initialSnap.player.maxHp}</div>
                </div>
                <span class="wf-el-badge" id="wf-player-el" title=""></span>
              </div>
              <div class="wf-bar-row">
                <div class="wf-bar sp">
                  <div class="wf-bar-fill sp" id="wf-player-sp-fill" style="width:100%"></div>
                  <div class="wf-bar-text" id="wf-player-sp-text">SP ${Math.round(initialSnap.player.sp)}/${initialSnap.player.maxSp}</div>
                </div>
              </div>
            </div>
          </div>

          <!-- Top-center Mode / Wave / Boss Bar -->
          <div class="wf-center-hud">
            <div class="wf-wave-pills">
              <span class="wf-mode-badge">${esc(MODE_LABELS[mode] || mode)}</span>
              ${mode === "solo" ? `<span class="wf-wave-badge" id="wf-wave-badge">WAVE ${initialSnap.wave} / ${initialSnap.totalWaves}</span>` : ""}
            </div>
            <div class="wf-boss-hud wf-hidden" id="wf-boss-hud">
              <div class="wf-boss-head">
                <span id="wf-boss-name"></span>
              </div>
              <div class="wf-bar-row">
                <div class="wf-bar">
                  <div class="wf-bar-fill boss" id="wf-boss-hp-fill" style="width:100%"></div>
                  <div class="wf-bar-text" id="wf-boss-hp-text"></div>
                </div>
                <span class="wf-el-badge" id="wf-boss-el" title=""></span>
              </div>
            </div>
          </div>

          <!-- Top-right Utility Buttons -->
          <div class="wf-util-bar">
            <button type="button" class="wf-util-btn" id="wf-btn-pause" title="พักเกม" aria-label="พักเกม">⏸</button>
            <button type="button" class="wf-util-btn" id="wf-btn-mute" title="เปิด/ปิดเสียง" aria-label="เปิด/ปิดเสียง">${sfx.isMuted() ? "🔇" : "🔊"}</button>
            <button type="button" class="wf-util-btn" id="wf-btn-exit" title="กลับล็อบบี้" aria-label="กลับล็อบบี้">🚪</button>
          </div>
        </div>

        <div class="wf-combo-badge wf-hidden" id="wf-combo-badge">0 HIT</div>

        <div class="wf-banner wf-hidden" id="wf-banner">
          <div class="wf-banner-title" id="wf-banner-title"></div>
          <div class="wf-banner-sub" id="wf-banner-sub"></div>
        </div>

        <!-- Bottom-left RoV Virtual Joystick -->
        <div class="wf-joy-zone" id="wf-joy-zone" aria-label="Virtual Joystick">
          <div class="wf-joy-base"></div>
          <div class="wf-joy-thumb" id="wf-joy-thumb"></div>
        </div>

        <!-- Bottom-right RoV Action Cluster -->
        <div class="wf-action-cluster">
          <button type="button" class="wf-btn-attack" id="wf-btn-attack" title="โจมตี (J)" aria-label="โจมตี"></button>
          <button type="button" class="wf-sub-btn wf-btn-jump" id="wf-btn-jump" title="กระโดด (Space)" aria-label="กระโดด"></button>
          <button type="button" class="wf-sub-btn wf-btn-dash" id="wf-btn-dash" title="พุ่งตัว (Shift/K)" aria-label="พุ่งตัว">
            <span>💨</span>
            <span class="wf-btn-key">K</span>
            <span class="wf-cd-overlay wf-hidden" id="wf-cd-dash"></span>
          </button>
          ${guardians
            .slice(0, 3)
            .map(
              (g, i) => `
              <button type="button" class="wf-sub-btn wf-btn-g${i}" data-guardian-slot="${i}" title="${esc(g.name)} - ${esc(g.skill)}" aria-label="${esc(g.name)}">
                <img src="${esc(g.spriteSrc)}" alt="${esc(g.name)}" onerror="this.style.opacity='0.3'" />
                <span class="wf-btn-key">${i + 1}</span>
                <span class="wf-btn-sp">${g.spCost}</span>
                <span class="wf-cd-overlay wf-hidden" id="wf-cd-g${i}"></span>
              </button>`
            )
            .join("")}
          ${
            hasPet
              ? `
              <button type="button" class="wf-sub-btn wf-btn-pet" id="wf-btn-pet" title="ช่วยโจมตีสัตว์เลี้ยง (P)" aria-label="สัตว์เลี้ยง">
                <img src="${esc(initialSnap.player.pet.image)}" alt="" onerror="this.style.opacity='0.4'" />
                <span class="wf-btn-key">P</span>
                <span class="wf-cd-overlay wf-hidden" id="wf-cd-pet"></span>
              </button>`
              : ""
          }
        </div>

        <!-- Pause Modal -->
        <div class="wf-modal-backdrop wf-hidden" id="wf-pause-modal">
          <div class="wf-modal">
            <div class="wf-modal-inner">
              <h2>⏸ พักเกม</h2>
              <div style="font-size:13px;color:#fde68a;">${esc(initialSnap.stage.name)}</div>
              <div class="wf-modal-actions">
                <button type="button" class="wf-wood-btn" id="wf-pause-resume">▶ เล่นต่อ</button>
                <button type="button" class="wf-wood-btn secondary" id="wf-pause-replay">↻ เริ่มใหม่</button>
                <button type="button" class="wf-wood-btn danger" id="wf-pause-exit">🚪 กลับล็อบบี้</button>
              </div>
            </div>
          </div>
        </div>

        <!-- Result Modal (Victory / Defeat) -->
        <div class="wf-modal-backdrop wf-hidden" id="wf-result-modal">
          <div class="wf-modal" id="wf-result-card">
            <div class="wf-modal-inner">
              <h2 id="wf-result-title">🏆 ชัยชนะ!</h2>
              <div style="font-size:12.5px;color:#fde68a;" id="wf-result-sub"></div>
              <div class="wf-result-grid">
                <div class="wf-stat-box"><div class="wf-stat-lbl">คะแนน</div><div class="wf-stat-val" id="wf-res-score">0</div></div>
                <div class="wf-stat-box"><div class="wf-stat-lbl">เหรียญที่ได้</div><div class="wf-stat-val" id="wf-res-coins">0</div></div>
                <div class="wf-stat-box"><div class="wf-stat-lbl">EXP</div><div class="wf-stat-val" id="wf-res-exp">0</div></div>
                <div class="wf-stat-box"><div class="wf-stat-lbl">คอมโบสูงสุด</div><div class="wf-stat-val" id="wf-res-combo">0</div></div>
                <div class="wf-stat-box"><div class="wf-stat-lbl">กำจัด</div><div class="wf-stat-val" id="wf-res-kills">0</div></div>
                <div class="wf-stat-box"><div class="wf-stat-lbl">เวลา</div><div class="wf-stat-val" id="wf-res-time">0s</div></div>
              </div>
              <div class="wf-modal-actions">
                <button type="button" class="wf-wood-btn secondary" id="wf-res-replay">↻ เล่นอีกครั้ง</button>
                ${typeof options.onNextStage === "function" ? `<button type="button" class="wf-wood-btn" id="wf-res-next">▶ ด่านถัดไป</button>` : ""}
                <button type="button" class="wf-wood-btn danger" id="wf-res-exit">🚪 กลับล็อบบี้</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  // Grab references
  const rootEl = container.querySelector("#wf-root");
  const arenaEl = container.querySelector("#wf-arena");
  const ftLayerEl = container.querySelector("#wf-ft-layer");
  const portraitSpriteEl = container.querySelector("#wf-player-portrait");
  const playerLvEl = container.querySelector("#wf-player-lv");
  const playerShieldEl = container.querySelector("#wf-player-shield");
  const playerHpFillEl = container.querySelector("#wf-player-hp-fill");
  const playerHpTextEl = container.querySelector("#wf-player-hp-text");
  const playerElBadge = container.querySelector("#wf-player-el");
  const playerSpFillEl = container.querySelector("#wf-player-sp-fill");
  const playerSpTextEl = container.querySelector("#wf-player-sp-text");

  const waveBadgeEl = container.querySelector("#wf-wave-badge");
  const bossHudEl = container.querySelector("#wf-boss-hud");
  const bossNameEl = container.querySelector("#wf-boss-name");
  const bossHpFillEl = container.querySelector("#wf-boss-hp-fill");
  const bossHpTextEl = container.querySelector("#wf-boss-hp-text");
  const bossElBadge = container.querySelector("#wf-boss-el");

  const comboBadgeEl = container.querySelector("#wf-combo-badge");
  const bannerEl = container.querySelector("#wf-banner");
  const bannerTitleEl = container.querySelector("#wf-banner-title");
  const bannerSubEl = container.querySelector("#wf-banner-sub");

  const btnPause = container.querySelector("#wf-btn-pause");
  const btnMute = container.querySelector("#wf-btn-mute");
  const btnExit = container.querySelector("#wf-btn-exit");
  const pauseModalEl = container.querySelector("#wf-pause-modal");
  const resultModalEl = container.querySelector("#wf-result-modal");
  const resultCardEl = container.querySelector("#wf-result-card");

  const joyZoneEl = container.querySelector("#wf-joy-zone");
  const joyThumbEl = container.querySelector("#wf-joy-thumb");
  const btnAttack = container.querySelector("#wf-btn-attack");
  const btnJump = container.querySelector("#wf-btn-jump");
  const btnDash = container.querySelector("#wf-btn-dash");
  const cdDashEl = container.querySelector("#wf-cd-dash");
  const btnPet = container.querySelector("#wf-btn-pet");
  const cdPetEl = container.querySelector("#wf-cd-pet");

  syncElBadge(playerElBadge, initialSnap.player.element);

  // DOM pools for smooth updates
  const unitNodes = new Map();
  const projNodes = new Map();
  const ftNodes = new Map();
  let petNode = null;
  let guardianSummonNode = null;
  let lastGuardianKey = "";

  // Ephemeral element relation popups (ชนะธาตุ! / แพ้ธาตุ)
  const localPopups = [];
  let localPopupSeq = 1;
  let afterimageCooldown = 0;

  let destroyed = false;
  let rafId = 0;
  let lastTs = 0;
  let finishNotified = false;

  // Input state
  const keysDown = new Set();
  let joyActive = false;
  let joyPointerId = null;
  let joyVec = { x: 0, y: 0 };

  function pushElementPopup(relation, unitId) {
    if (relation !== "strong" && relation !== "weak") return;
    const snap = engine.getSnapshot();
    const target = snap.enemies.find((e) => e.id === unitId);
    if (!target) return;
    const el = document.createElement("div");
    el.className = `wf-ft ${relation === "strong" ? "kind-el-strong" : "kind-el-weak"}`;
    el.textContent = relation === "strong" ? "ชนะธาตุ!" : "แพ้ธาตุ";
    const scaleX = arenaEl.clientWidth / ARENA.width || 1;
    const scaleY = arenaEl.clientHeight / ARENA.height || 1;
    el.style.left = `${(target.x * scaleX).toFixed(1)}px`;
    el.style.top = `${((target.y - target.z - (target.isBoss ? 150 : 96)) * scaleY).toFixed(1)}px`;
    ftLayerEl.appendChild(el);
    const id = localPopupSeq++;
    localPopups.push({ id, el, ttl: 0.95 });
  }

  function spawnAfterimage(unit, scaleX, scaleY) {
    const f = computeSpriteFrame(unit, 10);
    if (!f || !unit.spriteSrc) return;
    const ghost = document.createElement("div");
    ghost.className = "wf-afterimage";
    ghost.style.left = `${(unit.x * scaleX - 64).toFixed(1)}px`;
    ghost.style.top = `${((unit.y - unit.z) * scaleY - 128).toFixed(1)}px`;
    ghost.style.backgroundImage = f.css.backgroundImage;
    ghost.style.backgroundSize = f.css.backgroundSize;
    ghost.style.backgroundPosition = f.css.backgroundPosition;
    ghost.style.transform = `${f.css.transform} scale(${unit.scale || 1})`;
    arenaEl.appendChild(ghost);
    setTimeout(() => ghost.remove(), 300);
  }

  function syncMoveInput() {
    let mx = 0;
    let my = 0;
    if (joyActive) {
      mx = joyVec.x;
      my = joyVec.y;
    } else {
      if (keysDown.has("KeyA") || keysDown.has("ArrowLeft")) mx -= 1;
      if (keysDown.has("KeyD") || keysDown.has("ArrowRight")) mx += 1;
      if (keysDown.has("KeyW") || keysDown.has("ArrowUp")) my -= 1;
      if (keysDown.has("KeyS") || keysDown.has("ArrowDown")) my += 1;
      const len = Math.hypot(mx, my);
      if (len > 1) {
        mx /= len;
        my /= len;
      }
    }
    engine.setMoveInput(mx, my);
  }

  function doAttack() {
    if (destroyed) return;
    btnAttack.classList.add("is-pressed");
    setTimeout(() => btnAttack.classList.remove("is-pressed"), 90);
    const res = engine.attack();
    if (res?.hits?.length) {
      const strong = res.hits.some((h) => h.relation === "strong");
      if (strong) sfx.strongHit();
      else sfx.hit();
      for (const h of res.hits) {
        if (h.relation === "strong" || h.relation === "weak") {
          pushElementPopup(h.relation, h.targetId);
        }
      }
    } else {
      sfx.attack();
    }
  }

  function doJump() {
    if (destroyed) return;
    if (engine.jump()) sfx.jump();
  }

  function doDash() {
    if (destroyed) return;
    if (engine.dash()) sfx.dash();
  }

  function doGuardian(slotIndex) {
    if (destroyed) return;
    const res = engine.useGuardian(slotIndex);
    if (res?.ok) {
      sfx.skill();
      if (Array.isArray(res.hits)) {
        for (const h of res.hits) {
          if (h.relation === "strong" || h.relation === "weak") {
            pushElementPopup(h.relation, h.targetId);
          }
        }
      }
    }
  }

  function doPet() {
    if (destroyed) return;
    const res = engine.triggerPetAssist();
    if (res?.ok) sfx.skill();
  }

  function setPausedUI(paused) {
    engine.setPaused(paused);
    pauseModalEl.classList.toggle("wf-hidden", !paused);
  }

  function exitBattle() {
    if (destroyed) return;
    destroy();
    if (typeof options.onExit === "function") options.onExit();
  }

  function replayBattle() {
    if (destroyed) return;
    finishNotified = false;
    resultModalEl.classList.add("wf-hidden");
    pauseModalEl.classList.add("wf-hidden");
    clearArenaPools();
    engine.restart();
  }

  function clearArenaPools() {
    for (const entry of unitNodes.values()) entry.node.remove();
    unitNodes.clear();
    for (const el of projNodes.values()) el.remove();
    projNodes.clear();
    for (const el of ftNodes.values()) el.remove();
    ftNodes.clear();
    if (petNode) { petNode.remove(); petNode = null; }
    if (guardianSummonNode) { guardianSummonNode.remove(); guardianSummonNode = null; }
    lastGuardianKey = "";
  }

  // Event listeners
  function onKeyDown(e) {
    if (destroyed) return;
    const code = e.code;
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(code)) {
      e.preventDefault();
    }
    if (code === "Escape") {
      if (resultModalEl.classList.contains("wf-hidden")) {
        setPausedUI(!engine.getSnapshot().paused);
      }
      return;
    }
    keysDown.add(code);
    syncMoveInput();

    if (e.repeat) return;
    if (code === "KeyJ") doAttack();
    else if (code === "Space") doJump();
    else if (code === "ShiftLeft" || code === "ShiftRight" || code === "KeyK") doDash();
    else if (code === "Digit1" || code === "KeyQ") doGuardian(0);
    else if (code === "Digit2" || code === "KeyE") doGuardian(1);
    else if (code === "Digit3" || code === "KeyR") doGuardian(2);
    else if (code === "KeyP") doPet();
  }

  function onKeyUp(e) {
    keysDown.delete(e.code);
    syncMoveInput();
  }

  function updateJoyFromPointer(clientX, clientY) {
    const rect = joyZoneEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.36;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR && dist > 0) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    joyThumbEl.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;
    joyVec.x = maxR > 0 ? dx / maxR : 0;
    joyVec.y = maxR > 0 ? dy / maxR : 0;
    syncMoveInput();
  }

  function onJoyDown(e) {
    e.preventDefault();
    joyActive = true;
    joyPointerId = e.pointerId;
    try { joyZoneEl.setPointerCapture(e.pointerId); } catch {}
    updateJoyFromPointer(e.clientX, e.clientY);
  }

  function onJoyMove(e) {
    if (!joyActive || e.pointerId !== joyPointerId) return;
    e.preventDefault();
    updateJoyFromPointer(e.clientX, e.clientY);
  }

  function onJoyUp(e) {
    if (e.pointerId !== joyPointerId) return;
    joyActive = false;
    joyPointerId = null;
    joyVec = { x: 0, y: 0 };
    joyThumbEl.style.transform = "translate(-50%, -50%)";
    syncMoveInput();
  }

  function onBlur() {
    keysDown.clear();
    joyActive = false;
    joyPointerId = null;
    joyVec = { x: 0, y: 0 };
    joyThumbEl.style.transform = "translate(-50%, -50%)";
    engine.setMoveInput(0, 0);
  }

  const onAttackClick = (e) => { e.preventDefault(); doAttack(); };
  const onJumpClick = (e) => { e.preventDefault(); doJump(); };
  const onDashClick = (e) => { e.preventDefault(); doDash(); };
  const onPetClick = (e) => { e.preventDefault(); doPet(); };
  const onPauseClick = () => setPausedUI(!engine.getSnapshot().paused);
  const onMuteClick = () => {
    const m = sfx.toggleMute();
    btnMute.textContent = m ? "🔇" : "🔊";
  };
  const onResumeClick = () => setPausedUI(false);
  const onReplayClick = () => replayBattle();
  const onExitClick = () => exitBattle();
  const onNextClick = () => {
    if (destroyed) return;
    destroy();
    if (typeof options.onNextStage === "function") options.onNextStage();
  };

  window.addEventListener("keydown", onKeyDown, { passive: false });
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  joyZoneEl.addEventListener("pointerdown", onJoyDown);
  joyZoneEl.addEventListener("pointermove", onJoyMove);
  joyZoneEl.addEventListener("pointerup", onJoyUp);
  joyZoneEl.addEventListener("pointercancel", onJoyUp);

  btnAttack.addEventListener("pointerdown", onAttackClick);
  btnJump.addEventListener("pointerdown", onJumpClick);
  btnDash.addEventListener("pointerdown", onDashClick);
  btnPet?.addEventListener("pointerdown", onPetClick);

  const guardianButtons = Array.from(container.querySelectorAll("[data-guardian-slot]"));
  const guardianHandlers = guardianButtons.map((btn) => {
    const slot = Number(btn.dataset.guardianSlot || 0);
    const fn = (e) => { e.preventDefault(); doGuardian(slot); };
    btn.addEventListener("pointerdown", fn);
    return { btn, fn };
  });

  btnPause.addEventListener("click", onPauseClick);
  btnMute.addEventListener("click", onMuteClick);
  btnExit.addEventListener("click", onExitClick);
  container.querySelector("#wf-pause-resume")?.addEventListener("click", onResumeClick);
  container.querySelector("#wf-pause-replay")?.addEventListener("click", onReplayClick);
  container.querySelector("#wf-pause-exit")?.addEventListener("click", onExitClick);
  container.querySelector("#wf-res-replay")?.addEventListener("click", onReplayClick);
  container.querySelector("#wf-res-exit")?.addEventListener("click", onExitClick);
  container.querySelector("#wf-res-next")?.addEventListener("click", onNextClick);

  // Render function
  function render(snap, dt) {
    const aw = arenaEl.clientWidth || ARENA.width;
    const ah = arenaEl.clientHeight || ARENA.height;
    const scaleX = aw / ARENA.width;
    const scaleY = ah / ARENA.height;
    const p = snap.player;

    // Player HUD
    const pHpPct = p.maxHp > 0 ? Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100)) : 0;
    const pSpPct = p.maxSp > 0 ? Math.max(0, Math.min(100, (p.sp / p.maxSp) * 100)) : 0;
    playerLvEl.textContent = `LV.${p.level}`;
    playerHpFillEl.style.width = `${pHpPct.toFixed(1)}%`;
    playerHpTextEl.textContent = `${Math.ceil(p.hp)}/${p.maxHp}`;
    playerSpFillEl.style.width = `${pSpPct.toFixed(1)}%`;
    playerSpTextEl.textContent = `SP ${Math.round(p.sp)}/${p.maxSp}`;
    syncElBadge(playerElBadge, p.element);

    if (p.shield > 0) {
      playerShieldEl.classList.remove("wf-hidden");
      playerShieldEl.textContent = `🛡️ ${Math.round(p.shield)}`;
    } else {
      playerShieldEl.classList.add("wf-hidden");
    }

    if (portraitSpriteEl) {
      const pf = computeSpriteFrame({ ...p, anim: "idle", animTime: 0, facing: 1 }, 10);
      if (pf) {
        portraitSpriteEl.style.backgroundImage = pf.css.backgroundImage;
        portraitSpriteEl.style.backgroundSize = pf.css.backgroundSize;
        portraitSpriteEl.style.backgroundPosition = "0% 0%";
      }
    }

    // Wave badge
    if (waveBadgeEl) {
      waveBadgeEl.textContent = `WAVE ${snap.wave} / ${snap.totalWaves}`;
    }

    // Boss / Mini-boss top HP bar (Thai name + Element badge right next to HP bar)
    const activeBoss =
      snap.enemies.find((e) => e.alive && e.isBoss) ||
      snap.enemies.find((e) => e.alive && e.isMiniBoss) ||
      (snap.mode === "pvp" ? snap.enemies.find((e) => e.alive) : null);

    if (activeBoss) {
      bossHudEl.classList.remove("wf-hidden");
      bossNameEl.textContent = activeBoss.name || (activeBoss.isBoss ? "บอส" : "หัวโจก");
      const bPct = activeBoss.maxHp > 0 ? Math.max(0, Math.min(100, (activeBoss.hp / activeBoss.maxHp) * 100)) : 0;
      bossHpFillEl.style.width = `${bPct.toFixed(1)}%`;
      bossHpTextEl.textContent = `${Math.ceil(activeBoss.hp)} / ${activeBoss.maxHp}`;
      syncElBadge(bossElBadge, activeBoss.element);
    } else {
      bossHudEl.classList.add("wf-hidden");
    }

    // Combo badge
    if (snap.combo >= 2) {
      comboBadgeEl.classList.remove("wf-hidden");
      comboBadgeEl.textContent = `${snap.combo} HIT`;
    } else {
      comboBadgeEl.classList.add("wf-hidden");
    }

    // Event banner (hide during victory/defeat modal)
    if (snap.banner && snap.phase !== "victory" && snap.phase !== "defeat") {
      bannerEl.classList.remove("wf-hidden");
      bannerTitleEl.textContent = snap.banner.title;
      bannerSubEl.textContent = snap.banner.subtitle || "";
    } else {
      bannerEl.classList.add("wf-hidden");
    }

    // Dash cooldown UI + afterimage
    if (p.dashCooldownTimer > 0) {
      btnDash.classList.add("on-cd");
      cdDashEl.classList.remove("wf-hidden");
      cdDashEl.textContent = p.dashCooldownTimer.toFixed(1);
    } else {
      btnDash.classList.remove("on-cd");
      cdDashEl.classList.add("wf-hidden");
    }

    if (p.dashTimer > 0 && p.alive) {
      afterimageCooldown -= dt;
      if (afterimageCooldown <= 0) {
        afterimageCooldown = 0.055;
        spawnAfterimage(p, scaleX, scaleY);
      }
    } else {
      afterimageCooldown = 0;
    }

    // Guardian cooldown & SP state
    p.guardians.slice(0, 3).forEach((g, i) => {
      const btn = guardianButtons[i];
      const cdEl = container.querySelector(`#wf-cd-g${i}`);
      if (!btn || !cdEl) return;
      if (g.cooldownTimer > 0) {
        btn.classList.add("on-cd");
        cdEl.classList.remove("wf-hidden");
        cdEl.textContent = g.cooldownTimer.toFixed(0);
      } else {
        btn.classList.remove("on-cd");
        cdEl.classList.add("wf-hidden");
      }
      btn.classList.toggle("low-sp", p.sp < g.spCost && g.cooldownTimer <= 0);
    });

    // Pet button cooldown
    if (cdPetEl && p.pet) {
      if (p.pet.timer > 0) {
        cdPetEl.classList.remove("wf-hidden");
        cdPetEl.textContent = p.pet.timer.toFixed(0);
      } else {
        cdPetEl.classList.add("wf-hidden");
      }
    }

    // Sync Units (Player + Enemies)
    const allUnits = [p, ...snap.enemies];
    const seenIds = new Set();
    for (const u of allUnits) {
      seenIds.add(u.id);
      let entry = unitNodes.get(u.id);
      if (!entry) {
        entry = createUnitNode(u);
        unitNodes.set(u.id, entry);
        arenaEl.appendChild(entry.node);
      }

      const sx = u.x * scaleX;
      const sy = u.y * scaleY;
      entry.node.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
      entry.node.style.zIndex = String(Math.round(u.y));
      entry.node.classList.toggle("is-hurt", u.hurtTimer > 0);
      entry.node.classList.toggle("is-stunned", u.stunTimer > 0);
      entry.node.classList.toggle("is-dead", !u.alive);

      const frame = u.frame || computeSpriteFrame(u, 10);
      if (frame) {
        entry.sprite.style.backgroundImage = frame.css.backgroundImage;
        entry.sprite.style.backgroundSize = frame.css.backgroundSize;
        entry.sprite.style.backgroundPosition = frame.css.backgroundPosition;
      }
      const zOffset = -u.z * scaleY;
      const flip = u.facing < 0 ? -1 : 1;
      const sc = Number(u.scale) || 1;
      entry.spriteWrap.style.transform = `translate3d(-50%, ${zOffset.toFixed(1)}px, 0) scaleX(${flip * sc}) scaleY(${sc})`;

      const hpPct = u.maxHp > 0 ? Math.max(0, Math.min(100, (u.hp / u.maxHp) * 100)) : 0;
      entry.hpFill.style.width = `${hpPct.toFixed(1)}%`;
      syncElBadge(entry.elBadge, u.element);
    }

    for (const [id, entry] of unitNodes.entries()) {
      if (!seenIds.has(id)) {
        entry.node.remove();
        unitNodes.delete(id);
      }
    }

    // Pet companion sprite
    if (p.pet && p.alive) {
      if (!petNode) {
        petNode = document.createElement("img");
        petNode.className = "wf-pet";
        petNode.src = p.pet.image;
        petNode.alt = p.pet.name || "";
        arenaEl.appendChild(petNode);
      }
      const bob = Math.sin(snap.time * 5.2) * 5;
      petNode.style.transform = `translate3d(${(p.pet.x * scaleX).toFixed(1)}px, ${(p.pet.y * scaleY + bob).toFixed(1)}px, 0) scaleX(${p.pet.facing < 0 ? -1 : 1})`;
      petNode.style.zIndex = String(Math.round(p.pet.y) - 1);
    }

    // Active Guardian summon popup
    if (snap.activeGuardian) {
      const ag = snap.activeGuardian;
      const key = `${ag.id}_${Math.round(ag.x)}`;
      if (key !== lastGuardianKey) {
        lastGuardianKey = key;
        if (guardianSummonNode) guardianSummonNode.remove();
        guardianSummonNode = document.createElement("img");
        guardianSummonNode.className = "wf-guardian-summon";
        guardianSummonNode.src = ag.spriteSrc;
        guardianSummonNode.alt = ag.name || "";
        arenaEl.appendChild(guardianSummonNode);
      }
      if (guardianSummonNode) {
        guardianSummonNode.style.left = `${(ag.x * scaleX).toFixed(1)}px`;
        guardianSummonNode.style.top = `${(ag.y * scaleY).toFixed(1)}px`;
      }
    } else if (guardianSummonNode) {
      guardianSummonNode.remove();
      guardianSummonNode = null;
      lastGuardianKey = "";
    }

    // Projectiles
    const seenProj = new Set();
    for (const pr of snap.projectiles) {
      seenProj.add(pr.id);
      let el = projNodes.get(pr.id);
      if (!el) {
        el = document.createElement("div");
        el.className = `wf-proj ${pr.owner === "enemy" ? "is-enemy" : ""}`;
        el.textContent = pr.elementMeta?.icon || "✦";
        projNodes.set(pr.id, el);
        arenaEl.appendChild(el);
      }
      el.style.transform = `translate3d(${(pr.x * scaleX).toFixed(1)}px, ${((pr.y - pr.z) * scaleY).toFixed(1)}px, 0)`;
    }
    for (const [id, el] of projNodes.entries()) {
      if (!seenProj.has(id)) {
        el.remove();
        projNodes.delete(id);
      }
    }

    // Floating texts from simulation
    const seenFt = new Set();
    for (const ft of snap.floatingTexts) {
      seenFt.add(ft.id);
      let el = ftNodes.get(ft.id);
      if (!el) {
        el = document.createElement("div");
        el.className = `wf-ft kind-${ft.kind || "damage"}`;
        el.textContent = ft.text;
        el.style.color = ft.color || "#fff";
        ftNodes.set(ft.id, el);
        ftLayerEl.appendChild(el);
      }
      el.style.left = `${(ft.x * scaleX).toFixed(1)}px`;
      el.style.top = `${(ft.y * scaleY).toFixed(1)}px`;
      el.style.opacity = String(Math.min(1, ft.ttl * 2.2).toFixed(2));
    }
    for (const [id, el] of ftNodes.entries()) {
      if (!seenFt.has(id)) {
        el.remove();
        ftNodes.delete(id);
      }
    }

    // Local element popups cleanup
    for (let i = localPopups.length - 1; i >= 0; i--) {
      localPopups[i].ttl -= dt;
      if (localPopups[i].ttl <= 0) {
        localPopups[i].el.remove();
        localPopups.splice(i, 1);
      }
    }

    // Victory / Defeat modal
    if ((snap.phase === "victory" || snap.phase === "defeat") && snap.result && !finishNotified) {
      finishNotified = true;
      const win = snap.phase === "victory";
      if (win) sfx.victory();
      else sfx.defeat();

      resultCardEl.classList.toggle("is-defeat", !win);
      container.querySelector("#wf-result-title").textContent = win ? "🏆 ชัยชนะ!" : "💀 พ่ายแพ้";
      container.querySelector("#wf-result-sub").textContent = win
        ? `${snap.stage.name} • เคลียร์สำเร็จ`
        : `${snap.stage.name} • WAVE ${snap.wave} / ${snap.totalWaves}`;
      container.querySelector("#wf-res-score").textContent = String(snap.result.score);
      container.querySelector("#wf-res-coins").textContent = `+${snap.result.coinsEarned}`;
      container.querySelector("#wf-res-exp").textContent = `+${snap.result.expEarned}`;
      container.querySelector("#wf-res-combo").textContent = `${snap.result.maxCombo} HIT`;
      container.querySelector("#wf-res-kills").textContent = String(snap.result.kills);
      container.querySelector("#wf-res-time").textContent = `${snap.result.time.toFixed(1)}s`;
      resultModalEl.classList.remove("wf-hidden");

      if (typeof options.onFinish === "function") {
        try { options.onFinish(snap.result); } catch {}
      }
    }
  }

  function loop(ts) {
    if (destroyed) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;
    const snap = engine.step(dt);
    render(snap, dt);
    rafId = requestAnimationFrame(loop);
  }

  render(initialSnap, 0);
  rafId = requestAnimationFrame(loop);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelAnimationFrame(rafId);

    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);

    joyZoneEl.removeEventListener("pointerdown", onJoyDown);
    joyZoneEl.removeEventListener("pointermove", onJoyMove);
    joyZoneEl.removeEventListener("pointerup", onJoyUp);
    joyZoneEl.removeEventListener("pointercancel", onJoyUp);

    btnAttack.removeEventListener("pointerdown", onAttackClick);
    btnJump.removeEventListener("pointerdown", onJumpClick);
    btnDash.removeEventListener("pointerdown", onDashClick);
    btnPet?.removeEventListener("pointerdown", onPetClick);
    for (const { btn, fn } of guardianHandlers) {
      btn.removeEventListener("pointerdown", fn);
    }

    btnPause.removeEventListener("click", onPauseClick);
    btnMute.removeEventListener("click", onMuteClick);
    btnExit.removeEventListener("click", onExitClick);

    clearArenaPools();
    for (const lp of localPopups) lp.el.remove();
    localPopups.length = 0;
    sfx.dispose();
  }

  return {
    engine,
    destroy,
    restart: replayBattle,
    setPaused: setPausedUI,
    getSnapshot: () => engine.getSnapshot(),
  };
}
