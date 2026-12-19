#!/usr/bin/env python3
"""Converte l'export CSV di Music Buddy in data.js per il catalogo."""
import csv, json, re, sys, unicodedata

src, out, anec_path = sys.argv[1], sys.argv[2], sys.argv[3]
anec = json.load(open(anec_path, encoding="utf-8"))

def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")

def side_of(title):
    """Restituisce (gruppo, numero, titolo pulito)."""
    m = re.match(r"^([A-Za-z]{1,3}\d{0,2}[a-z]?(?:-\d+)?|\d+(?:-\d+)?|DVD-?\d+)\.\s+(.*)$", title)
    if not m:
        return ("", "", title)
    code, name = m.group(1), m.group(2)
    if re.match(r"^CD\d*-\d+$", code, re.I):
        d, n = code[2:].split("-"); return (f"CD {d or 1}", n, name)
    if re.match(r"^CD\d+$", code, re.I):
        return ("CD", code[2:], name)
    if re.match(r"^DVD-?\d+$", code, re.I):
        return ("DVD", re.sub(r"\D", "", code), name)
    if re.match(r"^\d+-\d+$", code):
        d, n = code.split("-"); return (f"Disco {d}", n, name)
    if re.match(r"^\d+$", code):
        return ("", code, name)
    m2 = re.match(r"^([A-Za-z])(\d+[a-z]?)$", code)
    if m2:
        return (f"Lato {m2.group(1).upper()}", m2.group(2), name)
    return ("", code, name)

rows = list(csv.DictReader(open(src, encoding="utf-8-sig")))
albums, seen = [], {}
for r in rows:
    tracks = json.loads(r["Tracks"]) if r["Tracks"] else []
    groups = []
    for t in tracks:
        g, n, name = side_of(t["title"])
        if not groups or groups[-1]["side"] != g:
            groups.append({"side": g, "tracks": []})
        groups[-1]["tracks"].append([n, name, int(t.get("duration") or 0)])
    base = slug(f"{r['Artist']} {r['Title']}") or "disco"
    seen[base] = seen.get(base, 0) + 1
    aid = base if seen[base] == 1 else f"{base}-{seen[base]}"
    key = f"{r['Artist']} | {r['Title']}"
    perf = [p.strip() for p in r["Performers"].split(",") if p.strip()]
    vids = json.loads(r["Online Videos"]) if r["Online Videos"] else []
    albums.append({
        "id": aid,
        "artist": r["Artist"].replace(" (2)", ""),
        "title": r["Title"],
        "year": r["Release Year"],
        "country": r["Country"],
        "format": r["Format"],
        "media": r["Media"],
        "discs": r["Number Of Volumes"],
        "genres": r["Genres"].replace(",", ", "),
        "styles": r["Styles"].replace(",", ", "),
        "label": r["Labels"].replace(",", ", "),
        "catno": r["Catalog Number"],
        "barcode": r["UPC-EAN13"],
        "discogs": r["discogs Release ID"],
        "cover": r["Uploaded Image URL"],
        "added": r["Date Added"][:10].replace("/", "-"),
        "credits": perf,
        "video": vids[0]["youtubeID"] if vids else "",
        "groups": groups,
        "anecdote": anec.get(key, ""),
    })

albums.sort(key=lambda a: (a["artist"].lower(), a["year"] or "9999", a["title"].lower()))
for i, a in enumerate(albums, 1):
    a["n"] = i
with open(out, "w", encoding="utf-8") as f:
    f.write("window.CATALOGO=" + json.dumps(albums, ensure_ascii=False, separators=(",", ":")) + ";\n")
print(len(albums), "dischi ->", out)
