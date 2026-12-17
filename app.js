"use strict";
// Sugar Diary v1. All data in IndexedDB on this phone. No network calls anywhere.
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const LS = localStorage;
let L = STR[LS.lang] ? LS.lang : "te", S = STR[L];
const t = k => S[k] ?? STR.en[k] ?? k;
const NATIVE = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());

// ---------- storage ----------
let db, prof = null, E = [];
const idb = r => new Promise((a, b) => { r.onsuccess = () => a(r.result); r.onerror = () => b(r.error) });
const st = (n, m) => db.transaction(n, m || "readonly").objectStore(n);
const put = (n, o) => idb(st(n, "readwrite").put(o));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
async function load() {
 prof = (await idb(st("kv").get("profile")))?.v || null;
 E = (await idb(st("e").getAll())).sort((a, b) => a.t < b.t ? 1 : -1);
}
const saveProf = () => put("kv", { k: "profile", v: prof });

// ---------- time helpers (local time strings "YYYY-MM-DDTHH:MM") ----------
const nowL = (d = new Date()) => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
const day = s => s.slice(0, 10), hm = s => s.slice(11, 16);
const addDays = (d, n) => { const x = new Date(d + "T12:00"); x.setDate(x.getDate() + n); return nowL(x).slice(0, 10) };
const prev = d => addDays(d, -1);
const fmtD = s => { const parts = new Intl.DateTimeFormat(L === "te" ? "te-IN" : "en-GB", { day: "numeric", month: "short" }).formatToParts(new Date(s.slice(0, 10) + "T12:00")); return parts.find(p => p.type === "day").value + " " + parts.find(p => p.type === "month").value };
const fmtT = s => new Date(s).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const fmt = s => fmtD(s) + " " + fmtT(s);
// Same-day readings use a full local day, so a few hours do not look like a multi-day trend.
const chartBounds = a => day(a[0].t) === day(a.at(-1).t)
 ? [+new Date(day(a[0].t) + "T00:00"), +new Date(addDays(day(a[0].t), 1) + "T00:00")]
 : [+new Date(a[0].t), +new Date(a.at(-1).t)];
const ends = a => day(a[0].t) === day(a.at(-1).t) ? ["00:00", "24:00"] : [fmtD(a[0].t), fmtD(a.at(-1).t)];
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const med = a => { a = [...a].sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2 };

// ---------- safety levels: fixed safety net first, doctor's limits second ----------
function level(e) {
 if (e.k !== "sugar") return "";
 if (e.sp === "lo" || e.val < 54) return "vlow"; if (e.val < 70) return "low"; if (e.sp === "hi" || e.val >= 300) return "vhigh";
 const p = prof || {};
 if (p.lo && e.val < p.lo) return "dlow";
 const h = e.ctx === "post" ? p.hiPost : ["fast", "pre"].includes(e.ctx) ? p.hiFast : p.hiPost || p.hiFast;
 return h && e.val > h ? "dhigh" : "";
}
const shown = e => e.sp ? e.sp.toUpperCase() : e.val;
function alertHTML(e) {
 const l = level(e); if (!l) return "";
 const [head, body] = S.alert[l];
 const txt = body === "LOW" ? S.lowTxt + (l === "vlow" ? "<br>" + S.vlowTell : "") : body === "VHIGH" ? S.vhighTxt : body;
 return `<div class="alert ${l[0] === "d" ? "warn" : ""}"><b>${shown(e)}${e.sp ? "" : " mg/dL"}: ${head}</b><br>${txt}</div>`;
}

