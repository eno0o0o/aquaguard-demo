// AquaGuard v0.1 值班控制台（純前端，無外部套件）
"use strict";
const $ = (s, el = document) => el.querySelector(s);
const ESCALATE_S = 30;            // 警報多久沒確認就標示逾時（秒）
const ORANGE = "#f5a524", RED = "#e5484d", GREEN = "#3fb950", DROWN = "#b57bee";
const STATUS = { new: "Not analyzed", converting: "Converting", queued: "Queued", analyzing: "Analyzing", done: "Done", error: "Failed", cancelled: "Cancelled" };

const S = {
  state: null, cams: [], main: null, playing: false, started: false, manualAt: 0,
  layers: { zone: true, box: true, id: true }, sound: localStorage.getItem("ag_sound") !== "off",
  cards: [], camKey: "",
};

async function api(url, opt = {}) {
  if (STATIC) return staticApi(url, opt);
  const r = await fetch(url, opt); const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText); return j;
}

// ---------------- 展示版（GitHub Pages 等靜態網站）：沒有後端，用預先分析好的結果 ----------------
const STATIC = !!window.AG_STATIC;
const SH = { meta: null, res: {} };
const lsAcks = () => { try { return JSON.parse(localStorage.getItem("ag_acks") || "[]"); } catch (e) { return []; } };
async function staticApi(url, opt) {
  const m = (opt.method || "GET").toUpperCase();
  if (!SH.meta) { const r = await fetch("data/cameras.json", { cache: "no-cache" }); if (!r.ok) throw new Error("Demo data not found"); SH.meta = await r.json(); }
  const vs = SH.meta.videos, res = async id => SH.res[id] || (SH.res[id] = await (await fetch(`data/${id}.json`)).json());
  if (url === "/api/state") return { videos: vs, model_state: "Demo (pre-analyzed)", model: SH.meta.model, sens: SH.meta.sens, now: now() };
  const mm = url.match(/^\/api\/videos\/(\w+)\/result$/); if (mm) return res(mm[1]);
  if (url === "/api/acks" && m === "POST") {
    const d = JSON.parse(opt.body), v = vs.find(v => v.id === d.video_id), e = (await res(d.video_id)).events[d.event_idx], t = now();
    const A = lsAcks(); A.push({ id: A.length + 1, video_id: v.id, camera: v.camera, event_idx: e.idx, event_start: e.start, event_end: e.end, action: d.action,
      operator: (d.operator || "").trim() || "Not entered", raised_at: d.raised_at, acked_at: t, latency_s: Math.round((t - d.raised_at) * 10) / 10 });
    localStorage.setItem("ag_acks", JSON.stringify(A)); return { ok: true };
  }
  if (url === "/api/acks") return lsAcks().sort((a, b) => b.acked_at - a.acked_at);
  if (url === "/api/events") {
    const A = lsAcks(), last = {}; A.forEach(a => { last[a.video_id + ":" + a.event_idx] = a; }); const rows = [];
    for (const v of vs) for (const e of (await res(v.id)).events) {
      const a = last[v.id + ":" + e.idx], r = await res(v.id);
      rows.push({ video_id: v.id, camera: v.camera, video: v.orig_name, credit: v.credit || "", sens: r.sens_label, idx: e.idx, start: e.start, end: e.end,
        dur: Math.round((e.end - e.start) * 10) / 10, max_in_zone: e.max_in_zone, action: a ? (a.action === "go" ? "Responded" : "False alarm") : "",
        operator: a ? a.operator : "", acked_at: a ? a.acked_at : null, latency_s: a ? a.latency_s : null });
    }
    return rows;
  }
  throw new Error("Not available in the demo (requires the full version on a computer)");
}
function downloadCsv(name, header, rows) {
  const q = x => { x = String(x ?? ""); return /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
  const blob = new Blob(["﻿" + [header, ...rows].map(r => r.map(q).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const fmtTs = t => t ? new Date(t * 1000).toLocaleString("en-GB", { hour12: false }) : "";
if (STATIC) {
  document.body.classList.add("static");
  $("#csvEvents").onclick = async e => {
    e.preventDefault(); const evs = await api("/api/events");
    downloadCsv("aquaguard_events.csv", ["Camera", "Video", "Video source", "Sensitivity", "Event", "Start", "End", "Duration (s)", "Max people in zone", "Outcome", "Responder", "Acknowledged at", "Response time (s)"],
      evs.map(r => [r.camera, r.video, r.credit, r.sens, r.idx + 1, mmss(r.start), mmss(r.end), r.dur, r.max_in_zone, r.action || "Unacknowledged", r.operator, fmtTs(r.acked_at), r.latency_s ?? ""]));
  };
  $("#csvAcks").onclick = async e => {
    e.preventDefault(); const A = (await api("/api/acks")).reverse();
    downloadCsv("aquaguard_acks.csv", ["Acknowledged at", "Camera", "Event", "Event start", "Outcome", "Responder", "Alert raised at", "Response time (s)"],
      A.map(a => [fmtTs(a.acked_at), a.camera, a.event_idx + 1, mmss(a.event_start), a.action === "go" ? "Responded" : "False alarm", a.operator, fmtTs(a.raised_at), a.latency_s]));
  };
  if ("serviceWorker" in navigator) {
    const hadOld = !!navigator.serviceWorker.controller;  // 已裝過舊版快取的裝置：新版接手後自動重新整理一次
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(r => r.update()).catch(e => console.warn("SW", e));
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadOld && !S.started && !window._agReloaded) { window._agReloaded = true; location.reload(); } });
  }
}
const jpost = (url, body, method = "POST") => api(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
const mmss = s => { s = Math.max(0, s || 0); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(1).padStart(4, "0")}`; };
const mmssInt = s => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)} min ${s % 60} s`; };
const hhmmss = t => new Date(t * 1000).toLocaleTimeString("en-GB", { hour12: false });
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const now = () => Date.now() / 1000;

// ---------------- 頁面切換、頂列 ----------------
function show(view) {
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("on", v.id === "view-" + view));
  document.querySelectorAll("#nav button").forEach(b => b.classList.toggle("on", b.dataset.view === view));
  if (view === "log") loadLog();
}
$("#nav").addEventListener("click", e => { const b = e.target.closest("button"); if (b) show(b.dataset.view); });
document.addEventListener("click", e => { const g = e.target.closest("[data-goto]"); if (g) show(g.dataset.goto); });
const opIn = $("#operator"); opIn.value = localStorage.getItem("ag_operator") || "";
opIn.addEventListener("input", () => { localStorage.setItem("ag_operator", opIn.value); opIn.classList.remove("need"); });
function renderSound() { $("#soundBtn").textContent = S.sound ? "Sound: on" : "Sound: off"; }
$("#soundBtn").onclick = () => { S.sound = !S.sound; localStorage.setItem("ag_sound", S.sound ? "on" : "off"); renderSound(); if (S.sound) ensureAudio(); updateSound(); };
renderSound();
setInterval(() => { $("#clock").textContent = new Date().toLocaleTimeString("en-GB", { hour12: false }); }, 500);

function renderMeta() {
  const st = S.state; if (!st) return;
  const sens = [...new Set(S.cams.map(c => c.res.sens_label))];
  $("#meta").textContent = `Demo · ${S.cams.length} cameras · b3color10 + YOLO26x · ${sens.length ? sens.join(" / ") : "—"}`;
}

// ---------------- 聲音（WebAudio，需使用者先按過按鈕） ----------------
let actx = null, beepTimer = null;
function ensureAudio() {
  try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === "suspended") actx.resume(); } catch (e) { }
}
function tone(freqs, dur = .22, gap = .06, vol = .14, type = "square") {
  if (!actx) return; let t = actx.currentTime;
  for (const f of freqs) {
    const o = actx.createOscillator(), g = actx.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + .02); t += dur + gap;
  }
}
function updateSound() {
  const need = S.sound && S.cards.some(c => c.kind === "alarm" && !c.acked);
  if (need && !beepTimer) { ensureAudio(); tone([880, 660]); beepTimer = setInterval(() => tone([880, 660]), 1100); }
  else if (!need && beepTimer) { clearInterval(beepTimer); beepTimer = null; }
}

