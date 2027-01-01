// Catalogo dischi: accesso, profili, aggiunta e modifica dei dischi, importazione CSV.
// Parla con il server su Cloudflare indicato in config.js.
(function () {
"use strict";
const API = (window.CATALOGO_API || "").replace(/\/+$/, "");
const C = window.CAT;
if (!C) throw new Error("app.js non caricato: ricarica la pagina");
const $ = C.$, esc = C.esc;
const ls = { get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
// copia della collezione sul dispositivo (IndexedDB: nessun limite di 5 MB come il localStorage)
const idb = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => { try { const r = indexedDB.open("catalogo-dischi", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } }));
  const tx = (mode, fn) => open().then(db => new Promise((res, rej) => { const t = db.transaction("kv", mode); const q = fn(t.objectStore("kv")); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }));
  return {
    get: k => tx("readonly", s => s.get(k)).catch(() => ls.get(k)),
    set: (k, v) => tx("readwrite", s => v == null ? s.delete(k) : s.put(v, k)).then(() => { try { localStorage.removeItem(k); } catch {} }).catch(() => ls.set(k, v)),
  };
})();
const stripN = arr => arr.map(({ n, ...a }) => a);

let token = ls.get("sessione");
let me = ls.get("utente");
let users = [];
let status = { needsSetup: false };
let online = false;
C.owner = null;
C.api = (p, o) => api(p, o);

const canEdit = () => !!(me && C.owner && C.owner.username === me.username);

async function api(path, opt = {}) {
  const r = await fetch(API + path, {
    method: opt.method || "GET",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    body: opt.body ? JSON.stringify(opt.body) : undefined,
  });
  let data = {};
  try { data = await r.json(); } catch {}
  if (r.status === 401 && token && path !== "/api/login") { token = null; me = null; ls.set("sessione", null); ls.set("utente", null); guestMode(true); drawAccount(); drawAddButton(); }
  if (!r.ok) throw new Error(data.error || "Errore di collegamento (" + r.status + ").");
  return data;
}

