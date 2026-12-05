-- =============================================================================
-- RELIEFWEAVE — Stage 3 Database Migration: 005_stage3_workflows.sql
-- Target: Supabase PostgreSQL
-- Prerequisites: 001_profiles.sql, 002_core_schema.sql,
--                003_registration_and_roles.sql, 004_rls_policies.sql.
--
-- Additive table changes (all nullable or defaulted, preserving existing rows):
--   1. public.relief_requests.idempotency_key (TEXT) + partial unique index on
--      (beneficiary_id, idempotency_key): prevents duplicate request submissions
--      atomically at the database layer.
--   2. public.relief_requests.household_summary (JSONB DEFAULT '{}'::jsonb):
--      stores household breakdown (contact_name, contact_phone, infants_count,
--      elderly_count, special_needs) captured at request submission.
--   3. public.relief_requests.review_reason (TEXT): stores the required admin
--      explanation on approval or rejection alongside the audit_logs entry.
--
-- Also seeds the 6 core Stage 3 relief resources idempotently and adds atomic
-- server-only RPC functions for Stage 3 workflows.
-- =============================================================================

-- 1. Minimal additive columns on public.relief_requests
ALTER TABLE public.relief_requests
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS household_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS review_reason TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_relief_requests_beneficiary_idempotency
  ON public.relief_requests (beneficiary_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 2. Sequential REQ-000001 request code generator
CREATE SEQUENCE IF NOT EXISTS public.request_code_seq START WITH 1 INCREMENT BY 1;

CREATE OR REPLACE FUNCTION public.generate_request_code()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN 'REQ-' || lpad(nextval('public.request_code_seq')::text, 6, '0');
END;
$$;

-- 3. Seed core Stage 3 relief resources idempotently
INSERT INTO public.resources (resource_code, resource_name, category, unit, description, is_active)
VALUES
  ('RES-FOOD', 'Food Packets', 'Food', 'packets', 'Ready-to-eat or dry ration household food packets.', TRUE),
  ('RES-WATER', 'Drinking Water', 'Water', 'liters', 'Clean sealed potable drinking water.', TRUE),
  ('RES-BLANKET', 'Blankets', 'Shelter', 'pieces', 'Thermal emergency relief blankets.', TRUE),
  ('RES-HYGIENE', 'Hygiene Kits', 'Sanitation', 'kits', 'Essential soap, sanitizer, and personal hygiene supplies.', TRUE),
  ('RES-INFANT', 'Infant Food', 'Nutrition', 'packs', 'Safe infant formula and baby nutrition packs.', TRUE),
  ('RES-ELDERLY', 'Elderly-Care Kits', 'Care', 'kits', 'Support essentials tailored for elderly household members.', TRUE)
ON CONFLICT (resource_code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. Atomic Beneficiary Relief Request Submission
-- Creates relief_requests (status = submitted, REQ- code) + request_items in
-- one transaction and enforces per-beneficiary idempotency.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_relief_request(
  p_beneficiary_id UUID,
  p_idempotency_key TEXT,
  p_priority TEXT,
  p_family_size INTEGER,
  p_address TEXT,
  p_additional_notes TEXT,
  p_household_summary JSONB,
  p_items JSONB
)
RETURNS TABLE (
  id UUID,
  request_code TEXT,
  request_status TEXT,
  submitted_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_key TEXT;
  v_clean_address TEXT;
  v_clean_notes TEXT;
  v_request_id UUID;
  v_request_code TEXT;
  v_submitted_at TIMESTAMPTZ;
  v_item JSONB;
  v_resource_id UUID;
  v_qty INTEGER;
  v_unit TEXT;
  v_inserted_items INTEGER := 0;
BEGIN
  v_clean_key := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  IF v_clean_key IS NULL OR char_length(v_clean_key) < 8 THEN
    RAISE EXCEPTION 'A valid idempotency key is required.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.beneficiaries b WHERE b.id = p_beneficiary_id) THEN
    RAISE EXCEPTION 'Beneficiary record not found.' USING ERRCODE = '23503';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.relief_requests rr
    WHERE rr.beneficiary_id = p_beneficiary_id
      AND rr.idempotency_key = v_clean_key
  ) THEN
    RAISE EXCEPTION 'Duplicate relief request submission detected for this idempotency key.'
      USING ERRCODE = '23505';
  END IF;

  IF p_priority NOT IN ('standard', 'urgent') THEN
    RAISE EXCEPTION 'Priority must be standard or urgent.' USING ERRCODE = '22023';
  END IF;

  IF p_family_size IS NULL OR p_family_size <= 0 THEN
    RAISE EXCEPTION 'Family size must be greater than zero.' USING ERRCODE = '22023';
  END IF;

  v_clean_address := NULLIF(trim(COALESCE(p_address, '')), '');
  IF v_clean_address IS NULL OR char_length(v_clean_address) < 3 THEN
    RAISE EXCEPTION 'A valid delivery address is required.' USING ERRCODE = '22023';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one relief item must be requested.' USING ERRCODE = '22023';
  END IF;

  v_clean_notes := NULLIF(trim(COALESCE(p_additional_notes, '')), '');
  v_request_code := public.generate_request_code();

  INSERT INTO public.relief_requests (
    request_code,
    beneficiary_id,
    request_status,
    priority,
    family_size,
    address,
    additional_notes,
    household_summary,
    idempotency_key
  )
  VALUES (
    v_request_code,
    p_beneficiary_id,
    'submitted',
    p_priority,
    p_family_size,
    v_clean_address,
    v_clean_notes,
    COALESCE(p_household_summary, '{}'::jsonb),
    v_clean_key
  )
  RETURNING
    public.relief_requests.id,
    public.relief_requests.submitted_at
  INTO v_request_id, v_submitted_at;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_resource_id := (v_item->>'resource_id')::UUID;
    v_qty := (v_item->>'requested_quantity')::INTEGER;

    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Requested quantity must be a positive integer.' USING ERRCODE = '22023';
    END IF;

    SELECT r.unit
    INTO v_unit
    FROM public.resources r
    WHERE r.id = v_resource_id
      AND r.is_active = TRUE;

    IF v_unit IS NULL THEN
      RAISE EXCEPTION 'Requested resource % is not active or does not exist.', v_resource_id
        USING ERRCODE = '23503';
    END IF;

    INSERT INTO public.request_items (
      request_id,
      resource_id,
      requested_quantity,
      approved_quantity,
      allocated_quantity,
      unit
    )
    VALUES (
      v_request_id,
      v_resource_id,
      v_qty,
      0,
      0,
      v_unit
    );

    v_inserted_items := v_inserted_items + 1;
  END LOOP;

  IF v_inserted_items = 0 THEN
    RAISE EXCEPTION 'At least one relief item must be requested.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT v_request_id, v_request_code, 'submitted'::TEXT, v_submitted_at;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_relief_request(UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_relief_request(UUID, TEXT, TEXT, INTEGER, TEXT, TEXT, JSONB, JSONB) TO service_role;

-- -----------------------------------------------------------------------------
-- 5. Atomic Provider Stock Addition
-- Inserts append-only inventory_transactions row (stock_added) and upserts
-- public.inventory in the same PostgreSQL transaction.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.add_provider_stock(
  p_provider_id UUID,
  p_resource_id UUID,
  p_quantity INTEGER,
  p_notes TEXT,
  p_actor_profile_id UUID
)
RETURNS TABLE (
  inventory_id UUID,
  transaction_id UUID,
  total_quantity INTEGER,
  reserved_quantity INTEGER,
  available_quantity INTEGER,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx_id UUID;
  v_inv_id UUID;
  v_total INTEGER;
  v_reserved INTEGER;
  v_available INTEGER;
  v_updated TIMESTAMPTZ;
  v_clean_notes TEXT;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Stock quantity must be a positive integer.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.providers p WHERE p.id = p_provider_id) THEN
    RAISE EXCEPTION 'Provider record not found.' USING ERRCODE = '23503';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.resources r WHERE r.id = p_resource_id AND r.is_active = TRUE) THEN
    RAISE EXCEPTION 'Resource is not active or does not exist.' USING ERRCODE = '23503';
  END IF;

  v_clean_notes := NULLIF(trim(COALESCE(p_notes, '')), '');

  INSERT INTO public.inventory_transactions (
    provider_id,
    resource_id,
    transaction_type,
    quantity,
    reference_type,
    notes,
    created_by
  )
  VALUES (
    p_provider_id,
    p_resource_id,
    'stock_added',
    p_quantity,
    'provider_stock_addition',
    v_clean_notes,
    p_actor_profile_id
  )
  RETURNING public.inventory_transactions.id INTO v_tx_id;

  INSERT INTO public.inventory (
    provider_id,
    resource_id,
    total_quantity,
    reserved_quantity
  )
  VALUES (
    p_provider_id,
    p_resource_id,
    p_quantity,
    0
  )
  ON CONFLICT (provider_id, resource_id) DO UPDATE
  SET
    total_quantity = public.inventory.total_quantity + EXCLUDED.total_quantity,
    updated_at = NOW()
  RETURNING
    public.inventory.id,
    public.inventory.total_quantity,
    public.inventory.reserved_quantity,
    public.inventory.available_quantity,
    public.inventory.updated_at
  INTO v_inv_id, v_total, v_reserved, v_available, v_updated;

  RETURN QUERY
  SELECT v_inv_id, v_tx_id, v_total, v_reserved, v_available, v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.add_provider_stock(UUID, UUID, INTEGER, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_provider_stock(UUID, UUID, INTEGER, TEXT, UUID) TO service_role;

-- -----------------------------------------------------------------------------
-- 6. Atomic Administrator Request Approval / Rejection with Audit Log
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.review_relief_request(
  p_request_id UUID,
  p_admin_profile_id UUID,
  p_decision TEXT,
  p_reason TEXT
)
RETURNS TABLE (
  id UUID,
  request_code TEXT,
  request_status TEXT,
  reviewed_by UUID,
  reviewed_at TIMESTAMPTZ,
  review_reason TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_reason TEXT;
  v_prev_status TEXT;
  v_request_code TEXT;
  v_reviewed_at TIMESTAMPTZ;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.id = p_admin_profile_id
      AND pr.role = 'admin'
      AND pr.account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only active administrators can review relief requests.' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Review decision must be approved or rejected.' USING ERRCODE = '22023';
  END IF;

  v_clean_reason := NULLIF(trim(COALESCE(p_reason, '')), '');
  IF v_clean_reason IS NULL OR char_length(v_clean_reason) < 5 THEN
    RAISE EXCEPTION 'A review reason of at least 5 characters is required.' USING ERRCODE = '22023';
  END IF;

  SELECT rr.request_status, rr.request_code
  INTO v_prev_status, v_request_code
  FROM public.relief_requests rr
  WHERE rr.id = p_request_id
  FOR UPDATE;

  IF v_request_code IS NULL THEN
    RAISE EXCEPTION 'Relief request not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_prev_status NOT IN ('submitted', 'under_review') THEN
    RAISE EXCEPTION 'Only submitted or under_review requests can be approved or rejected (current status: %).', v_prev_status
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.relief_requests
  SET
    request_status = p_decision,
    reviewed_by = p_admin_profile_id,
    reviewed_at = NOW(),
    review_reason = v_clean_reason,
    updated_at = NOW()
  WHERE public.relief_requests.id = p_request_id
  RETURNING public.relief_requests.reviewed_at INTO v_reviewed_at;

  -- On approval, default unadjusted item approved quantities to their requested quantities
  IF p_decision = 'approved' THEN
    UPDATE public.request_items ri
    SET approved_quantity = ri.requested_quantity
    WHERE ri.request_id = p_request_id
      AND ri.approved_quantity = 0
      AND NOT EXISTS (
        SELECT 1
        FROM public.audit_logs al
        WHERE al.entity_type = 'request_item'
          AND al.entity_id = ri.id
          AND al.action = 'request_item_quantity_adjusted'
      );
  END IF;

  INSERT INTO public.audit_logs (
    actor_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    metadata
  )
  VALUES (
    p_admin_profile_id,
    'admin',
    'relief_request_' || p_decision,
    'relief_request',
    p_request_id,
    jsonb_build_object(
      'request_code', v_request_code,
      'previous_status', v_prev_status,
      'new_status', p_decision,
      'reason', v_clean_reason
    )
  );

  RETURN QUERY
  SELECT p_request_id, v_request_code, p_decision, p_admin_profile_id, v_reviewed_at, v_clean_reason;
END;
$$;

REVOKE ALL ON FUNCTION public.review_relief_request(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_relief_request(UUID, UUID, TEXT, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 7. Atomic Administrator Approved Quantity Adjustment with Audit Log
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.adjust_request_item_quantity(
  p_request_id UUID,
  p_request_item_id UUID,
  p_admin_profile_id UUID,
  p_approved_quantity INTEGER,
  p_explanation TEXT
)
RETURNS TABLE (
  id UUID,
  request_id UUID,
  resource_id UUID,
  requested_quantity INTEGER,
  approved_quantity INTEGER,
  allocated_quantity INTEGER,
  unit TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_explanation TEXT;
  v_prev_approved INTEGER;
  v_requested INTEGER;
  v_allocated INTEGER;
  v_resource_id UUID;
  v_unit TEXT;
  v_request_code TEXT;
  v_request_status TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.id = p_admin_profile_id
      AND pr.role = 'admin'
      AND pr.account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only active administrators can adjust approved quantities.' USING ERRCODE = '42501';
  END IF;

  IF p_approved_quantity IS NULL OR p_approved_quantity < 0 THEN
    RAISE EXCEPTION 'Approved quantity must be zero or a positive integer.' USING ERRCODE = '22023';
  END IF;

  v_clean_explanation := NULLIF(trim(COALESCE(p_explanation, '')), '');
  IF v_clean_explanation IS NULL OR char_length(v_clean_explanation) < 5 THEN
    RAISE EXCEPTION 'An explanation of at least 5 characters is required.' USING ERRCODE = '22023';
  END IF;

  SELECT
    ri.approved_quantity,
    ri.requested_quantity,
    ri.allocated_quantity,
    ri.resource_id,
    ri.unit,
    rr.request_code,
    rr.request_status
  INTO
    v_prev_approved,
    v_requested,
    v_allocated,
    v_resource_id,
    v_unit,
    v_request_code,
    v_request_status
  FROM public.request_items ri
  JOIN public.relief_requests rr ON rr.id = ri.request_id
  WHERE ri.id = p_request_item_id
    AND ri.request_id = p_request_id
  FOR UPDATE;

  IF v_request_code IS NULL THEN
    RAISE EXCEPTION 'Request item not found for this relief request.' USING ERRCODE = 'P0002';
  END IF;

  IF v_request_status IN ('delivered', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Cannot adjust item quantities for a request with status %.', v_request_status
      USING ERRCODE = '22023';
  END IF;

  IF p_approved_quantity < v_allocated THEN
    RAISE EXCEPTION 'Approved quantity (%) cannot be less than already allocated quantity (%).',
      p_approved_quantity, v_allocated
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.request_items
  SET approved_quantity = p_approved_quantity
  WHERE public.request_items.id = p_request_item_id;

  INSERT INTO public.audit_logs (
    actor_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    metadata
  )
  VALUES (
    p_admin_profile_id,
    'admin',
    'request_item_quantity_adjusted',
    'request_item',
    p_request_item_id,
    jsonb_build_object(
      'request_id', p_request_id,
      'request_code', v_request_code,
      'resource_id', v_resource_id,
      'requested_quantity', v_requested,
      'previous_approved_quantity', v_prev_approved,
      'new_approved_quantity', p_approved_quantity,
      'explanation', v_clean_explanation
    )
  );

  RETURN QUERY
  SELECT
    p_request_item_id,
    p_request_id,
    v_resource_id,
    v_requested,
    p_approved_quantity,
    v_allocated,
    v_unit;
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_request_item_quantity(UUID, UUID, UUID, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_request_item_quantity(UUID, UUID, UUID, INTEGER, TEXT) TO service_role;
