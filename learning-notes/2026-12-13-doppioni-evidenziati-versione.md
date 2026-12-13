# Doppioni evidenziati, import più robusto, versione con PR

## Coppie di possibili doppioni
- `comparePair(a, b)` in `src/lib/duplicates.ts` (pura, testata): `higher` ('a' | 'b' | null al centesimo)
  e `descriptionsDiffer` (confronto senza maiuscole e spazi doppi).
- Transazioni: sotto l'importo "↑ più alto" (arancio) / "↓ più basso" (azzurro); badge viola
  "Descrizioni diverse" e descrizioni evidenziate in viola.
- Anteprima import (StatementReview): stessi segnali tra "Dall'estratto" e "Già salvata", più "Stesso importo"
  (lì manca l'etichetta del motivo che lo dice già).

## Import estratti
- Riga con commissione >= importo: prima bloccava TUTTO l'import ("importo non valido"); ora è scartata
  in anteprima con il motivo, recuperabile a mano (rules.ts, subito dopo il controllo dello stato).
- Indice `idx_transactions_user_external_id` parziale (WHERE ...): l'upsert on_conflict fallisce con 42P10.
  `check_and_fix_migrations.sql` lo segnava OK (controllava solo indisunique): ora richiede anche `indpred IS NULL`.
  `migrate_import_source.sql` lo elimina e lo ricrea completo. Verificato su Postgres 16 locale, idempotente.

## Versione
- `package.json`: `version` 0.2.0 e campo `lastPr`; next.config.ts lo espone come NEXT_PUBLIC_APP_LAST_PR.
- Railway non ha .git in build: il numero PR non si può ricavare da git log, va scritto a mano a ogni PR.

## Metodo di verifica usato
- Postgres 16 + PostgREST 12 + proxy auth finto con JWT HS256 firmato: RLS reale, stesso percorso di Supabase.
- App compilata con NEXT_DIST_DIR separato, Playwright che carica il CSV e legge il toast.