// ---------- icons (inline, no network) ----------
const IC = {
 today: '<path d="M4 6h16v14H4zM4 10h16M8 3v5M16 3v5"/>', hist: '<path d="M4 6h16M4 12h16M4 18h10"/>',
 pat: '<path d="M3 19l6-7 4 4 8-10"/>', doc: '<path d="M6 3h9l4 4v14H6zM9 12h7M9 16h7M9 8h3"/>',
 set: '<circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>'
};
const icon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${IC[k]}</svg>`;
const KINDS = { sugar: "🩸", food: "🍚", med: "💊", water: "💧", walk: "🚶", sleep: "🛏️", body: "🚻", note: "🙂" };
const KNAME = k => t("k" + k[0].toUpperCase() + k.slice(1));

// ---------- app state + router ----------
let view = "today", kind = "sugar", editing = null, photo = null, range = 14, prefMid = null;
function go(v) { view = v; editing = null; $("#alert").innerHTML = ""; draw(); scrollTo(0, 0) }
function draw() {
 document.documentElement.lang = L;
 $("#v").classList.toggle("add-form", view === "add");
 document.documentElement.classList.toggle("big", LS.big === "1");
 $("#title").textContent = t("app");
 if (!prof) { $("#nav").innerHTML = ""; return vWelcome() }
 $("#nav").innerHTML = [["today", "tToday"], ["hist", "tHist"], ["pat", "tPat"], ["doc", "tDoc"], ["set", "tSet"]]
  .map(([k, s]) => `<button data-go="${k}" class="${view === k || ((view === "add" || view === "learn") && k === "today") ? "on" : ""}" aria-label="${t(s)}">${icon(k)}${t(s)}</button>`).join("");
 ({ today: vToday, add: vAdd, hist: vHist, pat: vPat, doc: vDoc, set: vSet, learn: vLearn })[view]();
}
const mine = k => E.filter(e => !k || e.k === k);
const sel = (o, s) => Object.entries(o).map(([k, v]) => `<option value="${k}" ${k === s ? "selected" : ""}>${esc(v)}</option>`).join("");
const selL = (a, s) => a.map(v => `<option ${v === s ? "selected" : ""}>${esc(v)}</option>`).join("");

// ---------- Welcome ----------
function vWelcome() {
 const li = a => `<ul>${a.map(x => `<li>${x}</li>`).join("")}</ul>`;
 $("#v").innerHTML = `<div class="card"><h2>${t("chooseLang")}</h2><div class="seg"><button data-lang="te" class="${L === "te" ? "on" : ""}">తెలుగు</button><button data-lang="en" class="${L === "en" ? "on" : ""}">English</button></div></div>
 <div class="card"><h2>${t("canDo")}</h2>${li(S.canDoL)}<h2>${t("cantDo")}</h2>${li(S.cantDoL)}<p class="ok"><b>${t("privacy")}</b></p></div>
 <div class="card"><label for="name">${t("yourName")}</label><input id="name" autocomplete="off"><p class="err" id="err"></p><button class="go" id="start" style="width:100%">${t("start")}</button></div>`;
 $("#start").onclick = async () => {
  const n = $("#name").value.trim(); if (!n) return $("#err").textContent = t("errName");
  prof = { name: n, meds: [], qs: "" }; await saveProf(); persist(); go("today");
 };
}
// ask the browser not to evict our data (matters for the iPhone home-screen version)
const persist = () => navigator.storage?.persist?.().catch(() => { });

// ---------- Today ----------
function desc(e) {
 if (e.k === "sugar") return `<b class="${level(e) ? "red" : ""}">${shown(e)}</b> mg/dL · ${S.ctx[e.ctx] || ""}${e.mealT ? ` · ${t("mealTime")}: ${fmtT(e.mealT)}` : ""}${e.note ? " · " + esc(e.note) : ""}`;
 if (e.k === "food") return `${esc(e.txt || "📷")}${e.amt ? " · " + esc(e.amt) : ""}`;
 if (e.k === "med") return `${esc(e.name)} ${esc(e.dose)}: ${e.st === "y" ? t("stY") : e.st === "n" ? `<span class="red">${t("stN")}</span>` : t("stU")}${e.note ? " · " + esc(e.note) : ""}`;
 if (e.k === "body") return `${t("urine")}: ${esc(bodyWord(e.ur, "ur"))}, ${t("motion")}: ${esc(bodyWord(e.mo, "mo"))}${e.note ? " · " + esc(e.note) : ""}`;
 if (e.k === "water") return `${e.n} ${L === "te" ? "గ్లాసులు" : "glasses"}`;
 if (e.k === "walk") return `${e.min} ${L === "te" ? "నిమిషాలు" : "min"}${e.what ? " · " + esc(e.what) : ""}`;
 if (e.k === "sleep") return `${e.hrs} ${L === "te" ? "గంటలు" : "hours"}${e.nap ? " · " + t("nap") : ""}`;
 if (e.k === "note") return `${S.feelL[e.feel] || ""}${e.txt ? " · " + esc(e.txt) : ""}`;
 return "";
}
const bodyWord = (v, k) => { const i = STR.en[k].indexOf(v), j = STR.te[k].indexOf(v); return S[k][i >= 0 ? i : j] || v };
const itemRow = (e, full) => `<div class="item"><div class="tm">${full ? fmtD(e.t) + "<br>" : ""}${fmtT(e.t)}</div><div class="tx">${KINDS[e.k]} ${desc(e)}</div>${e.photo ? `<img class="th" alt="" src="${e.photo}">` : ""}<button data-edit="${esc(e.id)}">${t("edit")}</button></div>`;
function vToday() {
 const today = day(nowL()), te = mine().filter(e => day(e.t) === today), last = mine("sugar")[0];
 const due = checks().filter(c => { const n = nextDue(c); return n && n <= addDays(today, 14) });
 $("#v").innerHTML = `${due.length ? `<div class="alert warn"><b>🩺 ${t("chkDue")}</b><ul>${due.map(c => `<li>${esc(chkName(c))}: ${fmtD(nextDue(c))}${nextDue(c) < today ? " · " + t("chkLate") : ""}</li>`).join("")}</ul><button data-go="set">${t("chkOpen")}</button></div>` : ""}${last ? `<div class="card"><div class="mut">${t("lastSugar")} · ${fmt(last.t)}</div><div class="big ${level(last) ? "red" : "ok"}">${shown(last)} <span style="font-size:.45em">mg/dL</span></div><div class="mut">${S.ctx[last.ctx] || ""}</div></div>` : ""}
 <div class="card"><h2>${t("quickAdd")}</h2><div class="grid">${Object.keys(KINDS).map(k => `<button data-kind="${k}"><span>${KINDS[k]}</span>${KNAME(k)}</button>`).join("")}</div></div>
 <button data-go="learn" style="width:100%;margin-bottom:12px;font-weight:700">📖 ${t("learnH")}</button>
 <div class="card"><h2>${t("todayList")} · ${fmtD(today)}</h2>${te.length ? te.map(e => itemRow(e)).join("") : `<p class="mut">${t("noneToday")}</p>`}</div>`;
}

// ---------- Know this: short, standard safety facts ----------
function vLearn() {
 $("#v").innerHTML = S.learn.map(([h, pts], i) => `<div class="card ${i === 0 ? "alert" : ""}" style="${i === 0 ? "background:#fdeceb" : ""}"><h2>${h}</h2><ul>${pts.map(x => `<li>${x}</li>`).join("")}</ul></div>`).join("") +
  `<p class="mut">${t("learnFoot")}</p><button data-go="today" style="width:100%">${t("tToday")}</button>`;
}

