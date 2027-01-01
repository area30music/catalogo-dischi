// API del Catalogo dischi: login, profili e dischi salvati nel database D1 di Cloudflare.
// Il sito (GitHub Pages) legge e scrive i dischi qui.

const SESSION_DAYS = 60;
const enc = new TextEncoder();

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
  "Access-Control-Max-Age": "86400",
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...cors } });
const err = (msg, status = 400) => json({ error: msg }, status);

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
const randomHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 100000 }, key, 256);
  return hex(bits);
}
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const cleanUser = u => (u || "").toString().trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");

async function currentUser(req, env) {
  const h = req.headers.get("Authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!token) return null;
  const row = await env.DB.prepare(
    "SELECT u.id, u.username, u.name, u.admin, u.email, s.expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?"
  ).bind(token).first();
  if (!row || row.expires < Date.now()) return null;
  return { id: row.id, username: row.username, name: row.name, admin: !!row.admin, email: row.email || "", token };
}

async function newSession(env, userId) {
  const token = randomHex(32);
  await env.DB.prepare("INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)")
    .bind(token, userId, Date.now() + SESSION_DAYS * 864e5).run();
  return token;
}

const cleanEmail = s => (s || "").toString().trim().toLowerCase().slice(0, 120);
const okEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
async function emailTaken(env, email, exceptId) {
  const r = await env.DB.prepare("SELECT id FROM users WHERE lower(email) = ?").bind(email).first();
  return r && r.id !== exceptId;
}
async function createUser(env, { username, name, password, admin, email }) {
  email = cleanEmail(email);
  if (email) {
    if (!okEmail(email)) throw new Error("La mail non sembra giusta.");
    if (await emailTaken(env, email)) throw new Error("Esiste già un account con questa mail.");
    // nome utente interno ricavato dalla mail (non serve più per entrare)
    if (!username) { const base = cleanUser(email.split("@")[0]) || "utente"; username = base; for (let k = 2; await env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(username).first(); k++) username = base + k; }
  }
  username = cleanUser(username);
  if (username.length < 2) throw new Error("Il nome utente deve avere almeno 2 caratteri (lettere e numeri).");
  if ((password || "").length < 6) throw new Error("La password deve avere almeno 6 caratteri.");
  const exists = await env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(username).first();
  if (exists) throw new Error("Esiste già un utente con questo nome.");
  const salt = randomHex(16);
  const pass_hash = await hashPassword(password, salt);
  const r = await env.DB.prepare("INSERT INTO users (username, name, pass_hash, salt, admin, created, email) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(username, (name || username).toString().slice(0, 60), pass_hash, salt, admin ? 1 : 0, new Date().toISOString(), email || null).run();
  return { id: r.meta.last_row_id, username };
}

// pulisce un disco ricevuto dal sito, tenendo solo i campi previsti
const FIELDS = ["artist", "title", "year", "country", "format", "media", "discs", "genres", "styles", "label", "catno", "barcode", "discogs", "cover", "added", "anecdote", "video", "notes", "wish", "lista", "riga"];
function cleanAlbum(a) {
  const o = {};
  for (const f of FIELDS) o[f] = (a?.[f] ?? "").toString().slice(0, f === "anecdote" || f === "notes" ? 4000 : 300);
  const cv = (a?.cover ?? "").toString();
  o.cover = /^data:image\/(jpeg|png|webp);base64,/.test(cv) ? cv.slice(0, 700000) : /^https:\/\//.test(cv) ? cv.slice(0, 1000) : "";
  o.credits = Array.isArray(a?.credits) ? a.credits.slice(0, 200).map(x => String(x).slice(0, 120)) : [];
  o.groups = Array.isArray(a?.groups) ? a.groups.slice(0, 60).map(g => ({
    side: String(g?.side ?? "").slice(0, 40),
    tracks: Array.isArray(g?.tracks) ? g.tracks.slice(0, 200).map(t => [String(t?.[0] ?? "").slice(0, 12), String(t?.[1] ?? "").slice(0, 300), Math.max(0, Math.min(36000, parseInt(t?.[2]) || 0))]) : [],
  })) : [];
  if (!o.title.trim()) throw new Error("Il titolo è obbligatorio.");
  if (!o.artist.trim()) throw new Error("L'artista è obbligatorio.");
  return o;
}
const slug = s => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "disco";

async function uniqueId(env, userId, base, keep) {
  let id = base, n = 1;
  while (true) {
    const r = await env.DB.prepare("SELECT 1 FROM albums WHERE user_id = ? AND id = ?").bind(userId, id).first();
    if (!r || id === keep) return id;
    id = `${base}-${++n}`;
  }
}


// ---- Discogs: la libreria più completa per vinili, compilation e stampe italiane ----
// serve un "token personale" di Discogs, salvato come segreto DISCOGS_TOKEN
const DG_UA = "CatalogoDischi/1.0 +https://area30music.github.io/catalogo-dischi/";
async function dgGet(env, path) {
  // la scheda di un disco si legge anche senza token; la ricerca invece lo richiede
  if (!env.DISCOGS_TOKEN && !path.startsWith("/releases/")) throw new Error("La ricerca su Discogs non è ancora collegata: puoi incollare qui il link del disco preso da discogs.com.");
  const H = { "User-Agent": DG_UA, Accept: "application/json" };
  if (env.DISCOGS_TOKEN) H.Authorization = "Discogs token=" + env.DISCOGS_TOKEN;
  const r = await fetch("https://api.discogs.com" + path, { headers: H });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  if (!r.ok) throw new Error("Discogs: " + (j?.message || r.status));
  return j;
}
async function discogsSearch(env, q, barcode) {
  const j = await dgGet(env, `/database/search?type=release&per_page=25&${barcode ? "barcode=" + encodeURIComponent(barcode) : "q=" + encodeURIComponent(q)}`);
  return (j.results || []).map(r => {
    const [artist, ...rest] = (r.title || "").split(" - ");
    return { src: "Discogs", id: "dg" + r.id, url: r.cover_image || "", thumb: r.thumb || r.cover_image || "", title: rest.join(" - ") || r.title, artist: rest.length ? artist : "",
      year: r.year || "", country: r.country || "", format: (r.format || []).slice(0, 3).join(", "), label: (r.label || [])[0] || "", catno: r.catno || "", size: 600 };
  });
}
const dgName = s => (s || "").replace(/\s\(\d+\)$/, "").replace(/\*$/, "");
const secs = d => { const p = (d || "").split(":").map(Number); return p.some(isNaN) ? 0 : p.reduce((a, b) => a * 60 + b, 0); };
async function discogsRelease(env, id) {
  const r = await dgGet(env, "/releases/" + encodeURIComponent(id));
  const groups = [];
  const fmt = (r.formats || [])[0] || {};
  const media = /vinyl/i.test(fmt.name) ? "Vinile" : /cd/i.test(fmt.name) ? "CD" : /cass/i.test(fmt.name) ? "Cassetta" : fmt.name || "";
  for (const t of r.tracklist || []) {
    if (t.type_ === "heading") continue;
    const pos = (t.position || "").trim();
    const m = pos.match(/^([A-Z]+)(\d*)/i);
    let side = "", num = pos;
    if (m && /^[A-Z]+$/i.test(m[1])) { side = "Lato " + m[1].toUpperCase(); num = m[2] || "1"; }
    else if (/^\d+-\d+/.test(pos)) { side = "Disco " + pos.split("-")[0]; num = pos.split("-")[1]; }
    if (!groups.length || groups[groups.length - 1].side !== side) groups.push({ side, tracks: [] });
    const who = (t.artists || []).map(a => dgName(a.anv || a.name) + (a.join ? " " + a.join + " " : "")).join("").trim();
    groups[groups.length - 1].tracks.push([num, (who ? who + " – " : "") + (t.title || ""), secs(t.duration)]);
  }
  const img = (r.images || []).find(i => i.type === "primary") || (r.images || [])[0];
  const lab = (r.labels || [])[0] || {};
  return {
    source: "Discogs", artist: (r.artists || []).map(a => dgName(a.anv || a.name) + (a.join ? " " + a.join + " " : "")).join("").replace(/^Various$/, "Artisti vari").trim(),
    title: r.title || "", year: String(r.year || r.released || "").slice(0, 4), country: r.country || "",
    label: dgName(lab.name), catno: lab.catno || "", barcode: ((r.identifiers || []).find(i => i.type === "Barcode")?.value || "").replace(/\D/g, ""),
    media, format: [fmt.name, ...(fmt.descriptions || [])].filter(Boolean).join(", "), discs: String(fmt.qty || ""),
    genres: (r.genres || []).join(", "), styles: (r.styles || []).join(", "), discogs: String(r.id), cover: img?.uri || "",
    credits: (r.extraartists || []).slice(0, 60).map(a => `${a.role}: ${dgName(a.anv || a.name)}`), groups,
  };
}

// ricerca copertine e dati su Deezer e iTunes (gratuiti, senza chiave)
async function searchCovers(q, debug) {
  const out = [];
  const H = { headers: { "User-Agent": "Mozilla/5.0 (CatalogoDischi)", Accept: "application/json" } };
  const get = async u => { const r = await fetch(u, H); const t = await r.text(); try { return JSON.parse(t); } catch { throw new Error(`${r.status} ${t.slice(0, 80)}`); } };
  const [dz, it] = await Promise.allSettled([
    get(`https://api.deezer.com/search/album?limit=8&q=${encodeURIComponent(q)}`),
    get(`https://itunes.apple.com/search?entity=album&limit=8&country=it&term=${encodeURIComponent(q)}`),
  ]);
  if (debug) return { deezer: dz.status === "fulfilled" ? (dz.value?.data || []).length : String(dz.reason), itunes: it.status === "fulfilled" ? (it.value?.results || []).length : String(it.reason) };
  if (dz.status === "fulfilled") for (const a of dz.value?.data || [])
    if (a.cover_xl) out.push({ src: "Deezer", id: "dz" + a.id, url: a.cover_xl, thumb: a.cover_medium, title: a.title, artist: a.artist?.name || "", size: 1000 });
  if (it.status === "fulfilled") for (const a of it.value?.results || [])
    if (a.artworkUrl100) out.push({ src: "iTunes", id: "it" + a.collectionId, url: a.artworkUrl100.replace("100x100bb", "1400x1400bb"), thumb: a.artworkUrl100.replace("100x100bb", "300x300bb"), title: a.collectionName, artist: a.artistName, year: (a.releaseDate || "").slice(0, 4), size: 1400 });
  return out;
}
// dati di un album da Deezer, per compilare velocemente un disco nuovo
async function lookupAlbum(deezerId) {
  const a = await fetch(`https://api.deezer.com/album/${encodeURIComponent(deezerId)}`, { headers: { "User-Agent": "Mozilla/5.0 (CatalogoDischi)" } }).then(r => r.json());
  if (!a || a.error) throw new Error("Album non trovato.");
  const discs = {};
  for (const t of a.tracks?.data || []) (discs[t.disk_number || 1] ||= []).push(t);
  const nd = Object.keys(discs).length;
  return {
    artist: a.artist?.name || "", title: a.title || "", year: (a.release_date || "").slice(0, 4), label: a.label || "",
    genres: (a.genres?.data || []).map(g => g.name).join(", "), cover: a.cover_xl || "", barcode: a.upc || "",
    groups: Object.entries(discs).map(([d, ts]) => ({ side: nd > 1 ? `Disco ${d}` : "", tracks: ts.map((t, i) => [String(i + 1), t.title, t.duration || 0]) })),
  };
}

// ricerca per codice a barre: prima MusicBrainz (ha i lati dei vinili e il n° di catalogo), poi Deezer
const MB_UA = { headers: { "User-Agent": "CatalogoDischi/1.0 ( https://github.com/area30music/catalogo-dischi )", Accept: "application/json" } };
const mediaIt = f => /vinyl|12"|7"|10"/i.test(f) ? "Vinile" : /cd/i.test(f) ? "CD" : /cassette/i.test(f) ? "Cassetta" : /dvd/i.test(f) ? "DVD" : f || "";
async function byBarcode(code, debug) {
  code = (code || "").replace(/\D/g, "");
  if (code.length < 8) throw new Error("Codice a barre non valido.");
  const sr = await fetch(`https://musicbrainz.org/ws/2/release/?query=barcode:${code}&fmt=json&limit=5`, MB_UA).catch(e => ({ ok: false, status: 0, text: async () => String(e) }));
  const stxt = await sr.text();
  let s = null; try { s = JSON.parse(stxt); } catch {}
  if (debug) return { mbStatus: sr.status, mb: stxt.slice(0, 300) };
  const rel = s?.releases?.[0];
  if (rel) {
    const r = await fetch(`https://musicbrainz.org/ws/2/release/${rel.id}?inc=artist-credits+labels+recordings+release-groups+genres&fmt=json`, MB_UA).then(x => x.json());
    const media = r.media || [];
    const groups = [];
    media.forEach((m, mi) => {
      for (const t of m.tracks || []) {
        const num = String(t.number || t.position || "");
        const side = /^[A-Za-z]\d*/.test(num) && !/^\d/.test(num) ? "Lato " + num[0].toUpperCase() : media.length > 1 ? `${mediaIt(m.format) || "Disco"} ${mi + 1}` : "";
        const n = /^[A-Za-z]/.test(num) ? num.slice(1) || "1" : num;
        if (!groups.length || groups[groups.length - 1].side !== side) groups.push({ side, tracks: [] });
        groups[groups.length - 1].tracks.push([n, t.title || t.recording?.title || "", Math.round((t.length || 0) / 1000)]);
      }
    });
    const li = (r["label-info"] || [])[0] || {};
    const genres = [...(r.genres || []), ...(r["release-group"]?.genres || [])].sort((a, b) => b.count - a.count).map(g => g.name.replace(/\b\w/g, c => c.toUpperCase()));
    let cover = r["cover-art-archive"]?.front ? `https://coverartarchive.org/release/${r.id}/front-1200` : "";
    const artist = (r["artist-credit"] || []).map(a => a.name + (a.joinphrase || "")).join("").trim();
    if (!cover) { const c = await searchCovers(`${artist} ${r.title}`).catch(() => []); cover = c[0]?.url || ""; }
    return {
      source: "MusicBrainz", artist, title: r.title || "", year: (r.date || "").slice(0, 4), country: r.country || "",
      label: li.label?.name || "", catno: li["catalog-number"] || "", barcode: r.barcode || code,
      media: mediaIt(media[0]?.format), format: r["release-group"]?.["primary-type"] === "Album" ? "LP, Album" : (r["release-group"]?.["primary-type"] || ""),
      discs: String(media.length || ""), genres: [...new Set(genres)].slice(0, 3).join(", "), cover, groups,
    };
  }
  const dz = await fetch(`https://api.deezer.com/album/upc:${code}`).then(r => r.json()).catch(() => null);
  if (dz && !dz.error && dz.id) return { source: "Deezer", ...(await lookupAlbum(dz.id)), barcode: code };
  throw new Error("Non ho trovato questo codice a barre. Prova a cercare per artista e titolo.");
}

// aneddoto: cerco l'album su Wikipedia e chiedo all'IA di Cloudflare di riassumere un fatto curioso,
// usando SOLO il testo di Wikipedia (così non si inventa niente)
const WUA = { headers: { "User-Agent": "CatalogoDischi/1.0 ( https://github.com/area30music/catalogo-dischi )" } };
const nrm = s => (s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();
async function wikiText(lang, artist, title) {
  const api = `https://${lang}.wikipedia.org/w/api.php?format=json&formatversion=2`;
  const s = await fetch(`${api}&action=query&list=search&srlimit=5&srsearch=${encodeURIComponent(`${title} ${artist} album`)}`, WUA).then(r => r.json());
  const t = nrm(title), a = nrm(artist).split(" ")[0];
  const hit = (s?.query?.search || []).find(x => nrm(x.title).includes(t) || (t.includes(nrm(x.title).split(" ")[0]) && nrm(x.snippet).includes(a)));
  if (!hit) return null;
  const p = await fetch(`${api}&action=query&prop=extracts&explaintext=1&exchars=7000&titles=${encodeURIComponent(hit.title)}`, WUA).then(r => r.json());
  const text = p?.query?.pages?.[0]?.extract || "";
  if (!nrm(text).includes(a)) return null;
  return { text, url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, "_"))}` };
}
async function anecdote(env, artist, title, year) {
  if (!artist || !title) throw new Error("Servono artista e titolo.");
  let w = await wikiText("it", artist, title).catch(() => null);
  if (!w || w.text.length < 400) w = (await wikiText("en", artist, title).catch(() => null)) || w;
  if (!w) return { anecdote: "", note: "Non ho trovato questo album su Wikipedia." };
  if (!env.AI) return { anecdote: "", note: "IA non disponibile.", source: w.url };
  const prompt = `Questo è il testo di Wikipedia sull'album "${title}" di ${artist}${year ? ` (${year})` : ""}:\n\n${w.text.slice(0, 6000)}\n\n` +
    `Scrivi in italiano UN aneddoto curioso su questo album, per una scheda da collezionista: massimo 2 frasi e 45 parole, tono semplice e sobrio, senza introduzioni e senza virgolette. ` +
    `Usa SOLO fatti presenti nel testo qui sopra (registrazione, copertina, titolo, successo, brani famosi, record). Non inventare nulla. Se il testo non contiene niente di interessante rispondi solo: NESSUNO`;
  const r = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", { messages: [{ role: "user", content: prompt }], max_tokens: 160, temperature: 0.2 });
  let out = (r?.response || "").trim().replace(/^["“]|["”]$/g, "");
  if (!out || /^NESSUNO/i.test(out)) return { anecdote: "", note: "Wikipedia non riporta curiosità su questo album.", source: w.url };
  return { anecdote: out, source: w.url };
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, "");
    const body = async () => { try { return await req.json(); } catch { return {}; } };
    try {
      if (p === "" || p === "/api" || p === "/api/health") return json({ ok: true, service: "catalogo-dischi" });

      // primo avvio: si crea il primo utente (amministratore) solo se non ce n'è ancora nessuno
      if (p === "/api/status") {
        const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
        return json({ users: n.n, needsSetup: n.n === 0, discogs: !!env.DISCOGS_TOKEN });
      }
      if (p === "/api/setup" && req.method === "POST") {
        const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
        if (n.n > 0) return err("Il catalogo è già configurato.", 403);
        const b = await body();
        const u = await createUser(env, { ...b, admin: true });
        return json({ token: await newSession(env, u.id), user: { username: u.username, name: b.name || u.username, admin: true } });
      }

      // registrazione libera: ognuno ha la sua collezione privata (il primo account è l'amministratore)
      if (p === "/api/register" && req.method === "POST") {
        const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
        if (n.n >= 200) return err("Numero massimo di account raggiunto.", 403);
        const b = await body();
        let u;
        try { u = await createUser(env, { ...b, admin: n.n === 0 }); } catch (e) { return err(e.message); }
        return json({ token: await newSession(env, u.id), user: { username: u.username, name: (b.name || u.username).toString().slice(0, 60), admin: n.n === 0 } });
      }

      if (p === "/api/login" && req.method === "POST") {
        const b = await body();
        // si entra con la mail (o, per chi non l'ha ancora, con il vecchio nome utente)
        const who = (b.email || b.username || "").toString().trim();
        const row = who.includes("@") ? await env.DB.prepare("SELECT * FROM users WHERE lower(email) = ?").bind(cleanEmail(who)).first()
          : await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(cleanUser(who)).first();
        const ok = row && sameText(await hashPassword(b.password || "", row.salt), row.pass_hash);
        if (!ok) { await new Promise(r => setTimeout(r, 700)); return err("Mail o password sbagliate.", 401); }
        await env.DB.prepare("DELETE FROM sessions WHERE expires < ?").bind(Date.now()).run();
        return json({ token: await newSession(env, row.id), user: { username: row.username, name: row.name, admin: !!row.admin, email: row.email || "" } });
      }

      // ricerca copertine e dati (libera: è solo una ricerca su Deezer e iTunes)
      if (p === "/api/covers" && req.method === "GET") return json(await searchCovers(url.searchParams.get("q") || "", url.searchParams.has("debug")));
      // copertine passate dal server, così il PDF può includerle (alcuni siti non lo permettono direttamente)
      if (p === "/api/img" && req.method === "GET") {
        const u = url.searchParams.get("u") || "";
        if (!/^https:\/\//.test(u)) return err("Indirizzo non valido.");
        const r = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 (CatalogoDischi)" }, cf: { cacheTtl: 86400, cacheEverything: true } });
        const ct = r.headers.get("content-type") || "";
        if (!r.ok || !ct.startsWith("image/")) return err("Immagine non trovata.", 404);
        return new Response(r.body, { headers: { "Content-Type": ct, "Cache-Control": "public, max-age=86400", "Access-Control-Allow-Origin": "*" } });
      }
      if (p === "/api/discogs" && req.method === "GET") {
        try {
          if (url.searchParams.has("id")) return json(await discogsRelease(env, url.searchParams.get("id")));
          if (url.searchParams.has("code")) return json(await discogsSearch(env, "", url.searchParams.get("code").replace(/\D/g, "")));
          return json(await discogsSearch(env, url.searchParams.get("q") || ""));
        } catch (e) { return err(e.message, 502); }
      }
      if (p === "/api/lookup" && req.method === "GET") return json(await lookupAlbum(url.searchParams.get("id") || ""));
      if (p === "/api/anecdote" && req.method === "GET") {
        const q = url.searchParams;
        return json(await anecdote(env, q.get("artist") || "", q.get("title") || "", q.get("year") || ""));
      }
      if (p === "/api/barcode" && req.method === "GET") { try { return json(await byBarcode(url.searchParams.get("code"), url.searchParams.has("debug"))); } catch (e) { return err(e.message, 404); } }

      // da qui in poi serve il login
      const me = await currentUser(req, env);
      if (!me) return err("Devi accedere.", 401);

      // chiave dell'account Discogs creato apposta per il sito: la usa il dispositivo, perché Discogs non risponde ai server di Cloudflare
      if (p === "/api/discogs-key") return json({ token: env.DISCOGS_TOKEN || "" });
      if (p === "/api/me") return json({ user: { username: me.username, name: me.name, admin: me.admin, email: me.email || "" } });
      // cambio della propria mail (serve la password)
      if (p === "/api/email" && req.method === "POST") {
        const b = await body(), email = cleanEmail(b.email);
        const row = await env.DB.prepare("SELECT salt, pass_hash FROM users WHERE id = ?").bind(me.id).first();
        if (!sameText(await hashPassword(b.password || "", row.salt), row.pass_hash)) return err("La password non è giusta.", 401);
        if (!okEmail(email)) return err("La mail non sembra giusta.");
        if (await emailTaken(env, email, me.id)) return err("Questa mail è già usata da un altro account.");
        await env.DB.prepare("UPDATE users SET email = ? WHERE id = ?").bind(email, me.id).run();
        return json({ ok: true, email });
      }

      // profili: solo l'amministratore vede gli altri account
      if (p === "/api/users" && req.method === "GET") {
        if (!me.admin) return json([{ username: me.username, name: me.name, count: (await env.DB.prepare("SELECT COUNT(*) AS n FROM albums WHERE user_id = ?").bind(me.id).first()).n }]);
        const r = await env.DB.prepare("SELECT u.username, u.name, u.admin, u.created, u.email, (SELECT COUNT(*) FROM albums a WHERE a.user_id = u.id) AS count FROM users u ORDER BY u.id").all();
        return json(r.results);
      }
      // dischi: i tuoi; l'amministratore può guardare anche quelli degli altri
      if (p === "/api/albums" && req.method === "GET") {
        const who = cleanUser(url.searchParams.get("u")) || me.username;
        if (who !== me.username && !me.admin) return err("Puoi vedere solo la tua collezione.", 403);
        const u = await env.DB.prepare("SELECT id, username, name FROM users WHERE username = ?").bind(who).first();
        if (!u) return err("Profilo non trovato.", 404);
        const now = Date.now();
        // ?since=…: mando solo i dischi cambiati da quel momento, più l'elenco di tutti gli id (per sapere quali sono stati tolti)
        const since = Number(url.searchParams.get("since") || 0);
        if (since > 0) {
          const ch = await env.DB.prepare("SELECT id, data, updated FROM albums WHERE user_id = ? AND updated > ?").bind(u.id, since - 5000).all();
          const ids = await env.DB.prepare("SELECT id FROM albums WHERE user_id = ?").bind(u.id).all();
          return json({ user: { username: u.username, name: u.name }, now, delta: true, albums: ch.results.map(x => ({ ...JSON.parse(x.data), id: x.id, updated: x.updated })), ids: ids.results.map(x => x.id) });
        }
        const r = await env.DB.prepare("SELECT id, data, updated FROM albums WHERE user_id = ?").bind(u.id).all();
        return json({ user: { username: u.username, name: u.name }, now, albums: r.results.map(x => ({ ...JSON.parse(x.data), id: x.id, updated: x.updated })) });
      }
      if (p === "/api/logout" && req.method === "POST") {
        await env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(me.token).run();
        return json({ ok: true });
      }
      if (p === "/api/password" && req.method === "POST") {
        const b = await body();
        const row = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(me.id).first();
        if (!sameText(await hashPassword(b.old || "", row.salt), row.pass_hash)) return err("La password attuale non è giusta.", 401);
        if ((b.password || "").length < 6) return err("La nuova password deve avere almeno 6 caratteri.");
        const salt = randomHex(16);
        await env.DB.prepare("UPDATE users SET pass_hash = ?, salt = ? WHERE id = ?").bind(await hashPassword(b.password, salt), salt, me.id).run();
        await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token != ?").bind(me.id, me.token).run();
        return json({ ok: true });
      }
      // l'amministratore crea i profili per gli altri (es. il socio)
      if (p === "/api/users" && req.method === "POST") {
        if (!me.admin) return err("Solo l'amministratore può creare profili.", 403);
        const b = await body();
        try { const u = await createUser(env, { username: b.username, name: b.name, password: b.password, email: b.email, admin: false }); return json({ ok: true, user: u }); }
        catch (e) { return err(e.message); }
      }
      // l'amministratore imposta la mail di un profilo
      if (p.startsWith("/api/users/") && p.endsWith("/email") && req.method === "POST") {
        if (!me.admin) return err("Solo l'amministratore può cambiare la mail degli altri profili.", 403);
        const who = cleanUser(decodeURIComponent(p.slice(11, -6))), b = await body(), email = cleanEmail(b.email);
        const u = await env.DB.prepare("SELECT id FROM users WHERE username = ?").bind(who).first();
        if (!u) return err("Profilo non trovato.", 404);
        if (email && !okEmail(email)) return err("La mail non sembra giusta.");
        if (email && await emailTaken(env, email, u.id)) return err("Questa mail è già usata da un altro account.");
        await env.DB.prepare("UPDATE users SET email = ? WHERE id = ?").bind(email || null, u.id).run();
        return json({ ok: true });
      }
      // l'amministratore reimposta la password di un altro profilo (se l'ha dimenticata)
      if (p.startsWith("/api/users/") && p.endsWith("/password") && req.method === "POST") {
        if (!me.admin) return err("Solo l'amministratore può reimpostare le password.", 403);
        const who = cleanUser(decodeURIComponent(p.slice(11, -9)));
        const b = await body();
        if ((b.password || "").length < 6) return err("La nuova password deve avere almeno 6 caratteri.");
        const u = await env.DB.prepare("SELECT id FROM users WHERE username = ?").bind(who).first();
        if (!u) return err("Profilo non trovato.", 404);
        const salt = randomHex(16);
        await env.DB.batch([
          env.DB.prepare("UPDATE users SET pass_hash = ?, salt = ? WHERE id = ?").bind(await hashPassword(b.password, salt), salt, u.id),
          env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token != ?").bind(u.id, me.token),
        ]);
        return json({ ok: true });
      }
      if (p.startsWith("/api/users/") && req.method === "DELETE") {
        if (!me.admin) return err("Solo l'amministratore può eliminare profili.", 403);
        const who = cleanUser(decodeURIComponent(p.slice(11)));
        const u = await env.DB.prepare("SELECT id FROM users WHERE username = ?").bind(who).first();
        if (!u || u.id === me.id) return err("Profilo non eliminabile.");
        await env.DB.batch([
          env.DB.prepare("DELETE FROM albums WHERE user_id = ?").bind(u.id),
          env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(u.id),
          env.DB.prepare("DELETE FROM users WHERE id = ?").bind(u.id),
        ]);
        return json({ ok: true });
      }

      // nuovo disco
      if (p === "/api/albums" && req.method === "POST") {
        const a = cleanAlbum(await body());
        if (!a.added) a.added = new Date().toISOString().slice(0, 10);
        const id = await uniqueId(env, me.id, slug(`${a.artist} ${a.title}`));
        const now = new Date().toISOString();
        await env.DB.prepare("INSERT INTO albums (id, user_id, data, updated) VALUES (?, ?, ?, ?)").bind(id, me.id, JSON.stringify(a), now).run();
        return json({ ...a, id, updated: now });
      }
      // modifica / eliminazione di un disco
      if (p.startsWith("/api/albums/")) {
        const id = decodeURIComponent(p.slice(12));
        if (req.method === "PUT") {
          const a = cleanAlbum(await body());
          const now = new Date().toISOString();
          const r = await env.DB.prepare("UPDATE albums SET data = ?, updated = ? WHERE user_id = ? AND id = ?").bind(JSON.stringify(a), now, me.id, id).run();
          if (!r.meta.changes) return err("Disco non trovato.", 404);
          return json({ ...a, id, updated: now });
        }
        if (req.method === "DELETE") {
          await env.DB.prepare("DELETE FROM albums WHERE user_id = ? AND id = ?").bind(me.id, id).run();
          await env.DB.prepare("DELETE FROM pages WHERE user_id = ? AND album_id = ?").bind(me.id, id).run();
          return json({ ok: true });
        }
      }
      // ---- pagine A4 già pronte (archivio sul server): così il PDF non va rifatto ogni volta ----
      if (p === "/api/pages" && req.method === "GET") {
        const r = await env.DB.prepare("SELECT album_id AS id, hash, printed FROM pages WHERE user_id = ?").bind(me.id).all();
        return json(r.results);
      }
      if (p === "/api/pages-printed" && req.method === "POST") {
        const b = await body();
        const items = Array.isArray(b.items) ? b.items.slice(0, 5000) : [];
        const st = items.map(i => env.DB.prepare("UPDATE pages SET printed = ? WHERE user_id = ? AND album_id = ?").bind(String(i.hash || "").slice(0, 40), me.id, String(i.id || "").slice(0, 200)));
        for (let k = 0; k < st.length; k += 50) await env.DB.batch(st.slice(k, k + 50));
        return json({ ok: true });
      }
      if (p.startsWith("/api/pages/")) {
        const id = decodeURIComponent(p.slice(11));
        if (req.method === "GET") {
          const r = await env.DB.prepare("SELECT jpg FROM pages WHERE user_id = ? AND album_id = ?").bind(me.id, id).first();
          if (!r) return err("Pagina non ancora pronta.", 404);
          return new Response(new Uint8Array(r.jpg), { headers: { "Content-Type": "image/jpeg", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } });
        }
        if (req.method === "PUT") {
          const b = await body();
          const m = /^data:image\/jpeg;base64,(.+)$/.exec(b.jpg || "");
          if (!m || m[1].length > 2600000) return err("Immagine della pagina non valida.");
          const bin = Uint8Array.from(atob(m[1]), c => c.charCodeAt(0));
          await env.DB.prepare("INSERT INTO pages (user_id, album_id, hash, jpg, printed) VALUES (?, ?, ?, ?, '') ON CONFLICT(user_id, album_id) DO UPDATE SET hash = excluded.hash, jpg = excluded.jpg")
            .bind(me.id, id, String(b.hash || "").slice(0, 40), bin).run();
          return json({ ok: true });
        }
      }
      // importazione di molti dischi insieme (CSV di Music Buddy o catalogo iniziale)
      if (p === "/api/import" && req.method === "POST") {
        const b = await body();
        const list = Array.isArray(b.albums) ? b.albums.slice(0, 5000) : [];
        if (b.replace) await env.DB.prepare("DELETE FROM albums WHERE user_id = ?").bind(me.id).run();
        const existing = await env.DB.prepare("SELECT id, data FROM albums WHERE user_id = ?").bind(me.id).all();
        const keyOf = a => (a.discogs ? "d" + a.discogs : "t" + slug(a.artist + " " + a.title)) + "|" + (a.catno || "");
        const have = new Map(existing.results.map(r => [keyOf(JSON.parse(r.data)), r.id]));
        const ids = new Set(existing.results.map(r => r.id));
        const now = new Date().toISOString();
        let added = 0, updated = 0, skipped = 0;
        const stmts = [];
        for (const raw of list) {
          let a; try { a = cleanAlbum(raw); } catch { skipped++; continue; }
          const k = keyOf(a), old = have.get(k);
          if (old) {
            if (!b.update) { skipped++; continue; }
            stmts.push(env.DB.prepare("UPDATE albums SET data = ?, updated = ? WHERE user_id = ? AND id = ?").bind(JSON.stringify(a), now, me.id, old));
            updated++;
          } else {
            let base = (raw.id && /^[a-z0-9-]{1,120}$/.test(raw.id)) ? raw.id : slug(`${a.artist} ${a.title}`), id = base, n = 1;
            while (ids.has(id)) id = `${base}-${++n}`;
            ids.add(id);
            stmts.push(env.DB.prepare("INSERT INTO albums (id, user_id, data, updated) VALUES (?, ?, ?, ?)").bind(id, me.id, JSON.stringify(a), now));
            added++;
          }
        }
        for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
        return json({ added, updated, skipped });
      }


      return err("Non trovato.", 404);
    } catch (e) {
      return err(e.message || "Errore del server.", 500);
    }
  },
};
