#!/usr/bin/env python3
"""Importa una lista "Artista - Titolo" in un nuovo profilo del Catalogo dischi.

Gira su GitHub Actions (che raggiunge Discogs e Deezer). Per ogni riga:
  1. cerca il disco su Discogs (LP o maxi single 12"), controlla che artista e titolo corrispondano;
  2. prende la scheda completa: lati e brani con durate, etichetta, n. di catalogo, anno, paese, generi, stili;
  3. cerca la copertina ufficiale su Deezer (alta risoluzione), altrimenti usa la foto di Discogs;
  4. alla fine crea il profilo e carica tutto. I dischi non trovati vengono caricati lo stesso,
     con artista e titolo della lista e una nota "da controllare".

Variabili d'ambiente: LISTA (gzip+base64 di [[categoria, riga], ...]), UTENTE, NOME, API, DISCOGS_TOKEN.
La password del nuovo profilo è casuale e non viene mai stampata: l'amministratore ne imposta una
nuova da "Profili e utenti".
"""
import base64, gzip, json, os, re, secrets, sys, time, unicodedata, urllib.parse, urllib.request

API = os.environ["API"].rstrip("/")
TOK = os.environ["DISCOGS_TOKEN"]
UA = "CatalogoDischi/1.0 +https://area30music.github.io/catalogo-dischi/"
items = json.loads(gzip.decompress(base64.b64decode(os.environ["LISTA"])))


def http(url, data=None, headers=None, method=None):
    h = {"User-Agent": UA, "Accept": "application/json"}
    h.update(headers or {})
    body = json.dumps(data).encode() if data is not None else None
    if body is not None:
        h["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=h, method=method or ("POST" if body else "GET"))
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode() or "{}")


last = [0.0]
def discogs(path):
    # massimo 60 richieste al minuto con il token: una ogni 1,05 secondi
    for tent in range(6):
        wait = 1.05 - (time.time() - last[0])
        if wait > 0:
            time.sleep(wait)
        last[0] = time.time()
        sep = "&" if "?" in path else "?"
        try:
            return http(f"https://api.discogs.com{path}{sep}token={TOK}")
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(20 * (tent + 1)); continue
            if e.code == 404:
                return None
            time.sleep(3)
        except Exception:
            time.sleep(3)
    return None


def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\(.*?\)|\[.*?\]", " ", s)
    s = s.replace("&", " and ")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def sim(a, b):
    a, b = set(norm(a).split()), set(norm(b).split())
    if not a or not b:
        return 0.0
    return len(a & b) / min(len(a), len(b))


def split_line(line):
    line = line.replace("’", "'").replace("–", "-").replace("—", "-").strip()
    if "-" in line:
        a, t = line.split("-", 1)
        return a.strip(), t.strip()
    m = re.match(r"^(.+?)\.(\S.*)$", line)  # "Donna summer.love to love you"
    if m and len(m.group(1)) > 3:
        return m.group(1).strip(), m.group(2).strip()
    return "", line


def nice(s):
    return " ".join(w[:1].upper() + w[1:] for w in s.split(" "))


dname = lambda s: re.sub(r"\s\(\d+\)$", "", s or "").rstrip("*")
def artists(lst):
    out = ""
    for a in lst or []:
        j = a.get("join") or ""
        out += dname(a.get("anv") or a.get("name")) + ((", " if j == "," else f" {j} ") if j else "")
    return out.strip()


def secs(d):
    try:
        p = [int(x) for x in (d or "").split(":")]
        v = 0
        for x in p:
            v = v * 60 + x
        return v
    except ValueError:
        return 0


def release_to_album(r):
    groups = []
    fmt = (r.get("formats") or [{}])[0]
    for t in r.get("tracklist") or []:
        if t.get("type_") == "heading":
            continue
        pos = (t.get("position") or "").strip()
        m = re.match(r"^([A-Z]+)(\d*)", pos, re.I)
        side, num = "", pos
        if m and m.group(1).isalpha():
            side, num = "Lato " + m.group(1).upper(), m.group(2) or "1"
        elif re.match(r"^\d+-\d+", pos):
            side, num = "Disco " + pos.split("-")[0], pos.split("-")[1]
        if not groups or groups[-1]["side"] != side:
            groups.append({"side": side, "tracks": []})
        who = artists(t.get("artists"))
        groups[-1]["tracks"].append([num, (who + " – " if who else "") + (t.get("title") or ""), secs(t.get("duration"))])
    imgs = r.get("images") or []
    img = next((i for i in imgs if i.get("type") == "primary"), imgs[0] if imgs else {})
    lab = (r.get("labels") or [{}])[0]
    name = (fmt.get("name") or "")
    bar = next((i.get("value", "") for i in r.get("identifiers") or [] if i.get("type") == "Barcode"), "")
    return {
        "artist": re.sub(r"^Various$", "Artisti vari", artists(r.get("artists"))), "title": r.get("title") or "",
        "year": "" if str(r.get("year") or "0") == "0" else str(r.get("year"))[:4],
        "country": r.get("country") or "", "label": dname(lab.get("name")), "catno": lab.get("catno") or "",
        "barcode": re.sub(r"\D", "", bar), "media": "Vinile" if re.search("vinyl", name, re.I) else ("CD" if re.search(r"\bcd\b", name, re.I) else name),
        "format": ", ".join(fmt.get("descriptions") or []), "discs": str(fmt.get("qty") or ""),
        "genres": ", ".join(r.get("genres") or []), "styles": ", ".join(r.get("styles") or []),
        "discogs": str(r.get("id")), "cover": img.get("uri") or "",
        "credits": [f"{a.get('role')}: {dname(a.get('anv') or a.get('name'))}" for a in (r.get("extraartists") or [])[:60]],
        "groups": groups,
    }


