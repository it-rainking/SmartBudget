-- ============================================
-- CONTROLLO E CORREZIONE DELLE MIGRAZIONI
-- Eseguire nel SQL Editor di Supabase (si può rieseguire quante volte si vuole)
-- ============================================
--
-- Verifica uno per uno gli oggetti creati dalle migrazioni in supabase/
-- (tutte tranne migrate_dedupe_categories.sql, che unisce categorie e va
-- lanciato solo a ragion veduta), applica solo le correzioni che mancano e
-- restituisce un report: una riga per controllo con stato prima, azione,
-- stato dopo.
--
-- Atomicità: tutte le correzioni stanno in un unico blocco DO. Se un passo
-- fallisce, il blocco intero viene annullato e l'errore dice quale passo.
--
-- Cosa NON viene rieseguito (solo segnalato come INFO):
--   - migrate_categories_v2.sql: cancella "Ristoranti" e le categorie di
--     risparmio "Fondo Emergenza/Casa/Vacanze", che l'onboarding attuale crea
--     ancora. Rieseguirla toglierebbe categorie in uso.
--   - le righe di esempio di isin_ticker_lookup: sono un esempio, non schema.
--
-- Ordine: per dipendenza, non per data. L'ottimizzazione delle policy di
-- migrate_performance.sql gira per ultima, così copre anche le policy create
-- dopo quella migrazione (es. pension_comparisons).

-- --------------------------------------------
-- Report e funzioni di appoggio (temporanee, spariscono a fine sessione)
-- --------------------------------------------
DROP TABLE IF EXISTS pg_temp.sb_report;
CREATE TEMP TABLE sb_report (
    n SERIAL,
    migrazione TEXT,
    oggetto TEXT,
    prima TEXT,
    azione TEXT,
    dopo TEXT
);

-- Passo generico: check_sql restituisce un boolean; se è false esegue
-- fix_sql e ricontrolla.
CREATE OR REPLACE FUNCTION pg_temp.sb_step(p_mig TEXT, p_obj TEXT, p_check TEXT, p_fix TEXT)
RETURNS VOID LANGUAGE plpgsql AS $f$
DECLARE
    ok_before BOOLEAN;
    ok_after BOOLEAN;
BEGIN
    EXECUTE p_check INTO ok_before;
    IF COALESCE(ok_before, FALSE) THEN
        INSERT INTO sb_report (migrazione, oggetto, prima, azione, dopo)
        VALUES (p_mig, p_obj, 'OK', '-', 'OK');
        RETURN;
    END IF;
    BEGIN
        EXECUTE p_fix;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION '[%] % : correzione fallita (%). Nessuna modifica salvata.',
            p_mig, p_obj, SQLERRM;
    END;
    EXECUTE p_check INTO ok_after;
    INSERT INTO sb_report (migrazione, oggetto, prima, azione, dopo)
    VALUES (p_mig, p_obj, 'MANCANTE', 'corretto',
            CASE WHEN COALESCE(ok_after, FALSE) THEN 'OK' ELSE 'ANCORA MANCANTE' END);
END $f$;

-- Riga solo informativa: value_sql restituisce un testo.
CREATE OR REPLACE FUNCTION pg_temp.sb_info(p_mig TEXT, p_obj TEXT, p_value TEXT, p_note TEXT)
RETURNS VOID LANGUAGE plpgsql AS $f$
DECLARE v TEXT;
BEGIN
    EXECUTE p_value INTO v;
    INSERT INTO sb_report (migrazione, oggetto, prima, azione, dopo)
    VALUES (p_mig, p_obj, 'INFO: ' || COALESCE(v, '-'), p_note, '-');
END $f$;

CREATE OR REPLACE FUNCTION pg_temp.sb_table(p_mig TEXT, p_table TEXT, p_fix TEXT)
RETURNS VOID LANGUAGE plpgsql AS $f$
BEGIN
    PERFORM pg_temp.sb_step(p_mig, 'tabella ' || p_table,
        format('SELECT to_regclass(%L) IS NOT NULL', 'public.' || p_table), p_fix);
END $f$;

CREATE OR REPLACE FUNCTION pg_temp.sb_column(p_mig TEXT, p_table TEXT, p_col TEXT, p_fix TEXT)
RETURNS VOID LANGUAGE plpgsql AS $f$
BEGIN
    PERFORM pg_temp.sb_step(p_mig, 'colonna ' || p_table || '.' || p_col,
        format('SELECT EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = ''public'' AND table_name = %L AND column_name = %L)',
               p_table, p_col),
        p_fix);
END $f$;

CREATE OR REPLACE FUNCTION pg_temp.sb_index(p_mig TEXT, p_index TEXT, p_fix TEXT)
RETURNS VOID LANGUAGE plpgsql AS $f$
BEGIN
    PERFORM pg_temp.sb_step(p_mig, 'indice ' || p_index,
        format('SELECT to_regclass(%L) IS NOT NULL', 'public.' || p_index), p_fix);
END $f$;