// ---------------- 鏡頭 ----------------
function frameAt(cam, t) {
  const ts = cam.ts; let lo = 0, hi = ts.length - 1, j = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (ts[m] <= t + 1e-3) { j = m; lo = m + 1; } else hi = m - 1; }
  return j >= 0 ? cam.res.frames[j] : null;
}
function segments(cam) {  // 時間軸色帶：[開始, 結束] 的合併區段
  const F = cam.res.frames, sec = cam.res.sec, out = { zone: [], inz: [], drown: [], alarm: [] };
  const push = (arr, a, b) => { const l = arr[arr.length - 1]; if (l && a - l[1] < .3) l[1] = b; else arr.push([a, b]); };
  F.forEach((f, i) => {
    const a = f.t, b = i + 1 < F.length ? F[i + 1].t : sec;
    if (f.z >= 0) push(out.zone, a, b);
    if (f.p.some(p => p[5] && !p[7])) push(out.inz, a, b);      // p[7]：疑似溺水（概念模擬）
    if (f.p.some(p => p[7]) || f.lost) push(out.drown, a, b);
  });
  cam.res.events.forEach(e => out.alarm.push([e.start, e.end]));
  return out;
}

async function syncCams() {
  const ready = S.state.videos.filter(v => v.status === "done" && v.in_demo);
  const key = ready.map(v => v.id + ":" + v.analyzed_at).join("|");
  ready.forEach(v => { const c = S.cams.find(c => c.v.id === v.id); if (c) { c.v = v; c.thumb.querySelector(".nm").textContent = v.camera; } });
  if (key === S.camKey) return; S.camKey = key;
  const keep = [], box = $("#thumbs");
  for (const v of ready) {
    let c = S.cams.find(c => c.v.id === v.id && c.v.analyzed_at === v.analyzed_at);
    if (!c) { try { c = await makeCam(v); } catch (e) { console.warn(e); continue; } }
    c.v = v; keep.push(c);
  }
  S.cams.filter(c => !keep.includes(c)).forEach(c => { c.el.pause(); c.el.removeAttribute("src"); c.thumb.remove(); });
  S.cams = keep; keep.forEach(c => box.appendChild(c.thumb));
  if (!S.cams.includes(S.main)) S.main = S.cams[0] || null;
  $("#empty").classList.toggle("hidden", S.cams.length > 0);
  $("#startOverlay").classList.toggle("hidden", !S.cams.length || S.started);
  if (S.playing) S.cams.forEach(c => c.el.play().catch(() => { }));
  markSel(); renderMeta();
}