def find(artist, title, maxi):
    """Cerca su Discogs e restituisce l'id della stampa che corrisponde meglio, o None."""
    q = f"{artist} {title}".strip()
    tries = []
    if maxi:
        tries.append(f"/database/search?type=release&format=12%22&per_page=25&q={urllib.parse.quote(q)}")
    else:
        tries.append(f"/database/search?type=master&per_page=25&q={urllib.parse.quote(q)}")
    tries.append(f"/database/search?type=release&format=Vinyl&per_page=25&q={urllib.parse.quote(q)}")
    for path in tries:
        res = discogs(path)
        best, bs = None, 0
        for r in (res or {}).get("results", []):
            ra, _, rt = (r.get("title") or "").partition(" - ")
            s_t = sim(title, rt)
            s_a = sim(artist, ra) if artist else 1.0
            if not artist:  # riga senza trattino: il testo contiene artista e titolo insieme
                s_t, s_a = sim(q, r.get("title") or ""), 1.0
            if s_t < 0.6 or s_a < 0.5:
                continue
            s = s_t * 2 + s_a + (0.3 if "Vinyl" in (r.get("format") or []) else 0) + (0.2 if r.get("country") == "Italy" else 0)
            if s > bs:
                bs, best = s, r
        if best:
            if best.get("type") == "master":
                m = discogs(f"/masters/{best['id']}")
                return (m or {}).get("main_release")
            return best["id"]
    return None


def deezer_cover(artist, title):
    try:
        res = http("https://api.deezer.com/search/album?limit=10&q=" + urllib.parse.quote(f"{artist} {title}"))
    except Exception:
        return ""
    for a in res.get("data", []):
        if sim(title, a.get("title")) >= 0.8 and (not artist or sim(artist, (a.get("artist") or {}).get("name")) >= 0.5) and a.get("cover_xl"):
            return a["cover_xl"]
    return ""


albums, found, missing = [], 0, 0
oggi = time.strftime("%Y-%m-%d")
for i, (cat, line) in enumerate(items):
    artist, title = split_line(line)
    maxi = cat.lower().startswith("maxi")
    a = None
    try:
        rid = find(artist, title, maxi)
        r = discogs(f"/releases/{rid}") if rid else None
        if r:
            a = release_to_album(r)
            cov = deezer_cover(a["artist"].replace("Artisti vari", ""), a["title"])
            if cov:
                a["cover"] = cov
            found += 1
    except Exception as e:
        print("errore su una riga:", type(e).__name__)
    if not a:
        missing += 1
        a = {"artist": nice(artist) or "Da controllare", "title": nice(title), "media": "Vinile",
             "format": "Maxi single" if maxi else "LP", "groups": [], "credits": [],
             "notes": f"Non trovato su Discogs: da controllare. Riga originale: {line}"}
    a["added"] = oggi
    a["notes"] = ((a.get("notes") or "") + f" Lista: {cat}.").strip()
    albums.append(a)
    if (i + 1) % 50 == 0:
        print(f"{i + 1} di {len(items)} — trovati {found}, da controllare {missing}", flush=True)

print(f"Fine ricerca: {len(albums)} dischi, trovati {found}, da controllare {missing}", flush=True)

# crea il profilo e carica tutto
user, name = os.environ["UTENTE"], os.environ["NOME"]
reg = http(f"{API}/api/register", {"username": user, "name": name, "password": secrets.token_urlsafe(24)})
tok = reg["token"]
H = {"Authorization": "Bearer " + tok}
tot = {"added": 0, "updated": 0, "skipped": 0}
for k in range(0, len(albums), 150):
    r = http(f"{API}/api/import", {"albums": albums[k:k + 150]}, H)
    for x in tot:
        tot[x] += r.get(x, 0)
    print("caricati", min(k + 150, len(albums)), "di", len(albums), flush=True)
print("Profilo creato:", reg["user"]["username"], "·", tot)