CREATE OR REPLACE FUNCTION pg_temp.sb_constraint(p_mig TEXT, p_table TEXT, p_name TEXT, p_fix TEXT)
RETURNS VOID LANGUAGE plpgsql AS $f$
BEGIN
    PERFORM pg_temp.sb_step(p_mig, 'vincolo ' || p_name,
        format('SELECT EXISTS (SELECT 1 FROM pg_constraint
                WHERE conname = %L AND conrelid = to_regclass(%L))',
               p_name, 'public.' || p_table),
        p_fix);
END $f$;

CREATE OR REPLACE FUNCTION pg_temp.sb_rls(p_mig TEXT, p_table TEXT)
RETURNS VOID LANGUAGE plpgsql AS $f$
BEGIN
    PERFORM pg_temp.sb_step(p_mig, 'RLS attiva su ' || p_table,
        format('SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass(%L)', 'public.' || p_table),
        format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', p_table));
END $f$;

CREATE OR REPLACE FUNCTION pg_temp.sb_trigger(p_mig TEXT, p_table TEXT, p_trigger TEXT)
RETURNS VOID LANGUAGE plpgsql AS $f$
BEGIN
    PERFORM pg_temp.sb_step(p_mig, 'trigger ' || p_trigger,
        format('SELECT EXISTS (SELECT 1 FROM pg_trigger
                WHERE tgname = %L AND tgrelid = to_regclass(%L))',
               p_trigger, 'public.' || p_table),
        format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I
                FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()',
               p_trigger, p_table));
END $f$;

-- Policy per-utente standard (user_id = utente collegato). Nasce già nella
-- forma ottimizzata (SELECT auth.uid()).
CREATE OR REPLACE FUNCTION pg_temp.sb_owner_policy(
    p_mig TEXT, p_table TEXT, p_name TEXT, p_cmd TEXT, p_to_auth BOOLEAN DEFAULT FALSE)
RETURNS VOID LANGUAGE plpgsql AS $f$
DECLARE
    clause TEXT;
BEGIN
    clause := CASE p_cmd
        WHEN 'INSERT' THEN 'WITH CHECK ((SELECT auth.uid()) = user_id)'
        ELSE 'USING ((SELECT auth.uid()) = user_id)'
    END;
    PERFORM pg_temp.sb_step(p_mig, 'policy "' || p_name || '"',
        format('SELECT EXISTS (SELECT 1 FROM pg_policies
                WHERE schemaname = ''public'' AND tablename = %L AND policyname = %L)',
               p_table, p_name),
        format('CREATE POLICY %I ON public.%I FOR %s %s %s',
               p_name, p_table, p_cmd,
               CASE WHEN p_to_auth THEN 'TO authenticated' ELSE '' END,
               clause));
END $f$;

CREATE OR REPLACE FUNCTION pg_temp.sb_owner_policies(
    p_mig TEXT, p_table TEXT, p_label TEXT, p_cmds TEXT[], p_to_auth BOOLEAN DEFAULT FALSE)
RETURNS VOID LANGUAGE plpgsql AS $f$
DECLARE c TEXT;
BEGIN
    FOREACH c IN ARRAY p_cmds LOOP
        PERFORM pg_temp.sb_owner_policy(p_mig, p_table,
            'Users can ' || CASE c WHEN 'SELECT' THEN 'view' ELSE lower(c) END || ' own ' || p_label,
            c, p_to_auth);
    END LOOP;
END $f$;

-- ============================================
-- CONTROLLI E CORREZIONI
-- ============================================
DO $main$
DECLARE
    missing TEXT[] := ARRAY[]::TEXT[];
    t TEXT;
