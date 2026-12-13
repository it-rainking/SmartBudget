# Import Revolut da 820 movimenti: errore generico

- Il numero di righe non c'entrava: l'insert andava già a lotti da 500. La causa era `category_id = null` sulle entrate (ricariche, bonifici in arrivo, rimborsi): il ripiego "Non categorizzato" valeva solo per le spese, e `transactions.category_id` è NOT NULL. Postgres rifiuta tutto il lotto.
- Il messaggio era generico perché supabase-js restituisce `PostgrestError` come oggetto semplice: `err instanceof Error` è falso e il catch mostrava il testo di riserva. Usare sempre `errorMessage(err)` (`src/lib/import/rows.ts`), che legge `message`, `code`, `details`.
- Riproduzione senza database: un CSV sintetico passato nel parser reale (`tests/import/rows.test.ts`) mostra 274 entrate senza categoria su 683 righe selezionate.
- Pattern: la costruzione delle righe sta in una funzione pura (`buildImportRows`) che valida prima dell'invio; il hook fa solo le chiamate. Così il caso si testa con vitest.
- Lotti da 200: se uno fallisce, i precedenti sono già salvati; il messaggio lo dice e riprovare è sicuro grazie all'indice unico `(user_id, external_id)` con `ignoreDuplicates`.
- `.in('id', ids)` va nell'URL: con centinaia di UUID si supera il limite. Spezzare a blocchi di 100.
- Verifica UI: build del check mobile + Playwright con `page.route()` sulle POST a `/rest/v1/transactions` per simulare la risposta di Supabase (il fake risponde `[]` alle scritture).
- Stesso difetto nell'import CSV/OFX generico (`useImportTransactions.ts`): fallback solo per le spese e un unico insert di tutte le righe. Corretto nella stessa PR con il ripiego per tipo, i lotti da 200 e il catch che ora mostra il messaggio vero.
