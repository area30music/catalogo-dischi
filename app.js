(function () {
"use strict";
const D = [];
const ORIG = JSON.parse(JSON.stringify(D));
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const mmss = s => s ? `${Math.floor(s/60)}:${String(s%60).padStart(2,"0")}` : "";
const tot = ts => ts.reduce((a,t)=>a+t[2],0);
const num = n => String(n).padStart(3,"0");
const ntr = a => a.groups.reduce((m,g)=>m+g.tracks.length,0);

// ogni disco ha un suo colore, ricavato dal titolo
const hue = a => [...(a.artist+a.title)].reduce((h,c)=>(h*31+c.charCodeAt(0))%360,7);
const col = a => `--c:hsl(${hue(a)} 42% 30%);--lbl:hsl(${(hue(a)+30)%360} 75% 58%)`;
const phHTML = a => `<div class="ph"><b>${esc(a.title)}</b><span>${esc(a.artist)}</span></div>`;
window.coverFail = el => { el.outerHTML = phHTML(D.find(x => x.id === el.dataset.id)); };
// copertina che non si carica: al suo posto metto il disegno di riserva (ascolto gli errori una volta sola, per tutta la pagina)
document.addEventListener("error", e => { const t = e.target; if (t && t.tagName === "IMG" && t.dataset.cf && !t.closest("#print.pdfing")) window.coverFail(t); }, true);
const img = a => a.cover ? `<img src="${esc(a.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-id="${esc(a.id)}" data-cf="1">` : phHTML(a);
const rec = a => `<div class="rec" style="${col(a)}"><div class="disc"></div><div class="sleeve">${img(a)}</div></div>`;
const vinyl = a => /vinil|LP|EP|box/i.test(a.media + a.format) || a.groups.some(g => g.side.startsWith("Lato"));

// testata
let artists = 0, mode = "coll";
const coll = () => D.filter(a => !a.wish), wishes = () => D.filter(a => a.wish);
function refreshMeta() {
  const C0 = coll();
  artists = new Set(C0.map(a => a.artist)).size;
  const tracks = C0.reduce((n,a)=>n+ntr(a),0);
  $("#nColl").textContent = C0.length; $("#nWish").textContent = D.length - C0.length;
  $("#modes").querySelectorAll("button").forEach(b => b.setAttribute("aria-selected", b.dataset.m === mode));
  $("#stats").innerHTML = [[C0.length,"dischi"],[artists,"artisti"],[tracks.toLocaleString("it-IT"),"brani"]].map(([v,l])=>`<div><b>${v}</b><span>${l}</span></div>`).join("");
  const own = window.CAT?.owner;
  $("#hero h1").innerHTML = own && !own.mine ? `La collezione<br><em>di ${esc(own.name)}</em>` : "La mia<br><em>collezione</em>";
  $("#empty").hidden = D.length > 0 || document.body.classList.contains("guest");
  document.body.classList.toggle("nodata", !D.length);
  const withStory = C0.filter(a => a.anecdote);
  const sp = withStory[new Date().getDate() % (withStory.length || 1)] || C0[0];
  if (sp) {
    $("#spot").innerHTML = `${rec(sp)}<div class="txt"><small>Disco del giorno</small><h2>${esc(sp.title)}</h2><p>${esc(sp.artist)} · ${esc(sp.year)}</p>${sp.anecdote?`<div class="q">${esc(sp.anecdote)}</div>`:""}</div>`;
    $("#spot").onclick = () => location.hash = sp.id;
    $("#hero").style.setProperty("--glow", `hsl(${hue(sp)} 50% 26%)`);
  } else $("#spot").innerHTML = "";
}
refreshMeta();

// generi
let genre = "";
let genres = [];
// dischi da controllare: quelli caricati da una lista che non sono stati trovati con sicurezza
const toCheck = a => /da controllare/i.test(a.notes || "");
const CHECK = "\u0001check", CAT_P = "\u0002";
// categoria della lista da cui arriva il disco (es. "LP", "Maxi single anni 80")
const listCat = a => a.lista || ((a.notes || "").match(/Lista: ([^.]+)\./) || [])[1] || "";
const catOrder = c => /^lp$/i.test(c) ? "0" : (c.match(/(\d{2,4})/) ? "1" + String(+(RegExp.$1.length === 2 ? "19" + RegExp.$1 : RegExp.$1)).padStart(4, "0") : "2" + c);
let chipKind = (() => { try { return localStorage.getItem("chipKind") || "cat"; } catch { return "cat"; } })();
const drawChips = () => {
  const mine = D.filter(a => !!a.wish === (mode === "wish"));
  genres = [...new Set(mine.flatMap(a => (a.genres||"").split(", ").filter(Boolean)))].sort();
  const cats = [...new Set(mine.map(listCat).filter(Boolean))].sort((x, y) => catOrder(x).localeCompare(catOrder(y)));
  const nc = mine.filter(toCheck).length;
  const kind = cats.length ? chipKind : "gen";
  if (genre === CHECK && !nc) genre = "";
  if (genre.startsWith(CAT_P) && (!cats.includes(genre.slice(1)) || kind !== "cat")) genre = "";
  if (genre && genre !== CHECK && !genre.startsWith(CAT_P) && kind === "cat") genre = "";
  // con le categorie: selettore "Categoria | Genere" accanto a "Tutti", e sotto le voci scelte
  const sw = cats.length ? `<span class="chipsw"><button data-kind="cat" aria-pressed="${kind === "cat"}">Categoria</button><button data-kind="gen" aria-pressed="${kind === "gen"}">Genere</button></span>` : "";
  $("#chips").innerHTML = (genre === CHECK ? `<button class="chip warn" data-g="" aria-pressed="true">⚠ Da controllare (${nc}) ✕</button>` : "") + sw +
    `<button class="chip" data-g="" aria-pressed="${!genre}">Tutti</button>` +
    (kind === "cat" ? cats.map(c => `<button class="chip cat" data-g="${esc(CAT_P + c)}" aria-pressed="${genre === CAT_P + c}">${esc(c)}</button>`).join("")
      : genres.map(g => `<button class="chip" data-g="${esc(g)}" aria-pressed="${g===genre}">${esc(g)}</button>`).join(""));
};
drawChips();
$("#chips").onclick = e => {
  const k = e.target.closest("[data-kind]");
  if (k) { chipKind = k.dataset.kind; try { localStorage.setItem("chipKind", chipKind); } catch {} if (genre !== CHECK) genre = ""; drawChips(); list(); return; }
  const c = e.target.closest(".chip"); if (!c) return; genre = c.dataset.g; drawChips(); list(); };

let cur = D, view = "grid";
// impostazioni salvate nel browser
const DEF = { view: "grid", size: "m", labels: "all", theme: "dark", acc: "#ff5a36", vinyl: true, spot: true, anim: true, tab: false, start: "flow", kspeed: "1", lite: false, player: "deezer", sv: 2 };
let S = { ...DEF };
let saved = {};
try { saved = JSON.parse(localStorage.getItem("impostazioni") || "{}") || {}; } catch {}
Object.assign(S, saved);
// impostazioni vecchie: ora il sito parte sempre su Sfoglia
if ((saved.sv || 0) < 2) { S.start = "flow"; S.tab = false; S.sv = 2; }
try { const v = localStorage.getItem("vista"); if (v && !localStorage.getItem("impostazioni")) S.view = v; } catch {}
view = S.start && S.start !== "last" ? S.start : S.view;
// su iPad e tablet si apre direttamente lo scaffale
const isTablet = matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) >= 700 || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
if (S.tab && isTablet) view = "shelf";
function applyS() {
  document.documentElement.dataset.theme = S.theme;
  document.documentElement.style.setProperty("--acc", S.acc);
  document.body.dataset.size = S.size;
  document.body.dataset.labels = S.labels;
  document.body.dataset.vinyl = S.vinyl ? "on" : "off";
  document.body.classList.toggle("lite", !!S.lite);
  const ol = $("#optLite"); if (ol) ol.checked = !!S.lite;
  document.querySelectorAll(".panel [data-k]").forEach(g => g.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(S[g.dataset.k]) === b.dataset.v)));
  $("#optTab").checked = S.tab; $("#optVinyl").checked = S.vinyl; $("#optSpot").checked = S.spot; $("#optAnim").checked = S.anim;
  $("#spot").hidden = !S.spot;
  $(".hero-in").style.gridTemplateColumns = S.spot ? "" : "1fr";
  try { localStorage.setItem("impostazioni", JSON.stringify(S)); } catch {}
}

