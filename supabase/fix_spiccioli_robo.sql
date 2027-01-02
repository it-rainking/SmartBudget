-- ============================================
-- SPOSTA GLI ARROTONDAMENTI REVOLUT IN "SPICCIOLI"
-- Facoltativo, da eseguire una volta nel SQL Editor di Supabase
-- ============================================
--
-- Dalla v0.5.0 l'import mette i versamenti "To Robo portfolio" sotto 50 € nella
-- categoria di risparmio "Spiccioli". Reimportare il CSV non corregge quelli già
-- presenti (vengono riconosciuti e saltati): lo fa questo script.
-- Cambia solo la categoria: importi, date e totale dei risparmi non cambiano.
--
-- 1. Sostituisci INCOLLA-QUI-IL-TUO-USER-ID (Supabase → Authentication → Users)
--    nei DUE punti in cui compare.
-- 2. Esegui il file così com'è: mostra soltanto l'elenco, non modifica nulla.
--    Conserva l'elenco (Export): contiene la categoria di partenza.
-- 3. Se l'elenco è giusto, togli i segni /* e */ attorno al PASSO 2 e riesegui.
--
-- La soglia di 50 € deve restare uguale a ROBO_DEPOSIT_MIN (src/lib/spiccioli.ts).

-- ---------- PASSO 1: ELENCO ----------
SELECT t.id, t.date, t.description, t.amount, c.name AS categoria_attuale
FROM public.transactions t
LEFT JOIN public.saving_categories c ON c.id = t.category_id
WHERE t.user_id = 'INCOLLA-QUI-IL-TUO-USER-ID'::uuid
  AND t.type = 'saving'
  AND t.amount < 50
  AND upper(regexp_replace(t.description, '\s', '', 'g')) LIKE '%ROBOPORTFOLIO%'
  AND lower(trim(coalesce(c.name, ''))) <> 'spiccioli'
ORDER BY t.date DESC;

-- ---------- PASSO 2: MODIFICA ----------
/*
DO $$
DECLARE
  v_user UUID := 'INCOLLA-QUI-IL-TUO-USER-ID';
  v_cat UUID;
  v_count INTEGER;
BEGIN
  SELECT id INTO v_cat
  FROM public.saving_categories
  WHERE user_id = v_user AND is_active AND lower(trim(name)) = 'spiccioli'
  ORDER BY created_at
  LIMIT 1;

  IF v_cat IS NULL THEN
    INSERT INTO public.saving_categories (user_id, name, icon, color, sort_order)
    VALUES (v_user, 'Spiccioli', '🪙', '#0ea5e9', 99)
    RETURNING id INTO v_cat;
  END IF;

  UPDATE public.transactions
  SET category_id = v_cat
  WHERE user_id = v_user
    AND type = 'saving'
    AND amount < 50
    AND upper(regexp_replace(description, '\s', '', 'g')) LIKE '%ROBOPORTFOLIO%'
    AND category_id <> v_cat;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'Movimenti spostati in Spiccioli: %', v_count;
END $$;
*/