// ---------- avvisi e finestre ----------
function toast(msg, bad) {
  let t = $("#toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; t.setAttribute("role", "status"); document.body.append(t); }
  t.textContent = msg; t.className = bad ? "bad on" : "on";
  clearTimeout(t._h); t._h = setTimeout(() => t.className = "", 3200);
}
function modal(html, cls = "") {
  closeModal();
  const m = document.createElement("div");
  m.className = "mdl"; m.id = "mdl";
  m.innerHTML = `<div class="mbox ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  m.addEventListener("click", e => { if (e.target === m || e.target.closest("[data-close]")) closeModal(); });
  m.querySelectorAll('input[type="password"]').forEach(inp => {
    const w = document.createElement("span"); w.className = "pwwrap";
    inp.replaceWith(w); w.append(inp);
    const eye = document.createElement("button"); eye.type = "button"; eye.className = "pweye"; eye.textContent = "Mostra";
    eye.setAttribute("aria-label", "Mostra la password");
    eye.onclick = () => { const show = inp.type === "password"; inp.type = show ? "text" : "password"; eye.textContent = show ? "Nascondi" : "Mostra"; inp.focus(); };
    w.append(eye);
  });
  document.body.append(m);
  document.body.classList.add("noscroll");
  setTimeout(() => m.querySelector("input,textarea,button:not([data-close])")?.focus(), 50);
  return m;
}
function closeModal() { $("#mdl")?.remove(); document.body.classList.remove("noscroll"); }
addEventListener("keydown", e => { if (e.key === "Escape" && $("#mdl")) closeModal(); });
const ask = (msg, yes = "Conferma", danger) => new Promise(res => {
  const m = modal(`<h2>${esc(msg)}</h2><div class="mact"><button class="btn ${danger ? "danger" : ""}" id="cfY">${esc(yes)}</button><button class="btn ghost" data-close>Annulla</button></div>`, "small");
  m.querySelector("#cfY").onclick = () => { closeModal(); res(true); };
  m.addEventListener("click", e => { if (e.target.closest("[data-close]") || e.target === m) res(false); });
});
const busy = (btn, on) => { if (!btn) return; btn.disabled = on; btn.classList.toggle("wait", on); };

// ---------- caricamento dei dischi ----------
function guestMode(on) {
  document.body.classList.toggle("guest", on);
  $("#welcome").hidden = !on;
  if (on) { C.owner = null; C.close(); C.setData([]); }
}
async function loadCollection(username) {
  if (!me) return guestMode(true);
  guestMode(false);
  username = username || me.username;
  try {
    const prevOwner = C.owner?.username, key = "cache_" + username, cached = await idb.get(key), since = await idb.get("sync_" + username);
    const useDelta = cached && cached.length && since;
    const r = await api("/api/albums" + "?u=" + encodeURIComponent(username) + (useDelta ? "&since=" + since : ""));
    C.owner = { ...r.user, mine: me.username === r.user.username };
    ls.set("collezione", r.user.username); ls.set("nome_" + r.user.username, r.user.name);
    let albums = r.albums, changed = true;
    if (r.delta) {
      // unisco: tengo la copia salvata, aggiorno i dischi cambiati, tolgo quelli cancellati
      const keep = new Set(r.ids), map = new Map(cached.filter(a => keep.has(a.id)).map(a => [a.id, a]));
      for (const a of r.albums) map.set(a.id, a);
      albums = [...map.values()];
      changed = r.albums.length > 0 || albums.length !== cached.length;
    }
    if (changed || !C.D.length || prevOwner !== username) C.setData(albums);
    if (changed || !useDelta) idb.set(key, stripN(albums));
    if (r.now) idb.set("sync_" + username, r.now);
    online = true;
  } catch (e) {
    if (!me) return guestMode(true);
    const cached = await idb.get("cache_" + username);
    if (cached) { C.owner = { username, name: ls.get("nome_" + username) || username, mine: username === me.username }; C.setData(cached); }
  }
  drawAccount(); drawAddButton();
}

// profili nascosti dai preferiti (le collezioni a portata di mano nella scheda Account); vale per questo dispositivo
const hiddenU = () => { try { return JSON.parse(localStorage.getItem("utentiNascosti") || "[]"); } catch { return []; } };
const setHiddenU = l => { try { localStorage.setItem("utentiNascosti", JSON.stringify(l)); } catch {} };
// scheda "Utenti": tutti i profili, con apri, nascondi, mail, password, elimina
async function drawUsers() {
  let sec = $("#usersSec");
  if (!me?.admin) { sec?.remove(); return; }
  if (!sec) { sec = document.createElement("section"); sec.id = "usersSec"; sec.dataset.tab = "users"; ($("#panel .pbody") || $("#panel")).append(sec); }
  const hid = hiddenU();
  sec.innerHTML = `<h3>Utenti (${users.length})</h3><p class="pnote">Tutti gli account registrati. Con "Nascondi" togli una collezione dai preferiti della scheda Account (con "Mostra" la rimetti).</p>
    <div class="ulist2">${users.map(u => { const mine = u.username === me.username, h = hid.includes(u.username), on = C.owner?.username === u.username; return `<div class="urow${h ? " hid" : ""}${on ? " on" : ""}">
      <span class="uav">${esc((u.name || "?").trim().charAt(0).toUpperCase())}</span>
      <span class="uinfo"><b>${esc(u.name)}${mine ? " (tu)" : ""}${u.admin ? " · amministratore" : ""}</b><small>${u.email ? esc(u.email) : "nessuna mail"} · ${u.count} dischi</small></span>
      <span class="uact">
        <button class="mini" data-uopen="${esc(u.username)}" data-name="${esc(u.name)}" data-n="${u.count}">${on ? "In visione" : "Apri"}</button>
        ${mine ? "" : `<button class="mini ghost" data-uhide="${esc(u.username)}" title="${h ? "Mostra nei preferiti" : "Nascondi dai preferiti"}">${h ? "Mostra" : "Nascondi"}</button>`}
        <button class="mini ghost" data-mail="${esc(u.username)}" data-name="${esc(u.name)}" data-cur="${esc(u.email || "")}">Mail</button>
        ${mine ? "" : `<button class="mini ghost" data-reset="${esc(u.username)}" data-name="${esc(u.name)}">Password</button><button class="mini ghost danger" data-del="${esc(u.username)}">Elimina</button>`}
      </span></div>`; }).join("")}</div>
    <div class="mact" style="justify-content:flex-start"><button class="btn" data-act="users">＋ Nuovo profilo</button></div>`;
  sec.onclick = async e => {
    const o = e.target.closest("[data-uopen]");
    if (o) { if (C.owner?.username === o.dataset.uopen) return; if (o.dataset.uopen !== me.username && !await ask(`Aprire la collezione di ${o.dataset.name} (${o.dataset.n} dischi)?`, "Apri")) return; o.textContent = "Apro…"; await loadCollection(o.dataset.uopen); drawUsers(); window.CAT.layoutPanel?.(); return; }
    const hb = e.target.closest("[data-uhide]");
    if (hb) { const l = hiddenU(), k = hb.dataset.uhide; setHiddenU(l.includes(k) ? l.filter(x => x !== k) : [...l, k]); drawUsers(); drawAccount(); window.CAT.layoutPanel?.(); return; }
    const ml = e.target.closest("[data-mail]");
    if (ml) { const v = prompt("Mail per entrare di " + ml.dataset.name + ":", ml.dataset.cur || ""); if (v === null) return;
      try { await api("/api/users/" + encodeURIComponent(ml.dataset.mail) + "/email", { method: "POST", body: { email: v.trim() } }); toast("Mail di " + ml.dataset.name + " salvata."); if (ml.dataset.mail === me.username) { me.email = v.trim().toLowerCase(); ls.set("utente", me); } users = await api("/api/users").catch(() => users); drawAccount(); drawUsers(); window.CAT.layoutPanel?.(); }
      catch (err) { toast(err.message, 1); } return; }
    const r = e.target.closest("[data-reset]"); if (r) return resetForm(r.dataset.reset, r.dataset.name);
    const del = e.target.closest("[data-del]");
    if (del) { if (!await ask(`Eliminare il profilo ${del.dataset.del} e tutti i suoi dischi?`, "Elimina", 1)) return;
      try { await api("/api/users/" + encodeURIComponent(del.dataset.del), { method: "DELETE" }); toast("Profilo eliminato."); users = await api("/api/users").catch(() => users); drawAccount(); drawUsers(); window.CAT.layoutPanel?.(); } catch (err) { toast(err.message, 1); } }
  };
}
C.drawUsers = drawUsers;
// ---------- pannello: account e collezioni ----------
function drawAccount() {
  if (me?.admin && $("#usersSec")) setTimeout(drawUsers, 0);
  let sec = $("#acct");
  if (!sec) {
    sec = document.createElement("section"); sec.id = "acct"; sec.dataset.tab = "account";
    const body = $("#panel .pbody"); if (body) body.prepend(sec); else $("#panel .phead").after(sec);
  }
  if (!API) { sec.innerHTML = ""; return; }
  if (!me) {
    sec.innerHTML = `<h3>Account</h3>
      <p class="pnote">Accedi o crea un account per avere il tuo catalogo dischi personale.</p>
      <div class="mact"><button class="btn" data-act="login">Accedi</button><button class="btn ghost" data-act="register">Crea un account</button></div>`;
    return;
  }
  const favs = users.filter(u => u.username === me.username || C.owner?.username === u.username || !hiddenU().includes(u.username));
  const coll = me.admin && users.length > 1 ? `<h3>Collezioni preferite</h3><div class="ucards" id="collOpts">${favs.map(u => { const on = C.owner?.username === u.username, mine = u.username === me.username; return `<button class="ucard${on ? " on" : ""}" data-u="${esc(u.username)}" data-name="${esc(u.name)}" data-n="${u.count}" aria-pressed="${on}"><span class="uav">${esc((u.name || "?").trim().charAt(0).toUpperCase())}</span><span class="uinfo"><b>${esc(u.name)}${mine ? " (tu)" : ""}</b><small>${u.count} dischi${u.email ? " · " + esc(u.email) : ""}</small></span><span class="ustate">${on ? "In visione" : "Apri"}</span></button>`; }).join("")}</div><p class="pnote">Tutti gli utenti, e quali tenere qui, nella scheda <b>Utenti</b>.</p>` : "";
  sec.innerHTML = `<h3>Account</h3>
    <p class="pnote">Sei entrato come <b>${esc(me.name)}</b> (${me.email ? `mail <b>${esc(me.email)}</b>` : `<b>nessuna mail collegata</b>`})${me.admin ? " · amministratore" : ""}${C.owner && !C.owner.mine ? ` · stai guardando la collezione di <b>${esc(C.owner.name)}</b>` : ""}</p>
    <div class="alist">
      ${canEdit() ? `<button data-act="add">＋ Aggiungi un disco</button>
      <button data-act="covers">Trova le copertine mancanti</button>
      <button data-act="better">Migliora le copertine (cerca quelle ufficiali più belle)</button>
      <button data-act="import">Importa dischi da file (Numbers, Excel, CSV, testo o Music Buddy)</button>` : `<button data-u-back="1">Torna alla mia collezione</button>`}
      ${me.admin ? `<button data-act="userstab">👥 Utenti: vedi tutti gli account</button>` : ""}
      <button data-act="email">✉️ Mail per entrare: ${me.email ? "cambia" : "collega"}</button>
      <button data-act="password">🔑 Password: vedi e cambia</button>
      <button data-act="logout">Esci</button>
    </div>
    ${coll ? `<div style="margin-top:16px">${coll}</div>` : ""}`;
  const co = $("#collOpts");
  // prima di aprire la collezione di un altro chiedo conferma, poi mostro che sta caricando
  if (co) co.onclick = async e => {
    const b = e.target.closest("[data-u]"); if (!b || b.classList.contains("on")) return;
    const mine = b.dataset.u === me.username;
    if (!mine && !await ask(`Aprire la collezione di ${b.dataset.name} (${b.dataset.n} dischi)? Potrai tornare alla tua quando vuoi.`, "Apri")) return;
    b.classList.add("loading"); b.querySelector(".ustate").textContent = "Apro…";
    await loadCollection(b.dataset.u);
    toast(mine ? "Sei tornato alla tua collezione." : `Stai guardando la collezione di ${b.dataset.name}.`);
  };
  const back = sec.querySelector("[data-u-back]"); if (back) back.onclick = () => loadCollection(me.username);
}
function drawAddButton() {
  let b = $("#addBtn");
  if (canEdit()) {
    if (!b) { b = document.createElement("button"); b.id = "addBtn"; b.className = "btn"; b.dataset.act = "add"; b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg><span class="bt">Aggiungi</span>'; b.setAttribute("aria-label", "Aggiungi un disco"); $("#gear").before(b); }
  } else b?.remove();
}
C.canEdit = canEdit;
C.tools = a => canEdit() ? `${a.wish ? `<button class="btn" data-act="bought" data-id="${esc(a.id)}">L'ho comprato!</button>` : ""}<button class="btn ghost" data-act="edit" data-id="${esc(a.id)}">Modifica</button>` : "";

// ---------- accesso ----------
function loginForm(setup) {
  const m = modal(`<h2>${setup ? "Crea il tuo account" : "Accedi"}</h2>
    ${setup ? `<p class="pnote">Avrai un catalogo tutto tuo: i tuoi dischi li vedi solo tu.</p>` : `<p class="pnote">Non hai ancora un account? <button type="button" class="linkbtn" data-act="register">Crealo qui</button></p>`}
    <form id="lf" class="form">
      ${setup ? `<label>Il tuo nome<input name="name" autocomplete="name" required placeholder="Gabriele"></label>` : ""}
      ${setup ? `<label>Email<input name="email" type="email" autocomplete="email" autocapitalize="none" required placeholder="nome@esempio.it"></label>`
        : `<label>Email<input name="email" autocomplete="username" autocapitalize="none" required placeholder="nome@esempio.it"></label><p class="pnote">Se non hai ancora collegato una mail, scrivi qui il tuo vecchio nome utente.</p>`}
      <label>Password<input name="password" type="password" autocomplete="${setup ? "new-password" : "current-password"}" required minlength="6"></label>
      <p class="ferr" id="lerr"></p>
      <div class="mact"><button class="btn" type="submit">${setup ? "Crea account" : "Entra"}</button><button class="btn ghost" type="button" data-close>Annulla</button></div>
    </form>`, "small");
  m.querySelector("#lf").onsubmit = async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target)), btn = e.submitter;
    busy(btn, true);
    try {
      const r = await api(setup ? "/api/register" : "/api/login", { method: "POST", body: f });
      token = r.token; me = r.user; ls.set("sessione", token); ls.set("utente", me);
      status.needsSetup = false;
      closeModal(); toast("Ciao " + me.name + "!");
      users = await api("/api/users").catch(() => []);
      await loadCollection(me.username);
      if (!C.D.length) setTimeout(() => toast("Il tuo catalogo è pronto: aggiungi il primo disco o importa i tuoi file."), 1200);
      if (!setup && !me.email) setTimeout(() => toast("Collega una mail al tuo account dall'ingranaggio: da ora si entra con la mail."), 2500);
    } catch (err) { $("#lerr").textContent = err.message; busy(btn, false); }
  };
}
async function logout() {
  try { await api("/api/logout", { method: "POST" }); } catch {}
  if (me) for (const u of [me, ...users]) { idb.set("cache_" + u.username, null); idb.set("sync_" + u.username, null); }
  token = null; me = null; users = []; ls.set("sessione", null); ls.set("utente", null); ls.set("collezione", null);
  $("#panel").hidden || $("#closeP").click();
  guestMode(true); drawAccount(); drawAddButton(); toast("Sei uscito.");
}

// ---------- brani: da testo a lati e viceversa ----------
const dur = s => { const m = String(s || "").match(/^(\d+):(\d{2})(?::(\d{2}))?$/); return m ? (m[3] ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2])) : 0; };
function groupsToText(groups) {
  return (groups || []).map(g => (g.side ? g.side + ":\n" : "") + g.tracks.map(t => `${t[0] ? t[0] + ". " : ""}${t[1]}${t[2] ? " (" + C.mmss(t[2]) + ")" : ""}`).join("\n")).join("\n\n");
}
function textToGroups(txt) {
  const groups = []; let g = null;
  for (let line of txt.split("\n")) {
    line = line.trim(); if (!line) continue;
    const head = line.match(/^(.{1,40}):$/);
    if (head) { g = { side: head[1].trim(), tracks: [] }; groups.push(g); continue; }
    if (!g) { g = { side: "", tracks: [] }; groups.push(g); }
    let m = line.match(/^(.*?)\s*[(\[]?(\d{1,2}:\d{2}(?::\d{2})?)[)\]]?$/), d = 0;
    if (m && m[1]) { line = m[1]; d = dur(m[2]); }
    const n = line.match(/^([A-Za-z]{0,3}\d{1,3}[a-z]?)[.)]\s+(.+)$/);
    g.tracks.push(n ? [n[1], n[2], d] : [String(g.tracks.length + 1), line, d]);
  }
  return groups;
}

// ---------- scheda di modifica ----------
const F = [
  ["artist", "Artista", "text", 1], ["title", "Titolo", "text", 1], ["year", "Anno", "text"], ["country", "Paese", "text"],
  ["media", "Supporto", "text", 0, "Vinile, CD, Cassetta…"], ["format", "Formato", "text", 0, "LP, Album, Box set…"], ["discs", "Numero dischi", "number"],
  ["lista", "Categoria", "text", 0, "es. LP, Maxi single anni 80"], ["genres", "Generi", "text", 0, "separati da virgola"], ["styles", "Stili", "text", 0, "separati da virgola"],
  ["label", "Etichetta", "text"], ["catno", "N° di catalogo", "text"], ["barcode", "Barcode", "text"], ["added", "Aggiunto il", "date"],
];
function editor(a) {
  const isNew = !a;
  a = a ? JSON.parse(JSON.stringify(a)) : { groups: [], credits: [], added: new Date().toISOString().slice(0, 10), media: "Vinile", discs: "1", wish: C.mode === "wish" ? "1" : "" };
  const m = modal(`<div class="ehead"><h2>${isNew ? "Nuovo disco" : "Modifica disco"}</h2><button class="x" data-close aria-label="Chiudi">✕</button></div>
    ${isNew ? `<div class="ebar">
      <button class="btn" type="button" id="escan"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7V4h3M21 7V4h-3M3 17v3h3M21 17v3h-3M7 8v8M10 8v8M13 8v8M16 8v8"/></svg>Scansiona il codice a barre</button>
      <div class="srow"><input id="ebc" inputmode="numeric" placeholder="oppure scrivi il codice a barre"><button class="btn ghost" type="button" id="ebcb">Cerca</button></div>
    </div>` : ""}
    <div class="esearch">
      <label class="lbl">Cerca su internet per copertina${isNew ? ", titolo e brani" : " migliore"}</label>
      <div class="srow"><input id="eq" type="search" value="${esc([a.artist, a.title].filter(Boolean).join(" "))}" placeholder="Artista e titolo, o link di Discogs"><button class="btn" id="eqb" type="button">Cerca</button></div>
      <div class="cres" id="cres"></div>
    </div>
    <form id="ef" class="form egrid"><input type="hidden" name="discogs" value="${esc(a.discogs ?? "")}">
      <div class="ecov"><div class="cprev" id="cprev">${a.cover ? `<img src="${esc(a.cover)}" alt="">` : "<span>Nessuna copertina</span>"}</div>
        <label>Indirizzo della copertina<input name="cover" id="ecover" value="${esc(a.cover)}" placeholder="https://…"></label>
        <label class="upl">Oppure carica una foto<input type="file" accept="image/*" id="efile"></label></div>
      <div class="efields">${F.map(([k, l, t, req, ph]) => `<label class="${k === "artist" || k === "title" ? "wide" : ""}">${l}${req ? " *" : ""}<input name="${k}" type="${t}" value="${esc(a[k] ?? "")}" ${req ? "required" : ""} ${ph ? `placeholder="${esc(ph)}"` : ""}></label>`).join("")}</div>
      <label class="full">Brani <small>Un brano per riga. Scrivi "Lato A:" su una riga per cominciare un lato. La durata tra parentesi, per esempio (3:45).</small>
        <textarea name="tracks" rows="12" spellcheck="false">${esc(groupsToText(a.groups))}</textarea></label>
      <label class="full"><span class="lrow">Aneddoto <button type="button" class="mini ghost" id="eane">Scrivilo in automatico</button></span><textarea name="anecdote" rows="3">${esc(a.anecdote)}</textarea><small id="eanes"></small></label>
      <label class="full">Musicisti <small>separati da virgola</small><textarea name="credits" rows="2">${esc((a.credits || []).join(", "))}</textarea></label>
      <label class="tg full"><input type="checkbox" name="wish" ${a.wish ? "checked" : ""}><span>Lista dei desideri: non ce l'ho ancora, lo voglio comprare</span></label>
      <label class="full">Note personali<textarea name="notes" rows="2" placeholder="Dove l'hai comprato, condizioni, firme…">${esc(a.notes)}</textarea></label>
      <p class="ferr full" id="eerr"></p>
      <div class="mact full">
        <button class="btn" type="submit">${isNew ? "Aggiungi alla collezione" : "Salva le modifiche"}</button>
        <button class="btn ghost" type="button" data-close>Annulla</button>
        ${isNew ? "" : `<button class="btn danger" type="button" id="edel">Elimina disco</button>`}
      </div>
    </form>`, "wide");
  const f = m.querySelector("#ef");
  const setCover = url => { f.cover.value = url; $("#cprev").innerHTML = url ? `<img src="${esc(url)}" alt="">` : "<span>Nessuna copertina</span>"; };
  f.cover.oninput = () => setCover(f.cover.value.trim());
  // foto dal telefono o dal computer: la rimpicciolisco e la salvo nel disco
  m.querySelector("#efile").onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) return toast("Non riesco a leggere questa immagine.", 1);
    const s = Math.min(1, 900 / Math.max(bmp.width, bmp.height)), cv = document.createElement("canvas");
    cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
    cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
    setCover(cv.toDataURL("image/jpeg", .82));
  };
  // ricerca su più librerie insieme: Discogs (la più completa per vinili e compilation), MusicBrainz, Deezer e iTunes
  const search = async () => {
    const q = $("#eq").value.trim(); if (!q) return;
    const box = $("#cres");
    // link di Discogs incollato (es. discogs.com/release/12345-…): prendo direttamente quel disco
    const dl = q.match(/discogs\.com\/(?:[a-z]{2}\/)?(?:[^/]+\/)?release\/(\d+)/i) || q.match(/^\[?r(\d+)\]?$/i);
    if (dl) {
      box.innerHTML = `<p class="pnote">Prendo il disco da Discogs…</p>`;
      try { const d = await dgRelease(dl[1]); fillFrom(d, !isNew); box.innerHTML = `<p class="pnote">Dati presi da Discogs: <b>${esc(d.artist)} – ${esc(d.title)}</b>. Controlla i lati e i brani.</p>`; }
      catch (err) { box.innerHTML = `<p class="ferr">${esc(err.message)}</p>`; }
      return;
    }
    box.innerHTML = `<p class="pnote">Cerco su Discogs, MusicBrainz, Deezer e iTunes…</p>`;
    const [dg, mb, ot] = await Promise.allSettled([
      dgSearch(q),
      mbSearch(q),
      api("/api/covers?q=" + encodeURIComponent(q)),
    ]);
    let res = [...(dg.value || []), ...(mb.value || []), ...(ot.value || [])].filter(r => r.thumb || r.src !== "iTunes");
    // in cima la copertina ufficiale più bella che corrisponde a artista e titolo (Deezer/iTunes, alta risoluzione)
    const off = (ot.value || []).filter(r => r.url);
    const want = { artist: f.artist.value || q, title: f.title.value || q, year: f.year.value };
    let top = bestCover(want, off) || (f.title.value ? null : off.sort((x, y) => y.size - x.size)[0]);
    if (top && !(await loads(top.url))) top = null;
    if (top) res = [{ ...top, rec: true }, ...res.filter(r => r !== top)];
    const note = dg.status === "rejected" ? `<p class="pnote">${esc(dg.reason?.message || "Discogs non disponibile")}</p>` : "";
    const fillable = r => ["Discogs", "MusicBrainz", "Deezer"].includes(r.src);
    box.innerHTML = note + (res.length ? res.map((r, i) => `<div class="cr${r.rec ? " rec" : ""}">${r.rec ? `<em class="crrec">Copertina consigliata · ${r.size} px</em>` : ""}${r.thumb ? `<img src="${esc(r.thumb)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : `<img alt="">`}<b>${esc(r.title)}</b><span>${esc(r.artist)}${r.year ? " · " + esc(r.year) : ""}</span>
      <small>${esc(r.src)}${[r.format, r.country, [r.label, r.catno].filter(Boolean).join(" ")].filter(Boolean).map(x => " · " + esc(x)).join("")}</small>
      ${r.url ? `<button type="button" class="mini" data-cov="${i}">Usa copertina</button>` : ""}${fillable(r) ? `<button type="button" class="mini ghost" data-fill="${i}">Usa tutto</button>` : ""}</div>`).join("")
      : `<p class="pnote">Nessun risultato. Prova con parole diverse (per esempio artista e titolo, o il numero di catalogo).</p>`);
    box.onclick = async e => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.cov) { setCover(res[+b.dataset.cov].url); toast("Copertina scelta."); }
      if (b.dataset.fill) {
        const r = res[+b.dataset.fill];
        busy(b, true);
        try {
          const d = r.src === "Discogs" ? await dgRelease(r.id.startsWith("dm") ? "m" + r.id.slice(2) : r.id.slice(2))
            : r.src === "MusicBrainz" ? await mbRelease(r.id.slice(2))
            : await api("/api/lookup?id=" + encodeURIComponent(r.id.slice(2)));
          if (!d.cover && r.url) d.cover = r.url;
          fillFrom(d, !isNew);
          toast(`Dati presi da ${r.src}: controlla i lati e i brani.`);
        } catch (err) { toast(err.message, 1); }
        busy(b, false);
      }
    };
  };
  $("#eqb").onclick = search;
  // aneddoto automatico (da Wikipedia, riassunto dall'IA): da controllare prima di salvare
  const autoAnecdote = async (force) => {
    if (!force && f.anecdote.value.trim()) return;
    if (!f.artist.value.trim() || !f.title.value.trim()) { if (force) toast("Prima scrivi artista e titolo.", 1); return; }
    const b = $("#eane"); busy(b, true); $("#eanes").textContent = "Cerco un aneddoto su Wikipedia…";
    try {
      const r = await api(`/api/anecdote?artist=${encodeURIComponent(f.artist.value)}&title=${encodeURIComponent(f.title.value)}&year=${encodeURIComponent(f.year.value)}`);
      if (r.anecdote) { f.anecdote.value = r.anecdote; $("#eanes").innerHTML = `Scritto in automatico da <a href="${esc(r.source)}" target="_blank" rel="noopener">Wikipedia</a>: controllalo prima di salvare.`; }
      else $("#eanes").textContent = r.note || "Nessun aneddoto trovato.";
    } catch (err) { $("#eanes").textContent = err.message; }
    busy(b, false);
  };
  $("#eane").onclick = () => autoAnecdote(true);
  // codice a barre: compilo tutto, tu controlli e confermi
  const fillFrom = (d, onlyEmpty) => {
    const put = (k, v) => { if (v && f[k] && (!onlyEmpty || !f[k].value.trim())) f[k].value = v; };
    for (const k of ["artist", "title", "year", "country", "label", "catno", "barcode", "media", "format", "discs", "genres", "styles", "discogs"]) put(k, d[k]);
    if (d.credits?.length) put("credits", d.credits.join(", "));
    if (d.groups?.length && (!onlyEmpty || !f.tracks.value.trim())) f.tracks.value = groupsToText(d.groups);
    if (d.cover && (!onlyEmpty || !f.cover.value)) setCover(d.cover);
    if (!onlyEmpty || !f.cover.value) betterCover(d);
    $("#eq").value = [d.artist, d.title].filter(Boolean).join(" ");
    autoAnecdote(false);
  };
  // copertina migliore: le foto di Discogs sono spesso scattate a mano. Cerco la copertina ufficiale
  // ad alta risoluzione (Deezer, iTunes, archivio MusicBrainz) e tengo quella di Discogs solo se non c'è altro
  const betterCover = async d => {
    const artist = (d.artist || f.artist.value || "").replace(/^Artisti vari$/i, ""), title = d.title || f.title.value;
    if (!title) return;
    const note = $("#coverNote") || (() => { const p = document.createElement("small"); p.id = "coverNote"; p.className = "pnote"; $("#cprev").after(p); return p; })();
    note.textContent = "Cerco la copertina più bella…";
    let best = null;
    try {
      const res = await api("/api/covers?q=" + encodeURIComponent((artist + " " + title).trim()));
      best = bestCover({ artist: artist || title, title, year: d.year || "" }, res);
      if (!best && !artist) best = res.find(r => norm(r.title) === norm(title)) || null;
    } catch {}
    if (best && await loads(best.url)) { setCover(best.url); note.textContent = `Copertina ufficiale da ${best.src} (${best.size} px). Se non è quella giusta, cercane un'altra qui sopra o carica una foto.`; return; }
    if (d.source === "MusicBrainz" && d.cover && await loads(d.cover)) { note.textContent = "Copertina dall'archivio MusicBrainz."; return; }
    if (d.cover && await loads(d.cover)) { note.textContent = `Ho trovato solo la foto di ${d.source || "internet"}: se non ti piace, caricane una tu.`; return; }
    setCover(""); note.textContent = "Copertina non trovata da nessuna parte: è un disco particolare, caricane una foto tu.";
  };
  const byCode = async code => {
    code = String(code || "").replace(/\D/g, ""); if (!code) return;
    toast("Cerco il disco " + code + "…");
    try { const d = await dgBarcode(code).catch(() => null) || await mbBarcode(code).catch(() => null) || await api("/api/barcode?code=" + code); fillFrom(d); toast(`Trovato su ${d.source}: controlla i dati e premi Aggiungi.`); f.querySelector("[name=artist]").scrollIntoView({ behavior: "smooth", block: "center" }); }
    catch (err) { toast(err.message, 1); if (f.barcode) f.barcode.value = code; }
  };
  if (isNew) {
    $("#escan").onclick = () => scanBarcode(byCode);
    $("#ebcb").onclick = () => byCode($("#ebc").value);
    $("#ebc").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); byCode($("#ebc").value); } };
  }
  $("#eq").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); search(); } };
  if (!isNew) m.querySelector("#edel").onclick = async () => {
    if (!await ask(`Eliminare "${a.title}" dalla collezione?`, "Elimina", 1)) return;
    try { await api("/api/albums/" + encodeURIComponent(a.id), { method: "DELETE" }); commit(C.D.filter(x => x.id !== a.id)); closeModal(); C.close(); toast("Disco eliminato."); }
    catch (err) { toast(err.message, 1); }
  };
  f.onsubmit = async e => {
    e.preventDefault();
    const btn = e.submitter; busy(btn, true);
    const v = Object.fromEntries(new FormData(f));
    const out = { ...a };
    for (const [k] of F) out[k] = (v[k] ?? "").toString().trim();
    out.cover = v.cover.trim(); out.anecdote = v.anecdote.trim(); out.notes = v.notes.trim();
    out.wish = v.wish ? "1" : ""; out.discogs = (v.discogs || "").trim();
    out.credits = v.credits.split(",").map(x => x.trim()).filter(Boolean);
    out.groups = textToGroups(v.tracks);
    // sistemato: se ora ha i dati (Discogs o brani), tolgo l'avviso "da controllare"
    if ((out.discogs || out.groups?.length) && /da controllare/i.test(out.notes || "")) out.notes = out.notes.replace(/Non trovato su Discogs: da controllare\.\s*Riga originale:.*?(?=\s*Lista:|$)/i, "").replace(/da controllare\.?/ig, "").trim();
    delete out.n; delete out.updated;
    try {
      const saved = isNew ? await api("/api/albums", { method: "POST", body: out }) : await api("/api/albums/" + encodeURIComponent(a.id), { method: "PUT", body: out });
      commit(isNew ? [...C.D, saved] : C.D.map(x => x.id === a.id ? saved : x));
      closeModal(); toast(isNew ? "Disco aggiunto!" : "Modifiche salvate.");
      setTimeout(() => C.preparePage?.(saved), 1500);  // la pagina A4 si prepara da sola, in sottofondo
      C.show(saved.id);
    } catch (err) { $("#eerr").textContent = err.message; busy(btn, false); }
  };
}
// ricerca del codice a barre su MusicBrainz direttamente dal tuo dispositivo (ha i lati A/B e il n° di catalogo)
const mediaIt = f => /vinyl|12"|7"|10"/i.test(f || "") ? "Vinile" : /cd/i.test(f || "") ? "CD" : /cassette/i.test(f || "") ? "Cassetta" : /dvd/i.test(f || "") ? "DVD" : f || "";