BEGIN
    -- ----------------------------------------
    -- 0. Prerequisiti (schema.sql di base). Non li crea: se mancano, il
    --    database non è quello di SmartBudget o lo schema base non è applicato.
    -- ----------------------------------------
    FOREACH t IN ARRAY ARRAY['profiles', 'settings', 'transactions', 'expense_categories',
                             'expense_subcategories', 'saving_categories'] LOOP
        IF to_regclass('public.' || t) IS NULL THEN
            missing := missing || ('tabella ' || t);
        END IF;
    END LOOP;
    IF to_regprocedure('update_updated_at_column()') IS NULL THEN
        missing := missing || 'funzione update_updated_at_column()'::TEXT;
    END IF;
    IF to_regprocedure('uuid_generate_v4()') IS NULL THEN
        missing := missing || 'funzione uuid_generate_v4() (estensione uuid-ossp)'::TEXT;
    END IF;
    IF to_regprocedure('auth.uid()') IS NULL THEN
        missing := missing || 'funzione auth.uid()'::TEXT;
    END IF;
    IF array_length(missing, 1) > 0 THEN
        RAISE EXCEPTION 'Prerequisiti mancanti: %. Applicare prima supabase/schema.sql.',
            array_to_string(missing, ', ');
    END IF;

    -- ----------------------------------------
    -- migrate_categories_v2.sql (solo verifica, vedi intestazione)
    -- ----------------------------------------
    PERFORM pg_temp.sb_info('categories_v2', 'categorie di risparmio Fondo Emergenza/Casa/Vacanze',
        $q$SELECT count(*)::TEXT || ' righe' FROM public.saving_categories
           WHERE name IN ('Fondo Emergenza', 'Casa', 'Vacanze')$q$,
        'nessuna: le crea ancora l''onboarding, non sono un residuo');
    PERFORM pg_temp.sb_info('categories_v2', 'categoria di spesa Ristoranti',
        $q$SELECT count(*)::TEXT || ' righe' FROM public.expense_categories WHERE name = 'Ristoranti'$q$,
        'nessuna: l''onboarding la propone ancora');

    -- ----------------------------------------
    -- migrate_custom_payment_methods.sql (prima di payment_methods: serve la colonna)
    -- ----------------------------------------
    PERFORM pg_temp.sb_column('custom_payment_methods', 'settings', 'payment_methods',
        $f$ALTER TABLE public.settings ADD COLUMN payment_methods TEXT[]
           DEFAULT ARRAY['Contanti', 'Carta', 'Bonifico', 'PayPal', 'Altro']$f$);
    PERFORM pg_temp.sb_step('custom_payment_methods', 'default di settings.payment_methods',
        $q$SELECT column_default IS NOT NULL FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'settings' AND column_name = 'payment_methods'$q$,
        $f$ALTER TABLE public.settings ALTER COLUMN payment_methods
           SET DEFAULT ARRAY['Contanti', 'Carta', 'Bonifico', 'PayPal', 'Altro']$f$);
    PERFORM pg_temp.sb_step('custom_payment_methods', 'backfill settings.payment_methods NULL',
        $q$SELECT NOT EXISTS (SELECT 1 FROM public.settings WHERE payment_methods IS NULL)$q$,
        $f$UPDATE public.settings
           SET payment_methods = ARRAY['Contanti', 'Carta', 'Bonifico', 'PayPal', 'Altro']
           WHERE payment_methods IS NULL$f$);

    -- ----------------------------------------
    -- migrate_payment_methods.sql
    -- Normalizza "Carta di Credito/Debito" in "Carta", ma solo per gli utenti
    -- che non hanno rimesso quel metodo nella propria lista personalizzata.
    -- ----------------------------------------
    PERFORM pg_temp.sb_step('payment_methods', 'transazioni con Carta di Credito/Debito da normalizzare',
        $q$SELECT NOT EXISTS (
               SELECT 1 FROM public.transactions t
               LEFT JOIN public.settings s ON s.user_id = t.user_id
               WHERE t.payment_method IN ('Carta di Credito', 'Carta di Debito')
                 AND NOT COALESCE(s.payment_methods @> ARRAY[t.payment_method], FALSE))$q$,
        $f$UPDATE public.transactions t SET payment_method = 'Carta'
           WHERE t.payment_method IN ('Carta di Credito', 'Carta di Debito')
             AND NOT EXISTS (
                 SELECT 1 FROM public.settings s
                 WHERE s.user_id = t.user_id AND s.payment_methods @> ARRAY[t.payment_method])$f$);

    -- ----------------------------------------
    -- migrate_investments.sql (struttura di base; colonne e CHECK aggiornati
    -- dalle migrazioni investimenti successive, più sotto)
    -- ----------------------------------------
    PERFORM pg_temp.sb_table('investments', 'assets',
        $f$CREATE TABLE public.assets (
               id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
               user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
               isin TEXT NOT NULL,
               ticker_gf TEXT NOT NULL DEFAULT '',
               ticker_yahoo TEXT,
               name TEXT NOT NULL,
               asset_class TEXT NOT NULL,
               currency TEXT NOT NULL DEFAULT 'EUR',
               created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
               updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
               UNIQUE (user_id, isin))$f$);
    PERFORM pg_temp.sb_table('investments', 'holdings',
        $f$CREATE TABLE public.holdings (
               id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
               user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
               asset_id UUID REFERENCES public.assets(id) ON DELETE CASCADE NOT NULL,
               quantity NUMERIC(18,6) NOT NULL,
               avg_cost NUMERIC(18,4) NOT NULL,
               source TEXT NOT NULL DEFAULT 'fineco_csv',
               imported_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
               created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
               updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
               UNIQUE (user_id, asset_id))$f$);
    PERFORM pg_temp.sb_table('investments', 'price_snapshots',
        $f$CREATE TABLE public.price_snapshots (
               id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
               asset_id UUID REFERENCES public.assets(id) ON DELETE CASCADE NOT NULL,
               price NUMERIC(18,4) NOT NULL,
               change_pct NUMERIC(8,4),
               currency TEXT NOT NULL,
               source TEXT NOT NULL CHECK (source IN ('gsheet', 'yahoo')),
               fetched_at TIMESTAMPTZ DEFAULT NOW() NOT NULL)$f$);
    PERFORM pg_temp.sb_table('investments', 'isin_ticker_lookup',
        $f$CREATE TABLE public.isin_ticker_lookup (
               isin TEXT PRIMARY KEY,
               ticker_gf TEXT,
               ticker_yahoo TEXT,
               name TEXT,
               asset_class TEXT,
               created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
               updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL)$f$);
    PERFORM pg_temp.sb_index('investments', 'idx_assets_user_id',
        'CREATE INDEX idx_assets_user_id ON public.assets(user_id)');
    PERFORM pg_temp.sb_index('investments', 'idx_holdings_user_id',
        'CREATE INDEX idx_holdings_user_id ON public.holdings(user_id)');
    PERFORM pg_temp.sb_index('investments', 'idx_holdings_asset_id',
        'CREATE INDEX idx_holdings_asset_id ON public.holdings(asset_id)');
    PERFORM pg_temp.sb_index('investments', 'idx_price_snapshots_asset_fetched',
        'CREATE INDEX idx_price_snapshots_asset_fetched ON public.price_snapshots(asset_id, fetched_at DESC)');
    PERFORM pg_temp.sb_trigger('investments', 'assets', 'update_assets_updated_at');
    PERFORM pg_temp.sb_trigger('investments', 'holdings', 'update_holdings_updated_at');
    PERFORM pg_temp.sb_trigger('investments', 'isin_ticker_lookup', 'update_isin_ticker_lookup_updated_at');
    PERFORM pg_temp.sb_rls('investments', 'assets');
    PERFORM pg_temp.sb_rls('investments', 'holdings');
    PERFORM pg_temp.sb_rls('investments', 'price_snapshots');
    PERFORM pg_temp.sb_rls('investments', 'isin_ticker_lookup');
    PERFORM pg_temp.sb_owner_policies('investments', 'assets', 'assets',
        ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']);
    PERFORM pg_temp.sb_owner_policies('investments', 'holdings', 'holdings',
        ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']);
    PERFORM pg_temp.sb_step('investments', 'policy "Users can view own price snapshots"',
        $q$SELECT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
           AND tablename = 'price_snapshots' AND policyname = 'Users can view own price snapshots')$q$,
        $f$CREATE POLICY "Users can view own price snapshots" ON public.price_snapshots FOR SELECT
           USING (EXISTS (SELECT 1 FROM public.assets
                  WHERE assets.id = price_snapshots.asset_id
                    AND assets.user_id = (SELECT auth.uid())))$f$);
    PERFORM pg_temp.sb_step('investments', 'policy "Authenticated users can view isin ticker lookup"',
        $q$SELECT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
           AND tablename = 'isin_ticker_lookup' AND policyname = 'Authenticated users can view isin ticker lookup')$q$,
        $f$CREATE POLICY "Authenticated users can view isin ticker lookup" ON public.isin_ticker_lookup
           FOR SELECT TO authenticated USING (true)$f$);
    PERFORM pg_temp.sb_info('investments', 'righe in isin_ticker_lookup',
        'SELECT count(*)::TEXT FROM public.isin_ticker_lookup',
        'nessuna: le righe di esempio non vengono reinserite');

    -- ----------------------------------------
    -- migrate_exceptional_transactions.sql
    -- ----------------------------------------
    PERFORM pg_temp.sb_column('exceptional_transactions', 'transactions', 'is_exceptional',
        'ALTER TABLE public.transactions ADD COLUMN is_exceptional BOOLEAN NOT NULL DEFAULT FALSE');
    PERFORM pg_temp.sb_step('exceptional_transactions', 'transactions.is_exceptional NOT NULL DEFAULT FALSE',
        $q$SELECT is_nullable = 'NO' AND column_default ILIKE 'false%' FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'transactions' AND column_name = 'is_exceptional'$q$,
        $f$UPDATE public.transactions SET is_exceptional = FALSE WHERE is_exceptional IS NULL;
           ALTER TABLE public.transactions ALTER COLUMN is_exceptional SET DEFAULT FALSE;
           ALTER TABLE public.transactions ALTER COLUMN is_exceptional SET NOT NULL$f$);
    PERFORM pg_temp.sb_index('exceptional_transactions', 'idx_transactions_user_exceptional',
        'CREATE INDEX idx_transactions_user_exceptional ON public.transactions(user_id, is_exceptional)');

    -- ----------------------------------------
    -- migrate_paypal_installments.sql
    -- ----------------------------------------
    PERFORM pg_temp.sb_column('paypal_installments', 'transactions', 'installment_plan_id',
        'ALTER TABLE public.transactions ADD COLUMN installment_plan_id UUID');
    PERFORM pg_temp.sb_column('paypal_installments', 'transactions', 'installment_number',
        'ALTER TABLE public.transactions ADD COLUMN installment_number INTEGER');
    PERFORM pg_temp.sb_column('paypal_installments', 'transactions', 'installment_count',
        'ALTER TABLE public.transactions ADD COLUMN installment_count INTEGER');
    PERFORM pg_temp.sb_constraint('paypal_installments', 'transactions', 'transactions_installment_check',
        $f$ALTER TABLE public.transactions ADD CONSTRAINT transactions_installment_check CHECK (
               (installment_plan_id IS NULL AND installment_number IS NULL AND installment_count IS NULL)
               OR (installment_plan_id IS NOT NULL AND installment_count >= 2
                   AND installment_number >= 1 AND installment_number <= installment_count))$f$);
    PERFORM pg_temp.sb_index('paypal_installments', 'idx_transactions_installment_plan',
        $f$CREATE INDEX idx_transactions_installment_plan ON public.transactions(installment_plan_id)
           WHERE installment_plan_id IS NOT NULL$f$);

    -- ----------------------------------------
    -- migrate_recurring_expenses.sql
    -- ----------------------------------------
    PERFORM pg_temp.sb_table('recurring_expenses', 'recurring_expenses',
        $f$CREATE TABLE public.recurring_expenses (
               id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
               user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
               name TEXT NOT NULL,
               category_id UUID REFERENCES public.expense_categories(id) ON DELETE SET NULL,
               subcategory_id UUID REFERENCES public.expense_subcategories(id) ON DELETE SET NULL,
               amount DECIMAL(12,2) NOT NULL,
               day_of_month SMALLINT NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
               payment_method TEXT,
               notes TEXT,
               start_date DATE NOT NULL,
               is_active BOOLEAN NOT NULL DEFAULT TRUE,
               created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
               updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL)$f$);
    PERFORM pg_temp.sb_column('recurring_expenses', 'transactions', 'recurring_expense_id',
        'ALTER TABLE public.transactions ADD COLUMN recurring_expense_id UUID');
    PERFORM pg_temp.sb_constraint('recurring_expenses', 'transactions', 'transactions_recurring_expense_id_fkey',
        $f$ALTER TABLE public.transactions ADD CONSTRAINT transactions_recurring_expense_id_fkey
           FOREIGN KEY (recurring_expense_id) REFERENCES public.recurring_expenses(id) ON DELETE SET NULL$f$);
    PERFORM pg_temp.sb_index('recurring_expenses', 'idx_recurring_expenses_user_id',
        'CREATE INDEX idx_recurring_expenses_user_id ON public.recurring_expenses(user_id)');
    PERFORM pg_temp.sb_index('recurring_expenses', 'idx_recurring_expenses_user_active',
        'CREATE INDEX idx_recurring_expenses_user_active ON public.recurring_expenses(user_id, is_active)');
    PERFORM pg_temp.sb_index('recurring_expenses', 'idx_transactions_recurring_expense',
        $f$CREATE INDEX idx_transactions_recurring_expense ON public.transactions(recurring_expense_id)
           WHERE recurring_expense_id IS NOT NULL$f$);
    PERFORM pg_temp.sb_rls('recurring_expenses', 'recurring_expenses');
    PERFORM pg_temp.sb_owner_policies('recurring_expenses', 'recurring_expenses', 'recurring expenses',
        ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']);
    PERFORM pg_temp.sb_trigger('recurring_expenses', 'recurring_expenses', 'update_recurring_expenses_updated_at');

    -- ----------------------------------------
    -- migrate_investments_bond_quotation.sql
    -- ----------------------------------------
    PERFORM pg_temp.sb_column('investments_bond_quotation', 'assets', 'price_divisor',
        'ALTER TABLE public.assets ADD COLUMN price_divisor NUMERIC(10,4) NOT NULL DEFAULT 1');
    PERFORM pg_temp.sb_constraint('investments_bond_quotation', 'assets', 'assets_price_divisor_check',
        'ALTER TABLE public.assets ADD CONSTRAINT assets_price_divisor_check CHECK (price_divisor > 0)');
    -- Il CHECK deve ammettere 'bond' (attenzione: 'etf_bond' non basta).
    PERFORM pg_temp.sb_step('investments_bond_quotation', 'assets.asset_class ammette ''bond''',
        $q$SELECT EXISTS (SELECT 1 FROM pg_constraint
           WHERE conname = 'assets_asset_class_check' AND conrelid = 'public.assets'::regclass
             AND pg_get_constraintdef(oid) LIKE '%''bond''%')$q$,
        $f$ALTER TABLE public.assets DROP CONSTRAINT IF EXISTS assets_asset_class_check;
           ALTER TABLE public.assets ADD CONSTRAINT assets_asset_class_check
           CHECK (asset_class IN ('etf_equity', 'etf_bond', 'etf_thematic', 'stock', 'bond', 'cash', 'other'))$f$);
    PERFORM pg_temp.sb_step('investments_bond_quotation', 'isin_ticker_lookup.asset_class ammette ''bond''',
        $q$SELECT EXISTS (SELECT 1 FROM pg_constraint
           WHERE conname = 'isin_ticker_lookup_asset_class_check' AND conrelid = 'public.isin_ticker_lookup'::regclass
             AND pg_get_constraintdef(oid) LIKE '%''bond''%')$q$,
        $f$ALTER TABLE public.isin_ticker_lookup DROP CONSTRAINT IF EXISTS isin_ticker_lookup_asset_class_check;
           ALTER TABLE public.isin_ticker_lookup ADD CONSTRAINT isin_ticker_lookup_asset_class_check
           CHECK (asset_class IN ('etf_equity', 'etf_bond', 'etf_thematic', 'stock', 'bond', 'cash', 'other'))$f$);

    -- ----------------------------------------
    -- migrate_investments_fx.sql
    -- ----------------------------------------
    PERFORM pg_temp.sb_table('investments_fx', 'fx_rates',
        $f$CREATE TABLE public.fx_rates (
               base TEXT NOT NULL,
               quote TEXT NOT NULL,
               rate NUMERIC(18,8) NOT NULL CHECK (rate > 0),
               source TEXT NOT NULL CHECK (source IN ('gsheet', 'yahoo')),
               fetched_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
               PRIMARY KEY (base, quote))$f$);
    PERFORM pg_temp.sb_rls('investments_fx', 'fx_rates');
    PERFORM pg_temp.sb_step('investments_fx', 'policy "Authenticated users can view fx rates"',
        $q$SELECT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
           AND tablename = 'fx_rates' AND policyname = 'Authenticated users can view fx rates')$q$,
        $f$CREATE POLICY "Authenticated users can view fx rates" ON public.fx_rates
           FOR SELECT TO authenticated USING (true)$f$);

    -- ----------------------------------------
    -- migrate_investments_manual_prices.sql
    -- ----------------------------------------
    PERFORM pg_temp.sb_table('investments_manual_prices', 'manual_prices',
        $f$CREATE TABLE public.manual_prices (
               id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
               user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
               asset_id UUID REFERENCES public.assets(id) ON DELETE CASCADE NOT NULL,
               price NUMERIC(18,6) NOT NULL CHECK (price > 0),
               priced_at DATE DEFAULT CURRENT_DATE NOT NULL,
               note TEXT,
               created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
               updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
               UNIQUE (user_id, asset_id))$f$);
    PERFORM pg_temp.sb_index('investments_manual_prices', 'idx_manual_prices_user_asset',
        'CREATE INDEX idx_manual_prices_user_asset ON public.manual_prices(user_id, asset_id)');
    PERFORM pg_temp.sb_rls('investments_manual_prices', 'manual_prices');
    PERFORM pg_temp.sb_owner_policies('investments_manual_prices', 'manual_prices', 'manual prices',
        ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'], TRUE);
    -- RPC nella versione finale a 18 colonne. Se bond_quotation è stato
    -- lanciato dopo manual_prices, la RPC ha perso manual_price/manual_priced_at.
    PERFORM pg_temp.sb_step('investments_manual_prices', 'RPC get_investment_summary con price_divisor e manual_price',
        $q$SELECT EXISTS (SELECT 1 FROM pg_proc
           WHERE oid = to_regprocedure('public.get_investment_summary(uuid)')
             AND prosecdef
             AND proargnames @> ARRAY['price_divisor', 'manual_price', 'manual_priced_at'])$q$,
        $f$DROP FUNCTION IF EXISTS public.get_investment_summary(UUID);
           CREATE FUNCTION public.get_investment_summary(p_user_id UUID)
           RETURNS TABLE (
               holding_id UUID, asset_id UUID, isin TEXT, ticker_gf TEXT, ticker_yahoo TEXT,
               name TEXT, asset_class TEXT, currency TEXT, price_divisor NUMERIC,
               quantity NUMERIC, avg_cost NUMERIC, imported_at TIMESTAMPTZ,
               last_price NUMERIC, change_pct NUMERIC, price_source TEXT, fetched_at TIMESTAMPTZ,
               manual_price NUMERIC, manual_priced_at DATE
           ) AS $fn$
           BEGIN
               -- SECURITY DEFINER bypassa RLS: l'ownership va verificata esplicitamente.
               IF p_user_id IS DISTINCT FROM auth.uid() THEN
                   RAISE EXCEPTION 'not authorized';
               END IF;
               RETURN QUERY
               SELECT h.id, a.id, a.isin, a.ticker_gf, a.ticker_yahoo, a.name, a.asset_class,
                      a.currency, a.price_divisor, h.quantity, h.avg_cost, h.imported_at,
                      ps.price, ps.change_pct, ps.source, ps.fetched_at, mp.price, mp.priced_at
               FROM public.holdings h
               JOIN public.assets a ON a.id = h.asset_id
               LEFT JOIN LATERAL (
                   SELECT price_snapshots.price, price_snapshots.change_pct,
                          price_snapshots.source, price_snapshots.fetched_at
                   FROM public.price_snapshots
                   WHERE price_snapshots.asset_id = a.id
                   ORDER BY price_snapshots.fetched_at DESC
                   LIMIT 1
               ) ps ON true
               LEFT JOIN public.manual_prices mp ON mp.asset_id = a.id AND mp.user_id = p_user_id
               WHERE h.user_id = p_user_id;
           END;
           $fn$ LANGUAGE plpgsql SECURITY DEFINER$f$);

    -- ----------------------------------------
    -- migrate_dismissed_duplicates.sql
    -- ----------------------------------------
    PERFORM pg_temp.sb_table('dismissed_duplicates', 'dismissed_duplicates',
        $f$CREATE TABLE public.dismissed_duplicates (
               id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
               user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
               transaction_a UUID REFERENCES public.transactions(id) ON DELETE CASCADE NOT NULL,
               transaction_b UUID REFERENCES public.transactions(id) ON DELETE CASCADE NOT NULL,
               created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
               CHECK (transaction_a < transaction_b),
               UNIQUE (user_id, transaction_a, transaction_b))$f$);
    PERFORM pg_temp.sb_index('dismissed_duplicates', 'idx_dismissed_duplicates_user',
        'CREATE INDEX idx_dismissed_duplicates_user ON public.dismissed_duplicates(user_id)');
    PERFORM pg_temp.sb_rls('dismissed_duplicates', 'dismissed_duplicates');
    PERFORM pg_temp.sb_owner_policies('dismissed_duplicates', 'dismissed_duplicates', 'dismissed duplicates',
        ARRAY['SELECT', 'INSERT', 'DELETE']);

    -- ----------------------------------------
    -- migrate_spending_groups.sql
    -- ----------------------------------------
    PERFORM pg_temp.sb_column('spending_groups', 'expense_categories', 'spending_group',
        'ALTER TABLE public.expense_categories ADD COLUMN spending_group TEXT');
    -- ADD COLUMN IF NOT EXISTS ... CHECK salta il vincolo se la colonna c'era già.
    PERFORM pg_temp.sb_step('spending_groups', 'CHECK su expense_categories.spending_group',
        $q$SELECT EXISTS (SELECT 1 FROM pg_constraint
           WHERE conrelid = 'public.expense_categories'::regclass AND contype = 'c'
             AND pg_get_constraintdef(oid) LIKE '%spending_group%')$q$,
        $f$ALTER TABLE public.expense_categories ADD CONSTRAINT expense_categories_spending_group_check
           CHECK (spending_group IN ('fixed', 'essential', 'optional', 'leisure', 'extra'))$f$);
    -- Backfill: solo categorie di default ancora senza gruppo; le scelte fatte
    -- a mano restano.
    PERFORM pg_temp.sb_step('spending_groups', 'backfill gruppi delle categorie di default',
        $q$SELECT NOT EXISTS (SELECT 1 FROM public.expense_categories
           WHERE spending_group IS NULL
             AND name IN ('Casa', 'Utenze', 'Abbonamenti', 'Alimentari', 'Trasporti', 'Salute',
                          'Istruzione', 'Shopping', 'Intrattenimento', 'Ristoranti', 'Viaggi'))$q$,
        $f$UPDATE public.expense_categories SET spending_group = CASE name
               WHEN 'Casa' THEN 'fixed' WHEN 'Utenze' THEN 'fixed' WHEN 'Abbonamenti' THEN 'fixed'
               WHEN 'Alimentari' THEN 'essential' WHEN 'Trasporti' THEN 'essential'
               WHEN 'Salute' THEN 'essential' WHEN 'Istruzione' THEN 'essential'
               WHEN 'Shopping' THEN 'optional'
               WHEN 'Intrattenimento' THEN 'leisure' WHEN 'Ristoranti' THEN 'leisure'
               WHEN 'Viaggi' THEN 'extra'
           END
           WHERE spending_group IS NULL
             AND name IN ('Casa', 'Utenze', 'Abbonamenti', 'Alimentari', 'Trasporti', 'Salute',
                          'Istruzione', 'Shopping', 'Intrattenimento', 'Ristoranti', 'Viaggi')$f$);
    PERFORM pg_temp.sb_info('spending_groups', 'categorie di spesa ancora senza gruppo',
        'SELECT count(*)::TEXT FROM public.expense_categories WHERE spending_group IS NULL',
        'nessuna: categorie personalizzate, il gruppo si sceglie da Impostazioni');

    -- ----------------------------------------
    -- migrate_pension_comparison.sql
    -- ----------------------------------------
    PERFORM pg_temp.sb_table('pension_comparison', 'pension_comparisons',
        $f$CREATE TABLE public.pension_comparisons (
               user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
               params JSONB NOT NULL DEFAULT '{}'::jsonb,
               updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL)$f$);
    PERFORM pg_temp.sb_rls('pension_comparison', 'pension_comparisons');
    PERFORM pg_temp.sb_owner_policies('pension_comparison', 'pension_comparisons', 'pension comparison',
        ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']);

    -- ----------------------------------------
    -- migrate_import_source.sql
    -- ----------------------------------------
    PERFORM pg_temp.sb_column('import_source', 'transactions', 'import_source',
        'ALTER TABLE public.transactions ADD COLUMN import_source TEXT');
    PERFORM pg_temp.sb_column('import_source', 'transactions', 'external_id',
        'ALTER TABLE public.transactions ADD COLUMN external_id TEXT');
    -- Deve essere UNIQUE: un indice normale con lo stesso nome non protegge
    -- dai doppioni in import. Un indice parziale (WHERE ...) non basta: l'upsert
    -- con on_conflict fallisce (42P10), quindi viene ricreato completo.
    -- Se ci sono già doppioni la correzione fallisce
    -- e lo dice: vanno rimossi a mano prima.
    PERFORM pg_temp.sb_step('import_source', 'indice UNIQUE idx_transactions_user_external_id',
        $q$SELECT EXISTS (SELECT 1 FROM pg_index
           WHERE indexrelid = to_regclass('public.idx_transactions_user_external_id')
             AND indisunique AND indpred IS NULL)$q$,
        $f$DROP INDEX IF EXISTS public.idx_transactions_user_external_id;
           CREATE UNIQUE INDEX idx_transactions_user_external_id
           ON public.transactions(user_id, external_id)$f$);

    -- ----------------------------------------
    -- migrate_notifications_policy.sql
    -- ----------------------------------------
    PERFORM pg_temp.sb_step('notifications_policy', 'nessuna policy INSERT su notifications',
        $q$SELECT NOT EXISTS (SELECT 1 FROM pg_policies
           WHERE schemaname = 'public' AND tablename = 'notifications'
             AND policyname = 'System can insert notifications')$q$,
        'DROP POLICY "System can insert notifications" ON public.notifications');

    -- ----------------------------------------
    -- migrate_hardening.sql
    -- ----------------------------------------
    PERFORM pg_temp.sb_column('hardening', 'transactions', 'recurring_period',
        'ALTER TABLE public.transactions ADD COLUMN recurring_period DATE');
    PERFORM pg_temp.sb_step('hardening', 'indice UNIQUE idx_transactions_recurring_period',
        $q$SELECT EXISTS (SELECT 1 FROM pg_index
           WHERE indexrelid = to_regclass('public.idx_transactions_recurring_period')
             AND indisunique AND indpred IS NULL)$q$,
        $f$DROP INDEX IF EXISTS public.idx_transactions_recurring_period;
           CREATE UNIQUE INDEX idx_transactions_recurring_period
           ON public.transactions(recurring_expense_id, recurring_period)$f$);
    PERFORM pg_temp.sb_step('hardening', 'RPC replace_holdings',
        $q$SELECT to_regprocedure('public.replace_holdings(jsonb, text)') IS NOT NULL$q$,
        $f$CREATE OR REPLACE FUNCTION public.replace_holdings(p_rows JSONB, p_source TEXT)
           RETURNS INTEGER
           LANGUAGE plpgsql
           SECURITY INVOKER
           SET search_path = ''
           AS $fn$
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
           $fn$$f$);
    PERFORM pg_temp.sb_step('hardening', 'EXECUTE di replace_holdings solo a authenticated',
        $q$SELECT has_function_privilege('authenticated', 'public.replace_holdings(jsonb, text)', 'EXECUTE')
           AND NOT has_function_privilege('anon', 'public.replace_holdings(jsonb, text)', 'EXECUTE')$q$,
        $f$REVOKE EXECUTE ON FUNCTION public.replace_holdings(JSONB, TEXT) FROM PUBLIC, anon;
           GRANT EXECUTE ON FUNCTION public.replace_holdings(JSONB, TEXT) TO authenticated$f$);

    -- ----------------------------------------
    -- migrate_performance.sql (per ultimo: copre tutte le policy sopra)
    -- ----------------------------------------
    PERFORM pg_temp.sb_step('performance', 'RPC get_balance_flow_before',
        $q$SELECT to_regprocedure('public.get_balance_flow_before(date)') IS NOT NULL$q$,
        $f$CREATE FUNCTION public.get_balance_flow_before(p_date DATE)
           RETURNS NUMERIC LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
           AS $fn$
               SELECT COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE -amount END), 0)
               FROM public.transactions
               WHERE user_id = (SELECT auth.uid()) AND date < p_date;
           $fn$$f$);
    PERFORM pg_temp.sb_step('performance', 'EXECUTE di get_balance_flow_before a authenticated',
        $q$SELECT has_function_privilege('authenticated', 'public.get_balance_flow_before(date)', 'EXECUTE')$q$,
        'GRANT EXECUTE ON FUNCTION public.get_balance_flow_before(DATE) TO authenticated');
    PERFORM pg_temp.sb_step('performance', 'policy con (SELECT auth.uid()) invece di auth.uid()',
        $q$SELECT NOT EXISTS (SELECT 1 FROM pg_policies
           WHERE schemaname = 'public'
             AND ((qual LIKE '%auth.uid()%' AND qual NOT LIKE '%SELECT auth.uid()%')
               OR (with_check LIKE '%auth.uid()%' AND with_check NOT LIKE '%SELECT auth.uid()%')))$q$,
        $f$DO $fn$
           DECLARE pol RECORD; stmt TEXT;
           BEGIN
               FOR pol IN
                   SELECT schemaname, tablename, policyname, qual, with_check FROM pg_policies
                   WHERE schemaname = 'public'
                     AND ((qual LIKE '%auth.uid()%' AND qual NOT LIKE '%SELECT auth.uid()%')
                       OR (with_check LIKE '%auth.uid()%' AND with_check NOT LIKE '%SELECT auth.uid()%'))
               LOOP
                   stmt := format('ALTER POLICY %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
                   IF pol.qual IS NOT NULL THEN
                       stmt := stmt || format(' USING (%s)', replace(pol.qual, 'auth.uid()', '(SELECT auth.uid())'));
                   END IF;
                   IF pol.with_check IS NOT NULL THEN
                       stmt := stmt || format(' WITH CHECK (%s)', replace(pol.with_check, 'auth.uid()', '(SELECT auth.uid())'));
                   END IF;
                   EXECUTE stmt;
               END LOOP;
           END $fn$$f$);
END $main$;

-- ============================================
-- REPORT (il SQL Editor mostra questo risultato)
-- ============================================
-- prima: OK | MANCANTE | INFO   dopo: OK | ANCORA MANCANTE | -
SELECT migrazione, oggetto, prima, azione, dopo
FROM sb_report
ORDER BY (prima = 'MANCANTE' OR dopo = 'ANCORA MANCANTE') DESC, n;