// ---------- Add / edit ----------
function vAdd() {
 const e = editing || {}, ph = `<label for="file">${t("photo")}</label><input type="file" id="file" accept="image/*"><div class="mut">${t("photoNote")}</div><div id="pv">${e.photo ? `<img class="ph" alt="" src="${e.photo}">` : ""}</div>`;
 const num = (id, l, v, x = "") => `<div><label for="${id}">${l}</label><input id="${id}" type="number" inputmode="decimal" ${x} value="${v ?? ""}"></div>`;
 let f = "";
 if (kind === "sugar") f = `<div class="row">${num("val", t("meterNum"), e.val, 'inputmode="numeric" min="20" max="600"')}${num("val2", t("meterAgain"), e.val, 'inputmode="numeric"')}</div>
  <div class="row"><div><label for="sp">${t("noNum")}</label><select id="sp">${sel({ "": t("hasNum"), lo: t("showsLo"), hi: t("showsHi") }, e.sp || "")}</select></div>
  <div><label for="ctx">${t("when")}</label><select id="ctx">${sel(S.ctx, e.ctx)}</select></div></div>
  <label for="mealT">${t("mealTime")}</label><input id="mealT" type="datetime-local" value="${e.mealT || ""}">
  <label for="note">${t("anyElse")}</label><input id="note" value="${esc(e.note)}">${ph}`;
 if (kind === "food") f = `<label for="txt">${t("whatAte")}</label><input id="txt" placeholder="${esc(t("ateEg"))}" value="${esc(e.txt)}"><label for="amt">${t("howMuch")}</label><input id="amt" value="${esc(e.amt)}">${ph}`;
 if (kind === "med") f = prof.meds.length ? `<label for="mid">${t("medName")}</label><select id="mid">${prof.meds.map(m => `<option value="${esc(m.id)}" ${m.id === (e.mid || prefMid) ? "selected" : ""}>${esc(m.name)} ${esc(m.dose)}</option>`).join("")}</select>
  <label>${t("medStatus")}</label><div class="seg" id="stseg">${["y", "n", "u"].map(s => `<button data-st="${s}" class="${(e.st || "y") === s ? "on" : ""}">${t("st" + s.toUpperCase())}</button>`).join("")}</div>
  <label for="note">${t("anyElse")}</label><input id="note" value="${esc(e.note)}">${ph}`
  : `<p>${t("addMedsFirst")}</p><div class="btns"><button class="go" data-go="set">${t("goSettings")}</button><button data-go="today">${t("back")}</button></div>`;
 if (kind === "body") f = `<div class="row"><div><label for="ur">${t("urine")}</label><select id="ur">${selL(S.ur, e.ur)}</select></div><div><label for="mo">${t("motion")}</label><select id="mo">${selL(S.mo, e.mo)}</select></div></div><label for="note">${t("anyElse")}</label><input id="note" value="${esc(e.note)}">`;
 if (kind === "water") f = num("n", t("glasses"), e.n, 'min="0" max="40"');
 if (kind === "walk") f = num("min", t("walkMin"), e.min, 'min="0" max="600"') + `<label for="what">${t("walkWhat")}</label><input id="what" value="${esc(e.what)}">`;
 if (kind === "sleep") f = num("hrs", t("sleepHrs"), e.hrs, 'min="0" max="24" step="0.5"') + `<label><input type="checkbox" id="nap" ${e.nap ? "checked" : ""}>${t("nap")}</label>`;
 if (kind === "note") f = `<label for="feel">${t("feel")}</label><select id="feel">${sel(S.feelL, e.feel)}</select><label for="txt">${t("note")}</label><textarea id="txt" rows="3">${esc(e.txt)}</textarea>${ph}`;
 const canSave = !(kind === "med" && !prof.meds.length);
 $("#v").innerHTML = `<div class="card"><h2>${KINDS[kind]} ${KNAME(kind)}</h2>${f}
  ${canSave ? `<label for="t">${t("time")}</label><input id="t" type="datetime-local" value="${e.t || nowL()}"><p class="err" id="err"></p>
  <div class="btns stick"><button class="go" id="sv">${t("save")}</button><button data-go="${editing ? "hist" : "today"}">${t("cancel")}</button>${editing ? `<button class="danger" data-del="${esc(e.id)}">${t("del")}</button>` : ""}</div>` : ""}</div>`;
 photo = e.photo || null;
 const fi = $("#file"); if (fi) fi.onchange = async () => { try { photo = await shrink(fi.files[0]); $("#pv").innerHTML = `<img class="ph" alt="" src="${photo}">` } catch { $("#err").textContent = t("errPhoto") } };
 if ($("#sv")) $("#sv").onclick = saveEntry;
}
async function shrink(f) {
 const b = await createImageBitmap(f), k = Math.min(1, 1000 / Math.max(b.width, b.height)), c = document.createElement("canvas");
 c.width = b.width * k; c.height = b.height * k; c.getContext("2d").drawImage(b, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", .8);
}
async function saveEntry() {
 const g = i => $("#" + i)?.value.trim() ?? "", n = i => g(i) === "" ? null : +g(i), bad = m => { $("#err").className = "err"; $("#err").textContent = m };
 const e = { id: editing?.id || uid(), k: kind, t: g("t") };
 if (!e.t) return bad(t("errTime"));
 if (e.t > nowL(new Date(Date.now() + 6e4))) return bad(t("errFuture"));
 if (["sugar", "food", "med", "note"].includes(kind) && photo) e.photo = photo;
 if (kind === "sugar") {
  e.ctx = g("ctx"); e.sp = g("sp"); e.mealT = g("mealT"); e.note = g("note");
  if (!e.sp) { e.val = +g("val"); if (!(e.val >= 20 && e.val <= 600)) return bad(t("errRange")); if (g("val2") === "") return bad(t("errAgain")); if (e.val !== +g("val2")) return bad(t("errMatch")) }
 }
 if (kind === "food") { e.txt = g("txt"); e.amt = g("amt"); if (!e.txt && !photo) return bad(t("errFood")) }
 if (kind === "med") { const m = prof.meds.find(m => m.id === g("mid")); e.mid = m.id; e.name = m.name; e.dose = m.dose; e.st = $("#stseg .on").dataset.st; e.note = g("note") }
 if (kind === "body") { e.ur = g("ur"); e.mo = g("mo"); e.note = g("note") }
 if (kind === "water") { e.n = n("n"); if (e.n == null) return bad(t("errOne")) }
 if (kind === "walk") { e.min = n("min"); e.what = g("what"); if (e.min == null) return bad(t("errOne")) }
 if (kind === "sleep") { e.hrs = n("hrs"); e.nap = $("#nap").checked; if (e.hrs == null) return bad(t("errOne")) }
 if (kind === "note") { e.feel = g("feel"); e.txt = g("txt") }
 try { await put("e", e) } catch (x) { return bad(t("errSave") + x) }
 await load(); const was = editing; go(was ? "hist" : "today");
 $("#alert").innerHTML = alertHTML(e) || `<div class="card ok"><b>${t("saved")}</b></div>`;
 if (!level(e)) setTimeout(() => { if ($("#alert .ok")) $("#alert").innerHTML = "" }, 2500);
}

// ---------- chart ----------
function chart(a) {
 a = a.filter(e => e.val).slice(0, 120).reverse(); if (a.length < 2) return "";
 const [x0, x1] = chartBounds(a), mx = Math.max(220, ...a.map(e => e.val)) + 20;
 // phone-sized drawing (360 wide) so labels stay readable on a small screen
 const X = e => 38 + (x1 > x0 ? (new Date(e.t) - x0) / (x1 - x0) : .5) * 312, Y = v => 200 - (v / mx) * 185;
 return `<p class="mut">${fmtD(a[0].t)}${day(a[0].t) === day(a.at(-1).t) ? "" : " - " + fmtD(a.at(-1).t)}</p><svg class="chart" viewBox="0 0 360 232" role="img" aria-label="Sugar graph">
 <rect x="38" y="${Y(180)}" width="314" height="${Y(70) - Y(180)}" fill="#e6f2ee"/>
 ${[70, 180, 300].filter(v => v < mx).map(v => `<line x1="38" x2="352" y1="${Y(v)}" y2="${Y(v)}" stroke="#c3d2cd"/><text x="2" y="${Y(v) + 5}" font-size="13" fill="#566a64">${v}</text>`).join("")}
 <polyline fill="none" stroke="#0b6b57" stroke-width="1.5" points="${a.map(e => X(e) + "," + Y(e.val)).join(" ")}"/>
 ${a.map(e => `<circle cx="${X(e)}" cy="${Y(e.val)}" r="${a.length > 40 ? 2.5 : 4}" fill="${level(e) ? "#b3261e" : "#0b6b57"}"/>`).join("")}
 <text x="38" y="226" font-size="13" fill="#566a64">${ends(a)[0]}</text><text x="352" y="226" text-anchor="end" font-size="13" fill="#566a64">${ends(a)[1]}</text></svg>`;
}

// ---------- History ----------
function vHist() {
 const a = mine();
 $("#v").innerHTML = `<div class="card"><h2>${t("histH")}</h2>${chart(mine("sugar").slice(0, 60))}${a.length ? a.slice(0, 300).map(e => itemRow(e, true)).join("") : `<p class="mut">${t("nothing")}</p>`}</div>`;
}

// ---------- Patterns ----------
const inRange = (a, from, to) => a.filter(e => day(e.t) >= from && day(e.t) <= to);
function avgRows(s) {
 return Object.keys(S.ctx).map(c => { const a = s.filter(e => e.ctx === c && e.val).map(e => e.val); return a.length ? [S.ctx[c], Math.round(mean(a)), `${Math.min(...a)} – ${Math.max(...a)}`, a.length] : null }).filter(Boolean);
}
const avgTable = s => { const r = avgRows(s); return r.length ? `<div class="scroll"><table class="nums"><tr><th>${t("avgH")}</th><th>${t("avg")}</th><th>${t("lowHigh")}</th><th>${t("times")}</th></tr>${r.map(x => `<tr>${x.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</table></div>` : "" };
function patterns(all) {
 const s = all.filter(e => e.k === "sugar" && e.val), out = [];
 for (const c of Object.keys(S.ctx)) {
  const a = s.filter(e => e.ctx === c);
  if (a.length >= 5) { const m = med(a.slice(1).map(e => e.val)), d = a[0].val - m; if (Math.abs(d) > m * .3) out.push(S.patUsual(S.ctx[c], a[0].val, Math.round(m), d > 0)) }
 }
 const cmp = (c, test, yes, no) => {
  const a = [], b = []; for (const e of s.filter(e => e.ctx === c)) { const r = test(e); if (r === true) a.push(e.val); if (r === false) b.push(e.val) }
  if (a.length >= 3 && b.length >= 3 && Math.abs(mean(a) - mean(b)) >= 15) out.push(S.patCmp(S.ctx[c], t(yes), Math.round(mean(a)), a.length, t(no), Math.round(mean(b)), b.length));
 };
 const food = all.filter(e => e.k === "food"), meds = all.filter(e => e.k === "med"), walk = all.filter(e => e.k === "walk");
 cmp("fast", e => { const d = prev(day(e.t)), f = food.filter(x => (day(x.t) === d && hm(x.t) >= "18:00") || (day(x.t) === day(e.t) && hm(x.t) < "03:00")); return f.length ? f.some(x => hm(x.t) >= "21:30" || hm(x.t) < "03:00") : null }, "pLate", "pEarly");
 for (const c of ["fast", "post"]) cmp(c, e => { const d = c === "fast" ? prev(day(e.t)) : day(e.t), m = meds.filter(x => day(x.t) === d && x.t < e.t); return m.length ? m.some(x => x.st === "n") : null }, "pMiss", "pTook");
 cmp("fast", e => { const w = walk.filter(x => day(x.t) === prev(day(e.t))); return w.length ? w.reduce((n, x) => n + (x.min || 0), 0) >= 20 : null }, "pWalk", "pNoWalk");
 return out;
}
const rangeSeg = () => `<div class="seg">${[7, 14, 30].map(d => `<button data-range="${d}" class="${range === d ? "on" : ""}">${d} ${t("days")}</button>`).join("")}</div>`;
function vPat() {
 const today = day(nowL()), all = inRange(mine(), addDays(today, 1 - range), today), s = all.filter(e => e.k === "sugar"), o = patterns(all);
 $("#v").innerHTML = `<div class="card"><h2>${t("patH")}</h2><p class="mut">${t("patSub")}</p>${rangeSeg()}<p>${S.readingsIn(s.length, range)}</p>${chart(s)}${avgTable(s)}
 ${o.length ? `<ul>${o.map(x => `<li>${x}</li>`).join("")}</ul><p class="mut">${t("caveat")}</p>` : `<p>${t("notEnough")}</p>`}</div>`;
}

// ---------- Doctor page: one model, drawn as HTML and as a picture ----------
let docFrom = null, docTo = null;
// urine/motion are stored as words in the language used that day; "normal" is the first word in either language
const isNormal = (v, k) => v === STR.en[k][0] || v === STR.te[k][0];
function docModel() {
 const w = inRange(mine(), docFrom, docTo), s = w.filter(e => e.k === "sugar"), lv = s.map(level), md = w.filter(e => e.k === "med");
 let missing = 0; for (let d = docFrom; d <= docTo; d = addDays(d, 1)) if (!s.some(e => day(e.t) === d)) missing++;
 const p = prof, info = [p.age && `${p.age} ${L === "te" ? "ఏళ్ళు" : "yrs"}`, p.wt && `${p.wt} kg`, p.a1c && `HbA1c ${p.a1c}%`].filter(Boolean).join(" · ");
 return {
  name: p.name, info, hx: p.hx, range: `${fmtD(docFrom)} – ${fmtD(docTo)}`, s, avg: avgRows(s),
  counts: [[t("lowCount"), lv.filter(x => x === "low" || x === "vlow").length], [t("highCount"), lv.filter(x => x === "vhigh").length], [t("missingDays"), missing]],
  notByDoc: p.meds.filter(m => m.by !== "doc").map(m => `${m.name} ${m.dose}: ${S.by[m.by]}`),
  meds: p.meds.map(m => { const a = md.filter(e => e.mid === m.id), c = x => a.filter(e => e.st === x).length; return [`${m.name} ${m.dose}`, m.plan || "", `${t("taken")} ${c("y")}, ${t("missed")} ${c("n")}, ${t("unsure")} ${c("u")}`] }),
  sym: w.filter(e => (e.k === "body" && (!isNormal(e.ur, "ur") || !isNormal(e.mo, "mo") || e.note)) || (e.k === "note" && (e.feel !== "good" || e.txt)))
   .map(e => `${fmt(e.t)}: ${desc(e).replace(/<[^>]+>/g, "")}`),
  pats: patterns(mine()), qs: p.qs || "", empty: !w.length
 };
}
function vDoc() {
 const today = day(nowL()); docTo = docTo || today; docFrom = docFrom || addDays(today, -13);
 const m = docModel(), list = a => `<ul>${a.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
 $("#v").innerHTML = `<div class="card"><div class="row"><div><label for="df">${t("from")}</label><input id="df" type="date" value="${docFrom}"></div><div><label for="dt">${t("to")}</label><input id="dt" type="date" value="${docTo}"></div></div></div>
 <div class="card" id="docpage"><h2>${esc(m.name)} · ${m.range}</h2><p class="mut">${esc(m.info)}${m.hx ? "<br>" + esc(m.hx) : ""}</p>
 ${m.empty ? `<p>${t("noData")}</p>` : ""}${chart(m.s)}${avgTable(m.s)}
 <table>${m.counts.map(([k, v]) => `<tr><td>${k}</td><td><b>${v}</b></td></tr>`).join("")}</table>
 ${m.notByDoc.length ? `<div class="alert warn" style="margin-top:12px"><b>${t("notByDoc")}</b>${list(m.notByDoc)}</div>` : ""}
 <h3>${t("meds")}</h3>${m.meds.length ? `<div class="scroll"><table>${m.meds.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table></div>` : "<p>—</p>"}
 ${m.sym.length ? `<h3>${t("symptoms")}</h3>${list(m.sym)}` : ""}
 ${m.pats.length ? `<h3>${t("tPat")}</h3><ul>${m.pats.map(x => `<li>${x}</li>`).join("")}</ul><p class="mut">${t("caveat")}</p>` : ""}
 <h3><label for="qs" style="color:inherit;font-size:1em;margin:0">${t("myQs")}</label></h3><textarea id="qs" rows="3" placeholder="${esc(t("qsHint"))}">${esc(m.qs)}</textarea>
 <p class="mut">${t("docSub")}</p><p class="err" id="err"></p><button class="go" id="shr" style="width:100%">${t("share")}</button></div>`;
 const upd = () => { const f = $("#df").value, to = $("#dt").value; if (f && to && f <= to) { docFrom = f; docTo = to; vDoc() } };
 $("#df").onchange = upd; $("#dt").onchange = upd;
 $("#qs").onchange = async () => { prof.qs = $("#qs").value.trim(); await saveProf() };
 $("#shr").onclick = async () => { prof.qs = $("#qs").value.trim(); await saveProf(); $("#err").className = "mut"; $("#err").textContent = t("sharing"); try { await shareDocImage(docModel()); $("#err").textContent = "" } catch (x) { $("#err").className = "err"; $("#err").textContent = String(x.message || x) } };
}
// Draw the doctor page on a canvas so it can go out as one picture (WhatsApp-friendly, Telugu-safe).
async function shareDocImage(m) {
 const W = 1080, P = 48, F = '"Nirmala UI","Noto Sans Telugu","Noto Sans",sans-serif', c = document.createElement("canvas"), x = c.getContext("2d");
 const ops = []; let y = P;
 const font = (s, b) => `${b ? "bold " : ""}${s}px ${F}`;
 const wrap = (txt, s, b, maxW) => { x.font = font(s, b); const out = []; for (const para of String(txt).split("\n")) { let line = ""; for (const w of para.split(" ")) { const tst = line ? line + " " + w : w; if (x.measureText(tst).width > maxW && line) { out.push(line); line = w } else line = tst } out.push(line) } return out };
 const text = (txt, s = 30, b = false, col = "#17302a", ind = 0) => { for (const l of wrap(txt, s, b, W - 2 * P - ind)) { ops.push(["t", l, P + ind, y + s, s, b, col]); y += s * 1.45 } };
 const gap = n => y += n;
 text(`${m.name} · ${m.range}`, 40, true); if (m.info) text(m.info, 28, false, "#566a64"); if (m.hx) text(m.hx, 28, false, "#566a64"); gap(10);
 const pts = m.s.filter(e => e.val).slice(0, 120).reverse();
 if (pts.length >= 2) { text(fmtD(pts[0].t) + (day(pts[0].t) === day(pts.at(-1).t) ? "" : " - " + fmtD(pts.at(-1).t)), 26); ops.push(["chart", pts, y]); y += 340 }
 const table = rows => { for (const r of rows) { const cw = (W - 2 * P) / r.length; let h = 0; const y0 = y; r.forEach((cell, i) => { const ls = wrap(cell, 26, false, cw - 12); ls.forEach((l, j) => ops.push(["t", l, P + i * cw, y0 + 26 + j * 36, 26, false, "#17302a"])); h = Math.max(h, ls.length * 36) }); y += h + 10; ops.push(["line", y - 4]) } };
 if (m.avg.length) { table([[t("avgH"), t("avg"), t("lowHigh"), t("times")], ...m.avg.map(r => r.map(String))]); gap(8) }
 for (const [k, v] of m.counts) text(`${k}: ${v}`, 30, true);
 gap(10);
 if (m.notByDoc.length) { text(t("notByDoc"), 30, true, "#8a5a00"); m.notByDoc.forEach(s => text("• " + s, 28, false, "#17302a", 16)); gap(10) }
 if (m.meds.length) { text(t("meds"), 32, true); table(m.meds); gap(10) }
 if (m.sym.length) { text(t("symptoms"), 32, true); m.sym.slice(0, 25).forEach(s => text("• " + s, 26, false, "#17302a", 16)); gap(10) }
 if (m.pats.length) { text(t("tPat"), 32, true); m.pats.forEach(s => text("• " + s, 26, false, "#17302a", 16)); text(t("caveat"), 24, false, "#566a64"); gap(10) }
 if (m.qs) { text(t("myQs"), 32, true); text(m.qs, 28); gap(10) }
 text(t("docSub") + " · " + t("app"), 24, false, "#566a64");
 c.width = W; c.height = Math.ceil(y + P); x.fillStyle = "#fff"; x.fillRect(0, 0, W, c.height); x.textBaseline = "alphabetic";
 for (const o of ops) {
  if (o[0] === "t") { x.font = font(o[4], o[5]); x.fillStyle = o[6]; x.fillText(o[1], o[2], o[3]) }
  if (o[0] === "line") { x.fillStyle = "#d5dfdb"; x.fillRect(P, o[1], W - 2 * P, 2) }
  if (o[0] === "chart") {
   const [, a, cy] = o, [x0, x1] = chartBounds(a), mx = Math.max(220, ...a.map(e => e.val)) + 20, L0 = P + 60, Wc = W - 2 * P - 70, H = 280;
   const X = e => L0 + (x1 > x0 ? (new Date(e.t) - x0) / (x1 - x0) : .5) * Wc, Y = v => cy + H - (v / mx) * (H - 20);
   x.fillStyle = "#e6f2ee"; x.fillRect(L0, Y(180), Wc, Y(70) - Y(180));
   x.font = font(22); for (const v of [70, 180, 300]) if (v < mx) { x.fillStyle = "#c3d2cd"; x.fillRect(L0, Y(v), Wc, 2); x.fillStyle = "#566a64"; x.fillText(v, P, Y(v) + 8) }
   x.strokeStyle = "#0b6b57"; x.lineWidth = 3; x.beginPath(); a.forEach((e, i) => i ? x.lineTo(X(e), Y(e.val)) : x.moveTo(X(e), Y(e.val))); x.stroke();
   for (const e of a) { x.fillStyle = level(e) ? "#b3261e" : "#0b6b57"; x.beginPath(); x.arc(X(e), Y(e.val), 7, 0, 7); x.fill() }
   x.fillStyle = "#566a64"; x.fillText(ends(a)[0], L0, cy + H + 30); x.textAlign = "right"; x.fillText(ends(a)[1], L0 + Wc, cy + H + 30); x.textAlign = "left";
  }
 }
 const url = c.toDataURL("image/png");
 await shareFile(`doctor-page-${docFrom}-to-${docTo}.png`, url.split(",")[1], "image/png", t("docH"));
}
// One way out for every file: native share sheet in the app, Web Share on phones, download on PC.
async function shareFile(name, b64, mime, title) {
 if (NATIVE) {
  const { Filesystem, Share } = Capacitor.Plugins;
  const r = await Filesystem.writeFile({ path: name, data: b64, directory: "CACHE" });
  return Share.share({ title, files: [r.uri] });
 }
 const bytes = Uint8Array.from(atob(b64), ch => ch.charCodeAt(0)), file = new File([bytes], name, { type: mime });
 if (navigator.canShare?.({ files: [file] })) { try { return await navigator.share({ files: [file], title }) } catch (x) { if (x.name === "AbortError") return } }
 const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = name; a.click();
}
const b64utf8 = s => { const b = new TextEncoder().encode(s); let r = ""; for (let i = 0; i < b.length; i += 8192) r += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(r) };

// ---------- Settings ----------
async function sha(s) { const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("sugar-diary:" + s)); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("") }
function vSet() {
 const p = prof, i = (k, l, ty = "text") => `<div><label for="${k}">${l}</label><input id="${k}" type="${ty}" ${ty === "number" ? 'inputmode="decimal" step="any"' : ""} value="${esc(p[k] || "")}"></div>`;
 $("#v").innerHTML = `<div class="card"><h2>${t("langH")}</h2><div class="seg"><button data-lang="te" class="${L === "te" ? "on" : ""}">తెలుగు</button><button data-lang="en" class="${L === "en" ? "on" : ""}">English</button></div>
  <label style="margin-top:14px"><input type="checkbox" id="big" ${LS.big === "1" ? "checked" : ""}>${t("bigText")}</label></div>
 <div class="card"><h2>${t("profH")}</h2><div class="row">${i("name", t("yourName"))}${i("age", t("age"), "number")}${i("wt", t("weight"), "number")}${i("a1c", t("a1c"), "number")}</div>
  <label for="hx">${t("hx")}</label><textarea id="hx" rows="3">${esc(p.hx)}</textarea>
  <h3>${t("limitsH")}</h3><p class="mut">${t("limitsHint")}</p><div class="row">${i("lo", t("loLim"), "number")}${i("hiFast", t("hiFast"), "number")}${i("hiPost", t("hiPost"), "number")}</div>
  <p class="err" id="perr"></p><div class="save-feedback"><button class="go" id="svp">${t("save")}</button><span class="ok" id="psaved" role="status"></span></div></div>
 <div class="card"><h2>${t("medsH")}</h2><p class="mut">${t("medsHint")}</p>
  ${p.meds.map(m => `<div class="item"><div class="tx"><b>${esc(m.name)}</b> ${esc(m.dose)}<br><span class="mut">${esc(m.plan)} · ${S.by[m.by]}</span></div><button data-dm="${esc(m.id)}">${t("del")}</button></div>`).join("")}
  <label for="mn">${t("mName")}</label><input id="mn"><div class="row"><div><label for="md">${t("mDose")}</label><input id="md"></div><div><label for="mp">${t("mPlan")}</label><input id="mp"></div></div>
  <label for="mby">${t("mBy")}</label><select id="mby">${sel(S.by)}</select><div class="btns"><button class="go" id="am">${t("addMed")}</button></div></div>
 <div class="card"><h2>⏰ ${t("remH")}</h2><p class="mut">${NATIVE ? t("remHint") : t("remWeb")}</p>
  ${[["sugar", "🩸 " + t("remSugar")], ...p.meds.map(m => [m.id, "💊 " + m.name + " " + (m.dose || "")])].map(([k, n]) => `<h3>${esc(n)}</h3>
  <div class="btns" style="margin-top:0">${(p.rem?.[k] || []).map(h => `<button data-rmrem="${esc(k)}|${h}" aria-label="${h} ${t("del")}">${fmtHM(h)} ✕</button>`).join("")}</div>
  <div class="row"><div><label for="rt-${esc(k)}">${t("remTime")}</label><input type="time" id="rt-${esc(k)}" value="${k === "sugar" ? "07:00" : "08:00"}"></div><div style="align-self:end"><button class="go" data-addrem="${esc(k)}" style="width:100%">+ ${t("remAdd")}</button></div></div>`).join("")}
  <p class="err" id="rerr"></p></div>
 <div class="card"><h2>🩺 ${t("chkH")}</h2><p class="mut">${t("chkHint")}</p>
  ${checks().map(c => { const n = nextDue(c), late = n && n < day(nowL()); return `<div class="item"><div class="tx"><b>${esc(chkName(c))}</b><br><span class="mut">${t("chkEvery")} ${c.every} ${t("months")} · ${t("chkLast")}: ${c.last ? fmtD(c.last) : "—"}</span><br>${n ? `<span class="${late ? "red" : "ok"}">${t("chkNext")}: ${fmtD(n)}${late ? " · " + t("chkLate") : ""}</span>` : `<span class="mut">${t("chkSetLast")}</span>`}</div><button data-chkdone="${esc(c.id)}">✓ ${t("chkDone")}</button></div>
  <div class="row"><div><label for="cl-${c.id}">${t("chkLast")}</label><input type="date" id="cl-${c.id}" value="${c.last || ""}" max="${day(nowL())}" data-chklast="${c.id}"></div><div><label for="ce-${c.id}">${t("chkEvery")} (${t("months")})</label><input type="number" inputmode="numeric" min="1" max="36" id="ce-${c.id}" value="${c.every}" data-chkevery="${c.id}"></div></div>` }).join("")}
  <label for="cn">${t("chkNew")}</label><div class="row"><div><input id="cn"></div><div><button id="cadd" style="width:100%">+ ${t("chkAdd")}</button></div></div></div>
 <div class="card"><h2>${t("lockH")}</h2><p class="mut">${t("lockHint")}</p>${LS.pin ? `<p class="ok"><b>${t("pinOn")}</b></p><button id="pinoff">${t("pinOff")}</button>` :
  `<div class="row"><div><label for="p1">${t("newPin")}</label><input id="p1" type="password" inputmode="numeric" maxlength="4" autocomplete="off"></div><div><label for="p2">${t("pinAgain")}</label><input id="p2" type="password" inputmode="numeric" maxlength="4" autocomplete="off"></div></div><p class="err" id="pinerr"></p><button class="go" id="pinset">${t("setPin")}</button>`}</div>
 <div class="card"><h2>${t("backupH")}</h2><p class="mut">${t("backupHint")}</p><div class="btns"><button class="go" id="bj">${t("makeBackup")}</button><button id="bc">${t("csv")}</button></div>
  <label for="bi">${t("restore")}</label><input type="file" id="bi" accept=".json,application/json"><p class="err" id="berr"></p></div>
 <div class="card"><h2>${t("demoH")}</h2><p class="mut">${t("demoHint")}</p><div class="btns"><button id="demo">${t("demoFill")}</button><button id="undemo">${t("demoClear")}</button></div></div>
 <div class="card"><h2>${t("aboutH")}</h2><p class="mut">${t("about")}</p><small class="mut">${V}</small></div>
 <div class="card danger-section"><h2>${t("delAllH")}</h2><button class="danger" id="wipe" style="width:100%">${t("delAll")}</button></div>`;
 $("#big").onchange = () => { LS.big = $("#big").checked ? "1" : "0"; draw() };
 $("#svp").onclick = async () => {
  $("#psaved").textContent = "";
  const o = { ...p }; for (const k of ["name", "age", "wt", "a1c", "hx"]) o[k] = $("#" + k).value.trim(); for (const k of ["lo", "hiFast", "hiPost"]) o[k] = +$("#" + k).value || 0;
  if (!o.name) return $("#perr").textContent = t("errName");
  if (o.lo && [o.hiFast, o.hiPost].some(h => h && h <= o.lo)) return $("#perr").textContent = t("errLim");
  prof = o; await saveProf(); draw(); $("#psaved").textContent = t("saved"); $("#svp").scrollIntoView({ block: "center" });
 };
 $("#am").onclick = async () => { const n = $("#mn").value.trim(); if (!n) return $("#mn").focus(); prof.meds.push({ id: uid(), name: n, dose: $("#md").value.trim(), plan: $("#mp").value.trim(), by: $("#mby").value }); await saveProf(); draw() };
 if ($("#pinset")) $("#pinset").onclick = async () => { const a = $("#p1").value, b = $("#p2").value; if (!/^\d{4}$/.test(a) || a !== b) return $("#pinerr").textContent = t("pinErr"); LS.pin = await sha(a); draw() };
 if ($("#pinoff")) $("#pinoff").onclick = () => { delete LS.pin; draw() };
 $("#bj").onclick = () => shareFile(`sugar-diary-backup-${day(nowL())}.json`, b64utf8(JSON.stringify({ app: "sugar-diary", v: 1, prof, e: E })), "application/json", t("backupH"));
 $("#bc").onclick = () => {
  const q = s => { s = String(s ?? ""); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"' };
  const rows = ["time,type,sugar_mg_dl,when,meal_time,medicine,dose,status,urine,motion,water_glasses,walk_min,sleep_hr,feel,note",
   ...[...E].reverse().map(e => [e.t, e.k, e.k === "sugar" ? shown(e) : "", e.ctx, e.mealT, e.name, e.dose, e.st, e.ur, e.mo, e.n, e.min, e.hrs, e.feel, e.note || e.txt || e.what].map(q).join(","))];
  shareFile("sugar-diary.csv", b64utf8("﻿" + rows.join("\r\n")), "text/csv", "CSV");
 };
 $("#bi").onchange = async ev => {
  try {
   const d = JSON.parse(await ev.target.files[0].text());
   if (d.app === "sugar-diary") { prof = d.prof; await saveProf(); for (const x of d.e) await put("e", x) }
   else if (d.app === "sugar1" && d.p?.length) { // backup from the old Sugar Data Tool page: first patient
    const p0 = d.p[0]; prof = { name: p0.name, age: p0.age, wt: p0.wt, a1c: p0.a1c, hx: p0.hx, lo: p0.lo, hiFast: p0.hiFast, hiPost: p0.hiPost, qs: "", meds: (p0.meds || []).map(m => ({ ...m, plan: "" })) }; await saveProf();
    for (const x of d.e.filter(x => x.p === p0.id)) { const e = { ...x }; delete e.p; if (e.k === "med") e.st = e.tk === "y" ? "y" : "n"; if (e.k === "life") continue; if (e.txt && !["food", "note"].includes(e.k)) e.note = e.txt; await put("e", e) }
   } else throw 0;
   await load(); draw(); $("#berr").className = "ok"; $("#berr").textContent = t("restored");
  } catch { $("#berr").className = "err"; $("#berr").textContent = t("badBackup") }
 };
 $("#wipe").onclick = wipe;
 for (const el of document.querySelectorAll("[data-chklast],[data-chkevery]")) el.onchange = async () => {
  const c = checks().find(c => c.id === (el.dataset.chklast || el.dataset.chkevery));
  if (el.dataset.chklast) c.last = el.value || ""; else c.every = Math.min(36, Math.max(1, +el.value || c.every));
  await saveProf(); await schedule(); draw();
 };
 $("#cadd").onclick = async () => { const n = $("#cn").value.trim(); if (!n) return $("#cn").focus(); checks().push({ id: uid(), name: n, every: 6, last: "" }); await saveProf(); draw() };
 $("#demo").onclick = async () => { await clearDemo(); await fillDemo(); await load(); go("pat") };
 $("#undemo").onclick = async () => { await clearDemo(); await load(); draw() };
}
// Test data: 30 random but believable days, every entry marked demo:true so it can be removed cleanly.
async function fillDemo() {
 const r = (a, b) => Math.round(a + Math.random() * (b - a)), chance = p => Math.random() < p, out = [];
 const med = { id: "demo-med", name: "Metformin 500 mg (TEST)", dose: "", plan: "8 AM + 8 PM", by: "doc", demo: true };
 prof.meds = [...prof.meds.filter(m => !m.demo), med]; await saveProf();
 const add = (d, hhmm, o) => out.push({ id: uid(), t: `${d}T${hhmm}`, demo: true, ...o });
 const today = day(nowL()); let lateNight = false, walked = false, missed = false;
 for (let i = 30; i >= 1; i--) {
  const d = addDays(today, -i);
  let fast = r(105, 140) + (lateNight ? 35 : 0) + (missed ? 25 : 0) - (walked ? 12 : 0);
  if (chance(.04)) fast = r(58, 66);
  add(d, "07:00", { k: "sugar", val: fast, ctx: "fast" });
  missed = chance(.12);
  add(d, "08:00", { k: "med", mid: med.id, name: med.name, dose: "", st: missed ? "n" : "y" });
  add(d, "08:30", { k: "food", txt: ["Idli 3, chutney", "Upma, tea", "Dosa 2, sambar", "Pesarattu, tea"][r(0, 3)] });
  add(d, "10:30", { k: "sugar", val: chance(.05) ? r(300, 330) : r(140, 200), ctx: "post" });
  if (i % 3 === 0) add(d, "13:00", { k: "sugar", val: r(100, 135), ctx: "pre" });
  add(d, "13:15", { k: "food", txt: "Rice, dal, curry, curd", amt: ["1 cup rice", "2 cups rice"][r(0, 1)] });
  walked = chance(.6); if (walked) add(d, "18:00", { k: "walk", min: r(20, 45) });
  lateNight = chance(.4); add(d, lateNight ? `22:${r(0, 4)}0` : "19:30", { k: "food", txt: ["Chapati 2, curry", "Rice, rasam", "Ragi mudda, curry"][r(0, 2)] });
  add(d, "20:00", { k: "med", mid: med.id, name: med.name, dose: "", st: chance(.1) ? "n" : "y" });
  if (i % 2 === 0) add(d, "22:30", { k: "sugar", val: r(120, 165), ctx: "bed" });
  add(d, "21:00", { k: "water", n: r(5, 9) });
  add(d, "06:30", { k: "sleep", hrs: r(5, 8) });
 }
 for (const e of out) await put("e", e);
}
async function clearDemo() {
 for (const e of E.filter(e => e.demo)) await idb(st("e", "readwrite").delete(e.id));
 prof.meds = prof.meds.filter(m => !m.demo); await saveProf();
}
async function wipe() {
 if (!confirm(t("sureAll")) || !confirm(t("sureAll2"))) return;
 db.close(); await idb(indexedDB.deleteDatabase("sugardiary")).catch(() => { }); LS.clear(); location.reload();
}

// ---------- lock ----------
let hiddenAt = 0;
function showLock() {
 const lk = $("#lock"); lk.hidden = false;
 lk.innerHTML = `<div class="card"><h2>${t("app")}</h2><label for="pin">${t("enterPin")}</label><input id="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off"><p class="err" id="lerr"></p><button class="go" id="unl" style="width:100%">OK</button><div class="btns"><button class="danger" id="forgot">${t("forgotPin")}</button></div></div>`;
 const tryP = async () => { if (await sha($("#pin").value) === LS.pin) { lk.hidden = true; lk.innerHTML = "" } else { $("#lerr").textContent = t("wrongPin"); $("#pin").value = "" } };
 $("#unl").onclick = tryP; $("#pin").oninput = () => $("#pin").value.length === 4 && tryP(); $("#forgot").onclick = wipe; $("#pin").focus();
}
document.addEventListener("visibilitychange", () => {
 if (document.hidden) hiddenAt = Date.now(); else if (LS.pin && Date.now() - hiddenAt > 30e3 && $("#lock").hidden) showLock();
});

// ---------- one click handler for the whole app ----------
document.onclick = async ev => {
 const b = ev.target.closest("button"); if (!b) return; const d = b.dataset;
 if (d.go) go(d.go);
 if (d.kind) { kind = d.kind; editing = null; view = "add"; $("#alert").innerHTML = ""; draw(); scrollTo(0, 0) }
 if (d.edit) { editing = E.find(e => e.id === d.edit); kind = editing.k; view = "add"; $("#alert").innerHTML = ""; draw(); scrollTo(0, 0) }
 if (d.st) { b.parentNode.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)) }
 if (d.range) { range = +d.range; draw() }
 if (d.lang) { L = d.lang; LS.lang = L; S = STR[L]; draw(); schedule() }
 if (d.chkdone) { checks().find(c => c.id === d.chkdone).last = day(nowL()); await saveProf(); await schedule(); draw() }
 if (d.addrem) { const h = $("#rt-" + CSS.escape(d.addrem)).value; if (h) { prof.rem = prof.rem || {}; const a = prof.rem[d.addrem] = prof.rem[d.addrem] || []; if (!a.includes(h)) a.push(h); a.sort(); await saveProf(); await schedule(true); draw() } }
 if (d.rmrem) { const [k, h] = d.rmrem.split("|"); prof.rem[k] = prof.rem[k].filter(x => x !== h); await saveProf(); await schedule(); draw() }
 if (d.del && confirm(t("sureDel"))) { await idb(st("e", "readwrite").delete(d.del)); await load(); go("hist") }
 if (d.dm && confirm(t("sureDelMed"))) { prof.meds = prof.meds.filter(m => m.id !== d.dm); if (prof.rem) delete prof.rem[d.dm]; await saveProf(); await schedule(); draw() }
};
// ---------- reminders: daily local notifications, Android app only (no internet needed) ----------
const fmtHM = h => fmtT("2000-01-01T" + h);
// Checkups: every N months from the last visit. Defaults are general; the user changes them to what the doctor says.
const CHK0 = [["doctor", 6], ["a1c", 3], ["eye", 12], ["kidney", 12], ["feet", 12]];
const checks = () => prof.checks = prof.checks || CHK0.map(([id, every]) => ({ id, every, last: "" }));
const chkName = c => {
 const known = { "Retina": "eye", "Kidney test": "kidney", "Lipid profile": "lipid" };
 return (known[c.name] && S.chk[known[c.name]]) || c.name || S.chk[c.id] || c.id;
};
const nextDue = c => { if (!c.last) return ""; const x = new Date(c.last + "T12:00"); x.setMonth(x.getMonth() + +c.every); return nowL(x).slice(0, 10) };
async function schedule(ask) {
 if (!NATIVE || !prof) return;
 const LN = Capacitor.Plugins.LocalNotifications; if (!LN) return;
 try {
  if (ask) { const p = await LN.requestPermissions(); if (p.display !== "granted") { if ($("#rerr")) $("#rerr").textContent = t("remDenied"); return } }
  const pend = await LN.getPending(); if (pend.notifications.length) await LN.cancel({ notifications: pend.notifications.map(n => ({ id: n.id })) });
  const list = []; let id = 1;
  for (const [k, hs] of Object.entries(prof.rem || {})) {
   const m = prof.meds.find(m => m.id === k); if (k !== "sugar" && !m) continue;
   for (const h of hs) { const [hour, minute] = h.split(":").map(Number);
    list.push({ id: id++, title: k === "sugar" ? "🩸 " + t("remSugarT") : "💊 " + m.name + " " + (m.dose || ""), body: k === "sugar" ? t("remSugarB") : t("remMedB"),
     schedule: { on: { hour, minute }, allowWhileIdle: true }, extra: { k } }) }
  }
  for (const c of checks()) { const n = nextDue(c); if (!n) continue;
   let at = new Date((n > day(nowL()) ? n : addDays(day(nowL()), 1)) + "T09:00");
   list.push({ id: id++, title: "🩺 " + chkName(c), body: t("chkRemB"), schedule: { at, allowWhileIdle: true }, extra: { k: "chk" } }) }
  if (list.length) await LN.schedule({ notifications: list });
 } catch (x) { if ($("#rerr")) $("#rerr").textContent = String(x.message || x) }
}
// tapping a reminder opens the right entry screen
if (NATIVE && Capacitor.Plugins.LocalNotifications) Capacitor.Plugins.LocalNotifications.addListener("localNotificationActionPerformed", a => {
 const k = a.notification?.extra?.k; if (!k || !prof) return; if (k === "chk") return go("set");
 kind = k === "sugar" ? "sugar" : "med"; prefMid = k === "sugar" ? null : k; editing = null; view = "add"; $("#alert").innerHTML = ""; draw(); scrollTo(0, 0);
});
// Android back button: go back to Today instead of closing the app
if (NATIVE && Capacitor.Plugins.App) Capacitor.Plugins.App.addListener("backButton", () => view === "today" ? Capacitor.Plugins.App.minimizeApp() : go(view === "add" && editing ? "hist" : "today"));

// ---------- start ----------
(async () => {
 try {
  const r = indexedDB.open("sugardiary", 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("kv", { keyPath: "k" }); r.result.createObjectStore("e", { keyPath: "id" }) };
  db = await idb(r); await load(); if (LS.pin) showLock(); draw(); schedule();
 } catch (x) { $("#v").innerHTML = `<div class="alert"><b>Storage could not open / Data save చేసే చోటు తెరవలేదు.</b><br>${esc(x)}</div>` }
 if (!NATIVE && "serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => { });
})();
