# Import estratti: errore generico su "Importa movimenti"

## Sintomo
L'import Revolut (820 movimenti) mostrava "Errore durante l'importazione" senza dettagli.

## Causa
- `transactions.category_id` è NOT NULL. L'import assegnava "Non categorizzato" solo alle spese:
  le entrate senza regola partivano con `category_id = null` e Postgres rifiutava l'intero blocco da 500 righe.
- Gli errori di Supabase (PostgrestError) non sono istanze di `Error`: `err instanceof Error ? err.message : '...'`
  nascondeva il messaggio vero.
- Il numero di righe non c'entrava: l'upsert era già a blocchi da 500.

## Correzione
- `src/lib/import/categories.ts`: `categoryDefFor(categoryKey)` restituisce la categoria concordata
  (Investimenti, Satispay) o `UNCATEGORIZED` ("Non categorizzato").
- `ensureCategory` (in `useImportStatement.ts`, esportata) trova o crea la categoria per il tipo
  (entrate, spese, risparmi) e lancia un errore chiaro se non riesce a crearla.
- Import CSV generico: stessa regola per le righe senza categoria.
- `errorMessage(err, fallback)` in `utils.ts`: legge `message` + `details` anche dagli errori Supabase.

## Da ricordare
- Prima di inserire righe, controllare i vincoli NOT NULL dello schema per ogni tipo di riga, non solo per il caso comune.
- Nei catch, mai `err instanceof Error` da solo con Supabase: usare `errorMessage`.
- Un upsert a blocchi è atomico per blocco: un blocco fallito non scrive nulla, quelli precedenti restano
  (reimport sicuro grazie a `external_id`).
