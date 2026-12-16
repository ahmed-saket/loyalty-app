-- Remove only one explicitly selected manager load-test run.
-- Replace both placeholders before execution. Exact database-name guard is mandatory.
BEGIN;

DO $guard$
DECLARE
  v_expected_database text := '__EXPECTED_STAGING_DATABASE__';
BEGIN
  IF v_expected_database = '__EXPECTED_STAGING_DATABASE__' OR btrim(v_expected_database) = '' THEN
    RAISE EXCEPTION 'Set __EXPECTED_STAGING_DATABASE__ to the exact staging database name before running this script.';
  END IF;
  IF current_database() <> v_expected_database THEN
    RAISE EXCEPTION 'Refusing to clean database "%". Expected the staging database "%".', current_database(), v_expected_database;
  END IF;
END;
$guard$;

DO $cleanup$
DECLARE
  v_run_id uuid := '__LOAD_TEST_RUN_ID__'::uuid;
  v_email_pattern text;
  v_expected_customers integer;
  v_actual_customers integer;
BEGIN
  SELECT customer_count
  INTO v_expected_customers
  FROM public.manager_load_test_runs
  WHERE run_id = v_run_id
    AND status = 'SEEDED'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No completed manager load-test run found for run_id %.', v_run_id;
  END IF;

  v_email_pattern := 'loadtest+' || v_run_id::text || '-%@example.invalid';

  SELECT count(*)::integer
  INTO v_actual_customers
  FROM public.customers
  WHERE email LIKE v_email_pattern;

  IF v_actual_customers <> v_expected_customers THEN
    RAISE EXCEPTION 'Refusing cleanup: run % expected % customers but found %.',
      v_run_id, v_expected_customers, v_actual_customers;
  END IF;

  -- Remove dependent history and reversals before their original ledger rows.
  DELETE FROM public.customer_qr_history h
  USING public.customers c
  WHERE h.customer_id = c.id
    AND c.email LIKE v_email_pattern;

  DELETE FROM public.transactions t
  USING public.customers c
  WHERE t.customer_id = c.id
    AND c.email LIKE v_email_pattern
    AND t.tx_type = 'REFUND';

  DELETE FROM public.transactions t
  USING public.customers c
  WHERE t.customer_id = c.id
    AND c.email LIKE v_email_pattern;

  DELETE FROM public.customers
  WHERE email LIKE v_email_pattern;

  DELETE FROM public.manager_load_test_runs
  WHERE run_id = v_run_id;

  RAISE NOTICE 'Removed only synthetic manager load-test run %.', v_run_id;
END;
$cleanup$;

COMMIT;
