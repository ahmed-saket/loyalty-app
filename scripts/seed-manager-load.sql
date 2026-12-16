-- Manager dashboard staging load dataset.
-- Replace __EXPECTED_STAGING_DATABASE__ with the exact staging database name.
-- This script refuses to run against any other database.
BEGIN;

DO $guard$
DECLARE
  v_expected_database text := '__EXPECTED_STAGING_DATABASE__';
BEGIN
  IF v_expected_database = '__EXPECTED_STAGING_DATABASE__' OR btrim(v_expected_database) = '' THEN
    RAISE EXCEPTION 'Set __EXPECTED_STAGING_DATABASE__ to the exact disposable staging database name before running this script.';
  END IF;
  IF current_database() <> v_expected_database THEN
    RAISE EXCEPTION 'Refusing to seed database "%". Expected the staging database "%".', current_database(), v_expected_database;
  END IF;
END;
$guard$;

CREATE TABLE IF NOT EXISTS public.manager_load_test_runs (
  run_id uuid PRIMARY KEY,
  run_code text NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('SEEDING','SEEDED')),
  customer_count integer NOT NULL,
  transaction_count integer NOT NULL,
  from_date date NOT NULL,
  to_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  seeded_at timestamptz
);

DO $seed$
DECLARE
  v_run_id uuid := gen_random_uuid();
  v_run_code text := lpad(floor(random() * 1000000)::bigint::text, 6, '0');
  v_to_date date := (now() AT TIME ZONE 'Africa/Tripoli')::date;
  v_customer_rows integer := 0;
  v_purchase_rows integer := 0;
  v_redemption_rows integer := 0;
  v_refund_rows integer := 0;
  v_email_pattern text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.manager_load_test_runs WHERE status = 'SEEDED'
  ) THEN
    RAISE EXCEPTION 'An active manager load-test dataset already exists. Clean it up by run_id before seeding another dataset.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.customers WHERE phone LIKE '099' || v_run_code || '%'
  ) THEN
    RAISE EXCEPTION 'Generated synthetic phone range collided with an existing customer. Re-run the seed script to generate a new range.';
  END IF;

  v_email_pattern := 'loadtest+' || v_run_id::text || '-%@example.invalid';

  INSERT INTO public.manager_load_test_runs (
    run_id, run_code, status, customer_count, transaction_count, from_date, to_date
  ) VALUES (
    v_run_id, v_run_code, 'SEEDING', 10000, 100000, v_to_date - 29, v_to_date
  );

  -- Synthetic customers have unmistakable names, invalid example email
  -- addresses, and 15-digit generated phone values. No real contact details.
  WITH fixture AS (
    SELECT
      g,
      (20 + (g % 15) * 10)::integer AS points_per_purchase,
      (g % 3 = 0) AS refund_purchase
    FROM generate_series(1, 10000) AS g
  ),
  balances AS (
    SELECT
      *,
      8 * points_per_purchase
        - CASE WHEN refund_purchase THEN points_per_purchase + 50 ELSE 0 END AS closing_points,
      (8 - CASE WHEN refund_purchase THEN 1 ELSE 0 END)
        * (points_per_purchase::numeric / 10) AS lifetime_spending
    FROM fixture
  )
  INSERT INTO public.customers (
    full_name, phone, email, terms_accepted_at,
    points, total_spent_lyd, tier, created_at
  )
  SELECT
    'LOADTEST-' || v_run_id::text || '-Customer-' || lpad(g::text, 5, '0'),
    '099' || v_run_code || lpad(g::text, 6, '0'),
    'loadtest+' || v_run_id::text || '-' || lpad(g::text, 5, '0') || '@example.invalid',
    now(),
    closing_points,
    lifetime_spending,
    CASE
      WHEN closing_points >= 1000 THEN 'ذهبي'
      WHEN closing_points >= 300 THEN 'فضي'
      ELSE 'برونزي'
    END,
    ((v_to_date - (g % 30))::timestamp + interval '12 hours') AT TIME ZONE 'Africa/Tripoli'
  FROM balances;

  GET DIAGNOSTICS v_customer_rows = ROW_COUNT;
  IF v_customer_rows <> 10000 THEN
    RAISE EXCEPTION 'Expected 10,000 synthetic customers, inserted %.', v_customer_rows;
  END IF;

  -- Eight EARN transactions per customer.
  WITH load_customers AS (
    SELECT
      c.id,
      substring(c.email FROM '-([0-9]{5})@example[.]invalid$')::integer AS seq
    FROM public.customers c
    WHERE c.email LIKE v_email_pattern
  )
  INSERT INTO public.transactions (
    customer_id, tx_type, amount_lyd, points_delta, note, operation_id, created_at
  )
  SELECT
    c.id,
    'EARN',
    (20 + (c.seq % 15) * 10)::numeric / 10,
    20 + (c.seq % 15) * 10,
    'Synthetic manager load-test purchase',
    'loadtest:' || v_run_id::text || ':EARN:' || c.id::text || ':' || series.slot::text,
    (((v_to_date - (c.seq % 30))::timestamp + interval '12 hours') AT TIME ZONE 'Africa/Tripoli')
      - ((9 - series.slot) * interval '1 minute')
  FROM load_customers c
  CROSS JOIN generate_series(1, 8) AS series(slot);

  GET DIAGNOSTICS v_purchase_rows = ROW_COUNT;
  IF v_purchase_rows <> 80000 THEN
    RAISE EXCEPTION 'Expected 80,000 synthetic purchases, inserted %.', v_purchase_rows;
  END IF;

  -- One REDEEM transaction per customer.
  WITH load_customers AS (
    SELECT
      c.id,
      substring(c.email FROM '-([0-9]{5})@example[.]invalid$')::integer AS seq
    FROM public.customers c
    WHERE c.email LIKE v_email_pattern
  )
  INSERT INTO public.transactions (
    customer_id, tx_type, amount_lyd, points_delta, note, operation_id, created_at
  )
  SELECT
    c.id,
    'REDEEM',
    5.00,
    -50,
    'Synthetic manager load-test redemption',
    'loadtest:' || v_run_id::text || ':REDEEM:' || c.id::text,
    ((v_to_date - (c.seq % 30))::timestamp + interval '12 hours 1 minute') AT TIME ZONE 'Africa/Tripoli'
  FROM load_customers c;

  GET DIAGNOSTICS v_redemption_rows = ROW_COUNT;
  IF v_redemption_rows <> 10000 THEN
    RAISE EXCEPTION 'Expected 10,000 synthetic redemptions, inserted %.', v_redemption_rows;
  END IF;

  -- One valid reversal per customer. Every third customer reverses one
  -- purchase; the other customers reverse their redemption. The production
  -- refund-validation trigger checks customer, amount, reference, and points.
  WITH load_customers AS (
    SELECT
      c.id,
      substring(c.email FROM '-([0-9]{5})@example[.]invalid$')::integer AS seq
    FROM public.customers c
    WHERE c.email LIKE v_email_pattern
  ),
  refund_sources AS (
    SELECT
      c.id AS customer_id,
      CASE WHEN c.seq % 3 = 0 THEN purchase.id ELSE redemption.id END AS original_id
    FROM load_customers c
    JOIN public.transactions purchase
      ON purchase.customer_id = c.id
     AND purchase.operation_id = 'loadtest:' || v_run_id::text || ':EARN:' || c.id::text || ':1'
    JOIN public.transactions redemption
      ON redemption.customer_id = c.id
     AND redemption.operation_id = 'loadtest:' || v_run_id::text || ':REDEEM:' || c.id::text
  )
  INSERT INTO public.transactions (
    customer_id, tx_type, amount_lyd, points_delta, reference_tx_id,
    note, operation_id, created_at
  )
  SELECT
    original.customer_id,
    'REFUND',
    original.amount_lyd,
    -original.points_delta,
    original.id,
    'Synthetic manager load-test reversal',
    'loadtest:' || v_run_id::text || ':REFUND:' || original.customer_id::text,
    ((v_to_date - (source.seq % 30))::timestamp + interval '13 hours') AT TIME ZONE 'Africa/Tripoli'
  FROM refund_sources source
  JOIN public.transactions original ON original.id = source.original_id;

  GET DIAGNOSTICS v_refund_rows = ROW_COUNT;
  IF v_refund_rows <> 10000 THEN
    RAISE EXCEPTION 'Expected 10,000 synthetic refunds, inserted %.', v_refund_rows;
  END IF;

  UPDATE public.manager_load_test_runs
  SET status = 'SEEDED', seeded_at = now()
  WHERE run_id = v_run_id;

  RAISE NOTICE 'Manager load-test dataset created. Run ID: %', v_run_id;
END;
$seed$;

COMMIT;

SELECT
  run_id,
  run_code,
  status,
  customer_count,
  transaction_count,
  from_date,
  to_date,
  seeded_at
FROM public.manager_load_test_runs
WHERE status = 'SEEDED'
ORDER BY seeded_at DESC
LIMIT 1;
