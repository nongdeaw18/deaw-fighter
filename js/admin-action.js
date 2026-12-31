/**
 * High School Fighter (Action Wave) — Live Admin Dashboard (js/admin-action.js)
 * Pulls live game data (Heroes, Bosses/Mobs, Gear, Guardians), Online Leaderboard,
 * and Live Online Rooms from Firebase RTDB; lets Admin edit stats & upload custom images
 * and push live overrides directly to actionAdminConfig.json!
 */
import {
  HERO_CLASSES,
  GUARDIAN_LIST,
  GEAR_CATALOG,
  ENEMY_ROSTER,
} from "./drop-catalog.js?v=18";
import {
  isOnlineConfigured,
  rtdbFetch,
  fetchOnlineLb,
  deleteOnlineLbEntry,
  fetchAdminConfig,
  saveAdminConfig,
} from "./online-rooms.js?v=3";

const root = document.querySelector("#app");
const toastEl = document.querySelector("#toast");
const ADMIN_PASS = "12345";
const ADMIN_AUTH_KEY = "hsf_admin_unlocked_v1";
let toastTimer = 0;

function isAdminUnlocked() {
  try { return sessionStorage.getItem(ADMIN_AUTH_KEY) === "1"; } catch { return false; }
}

function toast(msg) {
  if (!toastEl) return;
  clearTimeout(toastTimer);
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2800);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

let activeTab = "heroes"; // heroes | enemies | gears | guardians | rules | online
let cfg = { heroes: {}, enemies: {}, gears: {}, guardians: {}, rules: { waveGoalBase: 90, waveGoalStep: 30, nightMult: 1.25, bossBeamPct: 0.625 } };
let onlineLb = [];
let onlineRooms = [];
let searchQuery = "";

function readImageAsCompressedDataUrl(file, maxW = 512) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("อ่านไฟล์ไม่สำเร็จ"));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxW ? maxW / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const cv = document.createElement("canvas");
        cv.width = w; cv.height = h;
        const ctx = cv.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        const isPng = file.type === "image/png" || file.name.toLowerCase().endsWith(".png");
        resolve(cv.toDataURL(isPng ? "image/png" : "image/jpeg", 0.84));
      };
      img.onerror = () => resolve(String(reader.result || ""));
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

function merged(baseItem, ovMap) {
  return { ...baseItem, ...(ovMap?.[baseItem.id] || {}) };
}

function setOverride(section, id, field, value) {
  cfg[section] = cfg[section] || {};
  cfg[section][id] = cfg[section][id] || {};
  cfg[section][id][field] = value;
}

async function refreshOnlineData() {
  if (!isOnlineConfigured()) return;
  try {
    const [lb, roomsMap] = await Promise.all([
      fetchOnlineLb(),
      rtdbFetch("diabloRooms", "GET").catch(() => null),
    ]);
    onlineLb = Array.isArray(lb) ? lb : [];
    onlineRooms = roomsMap && typeof roomsMap === "object"
      ? Object.entries(roomsMap).map(([code, r]) => ({ code, ...(r || {}) }))
      : [];
  } catch {}
}

