# Catalogo dischi

Il catalogo della mia collezione di dischi: un sito da sfogliare, installabile come web app che funziona anche senza internet, e stampabile in A4 (una pagina per disco, con copertina, indice e aneddoti).

## Come si usa
- Apri il sito, cerca per artista, album o brano, filtra per genere.
- Tocca un disco per vedere la sua pagina A4 e stamparla o salvarla in PDF.
- "Stampa catalogo" crea il catalogo completo: copertina, indice e tutte le pagine.
- Sul telefono: "Aggiungi a Home" dal browser per usarlo come app, anche offline.

## Account e dischi
I dischi stanno nel database su Cloudflare (cartella `worker/`). Ognuno crea il suo account dal sito e vede solo la sua collezione; l'amministratore (il primo account) vede tutte le collezioni.
Dischi nuovi: dal sito con "Aggiungi" (codice a barre, ricerca, oppure importando il CSV di Music Buddy).
