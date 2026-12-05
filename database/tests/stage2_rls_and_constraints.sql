-- =============================================================================
-- RELIEFWEAVE — Stage 2 Database Security & Constraint Verification Suite
-- File: database/tests/stage2_rls_and_constraints.sql
--
-- Run this script inside the Supabase SQL Editor (or via psql) AFTER applying:
--   001_profiles.sql
--   002_core_schema.sql
--   003_registration_and_roles.sql
--   004_rls_policies.sql
--
-- The entire script executes inside a transaction and finishes with ROLLBACK
-- so no test records remain in your database. Any failed assertion raises an
-- exception and stops execution immediately.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_ben1_id UUID := gen_random_uuid();
  v_ben2_id UUID := gen_random_uuid();
  v_prv1_id UUID := gen_random_uuid();
  v_prv2_id UUID := gen_random_uuid();
  v_bad_admin_id UUID := gen_random_uuid();

  v_prv1_row_id UUID;
  v_prv1_code TEXT;
  v_resource_id UUID;
  v_inventory_id UUID;
  v_available_qty INTEGER;
  v_visible_count INTEGER;
  v_updated_rows INTEGER;
  v_caught BOOLEAN;
  v_passed_count INTEGER := 0;
  v_total_count CONSTANT INTEGER := 7;
