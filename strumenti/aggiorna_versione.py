#!/usr/bin/env python3
"""Aumenta il numero di versione del sito: così telefoni e computer prendono subito l'ultima versione."""
import re, json, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
v = json.loads((root / "version.json").read_text())["v"] + 1
(root / "version.json").write_text(json.dumps({"v": v}) + "\n")
h = (root / "index.html").read_text()
h = re.sub(r"\?v=\d+", f"?v={v}", h)
h = re.sub(r"window\.APP_VERSION = \d+;", f"window.APP_VERSION = {v};", h)
(root / "index.html").write_text(h)
sw = (root / "sw.js").read_text()
sw = re.sub(r'const V = "catalogo-v\d+";', f'const V = "catalogo-v{v}";', sw)
(root / "sw.js").write_text(sw)
print("versione", v)