async function makeCam(v) {
  const res = await api(`/api/videos/${v.id}/result`);
  const el = document.createElement("video");
  Object.assign(el, { muted: true, loop: true, playsInline: true, preload: "auto", src: STATIC ? `media/${v.id}.mp4` : `/media/${v.id}` });
  const thumb = document.createElement("div"); thumb.className = "thumb";
  thumb.innerHTML = `<div class="lab"><span class="nm"></span><span class="st"></span></div>`;
  thumb.prepend(el); thumb.querySelector(".nm").textContent = v.camera;
  const cam = { v, res, el, thumb, ts: Float64Array.from(res.frames.map(f => f.t)), raised: new Map(), lastT: 0, state: "ok", device: null, waitSince: null };
  cam.seg = segments(cam);
  thumb.onclick = () => { S.main = cam; S.manualAt = now(); markSel(); };
  el.addEventListener("error", () => setDevice(cam, "Video cannot play"));
  el.addEventListener("waiting", () => { cam.waitSince = now(); });
  el.addEventListener("playing", () => { cam.waitSince = null; setDevice(cam, null); });
  return cam;
}
function markSel() { S.cams.forEach(c => c.thumb.classList.toggle("sel", c === S.main)); }

function setDevice(cam, msg) {
  if (cam.device === msg) return; cam.device = msg;
  if (msg && S.sound && S.started) tone([330], .35, 0, .1, "sine");  // 設備警告：低音一聲，和安全警報不同
  renderSide();
}

// ---------------- 播放控制 ----------------
function playAll(on) {
  S.playing = on; S.cams.forEach(c => on ? c.el.play().catch(() => { }) : c.el.pause());
}
$("#startBtn").onclick = () => { S.started = true; ensureAudio(); $("#startOverlay").classList.add("hidden"); playAll(true); if (!opIn.value) opIn.classList.add("need"); };
document.querySelectorAll("[data-layer]").forEach(cb => cb.onchange = () => { S.layers[cb.dataset.layer] = cb.checked; });