// ---- Discogs, interrogato direttamente dal tuo dispositivo ----
let dgTok = null;
async function dgGet(path) {
  if (dgTok === null) dgTok = (await api("/api/discogs-key").catch(() => ({}))).token || "";
  if (!dgTok) throw new Error("Discogs non è collegato.");
  const r = await fetch("https://api.discogs.com" + path + (path.includes("?") ? "&" : "?") + "token=" + encodeURIComponent(dgTok));
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error("Discogs: " + (j?.message || r.status));
  return j;
}
async function dgSearch(q, barcode) {
  let list;
  if (barcode) list = (await dgGet(`/database/search?type=release&per_page=25&barcode=${encodeURIComponent(barcode)}`)).results || [];
  else {
    // cerco sia come testo libero sia come nome dell'artista (così "Savage" trova i dischi di Savage, non tutto ciò che contiene la parola)
    const [a, b] = await Promise.allSettled([
      dgGet(`/database/search?type=release&per_page=50&q=${encodeURIComponent(q)}`),
      dgGet(`/database/search?type=master&per_page=50&artist=${encodeURIComponent(q)}`),
    ]);
    if (a.status === "rejected" && b.status === "rejected") throw a.reason;
    const seen = new Set(); list = [];
    // prima le uscite principali dell'artista (una per album), poi il resto
    for (const r of [...(b.value?.results || []), ...(a.value?.results || [])]) {
      const k = (r.title || "").toLowerCase() + "|" + (r.type === "master" ? "m" : r.id);
      if (seen.has(k)) continue; seen.add(k); list.push(r);
    }
  }
  return list.map(r => {
    const [artist, ...rest] = (r.title || "").split(" - ");
    return { src: "Discogs", id: (r.type === "master" ? "dm" : "dg") + r.id, url: r.cover_image || "", thumb: r.thumb || r.cover_image || "", title: rest.join(" - ") || r.title, artist: rest.length ? artist : "",
      year: r.year || "", country: r.country || "", format: r.type === "master" ? "Album (edizione principale)" : (r.format || []).slice(0, 3).join(", "), label: (r.label || [])[0] || "", catno: r.catno || "", size: 600 };
  });
}
const dgName = s => (s || "").replace(/\s\(\d+\)$/, "").replace(/\*$/, "");
const dgSecs = d => { const p = (d || "").split(":").map(Number); return p.some(isNaN) ? 0 : p.reduce((a, b) => a * 60 + b, 0); };
const dgArtists = list => (list || []).map(a => dgName(a.anv || a.name) + (a.join ? (a.join === "," ? ", " : " " + a.join + " ") : "")).join("").trim();
async function dgRelease(id) {
  if (String(id).startsWith("m")) id = (await dgGet("/masters/" + encodeURIComponent(String(id).slice(1)))).main_release;
  const r = await dgGet("/releases/" + encodeURIComponent(id));
  const groups = [], fmt = (r.formats || [])[0] || {};
  for (const t of r.tracklist || []) {
    if (t.type_ === "heading") continue;
    const pos = (t.position || "").trim(), m = pos.match(/^([A-Z]+)(\d*)/i);
    let side = "", num = pos;
    if (m && /^[A-Z]+$/i.test(m[1])) { side = "Lato " + m[1].toUpperCase(); num = m[2] || "1"; }
    else if (/^\d+-\d+/.test(pos)) { side = "Disco " + pos.split("-")[0]; num = pos.split("-")[1]; }
    if (!groups.length || groups[groups.length - 1].side !== side) groups.push({ side, tracks: [] });
    const who = dgArtists(t.artists);
    groups[groups.length - 1].tracks.push([num, (who ? who + " – " : "") + (t.title || ""), dgSecs(t.duration)]);
  }
  const img = (r.images || []).find(i => i.type === "primary") || (r.images || [])[0], lab = (r.labels || [])[0] || {};
  return {
    source: "Discogs", artist: dgArtists(r.artists).replace(/^Various$/, "Artisti vari"), title: r.title || "",
    year: String(r.year || r.released || "").slice(0, 4).replace(/^0$/, ""), country: r.country || "",
    label: dgName(lab.name), catno: lab.catno || "", barcode: ((r.identifiers || []).find(i => i.type === "Barcode")?.value || "").replace(/\D/g, ""),
    media: /vinyl/i.test(fmt.name) ? "Vinile" : /cd/i.test(fmt.name) ? "CD" : /cass/i.test(fmt.name) ? "Cassetta" : fmt.name || "",
    format: [...(fmt.descriptions || [])].join(", "), discs: String(fmt.qty || ""),
    genres: (r.genres || []).join(", "), styles: (r.styles || []).join(", "), discogs: String(r.id), cover: img?.uri || "",
    credits: (r.extraartists || []).slice(0, 60).map(a => `${a.role}: ${dgName(a.anv || a.name)}`), groups,
  };
}
const MB = "https://musicbrainz.org/ws/2/release";
async function dgBarcode(code) {
  const res = await dgSearch("", code);
  if (!res.length) return null;
  const pick = res.find(r => /vinyl/i.test(r.format)) || res[0];
  return dgRelease(pick.id.slice(2));
}
async function mbBarcode(code) {
  const s = await (await fetch(`${MB}/?query=barcode:${code}&fmt=json&limit=5`)).json();
  const rels = s.releases || []; if (!rels.length) return null;
  const rel = rels.find(r => (r.media || []).some(m => /vinyl/i.test(m.format || ""))) || rels[0];
  return mbRelease(rel.id, code);
}
async function mbSearch(q) {
  const s = await (await fetch(`${MB}/?query=${encodeURIComponent(q)}&fmt=json&limit=15`)).json();
  return (s.releases || []).map(r => ({
    src: "MusicBrainz", id: "mb" + r.id, url: "", thumb: `https://coverartarchive.org/release/${r.id}/front-250`,
    title: r.title || "", artist: (r["artist-credit"] || []).map(a => a.name + (a.joinphrase || "")).join("").trim(),
    year: (r.date || "").slice(0, 4), country: r.country || "", format: mediaIt((r.media || [])[0]?.format || ""),
    label: r["label-info"]?.[0]?.label?.name || "", catno: r["label-info"]?.[0]?.["catalog-number"] || "",
  }));
}
async function mbRelease(id, code = "") {
  const r = await (await fetch(`${MB}/${id}?inc=artist-credits+labels+recordings+release-groups+genres&fmt=json`)).json();
  const media = r.media || [], groups = [];
  media.forEach((m, mi) => {
    for (const t of m.tracks || []) {
      const num = String(t.number || t.position || "");
      const letter = /^[A-Za-z]/.test(num);
      const side = letter ? "Lato " + num[0].toUpperCase() : media.length > 1 ? `${mediaIt(m.format) || "Disco"} ${mi + 1}` : "";
      if (!groups.length || groups[groups.length - 1].side !== side) groups.push({ side, tracks: [] });
      groups[groups.length - 1].tracks.push([letter ? num.slice(1) || "1" : num, t.title || "", Math.round((t.length || 0) / 1000)]);
    }
  });
  const li = (r["label-info"] || [])[0] || {};
  const artist = (r["artist-credit"] || []).map(a => a.name + (a.joinphrase || "")).join("").trim();
  const genres = [...(r.genres || []), ...(r["release-group"]?.genres || [])].sort((a, b) => b.count - a.count).map(g => g.name.replace(/\b\w/g, c => c.toUpperCase()));
  let cover = r["cover-art-archive"]?.front ? `https://coverartarchive.org/release/${r.id}/front-1200` : "";
  if (!cover) { const c = await api("/api/covers?q=" + encodeURIComponent(artist + " " + r.title)).catch(() => []); cover = c[0]?.url || ""; }
  return {
    source: "MusicBrainz", artist, title: r.title || "", year: (r.date || "").slice(0, 4), country: r.country || "",
    label: li.label?.name || "", catno: li["catalog-number"] || "", barcode: r.barcode || code,
    media: mediaIt(media[0]?.format), format: r["release-group"]?.["primary-type"] === "Album" ? "LP, Album" : (r["release-group"]?.["primary-type"] || ""),
    discs: String(media.length || ""), genres: [...new Set(genres)].slice(0, 3).join(", "), cover, groups,
  };
}

