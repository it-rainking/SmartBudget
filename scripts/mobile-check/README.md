# Controllo layout mobile

Apre ogni pagina protetta su quattro telefoni simulati (320, 393, 412, 430 px)
e segnala gli elementi che escono dallo schermo in orizzontale. Su iOS un solo
elemento di troppo allarga tutta la pagina e obbliga a rimpicciolirla.

```
npm run check:mobile
```

Requisiti: Playwright con Chromium (`require('playwright')` deve funzionare;
nelle sessioni cloud è già installato). Non serve un account Supabase.

Come funziona:
- `fake-supabase.mjs` imita Auth e PostgREST su `localhost:54321` con dati
  fittizi (descrizioni e categorie lunghe, rate, eccezionali).
- `run.sh` compila in `.next-mobile-check` (non tocca `.next`), avvia l'app su
  `localhost:3100` e lancia `check-overflow.mjs`.
- Il controllo entra con una sessione finta (cookie `sb-localhost-auth-token`)
  e ignora la CSP, che ammette solo `*.supabase.co`.
- Esce con codice 1 e l'elenco degli elementi colpevoli se qualcosa sfora.

Limite: usa Chromium, non WebKit. Le differenze di Safari/Firefox iOS sono
coperte dalle regole globali in `src/app/globals.css` (`overflow-x: clip`,
campi con `min-width: 0` e testo a 16px sotto `sm`).

Per aggiungere uno stato da verificare (un pannello che si apre con un tocco)
usare `ACTIONS` in `check-overflow.mjs`.