// ---------------- 繪圖 ----------------
function fit(vw, vh, cw, ch) { const s = Math.min(cw / vw, ch / vh); const w = vw * s, h = vh * s; return [(cw - w) / 2, (ch - h) / 2, w, h]; }
function drawScene(ctx, cam, x, y, w, h, scale = 1) {
  try { ctx.drawImage(cam.el, x, y, w, h); } catch (e) { return; }
  const fr = frameAt(cam, cam.el.currentTime); if (!fr) return;
  if (S.layers.zone && fr.z >= 0) {
    ctx.save(); ctx.beginPath();
    for (const poly of cam.res.zones[fr.z]) poly.forEach(([px, py], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, x + px * w, y + py * h));
    ctx.closePath(); ctx.fillStyle = "rgba(245,165,36,.20)"; ctx.fill("evenodd");
    ctx.setLineDash([8 * scale, 5 * scale]); ctx.lineWidth = 2 * scale; ctx.strokeStyle = ORANGE; ctx.stroke(); ctx.restore();
  }
  const tag = (tx, bx, by) => {
    ctx.font = `bold ${Math.round(13 * scale)}px sans-serif`; const tw = ctx.measureText(tx).width + 8 * scale;
    ctx.fillStyle = RED; ctx.fillRect(bx, by - 18 * scale, tw, 17 * scale); ctx.fillStyle = "#fff"; ctx.fillText(tx, bx + 4 * scale, by - 5 * scale);
  };
  if (S.layers.box && fr.lost) {  // 疑似溺水者沒入水中、偵測不到：標示最後位置
    const [x1, y1, x2, y2] = fr.lost, cx = x + (x1 + x2) / 2 * w, cy = y + (y1 + y2) / 2 * h, rr = Math.max(14 * scale, (x2 - x1) * w);
    ctx.save(); ctx.setLineDash([5 * scale, 4 * scale]); ctx.lineWidth = 2.5 * scale; ctx.strokeStyle = RED;
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); tag("Last seen", cx - rr, cy - rr - 2 * scale);
  }
  if (S.layers.box) for (const [x1, y1, x2, y2, id, inz, , dr] of fr.p) {
    const pad = dr ? 6 * scale : 0;
    ctx.strokeStyle = inz ? RED : GREEN; ctx.lineWidth = (inz ? 3 : 1.5) * scale;
    ctx.strokeRect(x + x1 * w - pad, y + y1 * h - pad, (x2 - x1) * w + 2 * pad, (y2 - y1) * h + 2 * pad);
    if (dr) { tag("Possible drowning", x + x1 * w - pad, y + y1 * h - pad - 2 * scale); continue; }
    if (S.layers.id && id >= 0) {
      ctx.font = `${Math.round(12 * scale)}px sans-serif`; const tx = String(id), tw = ctx.measureText(tx).width + 6 * scale;
      ctx.fillStyle = inz ? RED : "rgba(0,0,0,.6)"; ctx.fillRect(x + x1 * w, y + y1 * h - 15 * scale, tw, 15 * scale);
      ctx.fillStyle = "#fff"; ctx.fillText(tx, x + x1 * w + 3 * scale, y + y1 * h - 3.5 * scale);
    }
  }
}
function snapshot(cam) {
  const c = document.createElement("canvas"), vw = cam.el.videoWidth || 16, vh = cam.el.videoHeight || 9;
  c.width = 480; c.height = Math.round(480 * vh / vw); drawScene(c.getContext("2d"), cam, 0, 0, c.width, c.height, .8);
  try { return c.toDataURL("image/jpeg", .8); } catch (e) { return ""; }
}

const mainC = $("#main"), tlC = $("#tl");
function sizeCanvas(c) {
  const r = devicePixelRatio || 1, w = Math.round(c.clientWidth * r), h = Math.round(c.clientHeight * r);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return r;
}
function drawMain() {
  const ctx = mainC.getContext("2d"), r = sizeCanvas(mainC); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, mainC.width, mainC.height);
  const cam = S.main; if (!cam || !cam.el.videoWidth) return;
  const [x, y, w, h] = fit(cam.el.videoWidth, cam.el.videoHeight, mainC.width, mainC.height);
  drawScene(ctx, cam, x, y, w, h, r * Math.max(1, w / r / 900));
}
function drawTimeline() {
  const ctx = tlC.getContext("2d"), r = sizeCanvas(tlC), W = tlC.width, H = tlC.height; ctx.clearRect(0, 0, W, H);
  const cam = S.main; if (!cam) return;
  const t = cam.el.currentTime, L = 78 * r, rows = [["Rip zone", "zone", ORANGE], ["In zone", "inz", "#f0848a"], ["Drowning", "drown", DROWN], ["Alert", "alarm", RED]], rh = 11 * r, gap = 6 * r, sec = cam.res.sec || 1;
  ctx.font = `${12 * r}px sans-serif`; ctx.textBaseline = "middle";
  rows.forEach(([lab, k, col], i) => {
    const y = 4 * r + i * (rh + gap);
    ctx.fillStyle = "#93a6c2"; ctx.fillText(lab, 0, y + rh / 2);
    ctx.fillStyle = "#15305a"; ctx.fillRect(L, y, W - L, rh);
    // 只畫到目前播放位置（白線）為止：還沒播到的時段不先顯示顏色
    ctx.fillStyle = col; for (const [a, b0] of cam.seg[k]) { if (a > t) continue; const b = Math.min(b0, t);
      ctx.fillRect(L + a / sec * (W - L), y, Math.max(1.5 * r, (b - a) / sec * (W - L)), rh); }
  });
  const px = L + t / sec * (W - L); ctx.fillStyle = "#fff"; ctx.fillRect(px - r, 0, 2 * r, H);
  $("#tlTime").textContent = `${cam.v.camera} · ${mmss(cam.el.currentTime)} / ${mmss(sec)}`;
}
tlC.addEventListener("click", e => {
  const cam = S.main; if (!cam) return; const rc = tlC.getBoundingClientRect(), L = 78;
  const f = (e.clientX - rc.left - L) / (rc.width - L); if (f < 0) return; cam.el.currentTime = Math.min(.999, f) * cam.res.sec;
});