// lettore di codici a barre con la fotocamera (libreria caricata solo quando serve)
let qrLib = null;
const loadLib = () => qrLib || (qrLib = new Promise((res, rej) => {
  const s = document.createElement("script");
  s.src = "https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js";
  s.onload = () => res(window.Html5Qrcode); s.onerror = () => { qrLib = null; rej(new Error("Non riesco a caricare il lettore. Serve internet.")); };
  document.head.append(s);
}));
async function scanBarcode(done) {
  const box = document.createElement("div");
  box.className = "scan";
  box.innerHTML = `<div class="scanbox"><div id="qrr"></div><p>Inquadra il codice a barre sul retro del disco</p><button class="btn ghost" type="button" id="scx">Annulla</button></div>`;
  document.body.append(box);
  let q = null, closed = false;
  const close = async () => { if (closed) return; closed = true; try { await q?.stop(); } catch {} box.remove(); };
  box.querySelector("#scx").onclick = close;
  try {
    const Q = await loadLib();
    const F = window.Html5QrcodeSupportedFormats;
    q = new Q("qrr", { formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E], verbose: false });
    await q.start({ facingMode: "environment" }, { fps: 12, qrbox: (w, h) => ({ width: Math.min(300, w * .85), height: Math.min(150, h * .45) }) },
      async text => { navigator.vibrate?.(60); await close(); done(text); }, () => {});
  } catch (e) {
    await close();
    toast(/Permission|NotAllowed/i.test(String(e)) ? "Serve il permesso per la fotocamera." : (e.message || "Fotocamera non disponibile."), 1);
  }
}