// ---- vista "Sfoglia": copertine in fila con effetto 3D ----
let flowIdx = 0;
function drawFlow() {
  const t = $("#track");
  // i dischi sono caselle vuote: la copertina la metto solo a quelli vicini al centro (veloce anche con migliaia di dischi)
  t.innerHTML = cur.map((a,i) => `<button class="fl" data-i="${i}" data-id="${esc(a.id)}" aria-label="${esc(a.artist+' – '+a.title)}"></button>`).join("");
  FL.vis = new Set(); FL.step = 0; FL.on = -1;
  $("#scrub").max = Math.max(0, cur.length - 1);
  flowIdx = Math.min(flowIdx, Math.max(0, cur.length - 1));
  for (let i = Math.max(0, flowIdx - 7); i <= Math.min(cur.length - 1, flowIdx + 7); i++) fillFl(t.children[i], i);
  $("#now").innerHTML = "";   // così il titolo sotto si aggiorna sempre con i dischi nuovi
  requestAnimationFrame(() => { fitFlow(); goFlow(flowIdx, false); shape(); });
  setTimeout(() => { if (view === "flow") { fitFlow(); goFlow(flowIdx, false); shape(); } }, 800);  // dopo che la parte in alto ha preso la sua misura
}
// copertine di Sfoglia grandi quanto basta perché, all'apertura, si veda tutto fino al titolo sotto
// aperto come web app (dalla schermata Home): niente barre di Safari, quindi c'è più spazio
const isPWA = () => (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
if (isPWA()) document.documentElement.classList.add("pwa");
function fitFlow() {
  const t = $("#track"), info = $("#flow .flowinfo"); if (!t || $("#flow").hidden || document.body.classList.contains("kiosk")) return;
  t.style.removeProperty("--cw");
  const cw0 = t.children[0] ? t.children[0].offsetWidth : 0; if (!cw0) return;
  const top = t.getBoundingClientRect().top + scrollY;
  const extra = t.offsetHeight - cw0;              // spazio sopra/sotto la copertina (riflesso, margini)
  const room = innerHeight - top - extra - Math.max(info ? info.offsetHeight : 0, 84) - 14;
  // si rimpicciolisce se non c'è posto, e si allarga (fino a un limite) se avanza spazio
  const max = Math.max(cw0, Math.min(480, Math.round(innerWidth * .42)));
  const cw = Math.max(140, Math.min(max, Math.floor(room)));
  if (cw !== cw0) t.style.setProperty("--cw", cw + "px");
  // se la pagina sfora ancora lo schermo (cursore e margini sotto), stringo quel tanto che basta:
  // così scorrendo i dischi la pagina non si muove su e giù
  const over = Math.ceil(document.documentElement.scrollHeight - innerHeight);
  if (over > 0 && over < 200) t.style.setProperty("--cw", Math.max(140, cw - over) + "px");
}
function goFlow(i, smooth = true) {
  const el = $("#track").children[i]; if (!el) return;
  const t = $("#track");
  t.scrollTo({ left: el.offsetLeft - (t.clientWidth - el.offsetWidth) / 2, behavior: smooth ? "smooth" : "auto" });
}
let raf = 0;
const FL = { vis: new Set(), step: 0, x0: 0, on: -1 };
const fillFl = (el, i) => { if (!el._f && cur[i]) { el.innerHTML = `${rec(cur[i])}<div class="refl" aria-hidden="true"><div class="sleeve">${img(cur[i])}</div></div>`; el._f = 1; } };
function shape() {
  raf = 0;
  const t = $("#track"), kids = t.children, n = kids.length; if (!n) { if (!$("#now").innerHTML) setNow(0); return; }
  // passo tra un disco e l'altro (tutti uguali): così non misuro ogni disco a ogni movimento
  if (!FL.step || FL.w !== kids[0].offsetWidth) { FL.w = kids[0].offsetWidth; FL.x0 = kids[0].offsetLeft; FL.step = n > 1 ? kids[1].offsetLeft - FL.x0 : FL.w; }
  const mid = t.scrollLeft + t.clientWidth / 2;
  const best = Math.max(0, Math.min(n - 1, Math.round((mid - FL.x0 - FL.w / 2) / FL.step)));
  const lo = Math.max(0, best - 7), hi = Math.min(n - 1, best + 7), now = new Set();
  for (let i = lo; i <= hi; i++) {
    const el = kids[i]; fillFl(el, i); now.add(i);
    const d = (FL.x0 + i * FL.step + FL.w / 2 - mid) / FL.w, ad = Math.abs(d);
    if (ad > 6) { el.style.visibility = "hidden"; continue; }
    el.style.visibility = "visible";
    const k = Math.max(-1, Math.min(1, d));
    el.style.transform = `translateX(${-k * 18}%) rotateY(${-k * 52}deg) translateZ(${-Math.min(ad, 1.5) * 140}px)`;
    el.style.zIndex = String(100 - Math.round(ad * 10));
    el.style.opacity = ad > .5 ? String(Math.max(.35, 1 - ad * .2).toFixed(2)) : "";
  }
  FL.vis.forEach(i => { if (!now.has(i) && kids[i]) { kids[i].style.visibility = "hidden"; kids[i].style.transform = ""; } });
  FL.vis = now;
  if (best !== flowIdx || !$("#now").innerHTML) setNow(best);
}
function setNow(i) {
  flowIdx = i;
  const a = cur[i]; if (!a) { $("#now").innerHTML = "<p>Nessun disco trovato.</p>"; return; }
  const kids = $("#track").children;
  if (FL.on >= 0 && kids[FL.on]) kids[FL.on].classList.remove("on");
  if (kids[i]) kids[i].classList.add("on"); FL.on = i;
  $("#now").innerHTML = `<small>${i + 1} di ${cur.length}</small><h2>${esc(a.title)}</h2><p>${esc(a.artist)}${a.year ? " · " + esc(a.year) : ""}</p>`;
  $("#scrub").value = i;
}
// ---- vista "Scaffale": lo scaffale dei vinili ----
// I dischi stanno in piedi mostrando il dorso; dove passa il dito si aprono e mostrano la copertina.
const SH = { items: [], f: 0, ft: 0, A: 0, At: 0, s: 0, x: 0, d: 14, C: 300, pad: 24, run: 0, edge: 0, closeT: 0 };
function drawShelf() {
  const row = $("#row");
  // immagini solo per i dorsi visibili e le copertine aperte (con migliaia di dischi caricarle tutte bloccava tutto)
  row.innerHTML = cur.map((a, i) => `<div class="sp" data-i="${i}" style="${col(a)}"><div class="sb"><span>${esc(a.artist)}<i>&nbsp;·&nbsp;${esc(a.title)}</i></span></div><div class="cv" style="display:none"></div></div>`).join("");
  SH.items = [...row.children]; nowI = -1;
  SH.f = SH.ft = Math.min(SH.ft, Math.max(0, cur.length - 1));
  measure(); kick();
  setNowShelf(Math.round(SH.ft));
}
function measure() {
  const sh = $("#shelf"), W = sh.clientWidth || document.documentElement.clientWidth || innerWidth, n = cur.length || 1;
  SH.C = $("#row").clientHeight || Math.min(360, Math.max(170, innerHeight * .44));
  SH.d = Math.max(innerWidth < 600 ? 9 : 7, Math.min(20, (W - 48) / n));
  sh.style.setProperty("--d", SH.d + "px");
  const T = n * SH.d;
  SH.pad = T < W - 48 ? (W - T) / 2 : 24;
  SH.max = Math.max(0, T + 48 - W);
  SH.s = Math.max(0, Math.min(SH.max, SH.s));
  SH.W = W;
}
const closedX = f => SH.pad + f * SH.d - SH.s;
function frame() {
  SH.run = 0;
  if (!SH.W || SH.W < 50 || !SH.C) measure();
  // scorrimento automatico quando il dito è vicino ai bordi
  if (SH.edge) { SH.s = Math.max(0, Math.min(SH.max, SH.s + SH.edge)); SH.ft = Math.max(0, Math.min(cur.length - 1, (SH.x - SH.pad + SH.s) / SH.d - .5)); }
  const now = performance.now(), dt = Math.min(64, now - (SH.t || now)); SH.t = now;
  const kf = 1 - Math.pow(1 - .42, dt / 16.7), ka = 1 - Math.pow(1 - .2, dt / 16.7);
  SH.f += (SH.ft - SH.f) * kf; SH.A += (SH.At - SH.A) * ka;
  if (Math.abs(SH.ft - SH.f) < .003) SH.f = SH.ft;
  if (Math.abs(SH.At - SH.A) < .003) SH.A = SH.At;
  const n = SH.items.length, C = SH.C, d = SH.d;
  const o = [], w = [], X = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const k = SH.A * Math.exp(-(((i - SH.f) / 1.7) ** 2));
    o[i] = k;
    const ang = 89 - 52 * k;
    w[i] = d + C * Math.cos(ang * Math.PI / 180) * .92;
    X[i] = acc; acc += w[i];
  }
  // il disco sotto il dito resta sotto il dito, gli altri si spostano ai lati
  const fi = Math.max(0, Math.min(n - 1, Math.floor(SH.f + .5))), fr = (SH.f + .5) - fi;
  const off = n ? closedX(SH.f + .5) - (X[fi] + fr * w[fi]) : 0;
  const fr0 = Math.round(SH.f);
  for (let i = 0; i < n; i++) {
    const el = SH.items[i], left = X[i] + off;
    // fuori dallo schermo: nascosto e non ridisegnato
    if (left > SH.W + 20 || left + w[i] + C < -20) { if (el._v !== 0) { el.style.visibility = "hidden"; el._v = 0; } if (el._o) { el.lastChild.style.display = "none"; el.classList.remove("op"); el._o = false; } continue; }
    if (el._v !== 1) { el.style.visibility = ""; el._v = 1; if (!el._im && cur[i]?.cover) { el.style.setProperty("--img", `url('${cur[i].cover.replace(/'/g, "%27")}')`); el._im = 1; } }
    const L = Math.round(left * 2) / 2;
    const open = o[i] > .004;
    if (el._x !== L || el._o !== open) { el.style.transform = open ? `translate3d(${L}px,0,0)` : `translateX(${L}px)`; el._x = L; }
    // le copertine dei dischi chiusi non si disegnano proprio: è questo che rende fluido lo scaffale sugli iPad meno recenti
    if (open && !el._cv) { el.lastChild.innerHTML = img(cur[i]); el._cv = 1; }
    if (open !== el._o) { el.lastChild.style.display = open ? "" : "none"; el.classList.toggle("op", open); el._o = open; }
    if (open) {
      const ang = Math.round((89 - 52 * o[i]) * 4) / 4;
      if (el._a !== ang) { el.lastChild.style.transform = `perspective(${C * 3}px) rotateY(${ang}deg)`; el._a = ang; }
      const z = String(1000 - Math.round(Math.abs(i - SH.f) * 4));
      if (el._z !== z) { el.style.zIndex = z; el._z = z; }
    } else if (el._z !== "1") { el.style.zIndex = "1"; el._z = "1"; }
    const foc = SH.A > .3 && i === fr0;
    if (foc !== el._f) { el.classList.toggle("f", foc); el._f = foc; }
  }
  if (SH.A > .3) setNowShelf(Math.round(SH.f));
  if (SH.ft !== SH.f || SH.At !== SH.A || SH.edge) kick(); else SH.t = 0;
}
function kick() { if (!SH.run) { if (!SH.t) SH.t = performance.now(); SH.run = requestAnimationFrame(frame); } }
let nowI = -1;
function setNowShelf(i) {
  if (i === nowI && $("#snow").innerHTML) return;
  nowI = i; const a = cur[i];
  $("#snow").innerHTML = a ? `<small>${i + 1} di ${cur.length}</small><h2>${esc(a.title)}</h2><p>${esc(a.artist)}${a.year ? " · " + esc(a.year) : ""}</p>` : "<p>Nessun disco trovato.</p>";
}
function focusShelf(i, open = true) {
  i = Math.max(0, Math.min(cur.length - 1, i));
  SH.ft = i; SH.At = open ? 1 : 0;
  const cx = closedX(i + .5);
  if (cx < SH.W * .3 || cx > SH.W * .7) SH.s = Math.max(0, Math.min(SH.max, SH.pad + (i + .5) * SH.d - SH.W / 2));
  SH.x = closedX(i + .5);
  clearTimeout(SH.closeT);
  kick();
}
{
  const sh = $("#shelf");
  let down = null;
  const at = e => { const r = sh.getBoundingClientRect(); SH.x = e.clientX - r.left; SH.ft = Math.max(0, Math.min(cur.length - 1, (SH.x - SH.pad + SH.s) / SH.d - .5)); };
  sh.addEventListener("pointermove", e => {
    if (e.pointerType === "mouse" || down) { at(e); SH.At = 1; clearTimeout(SH.closeT); }
    if (down) {
      const r = sh.getBoundingClientRect(), x = e.clientX - r.left, z = SH.max > 0 ? r.width * .07 : -1;
      SH.edge = x < z ? -Math.min(14, (z - x) / 3) : x > r.width - z ? Math.min(14, (x - (r.width - z)) / 3) : 0;
      if (Math.abs(e.clientX - down.x) > 8) down.moved = true;
    }
    kick();
  });
  sh.addEventListener("pointerdown", e => { down = { x: e.clientX, t: Date.now(), moved: false }; if (e.pointerType !== "mouse") sh.setPointerCapture(e.pointerId); at(e); SH.At = 1; clearTimeout(SH.closeT); kick(); });
  const up = e => {
    if (!down) return;
    const tap = !down.moved && Date.now() - down.t < 400;
    down = null; SH.edge = 0;
    if (tap) pullOut(Math.round(SH.ft));
    if (e.pointerType !== "mouse") SH.closeT = setTimeout(() => { SH.At = 0; kick(); }, 1600);
    kick();
  };
  sh.addEventListener("pointerup", up);
  sh.addEventListener("pointercancel", e => { down = null; SH.edge = 0; SH.closeT = setTimeout(() => { SH.At = 0; kick(); }, 1200); kick(); });
  // su iPhone/iPad il dito sullo scaffale sfoglia i dischi e non fa scorrere la pagina
  sh.addEventListener("touchmove", e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  sh.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") { SH.At = 0; kick(); } });
  sh.addEventListener("wheel", e => { const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0; if (!dx) return; e.preventDefault(); SH.s = Math.max(0, Math.min(SH.max, SH.s + dx)); SH.ft = Math.max(0, Math.min(cur.length - 1, (SH.x - SH.pad + SH.s) / SH.d - .5)); kick(); }, { passive: false });
  sh.addEventListener("keydown", e => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); focusShelf(Math.round(SH.ft) + (e.key === "ArrowLeft" ? -1 : 1)); }
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pullOut(Math.round(SH.ft)); }
  });
  sh.addEventListener("blur", () => { SH.At = 0; kick(); });
  addEventListener("resize", () => { if (view === "shelf") { measure(); kick(); } });
}