// ---------------- 警報判斷（依播放位置對照分析結果） ----------------
function tickCam(cam) {
  const t = cam.el.currentTime, evs = cam.res.events;
  if (t < cam.lastT - .5) {  // 循環播放或往回跳：已處理過的警報重新上膛
    for (const e of evs) if (e.start > t + .05) { const c = cam.raised.get(e.idx); if (c && c.acked) cam.raised.delete(e.idx); }
  }
  cam.lastT = t;
  const fr = frameAt(cam, t), ev = evs.find(e => e.start <= t && t < e.end);
  cam.nIn = fr ? fr.p.filter(p => p[5]).length : 0; cam.lost = !!(fr && fr.lost); cam.ev = ev || null;
  if (ev && !cam.raised.has(ev.idx)) raise(cam, ev);
  const state = ev ? "alarm" : fr && fr.z >= 0 ? "hint" : "ok";
  if (state !== cam.state) { cam.state = state; renderSide(); }
  if (cam.waitSince && now() - cam.waitSince > 3 && S.playing) setDevice(cam, "Feed stopped updating");
  cam.thumb.className = "thumb" + (cam === S.main ? " sel" : "") + (cam.device ? " device" : state === "alarm" ? " alarm" : state === "hint" ? " hint" : "");
  cam.thumb.querySelector(".st").textContent = cam.device ? "Fault" : state === "alarm" ? "ALERT" : state === "hint" ? "Possible rip" : "";
}

function raise(cam, ev) {
  const card = { kind: "alarm", cam, ev, raisedAt: now(), acked: null, img: snapshot(cam) };
  cam.raised.set(ev.idx, card); S.cards.unshift(card);
  if (now() - S.manualAt > 10) { S.main = cam; markSel(); }  // 有警報的鏡頭自動放到主畫面（除非剛手動選過）
  renderCards(); updateSound();
}

async function ack(card, action) {
  if (card.acked || card.busy) return; card.busy = true;
  try {
    await jpost("/api/acks", { video_id: card.cam.v.id, event_idx: card.ev.idx, action, operator: opIn.value, raised_at: card.raisedAt });
    card.acked = action; card.ackedAt = now(); card.operator = opIn.value.trim() || "Not entered";
  } catch (e) { alert("Could not save: " + e.message); }
  card.busy = false; renderCards(); updateSound();
}