function commit(arr) {
  C.setData(arr);
  if (C.owner) { idb.set("cache_" + C.owner.username, stripN(C.D)); const u = users.find(u => u.username === C.owner.username); if (u) u.count = C.D.length; }
  C.rerenderShelf(); drawAccount();
}

// ---------- copertine mancanti: le cerco online e te le propongo ----------
const norm = s => (s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\(.*?\)|\[.*?\]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const loads = url => new Promise(res => { if (!url) return res(false); const i = new Image(); const t = setTimeout(() => res(false), 12000); i.onload = () => { clearTimeout(t); res(i.naturalWidth > 50); }; i.onerror = () => { clearTimeout(t); res(false); }; i.referrerPolicy = "no-referrer"; i.src = url; });
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } })); }
function bestCover(a, res) {
  const t = norm(a.title), ar = norm(a.artist);
  let best = null, bs = -1;
  for (const r of res) {
    const rt = norm(r.title), ra = norm(r.artist);
    let s = 0;
    if (ra && ar && (ra.includes(ar) || ar.includes(ra))) s += 3; else if (ar && ra && ar.split(" ")[0] === ra.split(" ")[0]) s += 1; else continue;
    if (rt === t) s += 4; else if (rt.includes(t) || t.includes(rt)) s += 2; else continue;
    if (r.year && a.year && r.year === a.year) s += 1;
    s += r.size >= 1400 ? .5 : 0;
    if (s > bs) { bs = s; best = r; }
  }
  return best;
}
const official = u => /dzcdn\.net|mzstatic\.com|coverartarchive\.org/.test(u || "");
async function findCovers(improve) {
  const m = modal(`<h2>${improve ? "Copertine più belle" : "Copertine mancanti"}</h2><p class="pnote" id="fcs">Controllo quali copertine non si vedono…</p><div class="fcl" id="fcl"></div>
    <div class="mact" id="fca" hidden><button class="btn" id="fcsave">Salva le copertine scelte</button><button class="btn ghost" data-close>Chiudi</button></div>`, "wide");
  const missing = [];
  let done = 0;
  // "migliora": tutte quelle che non sono copertine ufficiali (le tue foto caricate a mano le lascio stare)
  await pool(C.D, 8, async a => { if (improve ? (!/^data:/.test(a.cover || "") && !official(a.cover)) : !(await loads(a.cover))) missing.push(a); $("#fcs") && ($("#fcs").textContent = `Controllo le copertine… ${++done} di ${C.D.length}`); });
  if (!$("#mdl")) return;
  if (!missing.length) { $("#fcs").textContent = improve ? "Tutte le copertine sono già quelle ufficiali. Niente da fare!" : "Tutte le copertine si vedono. Niente da fare!"; $("#fca").hidden = false; $("#fcsave").hidden = true; return; }
  $("#fcs").textContent = improve ? `${missing.length} copertine da migliorare. Cerco quelle ufficiali…` : `${missing.length} dischi senza copertina. Le cerco online…`;
  const found = [];
  done = 0;
  await pool(missing, 3, async a => {
    try { const res = await api("/api/covers?q=" + encodeURIComponent(a.artist + " " + a.title)); found.push({ a, r: bestCover(a, res), all: res }); }
    catch { found.push({ a, r: null, all: [] }); }
    $("#fcs") && ($("#fcs").textContent = `Cerco online… ${++done} di ${missing.length}`);
  });
  if (!$("#mdl")) return;
  found.sort((x, y) => x.a.n - y.a.n);
  const ok = found.filter(f => f.r).length;
  $("#fcs").textContent = `Ho trovato ${ok} copertine su ${missing.length}.${improve ? " A sinistra quella di adesso, a destra quella nuova." : ""} Controlla che siano giuste: togli la spunta a quelle sbagliate, poi salva.`;
  $("#fcl").classList.toggle("imp", !!improve);
  $("#fcl").innerHTML = found.map((f, i) => `<label class="fc ${f.r ? "" : "none"}"><input type="checkbox" data-i="${i}" ${f.r ? "checked" : "disabled"}>
    ${improve ? `<div class="fcimg old">${f.a.cover ? `<img src="${esc(f.a.cover)}" alt="" referrerpolicy="no-referrer">` : "<span>—</span>"}</div>` : ""}<div class="fcimg">${f.r ? `<img src="${esc(f.r.thumb)}" alt="">` : "<span>Non trovata</span>"}</div>
    <div><b>${esc(f.a.title)}</b><span>${esc(f.a.artist)}${f.a.year ? " · " + esc(f.a.year) : ""}</span>${f.r ? `<small>${esc(f.r.src)}: ${esc(f.r.title)} · ${f.r.size}px</small>` : `<small>Puoi cercarla a mano da Modifica</small>`}</div></label>`).join("");
  $("#fca").hidden = false;
  $("#fcsave").onclick = async e => {
    const sel = [...m.querySelectorAll(".fcl input:checked")].map(x => found[+x.dataset.i]);
    if (!sel.length) return closeModal();
    busy(e.target, true);
    let n = 0; const upd = new Map();
    await pool(sel, 3, async f => {
      const out = { ...f.a, cover: f.r.url }; delete out.n; delete out.updated;
      try { const s = await api("/api/albums/" + encodeURIComponent(f.a.id), { method: "PUT", body: out }); upd.set(f.a.id, s); n++; } catch {}
      $("#fcs").textContent = `Salvo… ${n} di ${sel.length}`;
    });
    commit(C.D.map(x => upd.get(x.id) || x));
    closeModal(); toast(`${n} copertine aggiornate.`);
  };
}

