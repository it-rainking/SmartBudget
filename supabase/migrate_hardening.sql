-- ============================================
-- INTEGRITÀ: RICORRENTI SENZA DOPPIONI, IMPORT PORTAFOGLIO ATOMICO
-- Eseguire una volta nel SQL Editor di Supabase (si può rieseguire)
-- Da eseguire PRIMA del deploy del codice che la usa
-- ============================================

-- 1. Una sola occorrenza generata per modello e mese
-- Due schede aperte insieme potevano generare entrambe le spese del mese.
-- recurring_period (primo giorno del mese) la scrive solo la generazione
-- automatica: i movimenti collegati a mano restano NULL e l'indice non li
-- limita, perché due NULL non sono mai uguali. L'indice non è parziale: l'upsert
-- con on_conflict non riconosce gli indici con WHERE (42P10).
ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS recurring_period DATE;
CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_recurring_period
    ON public.transactions(recurring_expense_id, recurring_period);

-- 2. Sostituzione delle posizioni in un'unica transazione
-- Cancellazione e inserimento erano due chiamate separate: se la seconda
-- falliva il portafoglio poteva restare vuoto. In una funzione un errore
-- annulla anche la cancellazione.
-- SECURITY INVOKER: valgono le policy RLS dell'utente che chiama.
CREATE OR REPLACE FUNCTION public.replace_holdings(p_rows JSONB, p_source TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_user UUID := (SELECT auth.uid());
    v_count INTEGER;
BEGIN
    IF v_user IS NULL THEN
        RAISE EXCEPTION 'not authorized';
    END IF;

    DELETE FROM public.holdings WHERE user_id = v_user;

    INSERT INTO public.holdings (user_id, asset_id, quantity, avg_cost, source, imported_at)
    SELECT v_user, a.id, r.quantity, r.avg_cost, p_source, NOW()
    FROM jsonb_to_recordset(p_rows) AS r(asset_id UUID, quantity NUMERIC, avg_cost NUMERIC)
    JOIN public.assets a ON a.id = r.asset_id AND a.user_id = v_user;
    GET DIAGNOSTICS v_count = ROW_COUNT;

    -- Un asset mancante o di un altro utente non deve sparire in silenzio
    IF v_count = 0 OR v_count <> jsonb_array_length(p_rows) THEN
        RAISE EXCEPTION 'posizioni non valide: % su %', v_count, jsonb_array_length(p_rows);
    END IF;
    RETURN v_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.replace_holdings(JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_holdings(JSONB, TEXT) TO authenticated;