// ---------------- 右側佇列 ----------------
function renderCards() {
  const open = S.cards.filter(c => !c.acked), box = $("#cards");
  $("#qCount").textContent = open.length || "";
  box.replaceChildren(...open.map(c => {
    const d = document.createElement("div"); d.className = "card alarm"; c.el = d;
    d.innerHTML = `<div class="t1"></div><div class="t2"></div><div class="t3"></div>${c.img ? `<img alt="Snapshot at alert">` : ""}
      <div class="acts"><button class="go">Respond</button><button class="fa">False alarm</button></div>`;
    if (c.img) d.querySelector("img").src = c.img;
    d.querySelector(".go").onclick = () => ack(c, "go"); d.querySelector(".fa").onclick = () => ack(c, "false");
    const focus = () => { S.main = c.cam; S.manualAt = now(); markSel(); }; d.querySelector(".t1").onclick = focus; if (c.img) d.querySelector("img").onclick = focus;
    return d;
  }));
  updateCardText();
  const done = S.cards.filter(c => c.acked).slice(0, 30), db = $("#done");
  if (!done.length) db.innerHTML = `<p class="muted">None yet</p>`;
  else db.replaceChildren(...done.map(c => {
    const d = document.createElement("div"); d.className = "row";
    d.innerHTML = `<b>${esc(c.cam.v.camera)} · Event ${c.ev.idx + 1}</b> · ${c.acked === "go" ? "Responded" : "False alarm"} · ${esc(c.operator)}<br>
      ${hhmmss(c.ackedAt)} · response ${(c.ackedAt - c.raisedAt).toFixed(1)} s<a>Replay</a>`;
    d.querySelector("a").onclick = () => { S.main = c.cam; S.manualAt = now(); markSel(); c.cam.el.currentTime = Math.max(0, c.ev.start - 3); };
    return d;
  }));
}
function updateCardText() {
  for (const c of S.cards) {
    if (c.acked || !c.el) continue;
    const active = c.cam.ev === c.ev, t = c.cam.el.currentTime, wait = now() - c.raisedAt, over = wait >= ESCALATE_S;
    if (active) c.peak = Math.max(c.peak || 0, c.cam.nIn);
    const n = active && c.cam.nIn ? c.cam.nIn : (c.peak || c.ev.max_in_zone);
    if (c.ev.kind === "drowning") {
      c.el.querySelector(".t1").textContent = `${c.cam.v.camera} · Possible drowning (concept simulation)`;
      c.el.querySelector(".t2").textContent = active ? `ALERT · ${c.cam.lost ? "Swimmer went under: go to last seen position" : "Struggling, not making progress"} · ${Math.max(0, t - c.ev.start).toFixed(0)} s so far`
        : `Alert ended · lasted ${(c.ev.end - c.ev.start).toFixed(0)} s · video ${mmss(c.ev.start)}`;
    } else {
    c.el.querySelector(".t1").textContent = active && c.cam.nIn ? `${c.cam.v.camera} · ${n} in possible rip zone` : `${c.cam.v.camera} · ${n} were in possible rip zone`;
    c.el.querySelector(".t2").textContent = active ? `ALERT · ${Math.max(0, t - c.ev.start).toFixed(0)} s so far · video ${mmss(c.ev.start)}`
      : `Alert ended · lasted ${(c.ev.end - c.ev.start).toFixed(0)} s · video ${mmss(c.ev.start)}`;
    }
    c.el.querySelector(".t3").textContent = over ? `Unacknowledged for ${wait.toFixed(0)} s: the full version would notify the next lifeguard` : `Awaiting response · ${wait.toFixed(0)} s`;
    c.el.classList.toggle("over", over);
  }
}
function renderSide() {
  const items = [];
  for (const c of S.cams) {
    if (c.device) items.push(`<div class="card device"><div class="t1">${esc(c.v.camera)} · ${esc(c.device)}</div><div class="t2">Device warning · other cameras unaffected</div></div>`);
    else if (c.state === "hint") items.push(`<div class="card hint"><div class="t1">${esc(c.v.camera)} · Possible rip current</div><div class="t2">Notice · nobody in the zone</div></div>`);
  }
  $("#hints").innerHTML = items.join("");
}