// ---------- dalla lista dei desideri alla collezione ----------
async function bought(id) {
  const a = C.D.find(x => x.id === id); if (!a) return;
  const out = { ...a, wish: "", added: new Date().toISOString().slice(0, 10) }; delete out.n; delete out.updated;
  try {
    const s = await api("/api/albums/" + encodeURIComponent(id), { method: "PUT", body: out });
    commit(C.D.map(x => x.id === id ? s : x)); C.close(); toast(`"${a.title}" è entrato nella collezione!`);
  } catch (err) { toast(err.message, 1); }
}

// ---------- importazione CSV di Music Buddy ----------
function parseCSV(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift().map(h => h.replace(/^\uFEFF/, "").trim());
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
function sideOf(title) {
  const m = title.match(/^([A-Za-z]{1,3}\d{0,2}[a-z]?(?:-\d+)?|\d+(?:-\d+)?|DVD-?\d+)\.\s+(.*)$/);
  if (!m) return ["", "", title];
  const [, code, name] = m;
  let x;
  if ((x = code.match(/^CD(\d*)-(\d+)$/i))) return [`CD ${x[1] || 1}`, x[2], name];
  if (/^CD\d+$/i.test(code)) return ["CD", code.slice(2), name];
  if (/^DVD-?\d+$/i.test(code)) return ["DVD", code.replace(/\D/g, ""), name];
  if ((x = code.match(/^(\d+)-(\d+)$/))) return [`Disco ${x[1]}`, x[2], name];
  if (/^\d+$/.test(code)) return ["", code, name];
  if ((x = code.match(/^([A-Za-z])(\d+[a-z]?)$/))) return [`Lato ${x[1].toUpperCase()}`, x[2], name];
  return ["", code, name];
}
function fromMusicBuddy(r) {
  let tracks = []; try { tracks = JSON.parse(r["Tracks"] || "[]"); } catch {}
  const groups = [];
  for (const t of tracks) {
    const [g, n, name] = sideOf(t.title || "");
    if (!groups.length || groups[groups.length - 1].side !== g) groups.push({ side: g, tracks: [] });
    groups[groups.length - 1].tracks.push([n, name, parseInt(t.duration) || 0]);
  }
  return {
    artist: (r["Artist"] || "").replace(/ \(\d+\)$/, ""), title: r["Title"] || "", year: r["Release Year"] || "", country: r["Country"] || "",
    format: r["Format"] || "", media: r["Media"] || "", discs: r["Number Of Volumes"] || "",
    genres: (r["Genres"] || "").replace(/,/g, ", "), styles: (r["Styles"] || "").replace(/,/g, ", "), label: (r["Labels"] || "").replace(/,/g, ", "),
    catno: r["Catalog Number"] || "", barcode: r["UPC-EAN13"] || "", discogs: r["discogs Release ID"] || "", cover: r["Uploaded Image URL"] || "",
    added: (r["Date Added"] || "").slice(0, 10).replace(/\//g, "-"), credits: (r["Performers"] || "").split(",").map(x => x.trim()).filter(Boolean),
    anecdote: "", notes: r["Notes"] || "", groups,
  };
}
// ---------- importazione da file ----------
// Numbers (Apple), Excel, CSV, testo "Artista - Titolo" oppure il CSV di Music Buddy.
// Ogni file diventa una categoria (es. LISTA_MAXI_SINGLE_80 → "Maxi single anni 80").
// I dischi già presenti vengono saltati; quelli nuovi li cerco su Discogs.
const loadScript = src => new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Serve internet per leggere questo file.")); document.head.append(s); });
const catFromName = name => {
  let s = name.replace(/\.[^.]+$/, "").replace(/^\d+[-_]/, "").replace(/^lista[\s_-]*/i, "").replace(/[_]+/g, " ").trim();
  const m = s.match(/^maxi\s*single\s*(\d{2,4})$/i); if (m) return "Maxi single anni " + m[1];
  if (/^lp$/i.test(s)) return "LP";
  return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : "";
};
function snappy(buf) {
  let i = 0, s = 0; while (buf[i++] & 0x80) s++;
  const out = [];
  while (i < buf.length) {
    const t = buf[i++], k = t & 3;
    if (k === 0) { let L = t >> 2; if (L >= 60) { const nb = L - 59; L = 0; for (let j = 0; j < nb; j++) L |= buf[i + j] << (8 * j); i += nb; } L++; for (let j = 0; j < L; j++) out.push(buf[i + j]); i += L; }
    else { let L, off; if (k === 1) { L = ((t >> 2) & 7) + 4; off = ((t >> 5) << 8) | buf[i++]; } else if (k === 2) { L = (t >> 2) + 1; off = buf[i] | (buf[i + 1] << 8); i += 2; } else { L = (t >> 2) + 1; off = buf[i] | (buf[i + 1] << 8) | (buf[i + 2] << 16) | (buf[i + 3] << 24); i += 4; }
      for (let j = 0; j < L; j++) out.push(out[out.length - off]); }
  }
  return out;
}
function iwaStrings(data) {
  const res = [], dec = new TextDecoder("utf-8", { fatal: true });
  let buf = [];
  for (let i = 0; i + 4 <= data.length;) { const L = data[i + 1] | (data[i + 2] << 8) | (data[i + 3] << 16); buf = buf.concat(snappy(data.subarray(i + 4, i + 4 + L))); i += 4 + L; }
  const b = Uint8Array.from(buf);
  for (let i = 0; i < b.length - 2; i++) {
    if (b[i] !== 0x1A) continue;
    let j = i + 1, n = 0, sh = 0, ok = true;
    while (j < b.length) { const x = b[j++]; n |= (x & 0x7f) << sh; sh += 7; if (x < 0x80) break; if (sh > 28) { ok = false; break; } }
    if (!ok || n < 2 || n > 300 || j + n > b.length) continue;
    try { const t = dec.decode(b.subarray(j, j + n)); if (!/[\u0000-\u001f]/.test(t)) { res.push(t); i = j + n - 1; } } catch {}
  }
  return res;
}
async function linesFromFile(f) {
  const ext = (f.name.split(".").pop() || "").toLowerCase();
  if (ext === "numbers") {
    if (!window.JSZip) await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js");
    const z = await JSZip.loadAsync(f); const out = [];
    for (const n of Object.keys(z.files).filter(n => /^Index\/Tables\/DataList.*\.iwa$/.test(n))) out.push(...iwaStrings(await z.file(n).async("uint8array")));
    return out;
  }
  if (ext === "xlsx" || ext === "xls" || ext === "ods") {
    if (!window.XLSX) await loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js");
    const wb = XLSX.read(await f.arrayBuffer()); const out = [];
    for (const sn of wb.SheetNames) for (const r of XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, blankrows: false })) { const c = r.filter(v => v !== null && v !== undefined && String(v).trim()).map(String); if (c.length) out.push(c.length > 1 ? c[0] + " - " + c[1] : c[0]); }
    return out;
  }
  const txt = await f.text();
  if (ext === "csv") return parseCSVRows(txt).map(c => c.filter(v => v.trim())).filter(c => c.length).map(c => c.length > 1 ? c[0] + " - " + c[1] : c[0]);
  return txt.split(/\r?\n/);
}
function parseCSVRows(t) {
  const sep = (t.split("\n")[0].match(/;/g) || []).length > (t.split("\n")[0].match(/,/g) || []).length ? ";" : ",";
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < t.length; i++) { const ch = t[i];
    if (q) { if (ch === '"' && t[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === sep) { row.push(cur); cur = ""; } else if (ch === "\n") { row.push(cur.replace(/\r$/, "")); rows.push(row); row = []; cur = ""; } else cur += ch; }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
const wnorm = s => (s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, "").replace(/\(.*?\)|\[.*?\]/g, " ").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const wsim = (x, y) => { const A = new Set(wnorm(x).split(" ").filter(Boolean)), B = new Set(wnorm(y).split(" ").filter(Boolean)); if (!A.size || !B.size) return 0; let n = 0; A.forEach(w => B.has(w) && n++); return n / Math.min(A.size, B.size); };
function splitLine(line) {
  line = line.replace(/[–—]/g, "-").trim();
  if (line.includes("-")) { const i = line.indexOf("-"); return [line.slice(0, i).trim(), line.slice(i + 1).trim()]; }
  const m = line.match(/^(.{4,}?)\.(\S.*)$/); if (m) return [m[1].trim(), m[2].trim()];
  return ["", line];
}
const niceCase = s => s.replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase());
// già presente? per riga salvata, per riga originale nelle note, o per artista e titolo simili
function makeExisting(list) {
  const rows = new Set(), items = list.map(a => ({ a: wnorm(a.artist), t: wnorm(a.title), raw: a }));
  for (const a of list) { if (a.riga) rows.add(wnorm(a.riga)); const m = (a.notes || "").match(/Riga originale: (.*?)(?=\s*Lista:|$)/); if (m) rows.add(wnorm(m[1])); }
  return line => {
    if (rows.has(wnorm(line))) return true;
    const [ar, ti] = splitLine(line); if (!ti) return true;
    return items.some(x => wsim(ti, x.t) >= 0.8 && (!ar || wsim(ar, x.a) >= 0.6 || wsim(line, x.a + " " + x.t) >= 0.85));
  };
}
let dgLast = 0;
async function dgSlow(path) { const w = 1100 - (Date.now() - dgLast); if (w > 0) await new Promise(r => setTimeout(r, w)); dgLast = Date.now(); return dgGet(path).catch(async e => { if (/429|quickly/i.test(e.message)) { await new Promise(r => setTimeout(r, 20000)); dgLast = Date.now(); return dgGet(path); } throw e; }); }
async function lookupLine(line, cat) {
  const [artist, title] = splitLine(line), maxi = /maxi|single|12/i.test(cat), q = (artist + " " + title).trim();
  const tries = [maxi ? `/database/search?type=release&format=12%22&per_page=25&q=${encodeURIComponent(q)}` : `/database/search?type=master&per_page=25&q=${encodeURIComponent(q)}`, `/database/search?type=release&format=Vinyl&per_page=25&q=${encodeURIComponent(q)}`];
  for (const p of tries) {
    const res = (await dgSlow(p).catch(() => ({}))).results || [];
    let best = null, bs = 0;
    for (const r of res) {
      const [ra, ...rt] = (r.title || "").split(" - ");
      let st = wsim(title, rt.join(" - ")), sa = artist ? wsim(artist, ra) : 1;
      if (!artist) { st = wsim(q, r.title); sa = 1; }
      if (st < 0.6 || sa < 0.5) continue;
      const s = st * 2 + sa + ((r.format || []).includes("Vinyl") ? .3 : 0) + (r.country === "Italy" ? .2 : 0);
      if (s > bs) { bs = s; best = r; }
    }
    if (best) {
      let id = best.id;
      if (best.type === "master") { const m = await dgSlow("/masters/" + id).catch(() => null); id = m?.main_release; }
      if (id) { await new Promise(r => setTimeout(r, Math.max(0, 1100 - (Date.now() - dgLast)))); dgLast = Date.now(); const d = await dgRelease(id).catch(() => null); if (d) return d; }
    }
  }
  return null;
}
async function officialCover(d) {
  try {
    const res = await api("/api/covers?q=" + encodeURIComponent((d.artist.replace(/^Artisti vari$/i, "") + " " + d.title).trim()));
    const b = bestCover({ artist: d.artist, title: d.title, year: d.year }, res.filter(r => r.src === "Deezer" || r.src === "iTunes"));
    return b ? b.url : "";
  } catch { return ""; }
}
function importForm() {
  const m = modal(`<h2>Importa dischi da file</h2>
    <p class="pnote">Va bene un file <b>Numbers</b> o <b>Excel</b>, un <b>CSV</b> o un <b>testo</b> con una riga per disco, scritta "Artista - Titolo" (per esempio "883 - Hanno ucciso l'Uomo Ragno"), oppure il CSV di Music Buddy. Puoi sceglierne più di uno insieme: <b>ogni file diventa una categoria</b> (LISTA_MAXI_SINGLE_80 → "Maxi single anni 80"). I dischi che hai già vengono saltati: cerco su Discogs solo quelli nuovi, con brani, etichetta e copertina.</p>
    <label class="upl big">Scegli i file<input type="file" multiple accept=".numbers,.xlsx,.xls,.ods,.csv,.txt,text/csv,text/plain" id="csvf"></label>
    <div id="impl"></div>
    <label class="tg" id="csvuw" hidden><input type="checkbox" id="csvu"><span>Music Buddy: aggiorna anche i dischi che ho già (sovrascrive le modifiche)</span></label>
    <p class="pnote" id="csvi"></p>
    <div class="mact"><button class="btn" id="csvgo" disabled>Importa</button><button class="btn ghost" data-close>Chiudi</button></div>`, "small");
  let mb = [], todo = [], stop = false;
  m.querySelector("#csvf").onchange = async e => {
    const files = [...e.target.files]; if (!files.length) return;
    mb = []; todo = []; $("#csvi").textContent = "Leggo i file…"; $("#csvgo").disabled = true;
    const exists = makeExisting(C.D), seen = new Set(), summary = [];
    try {
      for (const f of files) {
        if (/\.csv$/i.test(f.name)) { const txt = await f.text(); const rows = parseCSV(txt); if (rows.length && "Title" in rows[0]) { mb.push(...rows.filter(r => r["Title"])); summary.push(`${esc(f.name)}: ${rows.length} dischi di Music Buddy`); continue; } }
        const cat = catFromName(f.name), lines = (await linesFromFile(f)).map(s => s.replace(/\s+/g, " ").trim()).filter(s => s.length > 1);
        let nuovi = 0, gia = 0;
        for (const l of lines) { const k = wnorm(l); if (seen.has(k)) continue; seen.add(k); if (exists(l)) gia++; else { nuovi++; todo.push({ line: l, cat }); } }
        summary.push(`<b>${esc(cat || f.name)}</b>: ${lines.length} righe, ${gia} già presenti, <b>${nuovi} nuovi</b>`);
      }
      $("#impl").innerHTML = `<ul class="implist">${summary.map(s => `<li>${s}</li>`).join("")}</ul>`;
      $("#csvuw").hidden = !mb.length;
      const n = todo.length + mb.length;
      $("#csvi").textContent = n ? (todo.length ? `Da aggiungere: ${todo.length} dischi. Per ognuno cerco i dati su Discogs (circa ${Math.ceil(todo.length * 2.5 / 60)} minuti): tieni aperta questa pagina.` : "") : "Niente di nuovo: tutti i dischi dei file ci sono già.";
      $("#csvgo").disabled = !n;
    } catch (err) { $("#csvi").textContent = "Non riesco a leggere il file: " + err.message; }
  };
  m.querySelector("#csvgo").onclick = async e => {
    const btn = e.target; busy(btn, true);
    try {
      let added = 0, found = 0;
      if (mb.length) { const r = await api("/api/import", { method: "POST", body: { albums: mb.map(fromMusicBuddy), update: $("#csvu").checked } }); added += r.added; }
      const out = [], day = new Date().toISOString().slice(0, 10);
      for (let i = 0; i < todo.length && !stop; i++) {
        const { line, cat } = todo[i];
        $("#csvi").textContent = `Cerco ${i + 1} di ${todo.length}: ${line}`;
        let d = await lookupLine(line, cat).catch(() => null);
        if (d) { found++; const cv = await officialCover(d); if (cv) d.cover = cv; }
        else { const [ar, ti] = splitLine(line); d = { artist: niceCase(ar) || "Da controllare", title: niceCase(ti), media: "Vinile", format: /maxi/i.test(cat) ? "Maxi single" : "", groups: [], credits: [], notes: `Non trovato su Discogs: da controllare. Riga originale: ${line}` }; }
        d.lista = cat; d.riga = line; d.added = day; out.push(d);
        if (out.length >= 25 || i === todo.length - 1) { const r = await api("/api/import", { method: "POST", body: { albums: out.splice(0) } }); added += r.added; }
      }
      await loadCollection(C.owner?.username || me.username);
      closeModal(); toast(`Aggiunti ${added} dischi${todo.length ? ` (${found} trovati su Discogs, ${todo.length - found} da controllare)` : ""}.`);
    } catch (err) { $("#csvi").textContent = err.message; busy(btn, false); }
  };
  m.addEventListener("click", e => { if (e.target.closest("[data-close]")) stop = true; });
}

// ---------- profili (solo amministratore) ----------
async function usersForm() {
  users = await api("/api/users").catch(() => users);
  const m = modal(`<h2>Profili e utenti</h2>
    <ul class="ulist">${users.map(u => `<li><b>${esc(u.name)}</b> <span>${u.email ? esc(u.email) : "<i>nessuna mail</i>"} · ${u.count} dischi</span><button class="mini ghost" data-mail="${esc(u.username)}" data-name="${esc(u.name)}" data-cur="${esc(u.email || "")}">Mail</button>${u.username !== me.username ? `<button class="mini ghost" data-reset="${esc(u.username)}" data-name="${esc(u.name)}">Nuova password</button><button class="mini ghost" data-del="${esc(u.username)}">Elimina</button>` : ""}</li>`).join("")}</ul>
    <h3>Nuovo profilo</h3>
    <form id="uf" class="form">
      <label>Nome<input name="name" required placeholder="Tony"></label>
      <label>Mail<input name="email" type="email" required autocapitalize="none" placeholder="tony@esempio.it"></label>
      <label>Password provvisoria<input name="password" type="password" required minlength="6" autocomplete="new-password"></label>
      <p class="pnote">Dagli mail e password: entrando potrà cambiarla e caricare i suoi dischi.</p>
      <p class="ferr" id="uerr"></p>
      <div class="mact"><button class="btn" type="submit">Crea profilo</button><button class="btn ghost" type="button" data-close>Chiudi</button></div>
    </form>`, "small");
  m.querySelector("#uf").onsubmit = async e => {
    e.preventDefault();
    try { await api("/api/users", { method: "POST", body: Object.fromEntries(new FormData(e.target)) }); toast("Profilo creato."); usersForm(); drawAccount(); }
    catch (err) { $("#uerr").textContent = err.message; }
  };
  m.querySelector(".ulist").onclick = async e => {
    const ml = e.target.closest("[data-mail]");
    if (ml) {
      const v = prompt("Mail per entrare di " + ml.dataset.name + ":", ml.dataset.cur || "");
      if (v === null) return;
      try { await api("/api/users/" + encodeURIComponent(ml.dataset.mail) + "/email", { method: "POST", body: { email: v.trim() } }); toast("Mail di " + ml.dataset.name + " salvata."); if (ml.dataset.mail === me.username) { me.email = v.trim().toLowerCase(); ls.set("utente", me); } users = await api("/api/users").catch(() => users); drawAccount(); usersForm(); }
      catch (err) { toast(err.message, 1); }
      return;
    }
    const r = e.target.closest("[data-reset]"); if (r) return resetForm(r.dataset.reset, r.dataset.name);
    const b = e.target.closest("[data-del]"); if (!b) return;
    if (!await ask(`Eliminare il profilo ${b.dataset.del} e tutti i suoi dischi?`, "Elimina", 1)) return usersForm();
    try { await api("/api/users/" + encodeURIComponent(b.dataset.del), { method: "DELETE" }); toast("Profilo eliminato."); usersForm(); }
    catch (err) { toast(err.message, 1); }
  };
}
function passwordForm() {
  const m = modal(`<h2>La tua password</h2>
    <p class="pnote">Per sicurezza la password viene salvata cifrata: nemmeno il sito la conosce, quindi non si può leggere quella vecchia. Puoi però scriverla qui, vederla con "Mostra" e cambiarla quando vuoi.</p>
    <form id="pf" class="form">
    <label>Mail<input value="${esc(me?.email || me?.username || "")}" readonly></label>
    <label>Password attuale<input name="old" type="password" required autocomplete="current-password"></label>
    <label>Nuova password<input name="password" type="password" required minlength="6" autocomplete="new-password"></label>
    <p class="pnote">Almeno 6 caratteri. Se l'hai dimenticata, chiedi all'amministratore di reimpostarla.</p>
    <p class="ferr" id="perr"></p>
    <div class="mact"><button class="btn" type="submit">Salva la nuova password</button><button class="btn ghost" type="button" data-close>Annulla</button></div></form>`, "small");
  m.querySelector("#pf").onsubmit = async e => {
    e.preventDefault();
    try { await api("/api/password", { method: "POST", body: Object.fromEntries(new FormData(e.target)) }); closeModal(); toast("Password cambiata."); }
    catch (err) { $("#perr").textContent = err.message; }
  };
}
function emailForm() {
  const m = modal(`<h2>La tua mail</h2>
    <p class="pnote">È la mail con cui entri nel catalogo, anche dalle app per Mac e Windows. Il nome della tua collezione non cambia.</p>
    <form id="ef2" class="form">
    <label>Mail<input name="email" type="email" required autocapitalize="none" value="${esc(me?.email || "")}" placeholder="nome@esempio.it"></label>
    <label>Password attuale<input name="password" type="password" required autocomplete="current-password"></label>
    <p class="ferr" id="eerr"></p>
    <div class="mact"><button class="btn" type="submit">Salva</button><button class="btn ghost" type="button" data-close>Annulla</button></div></form>`, "small");
  m.querySelector("#ef2").onsubmit = async e => {
    e.preventDefault();
    try { const r = await api("/api/email", { method: "POST", body: Object.fromEntries(new FormData(e.target)) }); me.email = r.email; ls.set("utente", me); closeModal(); toast("Mail salvata: da ora entri con " + r.email); drawAccount(); }
    catch (err) { $("#eerr").textContent = err.message; }
  };
}
function resetForm(username, name) {
  const m = modal(`<h2>Nuova password per ${esc(name)}</h2>
    <p class="pnote">Scrivi una password nuova per <b>${esc(username)}</b> e dagliela: potrà cambiarla lui entrando.</p>
    <form id="rf" class="form">
    <label>Nuova password<input name="password" type="password" required minlength="6" autocomplete="new-password"></label>
    <p class="ferr" id="rerr"></p>
    <div class="mact"><button class="btn" type="submit">Salva</button><button class="btn ghost" type="button" data-close>Annulla</button></div></form>`, "small");
  m.querySelector("#rf").onsubmit = async e => {
    e.preventDefault();
    try { await api("/api/users/" + encodeURIComponent(username) + "/password", { method: "POST", body: Object.fromEntries(new FormData(e.target)) }); toast("Password di " + name + " reimpostata."); usersForm(); }
    catch (err) { $("#rerr").textContent = err.message; }
  };
}

// ---------- pulsanti ----------
document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const act = b.dataset.act;
  if (act === "userstab") { drawUsers(); window.CAT.showTab?.("users"); return; }
  if (act === "login") loginForm(false);
  else if (act === "register" || act === "setup") loginForm(true);
  else if (act === "logout") logout();
  else if (act === "add") { $("#panel").hidden || $("#closeP").click(); editor(null); }
  else if (act === "edit") { const a = C.D.find(x => x.id === b.dataset.id); if (a) editor(a); }
  else if (act === "import") importForm();
  else if (act === "bought") bought(b.dataset.id);
  else if (act === "covers") { $("#panel").hidden || $("#closeP").click(); findCovers(); }
  else if (act === "email") emailForm();
  else if (act === "better") { $("#panel").hidden || $("#closeP").click(); findCovers(true); }
  else if (act === "users") usersForm();
  else if (act === "password") passwordForm();
});

// quando torni sull'app riprendo gli ultimi dati dal server
let lastRefresh = 0;
C.refresh = () => { if (!API || !C.owner || $("#mdl") || Date.now() - lastRefresh < 20000) return; lastRefresh = Date.now(); loadCollection(C.owner.username); };

// ---------- avvio ----------
// mostro subito l'ultima copia salvata (solo se hai fatto l'accesso), così la pagina non "salta"
const shown = (async () => {
  if (API && token && me) {
    const last = ls.get("collezione") || me.username;
    guestMode(false);
    const cached = await idb.get("cache_" + last);
    if (cached && cached.length) { C.owner = { username: last, name: ls.get("nome_" + last) || last, mine: me.username === last }; C.setData(cached); }
  } else if (API) guestMode(true);
  drawAddButton();
})();
(async () => {
  await shown;
  drawAccount();
  if (!API) return;
  if (!token) return guestMode(true);
  try {
    me = (await api("/api/me")).user; ls.set("utente", me);
    users = await api("/api/users").catch(() => []);
  } catch (e) { if (!me) return; /* senza internet: uso la copia salvata */ }
  if (!me) return guestMode(true);
  await loadCollection(me.admin ? (ls.get("collezione") || me.username) : me.username);
})();
})();