function renderCardGrid(section, list, fields, imgField, imgLabel) {
  const q = searchQuery.trim().toLowerCase();
  const filtered = list.filter((it) => !q || `${it.id} ${it.name} ${it.role || ""} ${it.slot || ""}`.toLowerCase().includes(q));
  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:12px;">
      ${filtered.map((raw) => {
        const it = merged(raw, cfg[section]);
        const preview = it[imgField] || it.portrait || it.img || it.sheet || "";
        return `
          <div style="background:#111827;border:1px solid #334155;border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;gap:10px;align-items:center;">
              <img src="${esc(preview)}" alt="" style="width:54px;height:54px;object-fit:contain;background:#020617;border-radius:10px;border:1px solid #475569;">
              <div style="flex:1;min-width:0;">
                <div style="font-size:11px;color:#94a3b8;">ID: ${esc(it.id)} ${it.role ? `· ${esc(it.role)}` : it.slot ? `· ${esc(it.slot)}` : ""}</div>
                <input data-sec="${section}" data-id="${esc(it.id)}" data-f="name" value="${esc(it.name)}" style="width:100%;margin-top:2px;padding:4px 8px;border-radius:6px;border:1px solid #475569;background:#0f172a;color:#fde68a;font-weight:800;font-size:13px;">
              </div>
            </div>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
              ${fields.map(([k, lbl, step]) => `
                <label style="font-size:10.5px;color:#cbd5e1;display:flex;flex-direction:column;gap:2px;">
                  <span>${lbl}</span>
                  <input type="number" step="${step || 1}" data-sec="${section}" data-id="${esc(it.id)}" data-f="${k}" value="${Number(it[k] ?? 0)}" style="padding:4px 6px;border-radius:6px;border:1px solid #334155;background:#020617;color:#f8fafc;font-size:12px;">
                </label>
              `).join("")}
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:2px;">
              <label style="cursor:pointer;padding:5px 10px;border-radius:8px;background:#1d4ed8;color:#fff;font-size:11px;font-weight:800;">
                📤 อัปโหลด${imgLabel}
                <input type="file" accept="image/*" hidden data-up-sec="${section}" data-up-id="${esc(it.id)}" data-up-f="${imgField}">
              </label>
              ${section === "enemies" ? `
                <label style="cursor:pointer;padding:5px 10px;border-radius:8px;background:#6d28d9;color:#fff;font-size:11px;font-weight:800;">
                  ⚡ อัปโหลดลำแสงบอส
                  <input type="file" accept="image/*" hidden data-up-sec="${section}" data-up-id="${esc(it.id)}" data-up-f="beamSheet">
                </label>
              ` : ""}
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function render() {
  let content = "";
  if (activeTab === "heroes") {
    content = renderCardGrid("heroes", HERO_CLASSES, [
      ["hp", "HP"], ["atk", "ATK"], ["def", "DEF"], ["speed", "Speed"], ["atkRange", "ระยะตี"], ["crit", "Crit", 0.01],
    ], "portrait", "รูปตัวละคร");
  } else if (activeTab === "enemies") {
    content = renderCardGrid("enemies", ENEMY_ROSTER, [
      ["hp", "HP"], ["atk", "ATK"], ["def", "DEF"], ["speed", "Speed"], ["scale", "ขนาด", 0.05], ["range", "ระยะ"],
    ], "sheet", "สไปรต์ชีต");
  } else if (activeTab === "gears") {
    content = renderCardGrid("gears", GEAR_CATALOG, [
      ["atk", "ATK"], ["hp", "HP"], ["def", "DEF"], ["price", "ราคา💰"], ["speed", "Speed"], ["crit", "Crit", 0.01],
    ], "img", "รูปไอเทม");
  } else if (activeTab === "guardians") {
    content = renderCardGrid("guardians", GUARDIAN_LIST, [
      ["power", "พลังสกิล"], ["spCost", "ใช้ SP"], ["radius", "รัศมี"],
    ], "portrait", "รูปครู");
  } else if (activeTab === "rules") {
    const r = cfg.rules || {};
    content = `
      <div style="max-width:520px;background:#111827;border:1px solid #334155;border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:12px;">
        <h3 style="margin:0;color:#fde047;">⚙️ ตั้งค่าสมดุลเกมออนไลน์ (มีผลกับผู้เล่นทุกคนทันที)</h3>
        <label style="display:flex;justify-content:space-between;align-items:center;font-size:13px;">
          <span>จำนวนมอนต่อเวฟเริ่มต้น (LV.1)</span>
          <input type="number" data-rule="waveGoalBase" value="${r.waveGoalBase ?? 90}" style="width:110px;padding:6px 8px;border-radius:8px;border:1px solid #475569;background:#020617;color:#fff;">
        </label>
        <label style="display:flex;justify-content:space-between;align-items:center;font-size:13px;">
          <span>จำนวนมอนเพิ่มต่อเวฟ (+ต่อ LV)</span>
          <input type="number" data-rule="waveGoalStep" value="${r.waveGoalStep ?? 30}" style="width:110px;padding:6px 8px;border-radius:8px;border:1px solid #475569;background:#020617;color:#fff;">
        </label>
        <label style="display:flex;justify-content:space-between;align-items:center;font-size:13px;">
          <span>ตัวคูณพลังมอนเวลากลางคืน (เช่น 1.25 = +25%)</span>
          <input type="number" step="0.05" data-rule="nightMult" value="${r.nightMult ?? 1.25}" style="width:110px;padding:6px 8px;border-radius:8px;border:1px solid #475569;background:#020617;color:#fff;">
        </label>
        <label style="display:flex;justify-content:space-between;align-items:center;font-size:13px;">
          <span>ดาเมจลำแสงบอสครูเดียว (% เลือดผู้เล่น เช่น 0.625)</span>
          <input type="number" step="0.05" data-rule="bossBeamPct" value="${r.bossBeamPct ?? 0.625}" style="width:110px;padding:6px 8px;border-radius:8px;border:1px solid #475569;background:#020617;color:#fff;">
        </label>
      </div>
    `;
  } else if (activeTab === "online") {
    const sortedLb = onlineLb.slice().sort((a, b) => (b.bestScore?.solo || 0) - (a.bestScore?.solo || 0));
    content = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px;">
        <div style="background:#111827;border:1px solid #334155;border-radius:14px;padding:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <b style="color:#fde047;">🏆 ตารางอันดับออนไลน์ (${sortedLb.length} คน)</b>
            <button id="btn-refresh-online" style="padding:5px 10px;border-radius:8px;border:none;background:#0284c7;color:#fff;font-weight:800;cursor:pointer;">🔄 รีเฟรช</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;max-height:420px;overflow:auto;">
            ${sortedLb.length ? sortedLb.map((r, i) => `
              <div style="display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:8px;background:#0f172a;font-size:12px;">
                <span style="color:#fde047;font-weight:900;">#${i + 1}</span>
                <div style="flex:1;min-width:0;">
                  <b>${esc(r.username)}</b> <span style="color:#fde68a;font-size:11px;">[${esc(r.title || "-")}]</span>
                  <div style="font-size:11px;color:#94a3b8;">Solo: ${r.bestScore?.solo || 0} (W${r.bestWave?.solo || 0}) · Co-op: ${r.bestScore?.coop || 0} · Boss: ${r.bestScore?.boss || 0} · PvP: ${r.bestScore?.pvp || 0}</div>
                </div>
                <button data-del-lb="${esc(r._key)}" style="padding:4px 8px;border-radius:6px;border:none;background:#991b1b;color:#fff;font-size:11px;cursor:pointer;">ลบ</button>
              </div>
            `).join("") : `<div style="color:#94a3b8;font-size:12px;">ยังไม่มีคะแนนออนไลน์ใน Firebase</div>`}
          </div>
        </div>
        <div style="background:#111827;border:1px solid #334155;border-radius:14px;padding:14px;">
          <b style="color:#38bdf8;display:block;margin-bottom:10px;">🌐 ห้องออนไลน์ที่เปิดอยู่ (${onlineRooms.length} ห้อง)</b>
          <div style="display:flex;flex-direction:column;gap:6px;max-height:420px;overflow:auto;">
            ${onlineRooms.length ? onlineRooms.map((rm) => {
              const members = Object.values(rm.members || {});
              return `
                <div style="display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:8px;background:#0f172a;font-size:12px;">
                  <div style="flex:1;">
                    <b style="color:#fde047;">ห้อง #${esc(rm.code)}</b> · ${esc(rm.mode || "-")} · <span style="color:${rm.status === "started" ? "#4ade80" : "#fbbf24"};">${esc(rm.status || "lobby")}</span>
                    <div style="font-size:11px;color:#cbd5e1;">ผู้เล่น (${members.length}): ${members.map((m) => esc(m.name)).join(", ") || "-"}</div>
                  </div>
                  <button data-del-room="${esc(rm.code)}" style="padding:4px 8px;border-radius:6px;border:none;background:#991b1b;color:#fff;font-size:11px;cursor:pointer;">ปิดห้อง</button>
                </div>
              `;
            }).join("") : `<div style="color:#94a3b8;font-size:12px;">ไม่มีห้องออนไลน์ที่เปิดอยู่</div>`}
          </div>
        </div>
      </div>
    `;
  }

  root.innerHTML = `
    <div style="min-height:100vh;background:#090d16;color:#f8fafc;font-family:'Segoe UI',Tahoma,sans-serif;padding:16px;box-sizing:border-box;">
      <header style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;padding:12px 16px;border-radius:14px;background:#111827;border:1px solid #334155;">
        <div style="display:flex;align-items:center;gap:10px;">
          <img src="./assets/branding/game-logo-highschool.jpg" alt="" style="width:42px;height:42px;border-radius:10px;object-fit:cover;border:1.5px solid #fde047;">
          <div>
            <div style="font-size:17px;font-weight:900;color:#fde047;">🛠️ High School Fighter — Admin Dashboard</div>
            <div style="font-size:11.5px;color:#94a3b8;">${isOnlineConfigured() ? "🔥 เชื่อมต่อ Firebase RTDB ออนไลน์แล้ว" : "💾 โหมด Local"} · ฮีโร่ ${HERO_CLASSES.length} · มอน/บอส ${ENEMY_ROSTER.length} · อุปกรณ์ ${GEAR_CATALOG.length} · ครู ${GUARDIAN_LIST.length}</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <button id="btn-save-all" style="padding:9px 16px;border-radius:10px;border:none;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;font-weight:900;cursor:pointer;">💾 บันทึกและอัปเดตเกมออนไลน์</button>
          <button id="btn-admin-logout" style="padding:9px 12px;border-radius:10px;border:1px solid #ef4444;background:#7f1d1d;color:#fecaca;font-size:12.5px;font-weight:800;cursor:pointer;">🔒 ล็อกแอดมิน</button>
          <a href="./action.html" style="padding:9px 14px;border-radius:10px;background:#1e293b;border:1px solid #475569;color:#e2e8f0;text-decoration:none;font-size:13px;font-weight:800;">← กลับหน้าเกม</a>
        </div>
      </header>

      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px;">
        ${[
          ["heroes", `⚔️ ตัวละคร (${HERO_CLASSES.length})`],
          ["enemies", `👹 มอน/บอส/ลาสบอส (${ENEMY_ROSTER.length})`],
          ["gears", `🎒 อาวุธ/เกราะ/สัตว์ (${GEAR_CATALOG.length})`],
          ["guardians", `🛡️ ครูผู้พิทักษ์ (${GUARDIAN_LIST.length})`],
          ["rules", "⚙️ สมดุลเกม"],
          ["online", `🌐 ออนไลน์ & อันดับ (${onlineLb.length})`],
        ].map(([k, lbl]) => `
          <button data-tab="${k}" style="padding:8px 14px;border-radius:10px;border:1px solid ${activeTab === k ? "#fde047" : "#334155"};background:${activeTab === k ? "#854d0e" : "#1e293b"};color:${activeTab === k ? "#fef08a" : "#cbd5e1"};font-weight:800;font-size:12.5px;cursor:pointer;">${lbl}</button>
        `).join("")}
        ${["heroes", "enemies", "gears", "guardians"].includes(activeTab) ? `
          <input id="admin-search" value="${esc(searchQuery)}" placeholder="🔍 ค้นหาชื่อหรือ ID..." style="margin-left:auto;padding:7px 12px;border-radius:10px;border:1px solid #475569;background:#0f172a;color:#fff;font-size:12.5px;min-width:190px;">
        ` : ""}
      </div>

      <main>${content}</main>
    </div>
  `;

  root.querySelectorAll("[data-tab]").forEach((b) => {
    b.onclick = async () => {
      activeTab = b.dataset.tab;
      if (activeTab === "online") await refreshOnlineData();
      render();
    };
  });
  root.querySelector("#admin-search")?.addEventListener("input", (ev) => {
    searchQuery = ev.target.value;
    render();
    const inp = root.querySelector("#admin-search");
    if (inp) { inp.focus(); inp.setSelectionRange(searchQuery.length, searchQuery.length); }
  });
  root.querySelectorAll("input[data-sec]").forEach((inp) => {
    inp.onchange = () => {
      const val = inp.type === "number" ? Number(inp.value) : inp.value.trim();
      setOverride(inp.dataset.sec, inp.dataset.id, inp.dataset.f, val);
    };
  });
  root.querySelectorAll("input[data-rule]").forEach((inp) => {
    inp.onchange = () => {
      cfg.rules = cfg.rules || {};
      cfg.rules[inp.dataset.rule] = Number(inp.value);
    };
  });
  root.querySelectorAll("input[data-up-sec]").forEach((inp) => {
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      try {
        const dataUrl = await readImageAsCompressedDataUrl(f, inp.dataset.upF === "sheet" || inp.dataset.upF === "beamSheet" ? 1024 : 256);
        setOverride(inp.dataset.upSec, inp.dataset.upId, inp.dataset.upF, dataUrl);
        toast(`✅ อัปโหลดรูปใหม่ให้ ${inp.dataset.upId} แล้ว — กด "บันทึก" เพื่ออัปเดตออนไลน์`);
        render();
      } catch (err) {
        toast(`⚠️ อัปโหลดไม่สำเร็จ: ${err.message}`);
      }
    };
  });
  root.querySelector("#btn-admin-logout")?.addEventListener("click", () => {
    try { sessionStorage.removeItem(ADMIN_AUTH_KEY); } catch {}
    renderAdminLogin();
  });
  root.querySelector("#btn-save-all").onclick = async () => {
    try {
      await saveAdminConfig(cfg);
      toast("✅ บันทึกค่าสถานะและรูปภาพขึ้น Firebase ออนไลน์เรียบร้อย!");
    } catch (err) {
      toast(`⚠️ บันทึกไม่สำเร็จ: ${err.message}`);
    }
  };
  root.querySelector("#btn-refresh-online")?.addEventListener("click", async () => {
    await refreshOnlineData();
    toast("🔄 อัปเดตข้อมูลออนไลน์ล่าสุดแล้ว");
    render();
  });
  root.querySelectorAll("[data-del-lb]").forEach((b) => {
    b.onclick = async () => {
      await deleteOnlineLbEntry(b.dataset.delLb);
      await refreshOnlineData();
      toast("🗑️ ลบรายชื่อออกจากตารางอันดับแล้ว");
      render();
    };
  });
  root.querySelectorAll("[data-del-room]").forEach((b) => {
    b.onclick = async () => {
      await rtdbFetch(`diabloRooms/${b.dataset.delRoom}`, "DELETE");
      await refreshOnlineData();
      toast(`🗑️ ปิดห้อง #${b.dataset.delRoom} แล้ว`);
      render();
    };
  });
}

function renderAdminLogin() {
  root.innerHTML = `
    <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at center,#1e293b 0%,#090d16 100%);padding:18px;font-family:'Segoe UI',Tahoma,sans-serif;">
      <form id="admin-login-form" style="width:min(92vw,380px);background:#111827;border:1.5px solid rgba(250,204,21,0.55);border-radius:16px;padding:24px 20px;display:flex;flex-direction:column;gap:12px;box-shadow:0 16px 44px rgba(0,0,0,0.75);text-align:center;">
        <img src="./assets/branding/game-logo-highschool.jpg" alt="" style="width:68px;height:68px;border-radius:14px;object-fit:cover;margin:0 auto;border:2px solid #fde047;">
        <h2 style="margin:0;color:#fde047;font-size:19px;">🔐 เข้าสู่ระบบแอดมิน</h2>
        <div style="font-size:12.5px;color:#94a3b8;">High School Fighter — Admin Dashboard</div>
        <input id="admin-pass-input" type="password" inputmode="numeric" autocomplete="off" placeholder="กรอกรหัสผ่านผู้ดูแล" style="padding:11px 14px;border-radius:10px;border:1.5px solid #475569;background:#020617;color:#fff;font-size:15px;text-align:center;letter-spacing:2px;">
        <button type="submit" style="padding:11px;border-radius:10px;border:none;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;font-weight:900;font-size:14.5px;cursor:pointer;">🔓 เข้าสู่ Dashboard</button>
        <a href="./action.html" style="color:#94a3b8;font-size:12.5px;text-decoration:none;margin-top:2px;">← กลับหน้าเกม</a>
      </form>
    </div>
  `;
  const inp = root.querySelector("#admin-pass-input");
  inp?.focus();
  root.querySelector("#admin-login-form").onsubmit = async (ev) => {
    ev.preventDefault();
    if ((inp?.value || "").trim() !== ADMIN_PASS) {
      toast("❌ รหัสผ่านไม่ถูกต้อง!");
      if (inp) { inp.value = ""; inp.focus(); }
      return;
    }
    try { sessionStorage.setItem(ADMIN_AUTH_KEY, "1"); } catch {}
    toast("✅ เข้าสู่ระบบแอดมินสำเร็จ");
    await bootDashboard();
  };
}

async function bootDashboard() {
  const loaded = await fetchAdminConfig();
  cfg = {
    heroes: loaded.heroes || {},
    enemies: loaded.enemies || {},
    gears: loaded.gears || {},
    guardians: loaded.guardians || {},
    rules: { waveGoalBase: 90, waveGoalStep: 30, nightMult: 1.25, bossBeamPct: 0.625, ...(loaded.rules || {}) },
  };
  await refreshOnlineData();
  render();
}

if (isAdminUnlocked()) bootDashboard();
else renderAdminLogin();