// ---------------- 主迴圈 ----------------
let lastUi = 0;
function loop() {
  for (const c of S.cams) tickCam(c);
  drawMain(); drawTimeline();
  const cam = S.main, b = $("#banner"), wrap = $("#mainwrap");
  if (cam && cam.state === "alarm") {
    const what = cam.ev.kind === "drowning" ? `Possible drowning (concept simulation)${cam.lost ? " · swimmer went under, last seen position marked" : ""}`
      : cam.nIn ? cam.nIn + " in possible rip zone" : "Someone was just in the zone: keep watching";
    b.className = "banner alarm"; b.textContent = `ALERT · ${cam.v.camera} · ${what} · ${Math.max(0, cam.el.currentTime - cam.ev.start).toFixed(0)} s`;
  } else if (cam && cam.state === "hint") { b.className = "banner hint"; b.textContent = `${cam.v.camera} · Possible rip current · nobody in the zone`; }
  else b.className = "banner hidden";
  wrap.classList.toggle("alarm", !!cam && cam.state === "alarm");
  $("#mainInfo").textContent = cam ? `Main view: ${cam.v.camera} (${cam.res.sens_label})` : "";
  const dc = $(".disclaimer"), dt = cam && cam.res.sim ? "Concept simulation · swimmer is computer-generated" : "Possible detections · decision support only";
  if (dc.textContent !== dt) { dc.textContent = dt; dc.classList.toggle("sim", !!(cam && cam.res.sim)); }
  const cr = $("#credit"), ct = cam && cam.v.credit ? `Source: ${cam.v.credit}` : "";
  if (cr.textContent !== ct) { cr.textContent = ct; cr.classList.toggle("hidden", !ct); }
  if (performance.now() - lastUi > 250) { lastUi = performance.now(); updateCardText(); }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ---------------- 影片與分析 ----------------
const drop = $("#drop");
["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", e => uploadFiles(e.dataTransfer.files));
$("#file").addEventListener("change", e => { uploadFiles(e.target.files); e.target.value = ""; });
function uploadFiles(files) { for (const f of files) upload(f); }
function upload(f) {
  const row = document.createElement("div"); row.className = "up"; row.textContent = `${f.name}: uploading 0%`; $("#uploads").appendChild(row);
  const x = new XMLHttpRequest(); x.open("POST", `/api/videos?name=${encodeURIComponent(f.name)}`);
  x.upload.onprogress = e => { if (e.lengthComputable) row.textContent = `${f.name}: uploading ${Math.round(e.loaded / e.total * 100)}%`; };
  x.onload = () => {
    if (x.status === 200) { row.remove(); refresh(); }
    else { let m = x.statusText; try { m = JSON.parse(x.responseText).error; } catch (e) { } row.textContent = `${f.name}: failed (${m})`; row.classList.add("st-error"); }
  };
  x.onerror = () => { row.textContent = `${f.name}: upload failed`; };
  x.send(f);
}

function statusHtml(v) {
  const s = STATUS[v.status] || v.status;
  if (v.status === "analyzing") {
    const loading = S.state.model_state === "Loading" && v.progress === 0;
    return `${loading ? "Loading models…" : `Analyzing ${Math.round(v.progress * 100)}%`}${v.eta != null && !loading ? `<span class="sub"> · about ${mmssInt(v.eta)} left</span>` : ""}
      <div class="bar"><i style="width:${(v.progress * 100).toFixed(1)}%"></i></div>`;
  }
  if (v.status === "done") return `<span class="st-done">Done</span> · ${v.n_events} alert(s)`;
  if (v.status === "error") return `<span class="st-error">Failed</span><div class="sub">${esc(v.error)}</div>`;
  if (v.status === "converting") return `<span class="st-warn">Converting</span><div class="sub">Browsers cannot play this codec; converting to H.264</div>`;
  return s;
}
function renderLibrary() {
  const body = $("#libBody"), vs = S.state.videos;
  if (body.contains(document.activeElement) && document.activeElement.type === "text") return;  // 正在改名時不重畫
  $("#modelState").textContent = `Model: ${S.state.model_state}`;
  if (!vs.length) { body.innerHTML = `<tr class="empty-row"><td colspan="7">No videos imported yet</td></tr>`; return; }
  body.replaceChildren(...vs.map(v => {
    const tr = document.createElement("tr"), busy = ["queued", "analyzing", "converting"].includes(v.status);
    tr.innerHTML = `<td><input type="text" value="${esc(v.camera)}"></td>
      <td><div class="fname" title="${esc(v.orig_name)}">${esc(v.orig_name)}</div><div class="sub">${mmss(v.sec)} · ${v.w}×${v.h} · ${v.fps.toFixed(0)} fps</div></td>
      <td><input type="text" class="credit-in" placeholder="Author, license" value="${esc(v.credit || "")}"></td>
      <td><select ${busy ? "disabled" : ""}>${Object.entries(S.state.sens).map(([k, l]) => `<option value="${k}" ${k === v.sens ? "selected" : ""}>${l}</option>`).join("")}</select></td>
      <td>${statusHtml(v)}</td>
      <td><input type="checkbox" ${v.in_demo ? "checked" : ""}></td>
      <td style="white-space:nowrap"></td>`;
    const acts = tr.lastElementChild;
    const btn = (label, cls, fn) => { const b = document.createElement("button"); b.className = cls; b.textContent = label; b.onclick = fn; acts.appendChild(b); acts.append(" "); };
    if (busy && v.status !== "converting") btn("Cancel", "ghost small", () => api(`/api/videos/${v.id}/cancel`, { method: "POST" }).then(refresh));
    else if (!busy) btn(v.status === "done" ? "Re-analyze" : "Analyze", v.status === "done" ? "ghost small" : "primary small", () => jpost(`/api/videos/${v.id}/analyze`, { sens: tr.querySelector("select").value }).then(refresh).catch(e => alert(e.message)));
    btn("Delete", "ghost small", () => {
      if (confirm(`Delete "${v.orig_name}"?\nThis removes the app's copy of the video, its analysis and clips. Your original file is not affected.`)) api(`/api/videos/${v.id}`, { method: "DELETE" }).then(refresh);
    });
    tr.querySelector("input[type=text]").onchange = e => jpost(`/api/videos/${v.id}`, { camera: e.target.value }, "PATCH").then(refresh);
    tr.querySelector(".credit-in").onchange = e => jpost(`/api/videos/${v.id}`, { credit: e.target.value }, "PATCH").then(refresh);
    tr.querySelector("select").onchange = e => jpost(`/api/videos/${v.id}`, { sens: e.target.value }, "PATCH").then(refresh);
    tr.querySelector("input[type=checkbox]").onchange = e => jpost(`/api/videos/${v.id}`, { in_demo: e.target.checked }, "PATCH").then(refresh);
    return tr;
  }));
}
$("#analyzeAll").onclick = async () => {
  for (const v of S.state.videos.filter(v => ["new", "cancelled", "error"].includes(v.status))) await jpost(`/api/videos/${v.id}/analyze`, {}).catch(() => { });
  refresh();
};

// ---------------- 事件紀錄 ----------------
async function loadLog() {
  const [evs, acks] = await Promise.all([api("/api/events"), api("/api/acks")]);
  const eb = $("#evTable tbody"), ab = $("#ackTable tbody");
  eb.innerHTML = evs.length ? "" : `<tr class="empty-row"><td colspan="11">No alerts yet (analyze a video first)</td></tr>`;
  for (const r of evs) {
    const tr = document.createElement("tr"), tag = r.action ? `<span class="tag ${r.action === "False alarm" ? "false" : "go"}">${r.action}</span>` : `<span class="tag none">Unacknowledged</span>`;
    tr.innerHTML = `<td>${esc(r.camera)}</td><td class="fname" title="${esc(r.video)}">${esc(r.video)}</td><td>${esc(r.sens)}</td><td>${r.idx + 1}</td>
      <td>${mmss(r.start)}–${mmss(r.end)}</td><td>${r.dur} s</td><td>${r.max_in_zone}</td><td>${tag}</td><td>${esc(r.operator)}</td>
      <td>${r.latency_s != null ? r.latency_s + " s" : ""}</td><td class="noprint clipcol"><button class="btn small">Download</button></td>`;
    const b = tr.querySelector("button");
    b.onclick = async () => {
      b.disabled = true; b.textContent = "Generating…";
      try {
        const res = await fetch(`/api/videos/${r.video_id}/clip/${r.idx}`); if (!res.ok) throw new Error((await res.json()).error);
        const url = URL.createObjectURL(await res.blob()), a = document.createElement("a");
        a.href = url; a.download = `${r.camera}_event${r.idx + 1}.mp4`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); b.textContent = "Download";
      } catch (e) { b.textContent = "Failed"; alert("Clip generation failed: " + e.message); }
      b.disabled = false;
    };
    eb.appendChild(tr);
  }
  ab.innerHTML = acks.length ? acks.map(a => `<tr><td>${new Date(a.acked_at * 1000).toLocaleString("en-GB", { hour12: false })}</td><td>${esc(a.camera)}</td>
    <td>${a.event_idx + 1} (video ${mmss(a.event_start)})</td><td>${a.action === "go" ? "Responded" : "False alarm"}</td><td>${esc(a.operator)}</td><td>${a.latency_s}</td></tr>`).join("")
    : `<tr class="empty-row"><td colspan="6">No responses yet</td></tr>`;
}
$("#printBtn").onclick = () => window.print();
$("#banner").onclick = () => { if (S.cards.some(c => !c.acked)) $("#cards").scrollIntoView({ behavior: "smooth", block: "start" }); };  // 手機：點橫幅捲到警報卡

// ---------------- 狀態輪詢 ----------------
let timer = null;
async function refresh() {
  try { S.state = await api("/api/state"); } catch (e) { $("#meta").textContent = "Cannot reach the local service: make sure AquaGuard is still running"; return schedule(3000); }
  renderLibrary(); await syncCams(); renderMeta();
  if (STATIC) return;  // 展示版內容固定，不用輪詢
  schedule(S.state.videos.some(v => ["queued", "analyzing", "converting"].includes(v.status)) ? 1000 : 3000);
}
function schedule(ms) { clearTimeout(timer); timer = setTimeout(refresh, ms); }
refresh();
