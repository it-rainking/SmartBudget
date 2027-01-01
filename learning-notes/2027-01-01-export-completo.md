# Un export incompleto deve fallire, non sembrare completo

- Supabase restituisce `{ data, error }` e non lancia: `data ?? []` senza guardare
  `error` trasforma una lettura fallita in un elenco vuoto. Lo stesso errore
  lasciava completare l'onboarding senza categorie.
- L'elenco delle tabelle era scritto a mano e si è fermato alle prime tre. Ora un
  test legge `schema.sql` e fallisce se una tabella con `user_id` manca dall'export.
