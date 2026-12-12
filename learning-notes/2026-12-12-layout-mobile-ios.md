# Pagina più larga dello schermo su iPhone

## Il problema
Su iOS l'app si apriva già ingrandita: contenuto e barra in basso tagliati a
destra, bisognava rimpicciolire con due dita. Succedeva in Firefox e nella web
app, che su iPhone usano entrambi WebKit, lo stesso motore di Safari.

## Perché succede
- Su iOS basta un elemento più largo dello schermo, in qualsiasi punto della
  pagina, per allargare tutta la pagina. Header e barra `fixed` seguono la
  nuova larghezza, quindi sembra tutta l'app "fuori misura".
- In una riga flex un `<input>` con `flex-1` non scende sotto la sua larghezza
  intrinseca (`min-width: auto`) e spinge fuori i fratelli. Caso reale:
  Impostazioni > Metodi di pagamento a 320px.
- iOS ingrandisce la pagina quando si tocca un campo con testo sotto i 16px e
  non torna indietro da solo.

## La soluzione (src/app/globals.css)
1. `html, body { overflow-x: clip }`: la pagina non può più allargarsi.
   `clip` e non `hidden`, perché `hidden` crea un contenitore di scroll e
   rompe `position: sticky` (le intestazioni dei giorni in Transazioni).
2. `input, select, textarea { min-width: 0; max-width: 100% }` nel layer
   `base`: i campi si restringono come il resto e le utility Tailwind
   (`w-28`, `min-w-*`) restano prioritarie.
3. Campi a 16px sotto `sm`, fuori dai layer così vince su `text-sm`.

## Come verificarlo
`npm run check:mobile`: build con un backend Supabase finto, poi Playwright
apre ogni pagina su 320/393/412/430 px ed elenca gli elementi che sforano.
Usa Chromium, non WebKit: le differenze di iOS sono coperte dalle regole
globali, non dal test.

## Da ricordare
- Nuove righe flex con campi o testi lunghi: `min-w-0` sul figlio che deve
  restringersi, `truncate` sul testo.
- Tabelle larghe: sempre dentro `overflow-x-auto`.
