# Percentuali sulle entrate: quando un rapporto esatto non vuol dire nulla

## Il problema
Con 0,62 € di entrate, 1927,58 € di spese e 349,40 € di risparmi la dashboard
mostrava "Spese 310900%" e "Tasso di risparmio 56355%". La divisione era giusta,
il denominatore no: lo stipendio non era ancora arrivato.

## Le tre cause
1. Percentuale calcolata con qualsiasi entrata maggiore di zero.
2. Stima dello stipendio attiva solo con entrate esattamente a zero: bastavano
   pochi centesimi di interessi a spegnerla.
3. Media storica spostata dalle entrate minuscole (2000, 2000 e 0,62 danno 1333).
La stima valeva anche per i mesi chiusi: 900 € di spese e nessuna entrata
risultavano in un saldo netto di +1100 €.

## Le regole (`src/lib/finance/monthly.ts`)
- Una base sola (`effectiveIncome`) per card Entrate, saldo netto, portamonete
  e percentuali. Prima erano tre, diverse con entrate eccezionali.
- Entrata tipica = mediana dei mesi chiusi. La mediana guarda la posizione, non
  la grandezza: un valore anomalo non la sposta.
- Regolarità misurata con lo scarto mediano (MAD), non con i quartili: con 3
  mesi di storico i quartili risentono ancora del valore anomalo.
- Stima solo nel mese in corso o futuro, sotto l'80% dell'entrata tipica. Con lo
  stipendio in due parti, la prima metà non la spegne.
- Quota `null` se le entrate sono sotto il 10% delle uscite. `null` diventa "—":
  uno 0% sarebbe un numero falso, "—" dice che il dato manca.

## Limite noto
In un mese davvero più povero la stima mostra entrate più alte del reale fino
alla chiusura. Per questo accanto c'è sempre "incassati X €".
80%, 10% e 25% sono scelte di progetto, non valori ricavati da dati.