BEGIN
  -- ---------------------------------------------------------------------------
  -- Repeatability cleanup: Remove any leftover test rows from prior runs
  -- ---------------------------------------------------------------------------
  DELETE FROM auth.users
  WHERE email LIKE 'test-%@reliefweave.test';

  DELETE FROM public.profiles
  WHERE email LIKE 'test-%@reliefweave.test';

  DELETE FROM public.resources
  WHERE resource_code LIKE 'RES-TEST-%';

  -- ---------------------------------------------------------------------------
  -- Setup: Create two beneficiaries and two providers through auth.users
  -- (verifies transactional creation of profiles + providers/beneficiaries)
  -- ---------------------------------------------------------------------------
  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) VALUES
    (
      v_ben1_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'test-ben1-' || v_ben1_id || '@reliefweave.test', 'hash', NOW(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"role":"beneficiary","full_name":"Test Beneficiary One","phone":"+15551110001","city":"Portland"}'::jsonb,
      NOW(), NOW()
    ),
    (
      v_ben2_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'test-ben2-' || v_ben2_id || '@reliefweave.test', 'hash', NOW(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"role":"beneficiary","full_name":"Test Beneficiary Two","phone":"+15551110002","city":"Seattle"}'::jsonb,
      NOW(), NOW()
    ),
    (
      v_prv1_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'test-prv1-' || v_prv1_id || '@reliefweave.test', 'hash', NOW(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"role":"provider","full_name":"Test Provider One","phone":"+15551110003","organisation_name":"Aid Hub One"}'::jsonb,
      NOW(), NOW()
    ),
    (
      v_prv2_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'test-prv2-' || v_prv2_id || '@reliefweave.test', 'hash', NOW(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"role":"provider","full_name":"Test Provider Two","phone":"+15551110004"}'::jsonb,
      NOW(), NOW()
    );

  SELECT id, provider_code INTO v_prv1_row_id, v_prv1_code
  FROM public.providers
  WHERE user_id = v_prv1_id;

  IF v_prv1_row_id IS NULL OR v_prv1_code NOT LIKE 'PRV-%' THEN
    RAISE EXCEPTION 'SETUP FAILED: Provider record or PRV- code was not generated automatically.';
  END IF;

  -- Seed one resource and one inventory row (as privileged database owner)
  INSERT INTO public.resources (resource_code, resource_name, category, unit, description)
  VALUES ('RES-TEST-' || substring(v_prv1_id::text, 1, 8), 'Drinking Water', 'Water', 'liters', 'Potable water')
  RETURNING id INTO v_resource_id;

  INSERT INTO public.inventory (provider_id, resource_id, total_quantity, reserved_quantity)
  VALUES (v_prv1_row_id, v_resource_id, 100, 35)
  RETURNING id, available_quantity INTO v_inventory_id, v_available_qty;

  -- ---------------------------------------------------------------------------
  -- TEST 1: available_quantity equals total_quantity - reserved_quantity
  -- ---------------------------------------------------------------------------
  IF v_available_qty <> 65 THEN
    RAISE EXCEPTION 'TEST 1 FAILED: Expected available_quantity = 65, got %', v_available_qty;
  END IF;
  v_passed_count := v_passed_count + 1;
  RAISE NOTICE 'PASS [1/7]: available_quantity equals total_quantity - reserved_quantity (65).';

  -- ---------------------------------------------------------------------------
  -- TEST 2: reserved_quantity cannot exceed total_quantity
  -- ---------------------------------------------------------------------------
  v_caught := FALSE;
  BEGIN
    UPDATE public.inventory
    SET reserved_quantity = 101
    WHERE id = v_inventory_id;
  EXCEPTION WHEN check_violation THEN
    v_caught := TRUE;
  END;
  IF NOT v_caught THEN
    RAISE EXCEPTION 'TEST 2 FAILED: reserved_quantity > total_quantity was not rejected.';
  END IF;
  v_passed_count := v_passed_count + 1;
  RAISE NOTICE 'PASS [2/7]: reserved_quantity cannot exceed total_quantity.';

  -- ---------------------------------------------------------------------------
  -- TEST 3: Duplicate provider_code is rejected
  -- ---------------------------------------------------------------------------
  v_caught := FALSE;
  BEGIN
    UPDATE public.providers
    SET provider_code = v_prv1_code
    WHERE user_id = v_prv2_id;
  EXCEPTION WHEN unique_violation THEN
    v_caught := TRUE;
  END;
  IF NOT v_caught THEN
    RAISE EXCEPTION 'TEST 3 FAILED: Duplicate provider_code was not rejected.';
  END IF;
  v_passed_count := v_passed_count + 1;
  RAISE NOTICE 'PASS [3/7]: Duplicate provider_code is rejected.';

  -- ---------------------------------------------------------------------------
  -- TEST 4: Signup with role = admin fails
  -- ---------------------------------------------------------------------------
  v_caught := FALSE;
  BEGIN
    INSERT INTO auth.users (
      id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES (
      v_bad_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'test-bad-admin-' || v_bad_admin_id || '@reliefweave.test', 'hash', NOW(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"role":"admin","full_name":"Unauthorized Admin","phone":"+15551110099"}'::jsonb,
      NOW(), NOW()
    );
  EXCEPTION WHEN insufficient_privilege THEN
    v_caught := TRUE;
  END;
  IF NOT v_caught THEN
    RAISE EXCEPTION 'TEST 4 FAILED: Public signup with role = admin was not rejected.';
  END IF;
  v_passed_count := v_passed_count + 1;
  RAISE NOTICE 'PASS [4/7]: Signup with role = admin is rejected.';

  -- ---------------------------------------------------------------------------
  -- TEST 5: Beneficiary cannot read another beneficiary's row
  -- ---------------------------------------------------------------------------
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
  PERFORM set_config('request.jwt.claim.sub', v_ben1_id::text, TRUE);

  SELECT count(*) INTO v_visible_count
  FROM public.beneficiaries
  WHERE user_id = v_ben2_id;

  IF v_visible_count <> 0 THEN
    RAISE EXCEPTION 'TEST 5 FAILED: Beneficiary 1 was able to read Beneficiary 2 row.';
  END IF;
  v_passed_count := v_passed_count + 1;
  RAISE NOTICE 'PASS [5/7]: Beneficiary cannot read another beneficiary row.';

  -- ---------------------------------------------------------------------------
  -- TEST 6: User cannot change their own role
  -- ---------------------------------------------------------------------------
  v_caught := FALSE;
  BEGIN
    UPDATE public.profiles
    SET role = 'admin'
    WHERE id = v_ben1_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_caught := TRUE;
  END;
  IF NOT v_caught THEN
    RAISE EXCEPTION 'TEST 6 FAILED: Authenticated user was able to change their own role.';
  END IF;
  v_passed_count := v_passed_count + 1;
  RAISE NOTICE 'PASS [6/7]: User cannot change their own role.';

  -- ---------------------------------------------------------------------------
  -- TEST 7: Provider cannot update inventory directly
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_prv1_id::text, TRUE);

  UPDATE public.inventory
  SET total_quantity = 9999
  WHERE id = v_inventory_id;
  GET DIAGNOSTICS v_updated_rows = ROW_COUNT;

  IF v_updated_rows <> 0 THEN
    RAISE EXCEPTION 'TEST 7 FAILED: Provider directly updated % inventory row(s).', v_updated_rows;
  END IF;
  v_passed_count := v_passed_count + 1;
  RAISE NOTICE 'PASS [7/7]: Provider cannot update inventory directly.';

  EXECUTE 'RESET ROLE';

  RAISE NOTICE 'SUMMARY: %/% Stage 2 database security and constraint tests passed.', v_passed_count, v_total_count;
END;
$$;

ROLLBACK;
