# Controllare quali migrazioni Supabase sono applicate

## Il problema
Le migrazioni in `supabase/` si lanciano a mano nel SQL Editor. Dopo mesi
non si sa più quali sono passate, in che ordine, e se qualcuna è andata a
metà. Rilanciarle tutte non basta.

## Perché "rilancia tutto" non basta
- `ADD COLUMN IF NOT EXISTS ... CHECK (...)`: se la colonna c'è già, salta
  anche il vincolo.
- `CREATE INDEX IF NOT EXISTS` guarda solo il nome: un indice normale con lo
  stesso nome di quello UNIQUE passa come "già fatto".
- Due migrazioni (`bond_quotation`, `manual_prices`) fanno DROP + CREATE
  della stessa RPC: chi arriva per ultimo vince. Nell'ordine sbagliato la RPC
  perde colonne senza errori.
- Uno script che sistema "tutte le policy esistenti" (`migrate_performance`)
  non tocca quelle create dopo.
- Le migrazioni di dati (`categories_v2`) non sono idempotenti nel tempo: oggi
  cancellerebbero categorie che l'onboarding crea ancora.

## La soluzione (supabase/check_and_fix_migrations.sql)
1. Funzioni temporanee (`pg_temp.sb_*`): ogni passo ha un controllo che
   restituisce vero/falso e una correzione. Se il controllo fallisce esegue la
   correzione e ricontrolla.
2. Report in una tabella temporanea, mostrato con la SELECT finale (il SQL
   Editor mostra solo l'ultimo risultato).
3. Tutti i passi in un unico `DO`: atomico, senza BEGIN/COMMIT espliciti che
   farebbero sparire il report.
4. I controlli leggono il catalogo (`pg_constraint`, `pg_index.indisunique`,
   `pg_proc.proargnames`, `pg_policies`), non solo i nomi.

## Bug trovati facendo la prova su un Postgres locale
- `rls_policies.sql`: una riga `USING (...)` orfana (residuo di merge) dava
  errore di sintassi e bloccava le policy del fondo pensione.
- `schema.sql`: RPC `get_investment_summary` ferma a 16 colonne, quindi un
  progetto nuovo nasceva senza prezzi manuali.

## Come si verifica
Postgres 16 locale con uno stub di `auth` (`auth.uid()`, `auth.users`, ruolo
`authenticated`): schema completo → tutto OK; schema degradato a mano → 28
correzioni e al secondo giro zero; doppioni di `external_id` → errore chiaro e
nessuna modifica.