// ---- scheda del disco: si apre da tutte le viste ----
let pullTab = "tutto", pulled = null;
function pullOut(x) {
  const a = typeof x === "number" ? cur[x] : x; if (!a) return;
  const keepTab = pulled && !$("#pull").hidden ? pullTab : "tutto";
  pulled = a; pullTab = keepTab;
  const tags = [a.wish ? "Nella lista dei desideri" : "", a.year, ...a.genres.split(", "), ...a.styles.split(", ").slice(0, 2)].filter(Boolean);
  $("#pull").innerHTML = `<div class="pcard" style="${col(a)}">
    <button class="x pclose" id="pX" aria-label="Chiudi">✕</button>
    <div class="pleft">${rec(a).replace('class="rec"', 'class="rec precord"')}<small class="pnum">N° ${num(a.n)}</small><h2>${esc(a.title)}</h2><p>${esc(a.artist)}</p><div class="tags">${tags.map(t => `<span>${esc(t)}</span>`).join("")}</div>
      <div class="pact"><button class="playbtn" id="pDz" aria-label="Riproduci su ${esc((PLAYERS[S.player] || PLAYERS.deezer).name)}"><span class="pico"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l10.5-6.5z"/></svg></span>Riproduci</button><button class="btn" id="pA4"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z"/></svg><span class="lg">Scarica </span>PDF A4</button>${window.CAT?.tools?.(a) || ""}</div></div>
    <div class="pnav"><button class="nav" id="pPrev" aria-label="Disco precedente">‹</button><span id="pPos"></span><button class="nav" id="pNext" aria-label="Disco successivo">›</button></div>
    <div class="pright">
      <div class="ptabs" role="tablist">${[["tutto","Tutto"],["brani","Brani"],["edizione","Edizione"],["storia","Storia"]].map(([k,l]) => `<button role="tab" data-t="${k}">${l}</button>`).join("")}</div>
      <div class="pbody" id="pbody"></div>
    </div></div>`;
  $("#pull").hidden = false;
  document.body.classList.add("noscroll");
  if (location.hash.slice(1) !== a.id) history.replaceState(null, "", "#" + a.id);
  pullTabs();
  const list = cur.includes(a) ? cur : D, i = list.indexOf(a);
  $("#pPos").textContent = `${i + 1} di ${list.length}`;
  $("#pPrev").disabled = i <= 0; $("#pNext").disabled = i >= list.length - 1;
  // lo scaffale e lo sfoglia seguono il disco aperto
  if (list === cur) { if (view === "shelf") { SH.ft = i; SH.At = 0; kick(); } if (view === "flow") goFlow(i, false); }
  if (!pullOut.keepFocus) $("#pX").focus({ preventScroll: true });
}
function pullStep(d) {
  if (!pulled) return;
  const list = cur.includes(pulled) ? cur : D, i = list.indexOf(pulled) + d;
  if (i < 0 || i >= list.length) return;
  pullOut.keepFocus = true; pullOut(list[i]); pullOut.keepFocus = false;
  $("#pull .pcard").scrollTop = 0;
}
function pullTabs() {
  const a = pulled; if (!a) return;
  $("#pull").querySelectorAll(".ptabs button").forEach(b => b.setAttribute("aria-selected", b.dataset.t === pullTab));
  const fmt = [a.media, a.format, +a.discs > 1 ? a.discs + " dischi" : ""].filter(Boolean).join(" · ");
  const total = a.groups.reduce((m, g) => m + tot(g.tracks), 0);
  const brani = a.groups.map(g => `<div class="sd">${g.side ? `<h4>${esc(g.side)}${tot(g.tracks) ? `<span>${mmss(tot(g.tracks))}</span>` : ""}</h4>` : ""}${g.tracks.map(t => `<div class="t"><i>${esc(t[0])}</i><span>${esc(t[1])}</span><em>${mmss(t[2])}</em></div>`).join("")}</div>`).join("") || "<p class='pmut'>Scaletta non disponibile.</p>";
  const ediz = `<dl>${[["Etichetta", a.label], ["Catalogo", a.catno], ["Anno", a.year], ["Paese", a.country], ["Formato", fmt], ["Durata", mmss(total)], ["Barcode", a.barcode], ["Aggiunto il", a.added ? new Date(a.added).toLocaleDateString("it-IT") : ""], ["N° in collezione", num(a.n)]].filter(r => r[1]).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>${a.notes ? `<p class="pnotes"><b>Note</b> ${esc(a.notes)}</p>` : ""}`;
  const storia = (a.anecdote ? `<blockquote>${esc(a.anecdote)}</blockquote>` : "<p class='pmut'>Nessun aneddoto ancora per questo disco.</p>") + (a.credits.length ? `<p class="pmut pcred"><b>Musicisti</b> ${esc(a.credits.slice(0, 30).join(", "))}</p>` : "");
  $("#pbody").innerHTML = pullTab === "brani" ? brani : pullTab === "edizione" ? ediz : pullTab === "storia" ? storia
    : `${a.anecdote ? `<section class="psec"><h3>Lo sapevi?</h3><blockquote>${esc(a.anecdote)}</blockquote></section>` : ""}<section class="psec"><h3>Brani</h3>${brani}</section><section class="psec"><h3>Edizione</h3>${ediz}</section>${a.credits.length ? `<section class="psec"><h3>Musicisti</h3><p class="pmut">${esc(a.credits.slice(0, 30).join(", "))}</p></section>` : ""}`;
  $("#pbody").scrollTop = 0;
}
function closePull() {
  $("#pull").hidden = true; pulled = null; document.body.classList.remove("noscroll");
  if (location.hash.length > 1) history.replaceState(null, "", location.pathname + location.search);
  if (view === "shelf") $("#shelf").focus({ preventScroll: true });
}
$("#pull").addEventListener("click", e => {
  const t = e.target.closest(".ptabs button"); if (t) { pullTab = t.dataset.t; pullTabs(); return; }
  if (e.target.closest("#pDz")) { openDeezer(pulled, e.target.closest("#pDz")); return; }
  if (e.target.closest("#pA4")) { printPages([pulled], false, (pulled.artist + " - " + pulled.title).replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim()); return; }
  if (e.target.closest("#pPrev")) return pullStep(-1);
  if (e.target.closest("#pNext")) return pullStep(1);
  if (e.target.closest("#pX") || e.target === $("#pull")) closePull();
});
// scorrimento col dito tra un disco e l'altro
{
  let sx = 0, sy = 0, st = 0;
  $("#pull").addEventListener("touchstart", e => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = Date.now(); }, { passive: true });
  $("#pull").addEventListener("touchend", e => {
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (Date.now() - st < 600 && Math.abs(dx) > 70 && Math.abs(dy) < 45 && !e.target.closest(".ptabs")) pullStep(dx < 0 ? 1 : -1);
  }, { passive: true });
}
addEventListener("keydown", e => {
  if ($("#pull").hidden || $("#mdl")) return;
  if (e.key === "Escape") closePull();
  if (e.key === "ArrowLeft") { e.preventDefault(); pullStep(-1); }
  if (e.key === "ArrowRight") { e.preventDefault(); pullStep(1); }
});

