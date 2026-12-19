{
const D = window.CATALOGO || [];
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
const img = a => a.cover ? `<img src="${esc(a.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-id="${esc(a.id)}" onerror="coverFail(this)">` : phHTML(a);
const rec = a => `<div class="rec" style="${col(a)}"><div class="disc"></div><div class="sleeve">${img(a)}</div></div>`;
const vinyl = a => /vinil|LP|EP|box/i.test(a.media + a.format) || a.groups.some(g => g.side.startsWith("Lato"));

// testata
const artists = new Set(D.map(a => a.artist)).size;
const tracks = D.reduce((n,a)=>n+ntr(a),0);
$("#stats").innerHTML = [[D.length,"dischi"],[artists,"artisti"],[tracks.toLocaleString("it-IT"),"brani"]].map(([v,l])=>`<div><b>${v}</b><span>${l}</span></div>`).join("");
const withStory = D.filter(a => a.anecdote);
const sp = withStory[new Date().getDate() % (withStory.length || 1)] || D[0];
if (sp) {
  $("#spot").innerHTML = `${rec(sp)}<div class="txt"><small>Disco del giorno</small><h2>${esc(sp.title)}</h2><p>${esc(sp.artist)} · ${esc(sp.year)}</p>${sp.anecdote?`<div class="q">${esc(sp.anecdote)}</div>`:""}</div>`;
  $("#spot").onclick = () => location.hash = sp.id;
  $("#hero").style.setProperty("--glow", `hsl(${hue(sp)} 50% 26%)`);
}

// generi
let genre = "";
const genres = [...new Set(D.flatMap(a => a.genres.split(", ").filter(Boolean)))].sort();
const drawChips = () => $("#chips").innerHTML = ["", ...genres].map(g => `<button class="chip" data-g="${esc(g)}" aria-pressed="${g===genre}">${g?esc(g):"Tutti"}</button>`).join("");
drawChips();
$("#chips").onclick = e => { const c = e.target.closest(".chip"); if (!c) return; genre = c.dataset.g; drawChips(); list(); };

function list() {
  const q = $("#q").value.trim().toLowerCase(), s = $("#sort").value;
  let r = D.filter(a => (!genre || a.genres.includes(genre)) &&
    (!q || (a.artist+" "+a.title+" "+a.groups.map(x=>x.tracks.map(t=>t[1]).join(" ")).join(" ")).toLowerCase().includes(q)));
  if (s === "year") r = [...r].sort((a,b)=>(a.year||"9999").localeCompare(b.year||"9999"));
  if (s === "added") r = [...r].sort((a,b)=>b.added.localeCompare(a.added));
  $("#count").textContent = r.length === D.length ? "" : `${r.length} dischi trovati`;
  $("#grid").innerHTML = r.length ? r.map(a => `<button class="card" data-id="${esc(a.id)}">${rec(a)}<h3>${esc(a.title)}</h3><p>${esc(a.artist)}${a.year?" · "+esc(a.year):""}${+a.discs>1?`<span class="badge">${esc(a.discs)} LP</span>`:""}</p></button>`).join("")
    : `<p class="empty">Nessun disco trovato.</p>`;
}

// una pagina A4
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
      <span class="num">N° ${num(a.n)}</span>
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
  for (const s of ["#hero","#chips","#count","#grid"]) $(s).hidden = true;
  const d = $("#detail"); d.hidden = false;
  d.innerHTML = `<div class="dhead" style="${col(a)}"><div class="dhead-in">${rec(a)}<div class="meta"><small>N° ${num(a.n)}${a.year?" · "+esc(a.year):""}</small><h2>${esc(a.title)}</h2><p>${esc(a.artist)}</p>
    <div class="tools"><button class="btn ghost" id="back">← Tutti i dischi</button><button class="btn" id="printOne">Stampa o salva in PDF</button></div></div></div></div>
    <div class="sheetwrap"><p class="lbl">Anteprima della pagina A4</p>${page(a)}</div>`;
  $("#back").onclick = () => { location.hash = ""; };
  $("#printOne").onclick = () => printPages([a]);
  fit(d.querySelector(".sheetwrap .page"));
  scrollTo(0,0);
}
function home() { $("#detail").hidden = true; for (const s of ["#hero","#chips","#count","#grid"]) $(s).hidden = false; }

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
function printPages(arr, full) {
  const cover = full ? `<article class="page cover-page"><div class="big"><div class="disc" style="--lbl:#ff5a36;position:relative"></div></div><div></div><div><h1>Catalogo<br><em>dischi</em></h1><p>${D.length} dischi · ${artists} artisti · aggiornato al ${new Date().toLocaleDateString("it-IT")}</p></div></article>` : "";
  const idx = full ? `<article class="page index-page"><h2>Indice</h2><ol>${D.map(a=>`<li><span>${num(a.n)}</span><div><b>${esc(a.artist)}</b> — ${esc(a.title)}</div></li>`).join("")}</ol></article>` : "";
  const pr = $("#print");
  pr.innerHTML = cover + idx + arr.map(page).join("");
  pr.classList.add("measure");
  const go = () => {
    if (full) paginateIndex(pr.querySelector(".index-page"));
    pr.querySelectorAll(".page:not(.cover-page):not(.index-page)").forEach(fit);
    pr.classList.remove("measure");
    setTimeout(() => window.print(), 200);
  };
  const imgs = [...pr.querySelectorAll("img")];
  imgs.forEach(i => i.loading = "eager");
  Promise.all([document.fonts?.ready, ...imgs.map(i => i.complete ? 0 : new Promise(r => { i.addEventListener("load", r); i.addEventListener("error", r); }))]).then(go);
}
window.printPages = printPages; window.fitPage = fit;

$("#q").oninput = $("#sort").onchange = list;
$("#grid").onclick = e => { const c = e.target.closest(".card"); if (c) location.hash = c.dataset.id; };
$("#home").onclick = () => { location.hash = ""; };
$("#printAll").onclick = () => printPages(D, true);
addEventListener("hashchange", () => location.hash.length > 1 ? show(decodeURIComponent(location.hash.slice(1))) : home());
list();
if (location.hash.length > 1) show(decodeURIComponent(location.hash.slice(1)));

// web app offline
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(()=>{});
}
