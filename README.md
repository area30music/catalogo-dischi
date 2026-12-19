# Catalogo dischi

Il catalogo della mia collezione di dischi: un sito da sfogliare, installabile come web app che funziona anche senza internet, e stampabile in A4 (una pagina per disco, con copertina, indice e aneddoti).

## Come si usa
- Apri il sito, cerca per artista, album o brano, filtra per genere.
- Tocca un disco per vedere la sua pagina A4 e stamparla o salvarla in PDF.
- "Stampa catalogo" crea il catalogo completo: copertina, indice e tutte le pagine.
- Sul telefono: "Aggiungi a Home" dal browser per usarlo come app, anche offline.

## Aggiornare i dischi
1. Esporta il CSV da Music Buddy.
2. `python3 strumenti/build_data.py MusicBuddy.csv data.js strumenti/anecdoti.json`
3. Gli aneddoti stanno in `strumenti/anecdoti.json` (chiave: `Artista | Titolo`).