// un solo pulsante per la vista: mostra quella scelta e apre la tendina con le altre
function syncViewMenu() {
  const on = document.querySelector(`.vmenu button[aria-pressed="true"]`) || $("#vFlow");
  $("#vMenuIco").innerHTML = on.querySelector("svg")?.outerHTML || "";
  $("#vMenuTxt").textContent = on.textContent.trim();
}
const vOpen = o => { document.querySelector(".vwrap").classList.toggle("open", o); $("#vMenu").setAttribute("aria-expanded", o); };
$("#vMenu").onclick = e => { e.stopPropagation(); vOpen(!document.querySelector(".vwrap").classList.contains("open")); };
document.querySelector(".vmenu").addEventListener("click", () => setTimeout(() => { vOpen(false); syncViewMenu(); }, 0));
document.addEventListener("click", e => { if (!e.target.closest(".vwrap")) vOpen(false); });
function setView(v) {
  view = v; S.view = v;
  $("#vGrid").setAttribute("aria-pressed", v === "grid");
  $("#vList").setAttribute("aria-pressed", v === "list");
  $("#vFlow").setAttribute("aria-pressed", v === "flow");
  $("#vShelf").setAttribute("aria-pressed", v === "shelf");
  $("#grid").hidden = v === "flow" || v === "shelf";
  $("#grid").classList.toggle("list", v === "list");
  $("#flow").hidden = v !== "flow";
  $("#shelfv").hidden = v !== "shelf";
  if (v === "flow") drawFlow();
  if (v === "shelf") requestAnimationFrame(drawShelf);
  if ((v === "grid" || v === "list") && gridDirty) drawGrid();
  syncViewMenu();
  applyS();
}

