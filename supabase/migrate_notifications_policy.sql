-- ============================================
-- NOTIFICHE: INSERT SOLO DAL SERVER
-- Eseguire una volta nel SQL Editor di Supabase (si può rieseguire)
-- ============================================
-- Una prima versione dello schema aveva una policy INSERT con WITH CHECK (true):
-- con la chiave pubblica chiunque, anche senza login, poteva scrivere notifiche
-- a nome di un altro utente conoscendone l'id. Le notifiche le crea solo il
-- server con la service role key, che non passa dalla RLS: la policy non serve.
DROP POLICY IF EXISTS "System can insert notifications" ON public.notifications;