// griglia ed elenco: disegnati solo quando si vedono, e a blocchi mentre si scorre
// (con migliaia di dischi disegnarli tutti insieme bloccava la pagina per secondi)
let gridDirty = true, gridShown = 0, gridIO = null;
const cardHTML = a => `<button class="card" data-id="${esc(a.id)}">${rec(a)}<div class="ct"><h3>${esc(a.title)}</h3><p>${esc(a.artist)}${a.year?" · "+esc(a.year):""}${+a.discs>1?`<span class="badge">${esc(a.discs)} LP</span>`:""}</p></div><span class="yr">${esc(a.year)}</span></button>`;
function moreGrid(n) {
  const g = $("#grid"), r = cur, end = Math.min(r.length, gridShown + n);
  g.querySelector(".gmore")?.remove();
  g.insertAdjacentHTML("beforeend", r.slice(gridShown, end).map(cardHTML).join(""));
  const start = gridShown; gridShown = end;
  if (io && S.anim && !matchMedia("(prefers-reduced-motion: reduce)").matches && start < 60) [...g.children].slice(start).forEach((c, i) => { c.classList.add("reveal"); c.style.transitionDelay = (i % 6) * 40 + "ms"; io.observe(c); });
  if (gridShown < r.length) {
    g.insertAdjacentHTML("beforeend", `<div class="gmore" style="grid-column:1/-1;height:1px"></div>`);
    gridIO = gridIO || ("IntersectionObserver" in window ? new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) moreGrid(180); }, { rootMargin: "1200px 0px" }) : null);
    if (gridIO) gridIO.observe(g.querySelector(".gmore")); else moreGrid(r.length);
  }
}
function drawGrid() {
  gridDirty = false; gridShown = 0;
  const g = $("#grid"), r = cur;
  if (gridIO) gridIO.disconnect();
  if (!r.length) {
    g.innerHTML = mode === "wish" && !wishes().length ? `<div class="empty-state" style="grid-column:1/-1"><h2>La lista dei desideri è vuota</h2><p>Segna qui i dischi che vuoi comprare: quando li prendi, un tocco e passano nella collezione.</p>${window.CAT?.canEdit?.() ? `<div class="mact"><button class="btn" data-act="add">＋ Aggiungi un desiderio</button></div>` : ""}</div>` : `<p class="empty">Nessun disco trovato.</p>`;
    return;
  }
  g.innerHTML = "";
  moreGrid(120);
}
function list() {
  const q = $("#q").value.trim().toLowerCase(), s = $("#sort").value;
  let r = D.filter(a => !!a.wish === (mode === "wish") && (!genre || (genre === CHECK ? toCheck(a) : genre.startsWith(CAT_P) ? listCat(a) === genre.slice(1) : a.genres.includes(genre))) &&
    (!q || (a.artist+" "+a.title+" "+a.groups.map(x=>x.tracks.map(t=>t[1]).join(" ")).join(" ")).toLowerCase().includes(q)));
  if (s === "year") r = [...r].sort((a,b)=>(a.year||"9999").localeCompare(b.year||"9999"));
  if (s === "added") r = [...r].sort((a,b)=>b.added.localeCompare(a.added));
  cur = r;
  const tot0 = mode === "wish" ? wishes().length : coll().length;
  $("#count").textContent = r.length === tot0 ? "" : `${r.length} dischi trovati`;
  if (view === "flow") drawFlow();
  if (view === "shelf") drawShelf();
  gridDirty = true;
  if (view === "grid" || view === "list") drawGrid();
}
// comparsa delle copertine mentre si scorre
const io = "IntersectionObserver" in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -40px 0px" }) : null;
let revealed = false;
function reveal() {
  if (revealed) return; revealed = true;
  if (!io || !S.anim || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  [...$("#grid").children].forEach((c, i) => { c.classList.add("reveal"); c.style.transitionDelay = (i % 6) * 40 + "ms"; io.observe(c); });
}

// una pagina A4
// lettera dell'artista: serve da segnalibro nel raccoglitore (i numeri cambierebbero a ogni disco nuovo)
const initial = a => { const s = (a.artist || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/^(the|i|il|la|le|gli|lo)\s+/i, "").trim(); const c = s.charAt(0).toUpperCase(); return /[A-Z]/.test(c) ? c : "#"; };
function page(a) {
  const n = ntr(a);
  const cls = (n > 60 ? " xdense" : n > 26 ? " dense" : n <= 14 ? " airy" : "") + (a.title.length > 34 ? " long" : "");
  const fmt = [a.media, a.format, +a.discs > 1 ? a.discs + " dischi" : ""].filter(Boolean).join(" · ");
  const total = a.groups.reduce((m,g)=>m+tot(g.tracks),0);
  const facts = [["Anno",a.year],["Paese",a.country],["Formato",fmt],["Genere",[a.genres,a.styles].filter(Boolean).join(" · ")],["Etichetta",a.label],["Catalogo",a.catno],["Durata",mmss(total)],["Brani",n||""],["Barcode",a.barcode]].filter(r=>r[1]);
  const sideHead = g => {
    if (!g.side) return "";
    const m = g.side.match(/^Lato (\w+)$/);
    return `<h4><i>${esc(m ? m[1] : g.side.replace(/\D/g,"") || "•")}</i><b>${esc(g.side)}</b><span>${mmss(tot(g.tracks))}</span></h4>`;
  };
  return `<article class="page${cls}" style="${col(a)}">
    <div class="band">
      <span class="num">${esc(initial(a))}</span>
      <p class="artist">${esc(a.artist)}</p>
      <h2>${esc(a.title)}</h2>
    </div>
    <div class="rec"><div class="disc"></div><div class="cov">${img(a)}</div></div>
    <div class="facts">${facts.map(([k,v])=>`<div><span>${k}</span><b>${esc(v)}</b></div>`).join("")}</div>
    <div class="tl">${a.groups.map(g=>`<div class="side${g.side?"":" plain"}">${sideHead(g)}${g.tracks.map(t=>`<div class="tr"><i>${esc(t[0])}</i><span>${esc(t[1])}</span><em>${mmss(t[2])}</em></div>`).join("")}</div>`).join("") || "<p>Scaletta non disponibile.</p>"}</div>
    ${a.anecdote?`<div class="story"><b>Lo sapevi?</b>${esc(a.anecdote)}</div>`:""}
    ${a.credits.length && n < 40 ?`<div class="credits"><b>Musicisti</b> · ${esc(a.credits.slice(0,22).join(" · "))}${a.credits.length>22?" …":""}</div>`:""}
    <div class="foot"><span><svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" fill="#1a1714"/><circle cx="16" cy="16" r="5" fill="#ff5a36"/><circle cx="16" cy="16" r="1.2" fill="#fbf8f3"/></svg>Catalogo dischi</span><span>${a.discogs?"Discogs "+esc(a.discogs):""}</span></div>
  </article>`;
}

function show(id) {
  const a = D.find(x => x.id === id);
  if (!a) return home();
  pullOut(a);
}
// la pagina A4 si rimpicciolisce per stare nello schermo (telefono, iPad in verticale)
function scaleSheet() {
  const w = $(".sheetwrap"), pg = w && w.querySelector(".page"); if (!pg) return;
  pg.style.transform = ""; pg.style.marginBottom = "";
  const avail = w.clientWidth - 48, s = Math.min(1, avail / pg.offsetWidth);
  if (s < 1) { pg.style.transform = `scale(${s})`; pg.style.marginLeft = "0"; pg.style.marginBottom = `${-(1 - s) * pg.offsetHeight + 28}px`; }
  else pg.style.marginLeft = "";
}
addEventListener("resize", () => { if (!$("#detail").hidden) scaleSheet(); });
function home() { if (!$("#pull").hidden) closePull(); }

// se una pagina non ci sta, la stringe finché entra
function fit(pg) {
  const over = () => pg.scrollHeight > pg.clientHeight + 1;
  const steps = [() => pg.classList.add("dense"), () => pg.classList.add("xdense"), () => pg.querySelector(".credits")?.remove()];
  for (const st of steps) { if (!over()) return; st(); }
  let f = 6.8;
  while (over() && f > 5) { f -= .3; pg.style.fontSize = f + "pt"; }
}
// indice: riempie ogni pagina e passa alla successiva quello che non ci sta
function paginateIndex(first) {
  let pg = first;
  while (pg) {
    const ol = pg.querySelector("ol");
    if (ol.scrollWidth <= ol.clientWidth + 1) break;
    const next = document.createElement("article");
    next.className = "page index-page"; next.innerHTML = "<ol></ol>";
    pg.after(next);
    const nol = next.querySelector("ol");
    while (ol.scrollWidth > ol.clientWidth + 1 && ol.lastElementChild) nol.prepend(ol.lastElementChild);
    pg = next;
  }
}
// librerie per creare il PDF, caricate solo quando servono
const loadJS = src => new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Serve internet per creare il PDF.")); document.head.append(s); });
let pdfLibs = null;
const getPdfLibs = () => pdfLibs || (pdfLibs = Promise.all([
  loadJS("https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"),
  loadJS("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"),
]).catch(e => { pdfLibs = null; throw e; }));
// le copertine passano dal nostro server, così possono finire dentro il PDF
const viaProxy = src => {
  const api = (window.CATALOGO_API || "").replace(/\/+$/, "");
  return api && /^https:\/\//.test(src) && !src.startsWith(api) && !src.startsWith(location.origin) ? api + "/api/img?u=" + encodeURIComponent(src) : src;
};
let pdfBusy = false;
// "Ascolta su Deezer": trovo l'album su Deezer e lo apro (sull'iPad si apre l'app Deezer)
const dzCache = {};
const nrm = s => (s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\(.*?\)|\[.*?\]/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const overlap = (x, y) => { const A = new Set(nrm(x).split(" ").filter(Boolean)), B = new Set(nrm(y).split(" ").filter(Boolean)); if (!A.size || !B.size) return 0; let n = 0; A.forEach(w => B.has(w) && n++); return n / Math.min(A.size, B.size); };
// app per Mac e Windows: i link esterni si aprono nel browser (o nell'app di musica), i PDF si salvano con la finestra "Salva"
const TAURI = window.__TAURI__ || null;
const openExt = url => { try { if (TAURI?.opener?.openUrl) return TAURI.opener.openUrl(url); } catch {} return window.open(url, "_blank") || (location.href = url); };
async function savePdf(pdf, file) {
  if (TAURI?.dialog?.save && TAURI?.fs?.writeFile) {
    const path = await TAURI.dialog.save({ defaultPath: file, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (!path) return false;
    await TAURI.fs.writeFile(path, new Uint8Array(pdf.output("arraybuffer")));
    return true;
  }
  pdf.save(file); return true;
}
// elenco in Excel: si apre uguale su Mac (Numbers o Excel) e Windows, accenti compresi
async function exportExcel(arr) {
  pdfMsg("Preparo il file Excel…");
  try {
    if (!window.XLSX) await new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"; s.onload = res; s.onerror = () => rej(new Error("serve internet")); document.head.append(s); });
    const rows = [...arr].sort((a, b) => (a.artist || "").localeCompare(b.artist || "", "it", { sensitivity: "base" }) || (a.year || "").localeCompare(b.year || "") || (a.title || "").localeCompare(b.title || "", "it"))
      .map(a => ({ Artista: a.artist || "", Titolo: a.title || "", Anno: /^\d{4}$/.test(a.year || "") ? +a.year : (a.year || "") }));
    const ws = XLSX.utils.json_to_sheet(rows, { header: ["Artista", "Titolo", "Anno"] });
    ws["!cols"] = [{ wch: Math.min(40, Math.max(12, ...rows.map(r => r.Artista.length))) }, { wch: Math.min(60, Math.max(12, ...rows.map(r => r.Titolo.length))) }, { wch: 6 }];
    ws["!autofilter"] = { ref: ws["!ref"] };
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Dischi");
    const who = (window.CAT?.owner?.name || "Catalogo").replace(/[^\p{L}\p{N} ._-]+/gu, " ").trim();
    const file = `Elenco dischi ${who} ${new Date().toISOString().slice(0, 10)}.xlsx`;
    if (TAURI?.dialog?.save && TAURI?.fs?.writeFile) {
      const path = await TAURI.dialog.save({ defaultPath: file, filters: [{ name: "Excel", extensions: ["xlsx"] }] });
      if (path) await TAURI.fs.writeFile(path, new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" })));
    } else XLSX.writeFile(wb, file);
    pdfMsg(`Excel pronto: ${rows.length} dischi.`, true);
  } catch (e) { pdfMsg("Non sono riuscito a creare il file Excel: " + e.message, true); }
}
// se l'app non si è aperta: avviso con un link, senza far cambiare pagina al catalogo
function playFallback(name, url) {
  let b = document.getElementById("playfb");
  if (!b) { b = document.createElement("div"); b.id = "playfb"; document.body.append(b); }
  b.innerHTML = `${esc(name)} non si è aperto? <a href="${esc(url)}" target="_blank" rel="noopener">Apri nel browser</a> <button type="button" aria-label="Chiudi">×</button>`;
  b.className = "on"; b.querySelector("button").onclick = () => b.className = "";
  clearTimeout(b._h); b._h = setTimeout(() => b.className = "", 8000);
}
const PLAYERS = {
  deezer: { name: "Deezer", search: q => "https://www.deezer.com/search/" + encodeURIComponent(q), src: "Deezer", album: id => "https://www.deezer.com/album/" + id, app: u => u.replace(/^https:\/\//, "deezer://") },
  apple: { name: "Apple Music", search: q => "https://music.apple.com/it/search?term=" + encodeURIComponent(q), src: "iTunes", album: id => "https://music.apple.com/it/album/" + id, app: u => u.replace(/^https:\/\//, "music://") },
  spotify: { name: "Spotify", search: q => "https://open.spotify.com/search/" + encodeURIComponent(q), app: u => "spotify:search:" + decodeURIComponent(u.split("/search/")[1] || "") },
  amazon: { name: "Amazon Music", search: q => "https://music.amazon.it/search/" + encodeURIComponent(q) },
  youtube: { name: "YouTube Music", search: q => "https://music.youtube.com/search?q=" + encodeURIComponent(q) },
  tidal: { name: "Tidal", search: q => "https://listen.tidal.com/search?q=" + encodeURIComponent(q) },
};
// Deezer e Apple Music: trovo l'album esatto; per le altre app apro la ricerca già scritta con artista e titolo
async function openDeezer(a, btn) {
  const P = PLAYERS[S.player] || PLAYERS.deezer;
  const q = ((a.artist || "").replace(/^Artisti vari$/i, "") + " " + (a.title || "")).trim();
  const key = S.player + "|" + a.id;
  let url = dzCache[key];
  if (!url && !P.src) url = P.search(q);
  // su iPad e telefono apro direttamente l'app (con il suo indirizzo speciale): così non finisce in una pagina di Safari
  const mobile = matchMedia("(hover: none)").matches && P.app;
  // sul computer la finestra si apre subito (altrimenti il browser la blocca), poi le do l'indirizzo giusto
  const w = url || mobile || TAURI ? null : window.open("about:blank", "_blank");
  if (!url) {
    if (btn) btn.classList.add("busy");
    try {
      const api = (window.CATALOGO_API || "").replace(/\/+$/, "");
      const res = await (await fetch(api + "/api/covers?q=" + encodeURIComponent(q))).json();
      const hit = res.filter(r => r.src === P.src).map(r => ({ r, s: overlap(a.title, r.title) * 2 + (a.artist && !/^Artisti vari$/i.test(a.artist) ? overlap(a.artist, r.artist) : 1) }))
        .filter(x => x.s >= 2).sort((x, y) => y.s - x.s)[0];
      if (hit) url = P.album(hit.r.id.slice(2));
    } catch {}
    if (btn) btn.classList.remove("busy");
    url = url || P.search(q);
  }
  dzCache[key] = url;
  if (mobile) {
    // apro l'app con il suo indirizzo speciale: la pagina del catalogo resta dov'è
    // (prima, se l'app tardava, il catalogo stesso passava alla pagina web di Deezer e riaprendolo ricompariva Deezer)
    location.href = P.app(url);
    const t = setTimeout(() => { if (!document.hidden) playFallback(P.name, url); }, 2500);
    document.addEventListener("visibilitychange", () => clearTimeout(t), { once: true });
    return;
  }
  if (TAURI) { const app = P.app ? P.app(url) : url; Promise.resolve(openExt(app)).catch(() => openExt(url)); return; }
  if (w) w.location.href = url; else window.open(url, "_blank") || (location.href = url);
}
function pdfMsg(t, done) {
  let b = document.getElementById("pdfbar");
  if (!b) { b = document.createElement("div"); b.id = "pdfbar"; document.body.append(b); }
  b.textContent = t; b.className = "on";
  clearTimeout(b._h); if (done) b._h = setTimeout(() => b.className = "", 6000);
}
// impronta di un disco: se cambia qualcosa che si vede sulla pagina, la pagina va rifatta
const PAGE_V = "p3";
function pageHash(a) {
  const s = PAGE_V + JSON.stringify([a.artist, a.title, a.year, a.country, a.media, a.format, a.discs, a.genres, a.styles, a.label, a.catno, a.barcode, a.cover, a.anecdote, a.credits, a.groups, a.discogs]);
  let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + s.length.toString(36);
}
const canCache = () => !!(window.CAT?.owner?.mine && window.CAT?.api);
const coverPage = arr => `<article class="page cover-page"><div class="big"><div class="disc" style="--lbl:#ff5a36;position:relative"></div></div><div></div><div><h1>Catalogo<br><em>dischi</em></h1><p>${arr.length} dischi · ${new Set(arr.map(x => x.artist)).size} artisti · aggiornato al ${new Date().toLocaleDateString("it-IT")}</p></div></article>`;
const indexPage = arr => { let last = ""; return `<article class="page index-page"><h2>Indice</h2><ol>${arr.map(a => { const l = initial(a), show = l !== last; last = l; return `<li><span>${show ? esc(l) : ""}</span><div><b>${esc(a.artist)}</b> — ${esc(a.title)}</div></li>`; }).join("")}</ol></article>`; };
// prepara le pagine nascoste, pronte da fotografare
async function stagePages(html, albumsFit) {
  const pr = $("#print");
  pr.innerHTML = html.replace(/ onerror="[^"]*"/g, "");
  pr.classList.add("measure", "pdfing");
  const imgs = [...pr.querySelectorAll("img")];
  imgs.forEach(i => { i.removeAttribute("onerror"); i.loading = "eager"; i.crossOrigin = "anonymous"; i.src = viaProxy(i.getAttribute("src")); });
  await Promise.all([document.fonts?.ready, ...imgs.map(i => i.complete ? 0 : new Promise(r => { i.addEventListener("load", r); i.addEventListener("error", () => { try { window.coverFail(i); } catch { i.style.visibility = "hidden"; } r(); }); }))]);
  const idx = pr.querySelector(".index-page"); if (idx) paginateIndex(idx);
  if (albumsFit) pr.querySelectorAll(".page:not(.cover-page):not(.index-page)").forEach(fit);
  return [...pr.querySelectorAll(".page")];
}
function unstage() { const pr = $("#print"); pr.classList.remove("measure", "pdfing"); pr.innerHTML = ""; }
async function shoot(el) {
  const c = await window.html2canvas(el, { scale: Math.min(2, Math.max(1.5, devicePixelRatio || 1)), useCORS: true, logging: false,
    onclone: d => { try { d.defaultView.coverFail = () => {}; d.querySelectorAll("[onerror]").forEach(x => x.removeAttribute("onerror")); } catch {} },
    backgroundColor: getComputedStyle(el).backgroundColor || "#fbf8f3" });
  const u = c.toDataURL("image/jpeg", .86); c.width = c.height = 0; return u;
}
const blobToURL = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
async function cachedPage(id) {
  const api = (window.CATALOGO_API || "").replace(/\/+$/, "");
  const tok = (() => { try { return JSON.parse(localStorage.getItem("sessione")); } catch { return null; } })();
  const r = await fetch(api + "/api/pages/" + encodeURIComponent(id), { headers: tok ? { Authorization: "Bearer " + tok } : {} });
  if (!r.ok) return null;
  return blobToURL(await r.blob());
}
// pagina di un disco: dall'archivio se è già pronta, altrimenti la creo e la salvo sul server
async function albumImage(a, cache) {
  const h = pageHash(a);
  if (cache && cache[a.id]?.hash === h) { const u = await cachedPage(a.id).catch(() => null); if (u) return { u, h }; }
  const [el] = await stagePages(page(a), true);
  const u = await shoot(el); unstage();
  if (canCache()) window.CAT.api("/api/pages/" + encodeURIComponent(a.id), { method: "PUT", body: { hash: h, jpg: u } }).then(() => { if (cache) cache[a.id] = { hash: h, printed: cache[a.id]?.printed || "" }; }).catch(() => {});
  return { u, h };
}
async function pageCache() {
  if (!canCache()) return null;
  try { const m = {}; for (const r of await window.CAT.api("/api/pages")) m[r.id] = r; return m; } catch { return null; }
}
// what: "all" (copertina, indice e tutti i dischi) · "sel" (dischi indicati) · "new" (solo pagine nuove o cambiate) · "index" (copertina e indice)
async function printPages(arr, what, name) {
  if (typeof what === "boolean") what = what ? "all" : "sel";
  if (pdfBusy) return;
  pdfBusy = true; try { openP(false); } catch {}
  pdfMsg("Preparo il PDF…");
  try {
    await getPdfLibs();
    const cache = await pageCache();
    let albums = what === "index" ? [] : arr;
    if (what === "new") {
      if (!cache) throw new Error("serve essere entrati con il proprio account.");
      albums = arr.filter(a => cache[a.id]?.printed !== pageHash(a));
      if (!albums.length) { pdfMsg("Nessuna pagina nuova da stampare: il raccoglitore è aggiornato.", true); pdfBusy = false; return; }
    }
    const pdf = new window.jspdf.jsPDF({ unit: "mm", format: "a4", compress: true });
    let count = 0;
    const add = u => { if (count++) pdf.addPage(); pdf.addImage(u, "JPEG", 0, 0, 210, 297, undefined, "FAST"); };
    if (what === "all" || what === "index") {
      const els = await stagePages(coverPage(coll()) + indexPage(coll()), false);
      for (const el of els) { pdfMsg(`Creo copertina e indice…`); add(await shoot(el)); }
      unstage();
    }
    const done = [];
    for (let i = 0; i < albums.length; i++) {
      pdfMsg(`Creo il PDF: disco ${i + 1} di ${albums.length}…`);
      const { u, h } = await albumImage(albums[i], cache);
      add(u); done.push({ id: albums[i].id, hash: h });
      await new Promise(r => setTimeout(r, 0));
    }
    const day = new Date().toISOString().slice(0, 10);
    const file = (name || { all: "Catalogo dischi", sel: "Catalogo dischi - selezione", new: "Pagine nuove", index: "Indice aggiornato" }[what]) + " " + day + ".pdf";
    if (!(await savePdf(pdf, file))) { pdfMsg("PDF non salvato.", true); pdfBusy = false; unstage(); return; }
    // le pagine messe in un PDF completo o "nuove" le considero stampate (per il raccoglitore)
    if ((what === "all" || what === "new") && canCache() && done.length) window.CAT.api("/api/pages-printed", { method: "POST", body: { items: done } }).catch(() => {});
    pdfMsg("PDF pronto: " + file, true);
  } catch (e) { pdfMsg("Non sono riuscito a creare il PDF: " + e.message, true); }
  unstage();
  pdfBusy = false;
}
// dopo aver salvato un disco preparo subito la sua pagina e la metto sul server
let bgQ = Promise.resolve();
function preparePage(a) {
  if (!a || a.wish || !canCache()) return;
  bgQ = bgQ.then(async () => {
    if (pdfBusy) return;
    try { await getPdfLibs(); const full = D.find(x => x.id === a.id) || a; await albumImage(full, null); } catch {}
  });
}
window.printPages = printPages; window.fitPage = fit;

let qT = 0;
$("#q").oninput = () => { clearTimeout(qT); qT = setTimeout(list, D.length > 800 ? 220 : 60); };
$("#sort").onchange = list;
$("#grid").onclick = e => { const c = e.target.closest(".card"); if (c) location.hash = c.dataset.id; };
$("#home").onclick = () => { location.hash = ""; };
$("#printAll").onclick = () => printPages(coll(), "all");
$("#xlsAll").onclick = () => exportExcel(coll());
$("#showCheck").onclick = () => { genre = CHECK; openP(false); drawChips(); list(); $("#viewbar").scrollIntoView({ behavior: "smooth", block: "start" }); };
$("#printNew").onclick = () => printPages(coll(), "new");
$("#printIdx").onclick = () => printPages(coll(), "index");
addEventListener("hashchange", () => location.hash.length > 1 ? show(decodeURIComponent(location.hash.slice(1))) : home());
$("#printFilt").onclick = () => { if (!cur.length) return; printPages(cur, mode === "coll" && cur.length === coll().length); };
$("#vGrid").onclick = () => setView("grid");
$("#vList").onclick = () => setView("list");
// pannello impostazioni
// impostazioni divise in schede: su computer e iPad in orizzontale una finestra al centro, sul telefono un pannello
const PTABS = [
  ["account", "Account", s => s.id === "acct" || /Invita/.test(s.textContent)],
  ["coll", "Collezione", s => /La collezione|Catalogo in PDF|Riproduci con|Elenco in Excel/.test(s.querySelector("h3")?.textContent || "")],
  ["look", "Aspetto", s => /Vista all'apertura|Grandezza|Testi|Tema|Colore|Effetti/.test(s.querySelector("h3")?.textContent || "")],
  ["kiosk", "Vetrina e iPad", s => /vetrina|iPad/i.test(s.querySelector("h3")?.textContent || "")],
  ["users", "Utenti", s => s.id === "usersSec"],
];
let pTab = "account";
window.CAT = window.CAT || {}; window.CAT.layoutPanel = () => layoutPanel();
window.CAT.showTab = k => { pTab = k; layoutPanel(); $("#panel").scrollTop = 0; const b = $("#panel .pbody"); if (b) b.scrollTop = 0; };
function layoutPanel() {
  const P = $("#panel");
  const nc = D.filter(a => !!a.wish === (mode === "wish") && toCheck(a)).length;
  $("#showCheck").textContent = nc ? `⚠ Dischi da controllare (${nc}): mostrali` : "Nessun disco da controllare";
  $("#showCheck").disabled = !nc;
  let nav = P.querySelector(".ptabs");
  if (!nav) {
    nav = document.createElement("nav"); nav.className = "ptabs";
    nav.innerHTML = PTABS.map(([k, t]) => `<button type="button" data-tab="${k}">${t}</button>`).join("");
    P.querySelector(".phead").after(nav);
    nav.onclick = e => { const b = e.target.closest("[data-tab]"); if (b) { pTab = b.dataset.tab; if (pTab === "users") window.CAT?.drawUsers?.(); layoutPanel(); P.scrollTop = 0; } };
    const body = document.createElement("div"); body.className = "pbody"; nav.after(body);
  }
  const body = P.querySelector(".pbody");
  P.querySelectorAll(":scope > section").forEach(s => body.append(s));   // anche la sezione Account aggiunta dopo
  // la scheda Utenti c'è solo per l'amministratore
  const hasUsers = !!body.querySelector("#usersSec, :scope > #usersSec") || !!P.querySelector("#usersSec");
  nav.querySelector('[data-tab="users"]').hidden = !hasUsers;
  if (pTab === "users" && !hasUsers) pTab = "account";
  body.querySelectorAll(":scope > section").forEach(s => { const t = PTABS.find(([k, , f]) => k === "users" ? s.id === "usersSec" : f(s) && s.id !== "usersSec"); s.dataset.tab = t ? t[0] : "coll"; s.hidden = s.dataset.tab !== pTab; });
  nav.querySelectorAll("[data-tab]").forEach(b => b.setAttribute("aria-pressed", b.dataset.tab === pTab));
}
const openP = o => { if (o) { window.CAT?.drawUsers?.(); layoutPanel(); } $("#panel").hidden = $("#scrim").hidden = !o; $("#gear").setAttribute("aria-expanded", o); if (o) $("#closeP").focus(); };
$("#gear").onclick = () => openP(true);
$("#closeP").onclick = $("#scrim").onclick = () => openP(false);
addEventListener("keydown", e => { if (e.key === "Escape" && !$("#panel").hidden) openP(false); });
$("#panel").addEventListener("click", e => {
  const b = e.target.closest("[data-k] button"); if (!b) return;
  const k = b.closest("[data-k]").dataset.k;
  if (k === "start") { S.start = b.dataset.v; if (b.dataset.v !== "last" && !location.hash.slice(1)) setView(b.dataset.v); applyS(); return; }
  S[k] = b.dataset.v; applyS();
  if (k === "size" && view === "flow") drawFlow();
  if (view === "shelf") { measure(); kick(); }
});
$("#optVinyl").onchange = e => { S.vinyl = e.target.checked; applyS(); };
$("#optSpot").onchange = e => { S.spot = e.target.checked; applyS(); };
$("#optAnim").onchange = e => { S.anim = e.target.checked; applyS(); list(); };
$("#resetP").onclick = () => { S = { ...DEF }; applyS(); setView(S.view); list(); };
$("#vFlow").onclick = () => setView("flow");
$("#vFlow").onclick = () => setView("flow");
// aggancio al disco più vicino quando lo scorrimento si ferma (fatto a mano: l'aggancio del browser
// guardava i dischi già ruotati e non lasciava arrivare al centro gli ultimi)
let snapT = 0, flowTouch = false;
function flowSnapLater() {
  clearTimeout(snapT);
  snapT = setTimeout(() => {
    if (flowTouch || view !== "flow") return;
    const t = $("#track"), el = t.children[flowIdx]; if (!el) return;
    const want = el.offsetLeft - (t.clientWidth - el.offsetWidth) / 2;
    if (Math.abs(t.scrollLeft - want) > 2) goFlow(flowIdx);
  }, 160);
}
$("#track").addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(shape); flowSnapLater(); }, { passive: true });
$("#track").addEventListener("touchstart", () => { flowTouch = true; clearTimeout(snapT); }, { passive: true });
for (const ev of ["touchend", "touchcancel"]) $("#track").addEventListener(ev, () => { flowTouch = false; flowSnapLater(); }, { passive: true });
$("#track").onclick = e => { const c = e.target.closest(".fl"); if (!c) return; const i = +c.dataset.i; if (i === flowIdx) location.hash = c.dataset.id; else goFlow(i); };
$("#prev").onclick = () => goFlow(Math.max(0, flowIdx - 1));
$("#next").onclick = () => goFlow(Math.min(cur.length - 1, flowIdx + 1));
$("#scrub").oninput = e => goFlow(+e.target.value, false);
$("#track").onkeydown = e => {
  if (e.key === "ArrowLeft") { e.preventDefault(); $("#prev").click(); }
  if (e.key === "ArrowRight") { e.preventDefault(); $("#next").click(); }
  if (e.key === "Enter" && cur[flowIdx]) location.hash = cur[flowIdx].id;
};
addEventListener("keydown", e => { if (view === "flow" && $("#pull").hidden && !$("#flow").hidden && document.activeElement.tagName !== "INPUT" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); (e.key === "ArrowLeft" ? $("#prev") : $("#next")).click(); } });
// tocco sulla barra di ricerca: metto io il cursore nel campo, così su iPad si apre sempre la tastiera
$(".search").addEventListener("click", e => { if (e.target.id !== "q") $("#q").focus(); });
const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "");
// su iPad e telefono Safari allarga e stringe la sua barra mentre scorri: quello cambia solo l'altezza,
// e non deve far ridimensionare le copertine. Rifaccio la misura solo se cambia la larghezza (es. ruoti l'iPad)
let lastW = innerWidth;
const touchDev = matchMedia("(hover: none)").matches;
addEventListener("resize", () => {
  if (typing()) return;   // la tastiera che si apre cambia l'altezza: non rifaccio la pagina
  if (touchDev && innerWidth === lastW) return;
  lastW = innerWidth;
  if (view === "flow") { fitFlow(); goFlow(flowIdx, false); shape(); } });
$("#vShelf").onclick = () => setView("shelf");
$("#sprev").onclick = () => focusShelf(Math.round(SH.ft) - 1);
$("#snext").onclick = () => focusShelf(Math.round(SH.ft) + 1);
$("#optTab").onchange = e => { S.tab = e.target.checked; applyS(); };
$("#optLite").onchange = e => { S.lite = e.target.checked; applyS(); };
// ---- collegamento con il database (vedi admin.js) ----
function setData(arr) {
  arr.sort((a, b) => (a.artist||"").localeCompare(b.artist||"", "it", { sensitivity: "base" }) || (a.year||"9999").localeCompare(b.year||"9999") || (a.title||"").localeCompare(b.title||"", "it"));
  D.length = 0;
  arr.forEach((a, i) => { a.n = i + 1; a.groups ||= []; a.credits ||= []; for (const k of ["genres","styles","year","media","format","discs","label","catno","barcode","country","cover","anecdote","added","discogs"]) a[k] ??= ""; D.push(a); });
  if (genre && genre !== CHECK && !genre.startsWith(CAT_P) && !D.some(a => a.genres.includes(genre))) genre = "";
  refreshMeta(); drawChips(); list();
  if (location.hash.length > 1 && !$("#pull").hidden) pullOut(D.find(x => x.id === decodeURIComponent(location.hash.slice(1))));
}
window.CAT = Object.assign(window.CAT || {}, { preparePage, D, ORIG, setData, list, show, close: () => !$("#pull").hidden && closePull(), esc, img, rec, col, num, mmss, tot, $, rerenderShelf: () => view === "shelf" && drawShelf() });
Object.defineProperty(window.CAT, "mode", { get: () => mode, configurable: true });
Object.defineProperty(window.CAT, "view", { get: () => view, configurable: true });
Object.defineProperty(window.CAT, "all", { get: () => D, configurable: true });

// ---- collezione / lista dei desideri ----
function setMode(m) {
  mode = m; genre = "";
  if (!$("#pull").hidden) closePull();
  refreshMeta(); drawChips(); list();
}
$("#modes").onclick = e => { const b = e.target.closest("[data-m]"); if (b) setMode(b.dataset.m); };

// ---- cosa ascolto stasera? un disco a caso ----
function pickRandom() {
  const pool = cur.length ? cur : coll();
  if (!pool.length) return;
  if (!$("#panel").hidden) $("#closeP").click();
  const ov = document.createElement("div");
  ov.className = "rnd";
  ov.innerHTML = `<div class="rndbox"><p>Cosa ascolto stasera?</p><div class="rndrec"></div><h2 id="rndT">&nbsp;</h2><span id="rndA">&nbsp;</span></div>`;
  document.body.append(ov);
  const box = ov.querySelector(".rndrec"), pick = pool[Math.floor(Math.random() * pool.length)];
  let n = 0, delay = 60;
  const step = () => {
    if (!ov.isConnected) return;
    const a = n >= 14 ? pick : pool[Math.floor(Math.random() * pool.length)];
    box.innerHTML = rec(a); $("#rndT").textContent = a.title; $("#rndA").textContent = a.artist;
    if (n++ < 14) { delay *= 1.17; setTimeout(step, delay); }
    else { ov.classList.add("done"); setTimeout(() => { if (!ov.isConnected) return; ov.remove(); pullOut(pick); }, 1100); }
  };
  step();
  ov.onclick = () => { ov.remove(); };
}
$("#vRand").onclick = pickRandom;
$("#openRand").onclick = pickRandom;

// ---- statistiche ----
function showStats() {
  const C0 = coll();
  if (!$("#panel").hidden) $("#closeP").click();
  const count = (arr, key) => { const m = new Map(); for (const a of arr) for (const k of [].concat(key(a)).filter(Boolean)) m.set(k, (m.get(k) || 0) + 1); return [...m].sort((x, y) => y[1] - x[1]); };
  const bars = (rows, max = 10) => { const top = rows.slice(0, max), hi = Math.max(1, ...top.map(r => r[1])); return top.length ? top.map(([k, v]) => `<div class="sbar"><span class="bl">${esc(k)}</span><span class="sbt"><i style="width:${Math.max(3, v / hi * 100)}%"></i></span><b>${v}</b></div>`).join("") : "<p class='pmut'>Nessun dato.</p>"; };
  const secs = C0.reduce((m, a) => m + a.groups.reduce((x, g) => x + tot(g.tracks), 0), 0);
  const decades = count(C0, a => /^\d{4}$/.test(a.year) ? a.year.slice(0, 3) + "0" : "").sort((x, y) => x[0].localeCompare(y[0])).map(([k, v]) => ["Anni " + (k.slice(2) === "00" || k.slice(2) === "10" || k.slice(2) === "20" ? k : k.slice(2)), v]);
  const ov = document.createElement("div");
  ov.className = "mdl"; ov.id = "statsMdl";
  ov.innerHTML = `<div class="mbox wide" role="dialog" aria-modal="true"><div class="ehead"><h2>Statistiche${window.CAT?.owner && !window.CAT.owner.mine ? " · " + esc(window.CAT.owner.name) : ""}</h2><button class="x" data-close aria-label="Chiudi">✕</button></div>
    <div class="kpis">${[[C0.length, "dischi"], [new Set(C0.map(a => a.artist)).size, "artisti"], [C0.reduce((n, a) => n + ntr(a), 0).toLocaleString("it-IT"), "brani"], [Math.round(secs / 3600).toLocaleString("it-IT") + " h", "di musica"], [wishes().length, "desideri"]].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join("")}</div>
    <div class="sgrid">
      <section><h3>Generi</h3>${bars(count(C0, a => a.genres.split(", ")))}</section>
      <section><h3>Decenni (anno di questa edizione)</h3>${bars(decades, 12)}</section>
      <section><h3>Artisti con più dischi</h3>${bars(count(C0, a => a.artist))}</section>
      <section><h3>Supporto</h3>${bars(count(C0, a => a.media || "Non indicato"))}</section>
      <section><h3>Dischi aggiunti per anno</h3>${bars(count(C0, a => (a.added || "").slice(0, 4)).sort((x, y) => x[0].localeCompare(y[0])), 12)}</section>
      <section><h3>Etichette</h3>${bars(count(C0, a => (a.label || "").split(", ")[0]))}</section>
    </div></div>`;
  ov.addEventListener("click", e => { if (e.target === ov || e.target.closest("[data-close]")) ov.remove(); });
  document.body.append(ov);
}
$("#stats").onclick = showStats;
$("#stats").onkeydown = e => { if (e.key === "Enter") showStats(); };
$("#openStats").onclick = showStats;
addEventListener("keydown", e => { if (e.key === "Escape") $("#statsMdl")?.remove(); });

// ---- modalità vetrina: i dischi scorrono da soli ----
let K = null;
async function startKiosk() {
  if (!D.length || K) return;
  if (!$("#panel").hidden) $("#closeP").click();
  if (!$("#pull").hidden) closePull();
  document.body.classList.add("kiosk");
  K = { sp: +S.kspeed || 1, raf: 0, int: 0, wake: null, last: performance.now(), y: scrollY };
  try { K.wake = await navigator.wakeLock?.request("screen"); } catch {}
  try { const el = document.documentElement; (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el); } catch {}
  $("#khint").hidden = false; setTimeout(() => $("#khint") && ($("#khint").hidden = true), 3500);
  setTimeout(() => {
    if (!K) return;
    if (view === "shelf") { measure(); SH.ft = Math.round(SH.ft) || 0; tickShelf(); K.int = setInterval(tickShelf, 2600 / K.sp); }
    else if (view === "flow") { K.int = setInterval(() => goFlow(flowIdx >= cur.length - 1 ? 0 : flowIdx + 1, flowIdx < cur.length - 1), 4000 / K.sp); }
    else { scrollTo(0, $("#grid").offsetTop - 10); K.y = scrollY; K.last = performance.now(); K.raf = requestAnimationFrame(scrollStep); }
  }, 400);
  setTimeout(() => { addEventListener("pointerdown", stopKiosk, { capture: true, once: true }); addEventListener("keydown", stopKiosk, { capture: true, once: true }); }, 300);
}
function tickShelf() {
  const n = cur.length; if (!n) return;
  const i = Math.round(SH.ft) + 1 >= n ? 0 : Math.round(SH.ft) + 1;
  SH.ft = i; SH.At = 1;
  SH.s = Math.max(0, Math.min(SH.max, SH.pad + (i + .5) * SH.d - SH.W / 2));
  if (i === 0) SH.f = 0;
  SH.x = closedX(i + .5);
  kick();
}
function scrollStep(t) {
  if (!K) return;
  const dt = Math.min(100, t - K.last); K.last = t;
  K.y += dt * 0.028 * K.sp;
  const max = document.documentElement.scrollHeight - innerHeight;
  if (K.y >= max - 1) { K.y = $("#grid").offsetTop - 10; }
  scrollTo(0, K.y);
  K.raf = requestAnimationFrame(scrollStep);
}
function stopKiosk(e) {
  if (!K) return;
  e?.preventDefault?.(); e?.stopPropagation?.();
  cancelAnimationFrame(K.raf); clearInterval(K.int);
  try { K.wake?.release(); } catch {}
  try { if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch {}
  K = null; document.body.classList.remove("kiosk"); $("#khint").hidden = true;
  scrollTo(0, 0); // si torna alla pagina principale
  if (view === "shelf") { SH.At = 0; measure(); kick(); }
  // il tocco che chiude la vetrina non deve aprire un disco
  const block = ev => { ev.stopPropagation(); ev.preventDefault(); };
  addEventListener("click", block, { capture: true, once: true });
  setTimeout(() => removeEventListener("click", block, { capture: true }), 500);
}
$("#kioskGo").onclick = startKiosk;
// condivisione del link del sito (sempre l'indirizzo pulito, senza parti in più)
$("#shareApp").onclick = async () => {
  const url = "https://area30music.github.io/catalogo-dischi/";
  const text = "Ti mando il mio Catalogo dischi: crea il tuo account e cataloga i tuoi vinili.";
  try { if (navigator.share) { await navigator.share({ title: "Catalogo dischi", text, url }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(url); alertBox("Link copiato: " + url); } catch { alertBox(url); }
};
function alertBox(msg) { let t = document.getElementById("toast"); if (!t) { t = document.createElement("div"); t.id = "toast"; document.body.append(t); } t.textContent = msg; t.className = "on"; clearTimeout(t._h); t._h = setTimeout(() => t.className = "", 4000); }
// la X di Safari (uscita dallo schermo intero) chiude anche la vetrina
for (const ev of ["fullscreenchange", "webkitfullscreenchange"]) document.addEventListener(ev, () => {
  if (K && !(document.fullscreenElement || document.webkitFullscreenElement) && K.fs) stopKiosk();
  else if (K && (document.fullscreenElement || document.webkitFullscreenElement)) K.fs = true;
});
$("#vKiosk").onclick = startKiosk;
document.addEventListener("visibilitychange", async () => { if (K && document.visibilityState === "visible") { try { K.wake = await navigator.wakeLock?.request("screen"); } catch {} } });

applyS();
list();
setView(view);
if (location.hash.length > 1) show(decodeURIComponent(location.hash.slice(1)));

// web app offline
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("sw.js").then(r => r.update()).catch(()=>{});
}
// aggiornamento automatico: se è uscita una versione nuova del sito la carico subito
async function checkVersion() {
  if (!location.protocol.startsWith("http") || !window.APP_VERSION) return;
  try {
    const v = (await (await fetch("version.json?t=" + Date.now(), { cache: "no-store" })).json()).v;
    if (v && v !== window.APP_VERSION) {
      const k = "reload_" + v;
      if (sessionStorage.getItem(k)) return; // evito di ricaricare all'infinito
      sessionStorage.setItem(k, "1");
      const u = new URL(location.href); u.searchParams.set("v", v);
      location.replace(u.toString());
    }
  } catch {}
}
checkVersion();
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { checkVersion(); window.CAT?.refresh?.(); } });
})();
