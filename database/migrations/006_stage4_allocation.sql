-- =============================================================================
-- RELIEFWEAVE — Stage 4 Database Migration: 006_stage4_allocation.sql
-- Target: Supabase PostgreSQL
-- Prerequisites: 001_profiles.sql through 005_stage3_workflows.sql
--
-- Additive schema changes (all nullable or defaulted, preserving existing rows):
--   1. public.allocations: calculation_batch_id (UUID), confirmed_by (UUID),
--      confirmed_at (TIMESTAMPTZ), cancellation_reason (TEXT), plus partial
--      unique index preventing duplicate pending allocations per request.
--   2. public.allocation_items: calculated_quantity (INTEGER), plus allow
--      item_status = 'calculated' prior to stock reservation on confirmation.
--   3. public.orders: lead_provider_id (UUID), approved_by (UUID),
--      approved_at (TIMESTAMPTZ), approval_notes (TEXT), cancelled_by (UUID),
--      cancelled_at (TIMESTAMPTZ), cancellation_reason (TEXT), plus strict
--      order_status transition trigger.
--   4. public.order_contributors: is_lead (BOOLEAN DEFAULT FALSE).
--   5. public.stock_transfers: handover_confirmed_by, handover_confirmed_at,
--      receipt_confirmed_by, receipt_confirmed_at.
--
-- Atomic server-only RPC functions (row-locked with SELECT ... FOR UPDATE):
--   - public.calculate_proportional_allocations
--   - public.confirm_allocation_and_create_order
--   - public.cancel_pending_allocation
--   - public.approve_order
--   - public.confirm_transfer_handover
--   - public.confirm_transfer_receipt
--   - public.cancel_order_and_release_reservations
-- =============================================================================

-- 1. Additive columns & constraints
ALTER TABLE public.allocations
  ADD COLUMN IF NOT EXISTS calculation_batch_id UUID,
  ADD COLUMN IF NOT EXISTS confirmed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_allocations_one_pending_per_request
  ON public.allocations (request_id)
  WHERE allocation_status = 'pending';

ALTER TABLE public.allocation_items
  ADD COLUMN IF NOT EXISTS calculated_quantity INTEGER
    CHECK (calculated_quantity IS NULL OR calculated_quantity > 0);

ALTER TABLE public.allocation_items
  DROP CONSTRAINT IF EXISTS allocation_items_item_status_check;

ALTER TABLE public.allocation_items
  ADD CONSTRAINT allocation_items_item_status_check
  CHECK (item_status IN (
    'calculated',
    'reserved',
    'ready_for_collection',
    'collected',
    'delivered',
    'released',
    'cancelled'
  ));

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS lead_provider_id UUID REFERENCES public.providers(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approval_notes TEXT,
  ADD COLUMN IF NOT EXISTS cancelled_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_orders_lead_provider_id ON public.orders (lead_provider_id);

ALTER TABLE public.order_contributors
  ADD COLUMN IF NOT EXISTS is_lead BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.stock_transfers
  ADD COLUMN IF NOT EXISTS handover_confirmed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS handover_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS receipt_confirmed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS receipt_confirmed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_stock_transfers_order_id ON public.stock_transfers (order_id);

-- 2. Code sequences for ALC-, ORD-, TRF-
CREATE SEQUENCE IF NOT EXISTS public.allocation_code_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.order_code_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.transfer_code_seq START WITH 1 INCREMENT BY 1;

CREATE OR REPLACE FUNCTION public.generate_allocation_code()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN 'ALC-' || lpad(nextval('public.allocation_code_seq')::text, 6, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_order_code()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN 'ORD-' || lpad(nextval('public.order_code_seq')::text, 6, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_transfer_code()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN 'TRF-' || lpad(nextval('public.transfer_code_seq')::text, 6, '0');
END;
$$;

-- 3. Strict Order Status State Machine Trigger
CREATE OR REPLACE FUNCTION public.validate_order_status_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.order_status = NEW.order_status THEN
    RETURN NEW;
  END IF;

  IF OLD.order_status = 'created' AND NEW.order_status IN ('awaiting_collection', 'ready_for_dispatch', 'cancelled') THEN
    RETURN NEW;
  ELSIF OLD.order_status = 'awaiting_collection' AND NEW.order_status IN ('collecting', 'ready_for_dispatch', 'cancelled') THEN
    RETURN NEW;
  ELSIF OLD.order_status = 'collecting' AND NEW.order_status IN ('ready_for_dispatch', 'cancelled') THEN
    RETURN NEW;
  ELSIF OLD.order_status = 'ready_for_dispatch' AND NEW.order_status IN ('out_for_delivery', 'cancelled') THEN
    RETURN NEW;
  ELSIF OLD.order_status = 'out_for_delivery' AND NEW.order_status IN ('delivered', 'cancelled') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Invalid order status transition from % to %.', OLD.order_status, NEW.order_status
    USING ERRCODE = '22023';
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_validate_status_transition ON public.orders;
CREATE TRIGGER trg_orders_validate_status_transition
  BEFORE UPDATE OF order_status ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_order_status_transition();

-- -----------------------------------------------------------------------------
-- 4. Proportional Allocation Calculator (Largest Remainder Method + Row Locking)
-- Computes proportional allocation across approved requests for one resource
-- (or all active resources when p_resource_id IS NULL).
-- Formula: Allocation_i = AvailableStock * (Demand_i / TotalDemand)
-- Never exceeds available stock or remaining approved demand.
-- Stores results as pending allocations + calculated allocation_items with
-- audit_logs, keeping calculated values separate from approved_quantity.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.calculate_proportional_allocations(
  p_admin_profile_id UUID,
  p_resource_id UUID DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS TABLE (
  batch_id UUID,
  allocation_id UUID,
  allocation_code TEXT,
  request_id UUID,
  item_count INTEGER,
  total_calculated INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch_id UUID := gen_random_uuid();
  v_clean_notes TEXT;
  v_resource RECORD;
  v_available_stock INTEGER;
  v_total_demand INTEGER;
  v_effective_stock INTEGER;
  v_sum_floors INTEGER;
  v_remainder_slots INTEGER;
  v_req_assigned_total INTEGER;
  v_resource_inserted_total INTEGER;
  v_req_row RECORD;
  v_alloc_id UUID;
  v_alloc_code TEXT;
  v_need INTEGER;
  v_pool_available INTEGER;
  v_prov_sum_floors INTEGER;
  v_prov_remainder_slots INTEGER;
  v_prov_assigned_total INTEGER;
  v_prov RECORD;
BEGIN
  -- Verify active administrator
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.id = p_admin_profile_id
      AND pr.role = 'admin'
      AND pr.account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only active administrators can calculate proportional allocations.'
      USING ERRCODE = '42501';
  END IF;

  v_clean_notes := NULLIF(trim(COALESCE(p_notes, '')), '');

  -- Lock eligible approved/partially_allocated requests in deterministic order
  PERFORM rr.id
  FROM public.relief_requests rr
  WHERE rr.request_status IN ('approved', 'partially_allocated')
  ORDER BY rr.id
  FOR UPDATE;

  -- Reject if there are already pending allocations for eligible requests to prevent double calculation
  IF EXISTS (
    SELECT 1
    FROM public.allocations a
    JOIN public.relief_requests rr ON rr.id = a.request_id
    WHERE a.allocation_status = 'pending'
      AND rr.request_status IN ('approved', 'partially_allocated')
      AND (
        p_resource_id IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.allocation_items ai
          WHERE ai.allocation_id = a.id
            AND ai.resource_id = p_resource_id
        )
      )
  ) THEN
    RAISE EXCEPTION 'Pending calculated allocations already exist. Confirm or cancel pending allocations before recalculating.'
      USING ERRCODE = '23505';
  END IF;

  -- Lock relevant inventory rows in deterministic order to prevent concurrent double allocation
  PERFORM inv.id
  FROM public.inventory inv
  WHERE inv.available_quantity > 0
    AND (p_resource_id IS NULL OR inv.resource_id = p_resource_id)
  ORDER BY inv.provider_id, inv.resource_id
  FOR UPDATE;

  -- Temporary staging tables for this transaction
  CREATE TEMP TABLE IF NOT EXISTS tmp_stage4_calc (
    run_id UUID NOT NULL,
    request_id UUID NOT NULL,
    request_item_id UUID NOT NULL,
    resource_id UUID NOT NULL,
    unit TEXT NOT NULL,
    demand INTEGER NOT NULL,
    priority_rank INTEGER NOT NULL,
    submitted_at TIMESTAMPTZ NOT NULL,
    base_qty INTEGER NOT NULL DEFAULT 0,
    rem_num BIGINT NOT NULL DEFAULT 0,
    final_qty INTEGER NOT NULL DEFAULT 0
  ) ON COMMIT DROP;

  CREATE TEMP TABLE IF NOT EXISTS tmp_stage4_provider_pool (
    provider_id UUID NOT NULL,
    resource_id UUID NOT NULL,
    remaining_available INTEGER NOT NULL
  ) ON COMMIT DROP;

  CREATE TEMP TABLE IF NOT EXISTS tmp_stage4_provider_split (
    run_id UUID NOT NULL,
    request_item_id UUID NOT NULL,
    provider_id UUID NOT NULL,
    resource_id UUID NOT NULL,
    provider_stock INTEGER NOT NULL,
    base_qty INTEGER NOT NULL DEFAULT 0,
    rem_num BIGINT NOT NULL DEFAULT 0,
    final_qty INTEGER NOT NULL DEFAULT 0
  ) ON COMMIT DROP;

  CREATE TEMP TABLE IF NOT EXISTS tmp_stage4_created_allocs (
    allocation_id UUID NOT NULL,
    allocation_code TEXT NOT NULL,
    request_id UUID NOT NULL
  ) ON COMMIT DROP;

  TRUNCATE tmp_stage4_calc;
  TRUNCATE tmp_stage4_provider_pool;
  TRUNCATE tmp_stage4_provider_split;
  TRUNCATE tmp_stage4_created_allocs;

  -- Snapshot available stock per provider for eligible resources
  INSERT INTO tmp_stage4_provider_pool (provider_id, resource_id, remaining_available)
  SELECT inv.provider_id, inv.resource_id, inv.available_quantity
  FROM public.inventory inv
  JOIN public.providers p ON p.id = inv.provider_id
  WHERE inv.available_quantity > 0
    AND p.availability_status <> 'unavailable'
    AND (p_resource_id IS NULL OR inv.resource_id = p_resource_id)
  ORDER BY inv.available_quantity DESC, inv.provider_id ASC;

  -- Compute largest-remainder allocation per active resource
  FOR v_resource IN
    SELECT r.id, r.unit
    FROM public.resources r
    WHERE r.is_active = TRUE
      AND (p_resource_id IS NULL OR r.id = p_resource_id)
    ORDER BY r.resource_code
  LOOP
    SELECT COALESCE(SUM(pp.remaining_available), 0)
    INTO v_available_stock
    FROM tmp_stage4_provider_pool pp
    WHERE pp.resource_id = v_resource.id;

    IF v_available_stock <= 0 THEN
      CONTINUE;
    END IF;

    TRUNCATE tmp_stage4_calc;

    -- Collect remaining approved demand (approved_quantity - allocated_quantity)
    INSERT INTO tmp_stage4_calc (
      run_id,
      request_id,
      request_item_id,
      resource_id,
      unit,
      demand,
      priority_rank,
      submitted_at
    )
    SELECT
      v_batch_id,
      rr.id,
      ri.id,
      ri.resource_id,
      ri.unit,
      (ri.approved_quantity - ri.allocated_quantity) AS remaining_demand,
      CASE WHEN rr.priority = 'urgent' THEN 0 ELSE 1 END,
      rr.submitted_at
    FROM public.request_items ri
    JOIN public.relief_requests rr ON rr.id = ri.request_id
    WHERE ri.resource_id = v_resource.id
      AND rr.request_status IN ('approved', 'partially_allocated')
      AND (ri.approved_quantity - ri.allocated_quantity) > 0;

    SELECT COALESCE(SUM(c.demand), 0)
    INTO v_total_demand
    FROM tmp_stage4_calc c
    WHERE c.run_id = v_batch_id
      AND c.resource_id = v_resource.id;

    IF v_total_demand <= 0 THEN
      CONTINUE;
    END IF;

    -- Cap total distributable stock at total approved demand
    v_effective_stock := LEAST(v_available_stock, v_total_demand);

    IF v_effective_stock = v_total_demand THEN
      UPDATE tmp_stage4_calc AS c
      SET base_qty = c.demand, rem_num = 0, final_qty = c.demand
      WHERE c.run_id = v_batch_id
        AND c.resource_id = v_resource.id;
    ELSE
      -- Exact integer floor + remainder numerator for largest-remainder method
      UPDATE tmp_stage4_calc AS c
      SET
        base_qty = LEAST(c.demand, ((v_effective_stock::BIGINT * c.demand::BIGINT) / v_total_demand::BIGINT)::INTEGER),
        rem_num = (v_effective_stock::BIGINT * c.demand::BIGINT) % v_total_demand::BIGINT
      WHERE c.run_id = v_batch_id
        AND c.resource_id = v_resource.id;

      UPDATE tmp_stage4_calc AS c
      SET final_qty = c.base_qty
      WHERE c.run_id = v_batch_id
        AND c.resource_id = v_resource.id;

      SELECT COALESCE(SUM(c.final_qty), 0)
      INTO v_sum_floors
      FROM tmp_stage4_calc AS c
      WHERE c.run_id = v_batch_id
        AND c.resource_id = v_resource.id;
      v_remainder_slots := v_effective_stock - v_sum_floors;

      IF v_remainder_slots > 0 THEN
        FOR v_req_row IN
          SELECT c.request_item_id
          FROM tmp_stage4_calc c
          WHERE c.run_id = v_batch_id
            AND c.resource_id = v_resource.id
            AND c.final_qty < c.demand
          ORDER BY c.rem_num DESC, c.demand DESC, c.priority_rank ASC, c.submitted_at ASC, c.request_item_id ASC
          LIMIT v_remainder_slots
        LOOP
          UPDATE tmp_stage4_calc AS c
          SET final_qty = c.final_qty + 1
          WHERE c.run_id = v_batch_id
            AND c.resource_id = v_resource.id
            AND c.request_item_id = v_req_row.request_item_id;
        END LOOP;
      END IF;
    END IF;

    -- Demand-side conservation guard: total calculated across requests must equal min(available, demand)
    SELECT COALESCE(SUM(c.final_qty), 0)
    INTO v_req_assigned_total
    FROM tmp_stage4_calc AS c
    WHERE c.run_id = v_batch_id
      AND c.resource_id = v_resource.id;

    IF v_req_assigned_total <> v_effective_stock THEN
      RAISE EXCEPTION 'Demand-side allocation conservation mismatch: assigned % vs expected %.',
        v_req_assigned_total, v_effective_stock
        USING ERRCODE = '22023';
    END IF;

    v_resource_inserted_total := 0;

    -- Persist calculated allocations and provider-sourced allocation_items
    FOR v_req_row IN
      SELECT c.request_id, c.request_item_id, c.resource_id, c.unit, c.final_qty
      FROM tmp_stage4_calc c
      WHERE c.run_id = v_batch_id
        AND c.resource_id = v_resource.id
        AND c.final_qty > 0
      ORDER BY c.priority_rank ASC, c.submitted_at ASC, c.request_id ASC
    LOOP
      -- Ensure one pending allocation header per request in this batch
      SELECT ca.allocation_id, ca.allocation_code
      INTO v_alloc_id, v_alloc_code
      FROM tmp_stage4_created_allocs ca
      WHERE ca.request_id = v_req_row.request_id;

      IF v_alloc_id IS NULL THEN
        v_alloc_code := public.generate_allocation_code();
        INSERT INTO public.allocations (
          allocation_code,
          request_id,
          allocation_status,
          allocated_by,
          notes,
          calculation_batch_id
        )
        VALUES (
          v_alloc_code,
          v_req_row.request_id,
          'pending',
          p_admin_profile_id,
          v_clean_notes,
          v_batch_id
        )
        RETURNING public.allocations.id INTO v_alloc_id;

        INSERT INTO tmp_stage4_created_allocs (allocation_id, allocation_code, request_id)
        VALUES (v_alloc_id, v_alloc_code, v_req_row.request_id);
      END IF;

      -- Assign provider slices proportionally using the Largest Remainder (Hamilton) method
      -- across remaining available provider stock so SUM(provider_qty) = v_need exactly.
      v_need := v_req_row.final_qty;

      SELECT COALESCE(SUM(pp.remaining_available), 0)
      INTO v_pool_available
      FROM tmp_stage4_provider_pool AS pp
      WHERE pp.resource_id = v_req_row.resource_id
        AND pp.remaining_available > 0;

      IF v_pool_available < v_need THEN
        RAISE EXCEPTION 'Insufficient provider stock (% available) while assigning calculated allocation (% needed).',
          v_pool_available, v_need
          USING ERRCODE = '22023';
      END IF;

      TRUNCATE tmp_stage4_provider_split;

      INSERT INTO tmp_stage4_provider_split (
        run_id,
        request_item_id,
        provider_id,
        resource_id,
        provider_stock
      )
      SELECT
        v_batch_id,
        v_req_row.request_item_id,
        pp.provider_id,
        pp.resource_id,
        pp.remaining_available
      FROM tmp_stage4_provider_pool AS pp
      WHERE pp.resource_id = v_req_row.resource_id
        AND pp.remaining_available > 0;

      IF v_need = v_pool_available THEN
        UPDATE tmp_stage4_provider_split AS ps
        SET
          base_qty = ps.provider_stock,
          rem_num = 0,
          final_qty = ps.provider_stock
        WHERE ps.run_id = v_batch_id
          AND ps.request_item_id = v_req_row.request_item_id;
      ELSE
        -- Exact integer floor + remainder numerator across provider stock
        UPDATE tmp_stage4_provider_split AS ps
        SET
          base_qty = LEAST(
            ps.provider_stock,
            ((v_need::BIGINT * ps.provider_stock::BIGINT) / v_pool_available::BIGINT)::INTEGER
          ),
          rem_num = (v_need::BIGINT * ps.provider_stock::BIGINT) % v_pool_available::BIGINT
        WHERE ps.run_id = v_batch_id
          AND ps.request_item_id = v_req_row.request_item_id;

        UPDATE tmp_stage4_provider_split AS ps
        SET final_qty = ps.base_qty
        WHERE ps.run_id = v_batch_id
          AND ps.request_item_id = v_req_row.request_item_id;

        SELECT COALESCE(SUM(ps.final_qty), 0)
        INTO v_prov_sum_floors
        FROM tmp_stage4_provider_split AS ps
        WHERE ps.run_id = v_batch_id
          AND ps.request_item_id = v_req_row.request_item_id;

        v_prov_remainder_slots := v_need - v_prov_sum_floors;

        IF v_prov_remainder_slots > 0 THEN
          FOR v_prov IN
            SELECT ps.provider_id
            FROM tmp_stage4_provider_split AS ps
            WHERE ps.run_id = v_batch_id
              AND ps.request_item_id = v_req_row.request_item_id
              AND ps.final_qty < ps.provider_stock
            ORDER BY ps.rem_num DESC, ps.provider_stock DESC, ps.provider_id ASC
            LIMIT v_prov_remainder_slots
          LOOP
            UPDATE tmp_stage4_provider_split AS ps
            SET final_qty = ps.final_qty + 1
            WHERE ps.run_id = v_batch_id
              AND ps.request_item_id = v_req_row.request_item_id
              AND ps.provider_id = v_prov.provider_id;
          END LOOP;
        END IF;
      END IF;

      -- Conservation guard: provider slice sum must always equal allocated request demand
      SELECT COALESCE(SUM(ps.final_qty), 0)
      INTO v_prov_assigned_total
      FROM tmp_stage4_provider_split AS ps
      WHERE ps.run_id = v_batch_id
        AND ps.request_item_id = v_req_row.request_item_id;

      IF v_prov_assigned_total <> v_need THEN
        RAISE EXCEPTION 'Multi-provider split conservation mismatch: assigned % vs required %.',
          v_prov_assigned_total, v_need
          USING ERRCODE = '22023';
      END IF;

      FOR v_prov IN
        SELECT ps.provider_id, ps.final_qty
        FROM tmp_stage4_provider_split AS ps
        WHERE ps.run_id = v_batch_id
          AND ps.request_item_id = v_req_row.request_item_id
          AND ps.final_qty > 0
        ORDER BY ps.final_qty DESC, ps.provider_id ASC
      LOOP
        INSERT INTO public.allocation_items (
          allocation_id,
          request_item_id,
          provider_id,
          resource_id,
          allocated_quantity,
          calculated_quantity,
          unit,
          item_status
        )
        VALUES (
          v_alloc_id,
          v_req_row.request_item_id,
          v_prov.provider_id,
          v_req_row.resource_id,
          v_prov.final_qty,
          v_prov.final_qty,
          v_req_row.unit,
          'calculated'
        );

        UPDATE tmp_stage4_provider_pool AS pp
        SET remaining_available = pp.remaining_available - v_prov.final_qty
        WHERE pp.provider_id = v_prov.provider_id
          AND pp.resource_id = v_req_row.resource_id;

        v_resource_inserted_total := v_resource_inserted_total + v_prov.final_qty;
      END LOOP;
    END LOOP;

    -- Resource-level persistence conservation guard: inserted provider slices must equal min(available, demand)
    IF v_resource_inserted_total <> v_effective_stock THEN
      RAISE EXCEPTION 'Resource persistence conservation mismatch: inserted % vs expected %.',
        v_resource_inserted_total, v_effective_stock
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  -- Write one audit log record per created pending allocation
  INSERT INTO public.audit_logs (
    actor_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    metadata
  )
  SELECT
    p_admin_profile_id,
    'admin',
    'allocation_calculated',
    'allocation',
    ca.allocation_id,
    jsonb_build_object(
      'batch_id', v_batch_id,
      'allocation_code', ca.allocation_code,
      'request_id', ca.request_id,
      'resource_filter', p_resource_id,
      'notes', v_clean_notes,
      'total_calculated', COALESCE((
        SELECT SUM(ai.calculated_quantity)
        FROM public.allocation_items ai
        WHERE ai.allocation_id = ca.allocation_id
      ), 0)
    )
  FROM tmp_stage4_created_allocs ca;

  RETURN QUERY
  SELECT
    v_batch_id,
    ca.allocation_id,
    ca.allocation_code,
    ca.request_id,
    COUNT(ai.id)::INTEGER AS item_count,
    COALESCE(SUM(ai.calculated_quantity), 0)::INTEGER AS total_calculated
  FROM tmp_stage4_created_allocs ca
  JOIN public.allocation_items ai ON ai.allocation_id = ca.allocation_id
  GROUP BY ca.allocation_id, ca.allocation_code, ca.request_id
  ORDER BY ca.allocation_code;
END;
$$;

REVOKE ALL ON FUNCTION public.calculate_proportional_allocations(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.calculate_proportional_allocations(UUID, UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 5. Confirm Pending Allocation, Reserve Stock, & Create Multi-Provider Order
-- Atomically:
--   1. Locks allocation, request, request_items, and inventory rows FOR UPDATE.
--   2. Validates available stock & remaining approved demand (prevents double allocation).
--   3. Increments inventory.reserved_quantity + writes 'reservation' transactions.
--   4. Updates allocation -> 'confirmed', allocation_items -> 'reserved',
--      request_items.allocated_quantity, and relief_requests status.
--   5. Creates one order (status 'created', awaiting admin order approval) with
--      required lead_provider_id, order_contributors (one per provider), and
--      stock_transfers (one per non-lead contributor -> lead provider handover).
--   6. Writes audit_logs record.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_allocation_and_create_order(
  p_allocation_id UUID,
  p_lead_provider_id UUID,
  p_admin_profile_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS TABLE (
  allocation_id UUID,
  order_id UUID,
  order_code TEXT,
  order_status TEXT,
  contributor_count INTEGER,
  transfer_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_alloc RECORD;
  v_req RECORD;
  v_item RECORD;
  v_inv RECORD;
  v_order_id UUID;
  v_order_code TEXT;
  v_clean_notes TEXT;
  v_contrib_count INTEGER := 0;
  v_transfer_count INTEGER := 0;
  v_unfulfilled_count INTEGER := 0;
  v_prov RECORD;
  v_transfer_code TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.id = p_admin_profile_id
      AND pr.role = 'admin'
      AND pr.account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only active administrators can confirm allocations.' USING ERRCODE = '42501';
  END IF;

  IF p_lead_provider_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.providers p WHERE p.id = p_lead_provider_id
  ) THEN
    RAISE EXCEPTION 'A valid lead provider selection is required.' USING ERRCODE = '22023';
  END IF;

  v_clean_notes := NULLIF(trim(COALESCE(p_notes, '')), '');

  -- Lock allocation row to prevent double confirmation / double allocation
  SELECT a.*
  INTO v_alloc
  FROM public.allocations a
  WHERE a.id = p_allocation_id
  FOR UPDATE;

  IF v_alloc.id IS NULL THEN
    RAISE EXCEPTION 'Allocation record not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_alloc.allocation_status <> 'pending' THEN
    RAISE EXCEPTION 'Allocation % cannot be confirmed (current status: %).',
      v_alloc.allocation_code, v_alloc.allocation_status
      USING ERRCODE = '23505';
  END IF;

  -- Lock parent request
  SELECT rr.*
  INTO v_req
  FROM public.relief_requests rr
  WHERE rr.id = v_alloc.request_id
  FOR UPDATE;

  IF v_req.request_status NOT IN ('approved', 'partially_allocated') THEN
    RAISE EXCEPTION 'Relief request % is not eligible for allocation confirmation (status: %).',
      v_req.request_code, v_req.request_status
      USING ERRCODE = '22023';
  END IF;

  -- Lock all allocation_items and verify there is at least one
  IF NOT EXISTS (
    SELECT 1 FROM public.allocation_items ai WHERE ai.allocation_id = p_allocation_id
  ) THEN
    RAISE EXCEPTION 'Allocation has no items to confirm.' USING ERRCODE = '22023';
  END IF;

  -- Create the Order first (status 'created', pending admin approval) so transactions reference order_id
  v_order_code := public.generate_order_code();
  INSERT INTO public.orders (
    order_code,
    allocation_id,
    request_id,
    beneficiary_id,
    lead_provider_id,
    order_status,
    delivery_address,
    created_by
  )
  VALUES (
    v_order_code,
    p_allocation_id,
    v_req.id,
    v_req.beneficiary_id,
    p_lead_provider_id,
    'created',
    v_req.address,
    p_admin_profile_id
  )
  RETURNING public.orders.id INTO v_order_id;

  -- Lock inventory and request_items deterministically, reserve stock, and log reservation transactions
  FOR v_item IN
    SELECT
      ai.id AS allocation_item_id,
      ai.request_item_id,
      ai.provider_id,
      ai.resource_id,
      ai.allocated_quantity,
      ri.approved_quantity,
      ri.allocated_quantity AS current_req_allocated
    FROM public.allocation_items ai
    JOIN public.request_items ri ON ri.id = ai.request_item_id
    WHERE ai.allocation_id = p_allocation_id
    ORDER BY ai.provider_id, ai.resource_id, ai.id
    FOR UPDATE OF ai, ri
  LOOP
    -- Never exceed approved demand
    IF (v_item.current_req_allocated + v_item.allocated_quantity) > v_item.approved_quantity THEN
      RAISE EXCEPTION 'Allocation exceeds remaining approved demand for request item %.', v_item.request_item_id
        USING ERRCODE = '22023';
    END IF;

    -- Lock provider inventory row
    SELECT inv.id, inv.total_quantity, inv.reserved_quantity, inv.available_quantity
    INTO v_inv
    FROM public.inventory inv
    WHERE inv.provider_id = v_item.provider_id
      AND inv.resource_id = v_item.resource_id
    FOR UPDATE;

    IF v_inv.id IS NULL OR v_inv.available_quantity < v_item.allocated_quantity THEN
      RAISE EXCEPTION 'Insufficient available stock for provider % on resource %.',
        v_item.provider_id, v_item.resource_id
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.inventory AS inv
    SET
      reserved_quantity = inv.reserved_quantity + v_item.allocated_quantity,
      updated_at = NOW()
    WHERE inv.id = v_inv.id;

    INSERT INTO public.inventory_transactions (
      provider_id,
      resource_id,
      transaction_type,
      quantity,
      reference_type,
      reference_id,
      notes,
      created_by
    )
    VALUES (
      v_item.provider_id,
      v_item.resource_id,
      'reservation',
      v_item.allocated_quantity,
      'order',
      v_order_id,
      COALESCE(v_clean_notes, 'Stock reserved for order ' || v_order_code),
      p_admin_profile_id
    );

    UPDATE public.request_items AS ri
    SET allocated_quantity = ri.allocated_quantity + v_item.allocated_quantity
    WHERE ri.id = v_item.request_item_id;

    UPDATE public.allocation_items AS ai
    SET
      item_status = 'reserved',
      updated_at = NOW()
    WHERE ai.id = v_item.allocation_item_id;
  END LOOP;

  -- Mark allocation confirmed
  UPDATE public.allocations AS a
  SET
    allocation_status = 'confirmed',
    confirmed_by = p_admin_profile_id,
    confirmed_at = NOW(),
    notes = COALESCE(v_clean_notes, a.notes),
    updated_at = NOW()
  WHERE a.id = p_allocation_id;

  -- Update parent request status based on remaining unallocated approved demand
  SELECT COUNT(*)
  INTO v_unfulfilled_count
  FROM public.request_items ri
  WHERE ri.request_id = v_req.id
    AND ri.allocated_quantity < ri.approved_quantity;

  UPDATE public.relief_requests AS rr
  SET
    request_status = CASE WHEN v_unfulfilled_count = 0 THEN 'allocated' ELSE 'partially_allocated' END,
    updated_at = NOW()
  WHERE rr.id = v_req.id;

  -- Insert order_contributors (one per participating provider + lead provider)
  FOR v_prov IN
    SELECT DISTINCT p.id AS provider_id, p.address, p.city, p.state
    FROM public.providers p
    WHERE p.id = p_lead_provider_id
       OR p.id IN (
         SELECT ai.provider_id
         FROM public.allocation_items ai
         WHERE ai.allocation_id = p_allocation_id
       )
    ORDER BY p.id
  LOOP
    INSERT INTO public.order_contributors (
      order_id,
      provider_id,
      is_lead,
      contribution_status,
      pickup_address
    )
    VALUES (
      v_order_id,
      v_prov.provider_id,
      (v_prov.provider_id = p_lead_provider_id),
      'assigned',
      NULLIF(concat_ws(', ', v_prov.address, v_prov.city, v_prov.state), '')
    );
    v_contrib_count := v_contrib_count + 1;
  END LOOP;

  -- Create stock_transfers for every non-lead contributor -> lead provider handover (grouped by provider & resource)
  FOR v_item IN
    SELECT
      ai.provider_id AS from_provider_id,
      ai.resource_id,
      SUM(ai.allocated_quantity)::INTEGER AS total_qty
    FROM public.allocation_items ai
    WHERE ai.allocation_id = p_allocation_id
      AND ai.provider_id <> p_lead_provider_id
    GROUP BY ai.provider_id, ai.resource_id
    ORDER BY ai.provider_id, ai.resource_id
  LOOP
    v_transfer_code := public.generate_transfer_code();
    INSERT INTO public.stock_transfers (
      transfer_code,
      order_id,
      from_provider_id,
      to_provider_id,
      resource_id,
      quantity,
      transfer_status,
      initiated_by,
      notes
    )
    VALUES (
      v_transfer_code,
      v_order_id,
      v_item.from_provider_id,
      p_lead_provider_id,
      v_item.resource_id,
      v_item.total_qty,
      'pending',
      p_admin_profile_id,
      'Handover to lead provider for order ' || v_order_code
    );
    v_transfer_count := v_transfer_count + 1;
  END LOOP;

  -- Audit log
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
    'allocation_confirmed_order_created',
    'order',
    v_order_id,
    jsonb_build_object(
      'allocation_id', p_allocation_id,
      'allocation_code', v_alloc.allocation_code,
      'order_code', v_order_code,
      'request_id', v_req.id,
      'request_code', v_req.request_code,
      'lead_provider_id', p_lead_provider_id,
      'contributor_count', v_contrib_count,
      'transfer_count', v_transfer_count,
      'notes', v_clean_notes
    )
  );

  RETURN QUERY
  SELECT p_allocation_id, v_order_id, v_order_code, 'created'::TEXT, v_contrib_count, v_transfer_count;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_allocation_and_create_order(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_allocation_and_create_order(UUID, UUID, UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 6. Cancel Pending (Unconfirmed) Allocation
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_pending_allocation(
  p_allocation_id UUID,
  p_admin_profile_id UUID,
  p_reason TEXT
)
RETURNS TABLE (
  allocation_id UUID,
  allocation_status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_alloc RECORD;
  v_clean_reason TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles pr
    WHERE pr.id = p_admin_profile_id AND pr.role = 'admin' AND pr.account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only active administrators can cancel allocations.' USING ERRCODE = '42501';
  END IF;

  v_clean_reason := NULLIF(trim(COALESCE(p_reason, '')), '');
  IF v_clean_reason IS NULL OR char_length(v_clean_reason) < 5 THEN
    RAISE EXCEPTION 'A cancellation reason of at least 5 characters is required.' USING ERRCODE = '22023';
  END IF;

  SELECT a.* INTO v_alloc
  FROM public.allocations a
  WHERE a.id = p_allocation_id
  FOR UPDATE;

  IF v_alloc.id IS NULL THEN
    RAISE EXCEPTION 'Allocation not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_alloc.allocation_status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending allocations can be cancelled directly (current status: %).',
      v_alloc.allocation_status
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.allocations AS a
  SET
    allocation_status = 'cancelled',
    cancellation_reason = v_clean_reason,
    updated_at = NOW()
  WHERE a.id = p_allocation_id;

  UPDATE public.allocation_items AS ai
  SET item_status = 'cancelled', updated_at = NOW()
  WHERE ai.allocation_id = p_allocation_id;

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
    'allocation_cancelled',
    'allocation',
    p_allocation_id,
    jsonb_build_object(
      'allocation_code', v_alloc.allocation_code,
      'reason', v_clean_reason
    )
  );

  RETURN QUERY SELECT p_allocation_id, 'cancelled'::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_pending_allocation(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_pending_allocation(UUID, UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 7. Admin Approve Order (Required before provider handovers can begin)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_order(
  p_order_id UUID,
  p_admin_profile_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS TABLE (
  order_id UUID,
  order_code TEXT,
  order_status TEXT,
  approved_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order RECORD;
  v_pending_transfers INTEGER;
  v_next_status TEXT;
  v_clean_notes TEXT;
  v_approved_at TIMESTAMPTZ;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles pr
    WHERE pr.id = p_admin_profile_id AND pr.role = 'admin' AND pr.account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only active administrators can approve orders.' USING ERRCODE = '42501';
  END IF;

  v_clean_notes := NULLIF(trim(COALESCE(p_notes, '')), '');

  SELECT o.* INTO v_order
  FROM public.orders o
  WHERE o.id = p_order_id
  FOR UPDATE;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Order not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.lead_provider_id IS NULL THEN
    RAISE EXCEPTION 'Lead provider must be assigned before approving an order.' USING ERRCODE = '22023';
  END IF;

  IF v_order.order_status <> 'created' THEN
    RAISE EXCEPTION 'Only newly created orders can be approved (current status: %).', v_order.order_status
      USING ERRCODE = '22023';
  END IF;

  SELECT COUNT(*)
  INTO v_pending_transfers
  FROM public.stock_transfers st
  WHERE st.order_id = p_order_id
    AND st.transfer_status = 'pending';

  v_next_status := CASE WHEN v_pending_transfers > 0 THEN 'awaiting_collection' ELSE 'ready_for_dispatch' END;

  UPDATE public.orders AS o
  SET
    order_status = v_next_status,
    approved_by = p_admin_profile_id,
    approved_at = NOW(),
    approval_notes = v_clean_notes,
    updated_at = NOW()
  WHERE o.id = p_order_id
  RETURNING o.approved_at INTO v_approved_at;

  IF v_next_status = 'ready_for_dispatch' THEN
    UPDATE public.order_contributors AS oc
    SET contribution_status = 'ready', confirmed_at = NOW(), updated_at = NOW()
    WHERE oc.order_id = p_order_id;
  ELSE
    UPDATE public.order_contributors AS oc
    SET contribution_status = 'preparing', updated_at = NOW()
    WHERE oc.order_id = p_order_id;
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
    'order_approved',
    'order',
    p_order_id,
    jsonb_build_object(
      'order_code', v_order.order_code,
      'lead_provider_id', v_order.lead_provider_id,
      'next_status', v_next_status,
      'pending_transfers', v_pending_transfers,
      'notes', v_clean_notes
    )
  );

  RETURN QUERY SELECT p_order_id, v_order.order_code, v_next_status, v_approved_at;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_order(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_order(UUID, UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 8. Contributing Provider Confirms Handover (writes handover_out, row-locked)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_transfer_handover(
  p_transfer_id UUID,
  p_provider_id UUID,
  p_actor_profile_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS TABLE (
  transfer_id UUID,
  transfer_status TEXT,
  order_id UUID,
  order_status TEXT,
  transaction_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_transfer RECORD;
  v_order RECORD;
  v_inv RECORD;
  v_tx_id UUID;
  v_next_order_status TEXT;
  v_remaining_from_provider INTEGER;
  v_clean_notes TEXT;
BEGIN
  v_clean_notes := NULLIF(trim(COALESCE(p_notes, '')), '');

  -- Row lock transfer to prevent duplicate handover confirmation
  SELECT st.*
  INTO v_transfer
  FROM public.stock_transfers st
  WHERE st.id = p_transfer_id
  FOR UPDATE;

  IF v_transfer.id IS NULL THEN
    RAISE EXCEPTION 'Stock transfer not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_transfer.from_provider_id <> p_provider_id THEN
    RAISE EXCEPTION 'Only the contributing provider may confirm handover for this transfer.'
      USING ERRCODE = '42501';
  END IF;

  IF v_transfer.transfer_status <> 'pending' THEN
    RAISE EXCEPTION 'Duplicate handover blocked: transfer % is already %.',
      v_transfer.transfer_code, v_transfer.transfer_status
      USING ERRCODE = '23505';
  END IF;

  -- Lock parent order
  SELECT o.*
  INTO v_order
  FROM public.orders o
  WHERE o.id = v_transfer.order_id
  FOR UPDATE;

  IF v_order.id IS NULL OR v_order.order_status NOT IN ('awaiting_collection', 'collecting') THEN
    RAISE EXCEPTION 'Order must be approved and awaiting collection before confirming handover (current status: %).',
      COALESCE(v_order.order_status, 'unknown')
      USING ERRCODE = '22023';
  END IF;

  -- Lock contributing provider inventory and deduct total + reserved atomically
  SELECT inv.*
  INTO v_inv
  FROM public.inventory inv
  WHERE inv.provider_id = v_transfer.from_provider_id
    AND inv.resource_id = v_transfer.resource_id
  FOR UPDATE;

  IF v_inv.id IS NULL OR v_inv.reserved_quantity < v_transfer.quantity OR v_inv.total_quantity < v_transfer.quantity THEN
    RAISE EXCEPTION 'Reserved inventory is insufficient to complete handover.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.inventory AS inv
  SET
    total_quantity = inv.total_quantity - v_transfer.quantity,
    reserved_quantity = inv.reserved_quantity - v_transfer.quantity,
    updated_at = NOW()
  WHERE inv.id = v_inv.id;

  INSERT INTO public.inventory_transactions (
    provider_id,
    resource_id,
    transaction_type,
    quantity,
    reference_type,
    reference_id,
    notes,
    created_by
  )
  VALUES (
    v_transfer.from_provider_id,
    v_transfer.resource_id,
    'handover_out',
    -v_transfer.quantity,
    'stock_transfer',
    v_transfer.id,
    COALESCE(v_clean_notes, 'Handover out for ' || v_transfer.transfer_code),
    p_actor_profile_id
  )
  RETURNING public.inventory_transactions.id INTO v_tx_id;

  UPDATE public.stock_transfers AS st
  SET
    transfer_status = 'in_transit',
    handover_confirmed_by = p_actor_profile_id,
    handover_confirmed_at = NOW(),
    notes = COALESCE(v_clean_notes, st.notes),
    updated_at = NOW()
  WHERE st.id = p_transfer_id;

  SELECT COUNT(*)
  INTO v_remaining_from_provider
  FROM public.stock_transfers st
  WHERE st.order_id = v_order.id
    AND st.from_provider_id = p_provider_id
    AND st.transfer_status = 'pending';

  IF v_remaining_from_provider = 0 THEN
    UPDATE public.order_contributors AS oc
    SET
      contribution_status = 'ready',
      confirmed_at = NOW(),
      updated_at = NOW()
    WHERE oc.order_id = v_order.id
      AND oc.provider_id = p_provider_id;
  END IF;

  v_next_order_status := CASE
    WHEN v_order.order_status = 'awaiting_collection' THEN 'collecting'
    ELSE v_order.order_status
  END;

  IF v_next_order_status <> v_order.order_status THEN
    UPDATE public.orders AS o
    SET order_status = v_next_order_status, updated_at = NOW()
    WHERE o.id = v_order.id;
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
    p_actor_profile_id,
    'provider',
    'stock_transfer_handover_confirmed',
    'stock_transfer',
    p_transfer_id,
    jsonb_build_object(
      'transfer_code', v_transfer.transfer_code,
      'order_id', v_order.id,
      'order_code', v_order.order_code,
      'from_provider_id', v_transfer.from_provider_id,
      'to_provider_id', v_transfer.to_provider_id,
      'quantity', v_transfer.quantity,
      'transaction_id', v_tx_id
    )
  );

  RETURN QUERY
  SELECT p_transfer_id, 'in_transit'::TEXT, v_order.id, v_next_order_status, v_tx_id;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_transfer_handover(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_transfer_handover(UUID, UUID, UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 9. Lead Provider Confirms Receipt (writes receipt_in, row-locked)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_transfer_receipt(
  p_transfer_id UUID,
  p_lead_provider_id UUID,
  p_actor_profile_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS TABLE (
  transfer_id UUID,
  transfer_status TEXT,
  order_id UUID,
  order_status TEXT,
  transaction_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_transfer RECORD;
  v_order RECORD;
  v_tx_id UUID;
  v_uncompleted_transfers INTEGER;
  v_remaining_from_provider INTEGER;
  v_next_order_status TEXT;
  v_clean_notes TEXT;
BEGIN
  v_clean_notes := NULLIF(trim(COALESCE(p_notes, '')), '');

  -- Row lock transfer to prevent duplicate receipt confirmation
  SELECT st.*
  INTO v_transfer
  FROM public.stock_transfers st
  WHERE st.id = p_transfer_id
  FOR UPDATE;

  IF v_transfer.id IS NULL THEN
    RAISE EXCEPTION 'Stock transfer not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_transfer.to_provider_id IS NULL OR v_transfer.to_provider_id <> p_lead_provider_id THEN
    RAISE EXCEPTION 'Only the designated lead provider may confirm receipt for this transfer.'
      USING ERRCODE = '42501';
  END IF;

  IF v_transfer.transfer_status = 'completed' THEN
    RAISE EXCEPTION 'Duplicate receipt blocked: transfer % has already been received.',
      v_transfer.transfer_code
      USING ERRCODE = '23505';
  END IF;

  IF v_transfer.transfer_status <> 'in_transit' THEN
    RAISE EXCEPTION 'Cannot confirm receipt before the contributing provider confirms handover (current status: %).',
      v_transfer.transfer_status
      USING ERRCODE = '22023';
  END IF;

  -- Lock parent order
  SELECT o.*
  INTO v_order
  FROM public.orders o
  WHERE o.id = v_transfer.order_id
  FOR UPDATE;

  IF v_order.id IS NULL OR v_order.order_status NOT IN ('awaiting_collection', 'collecting') THEN
    RAISE EXCEPTION 'Order is not open for transfer receipt (current status: %).',
      COALESCE(v_order.order_status, 'unknown')
      USING ERRCODE = '22023';
  END IF;

  -- Credit lead provider inventory as reserved for this order (available stays neutral)
  INSERT INTO public.inventory (provider_id, resource_id, total_quantity, reserved_quantity)
  VALUES (v_transfer.to_provider_id, v_transfer.resource_id, v_transfer.quantity, v_transfer.quantity)
  ON CONFLICT (provider_id, resource_id) DO UPDATE
  SET
    total_quantity = public.inventory.total_quantity + EXCLUDED.total_quantity,
    reserved_quantity = public.inventory.reserved_quantity + EXCLUDED.reserved_quantity,
    updated_at = NOW();

  INSERT INTO public.inventory_transactions (
    provider_id,
    resource_id,
    transaction_type,
    quantity,
    reference_type,
    reference_id,
    notes,
    created_by
  )
  VALUES (
    v_transfer.to_provider_id,
    v_transfer.resource_id,
    'receipt_in',
    v_transfer.quantity,
    'stock_transfer',
    v_transfer.id,
    COALESCE(v_clean_notes, 'Receipt in for ' || v_transfer.transfer_code),
    p_actor_profile_id
  )
  RETURNING public.inventory_transactions.id INTO v_tx_id;

  UPDATE public.stock_transfers AS st
  SET
    transfer_status = 'completed',
    receipt_confirmed_by = p_actor_profile_id,
    receipt_confirmed_at = NOW(),
    completed_at = NOW(),
    notes = COALESCE(v_clean_notes, st.notes),
    updated_at = NOW()
  WHERE st.id = p_transfer_id;

  SELECT COUNT(*)
  INTO v_remaining_from_provider
  FROM public.stock_transfers st
  WHERE st.order_id = v_order.id
    AND st.from_provider_id = v_transfer.from_provider_id
    AND st.transfer_status <> 'completed';

  IF v_remaining_from_provider = 0 THEN
    UPDATE public.order_contributors AS oc
    SET
      contribution_status = 'collected',
      collected_at = NOW(),
      updated_at = NOW()
    WHERE oc.order_id = v_order.id
      AND oc.provider_id = v_transfer.from_provider_id;
  END IF;

  -- Check if all transfers for this order are now complete (supports partial handovers cleanly)
  SELECT COUNT(*)
  INTO v_uncompleted_transfers
  FROM public.stock_transfers st
  WHERE st.order_id = v_order.id
    AND st.transfer_status <> 'completed';

  v_next_order_status := CASE
    WHEN v_uncompleted_transfers = 0 THEN 'ready_for_dispatch'
    ELSE 'collecting'
  END;

  IF v_next_order_status <> v_order.order_status THEN
    UPDATE public.orders AS o
    SET order_status = v_next_order_status, updated_at = NOW()
    WHERE o.id = v_order.id;
  END IF;

  IF v_next_order_status = 'ready_for_dispatch' THEN
    UPDATE public.order_contributors AS oc
    SET contribution_status = 'ready', confirmed_at = COALESCE(oc.confirmed_at, NOW()), updated_at = NOW()
    WHERE oc.order_id = v_order.id
      AND oc.provider_id = v_order.lead_provider_id;

    UPDATE public.allocation_items AS ai
    SET item_status = 'collected', updated_at = NOW()
    WHERE ai.allocation_id = v_order.allocation_id
      AND ai.item_status = 'reserved';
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
    p_actor_profile_id,
    'provider',
    'stock_transfer_receipt_confirmed',
    'stock_transfer',
    p_transfer_id,
    jsonb_build_object(
      'transfer_code', v_transfer.transfer_code,
      'order_id', v_order.id,
      'order_code', v_order.order_code,
      'from_provider_id', v_transfer.from_provider_id,
      'to_provider_id', v_transfer.to_provider_id,
      'quantity', v_transfer.quantity,
      'transaction_id', v_tx_id,
      'next_order_status', v_next_order_status
    )
  );

  RETURN QUERY
  SELECT p_transfer_id, 'completed'::TEXT, v_order.id, v_next_order_status, v_tx_id;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_transfer_receipt(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_transfer_receipt(UUID, UUID, UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 10. Cancel Order and Atomically Release All Reserved Stock
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_order_and_release_reservations(
  p_order_id UUID,
  p_admin_profile_id UUID,
  p_reason TEXT
)
RETURNS TABLE (
  order_id UUID,
  order_status TEXT,
  released_transactions INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order RECORD;
  v_clean_reason TEXT;
  v_in_transit_count INTEGER;
  v_release_row RECORD;
  v_released_count INTEGER := 0;
  v_item RECORD;
  v_remaining_allocated INTEGER;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles pr
    WHERE pr.id = p_admin_profile_id AND pr.role = 'admin' AND pr.account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only active administrators can cancel orders.' USING ERRCODE = '42501';
  END IF;

  v_clean_reason := NULLIF(trim(COALESCE(p_reason, '')), '');
  IF v_clean_reason IS NULL OR char_length(v_clean_reason) < 5 THEN
    RAISE EXCEPTION 'A cancellation reason of at least 5 characters is required.' USING ERRCODE = '22023';
  END IF;

  SELECT o.* INTO v_order
  FROM public.orders o
  WHERE o.id = p_order_id
  FOR UPDATE;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Order not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.order_status IN ('out_for_delivery', 'delivered', 'cancelled') THEN
    RAISE EXCEPTION 'Order % cannot be cancelled from status %.', v_order.order_code, v_order.order_status
      USING ERRCODE = '22023';
  END IF;

  -- Block cancellation while a physical transfer is in transit so stock is never orphaned
  SELECT COUNT(*)
  INTO v_in_transit_count
  FROM public.stock_transfers st
  WHERE st.order_id = p_order_id
    AND st.transfer_status = 'in_transit';

  IF v_in_transit_count > 0 THEN
    RAISE EXCEPTION 'Cannot cancel order while % stock transfer(s) are in transit. Confirm receipt first.',
      v_in_transit_count
      USING ERRCODE = '22023';
  END IF;

  -- Release reserved stock per current holder:
  --   * Lead provider holds their own allocated_quantity PLUS any completed incoming transfers.
  --   * Non-lead contributors hold their allocated_quantity for pending transfers.
  FOR v_release_row IN
    WITH lead_own AS (
      SELECT
        ai.provider_id AS holder_provider_id,
        ai.resource_id,
        ai.allocated_quantity AS qty
      FROM public.allocation_items ai
      WHERE ai.allocation_id = v_order.allocation_id
        AND ai.provider_id = v_order.lead_provider_id
    ),
    transfer_holders AS (
      SELECT
        CASE
          WHEN st.transfer_status = 'completed' THEN st.to_provider_id
          ELSE st.from_provider_id
        END AS holder_provider_id,
        st.resource_id,
        st.quantity AS qty
      FROM public.stock_transfers st
      WHERE st.order_id = p_order_id
        AND st.transfer_status IN ('pending', 'completed')
    ),
    combined AS (
      SELECT u.holder_provider_id, u.resource_id, SUM(u.qty)::INTEGER AS total_release
      FROM (
        SELECT lo.holder_provider_id, lo.resource_id, lo.qty FROM lead_own lo
        UNION ALL
        SELECT th.holder_provider_id, th.resource_id, th.qty FROM transfer_holders th
      ) u
      GROUP BY u.holder_provider_id, u.resource_id
    )
    SELECT cb.holder_provider_id, cb.resource_id, cb.total_release
    FROM combined cb
    WHERE cb.total_release > 0
    ORDER BY cb.holder_provider_id, cb.resource_id
  LOOP
    UPDATE public.inventory AS inv
    SET
      reserved_quantity = GREATEST(0, inv.reserved_quantity - v_release_row.total_release),
      updated_at = NOW()
    WHERE inv.provider_id = v_release_row.holder_provider_id
      AND inv.resource_id = v_release_row.resource_id;

    INSERT INTO public.inventory_transactions (
      provider_id,
      resource_id,
      transaction_type,
      quantity,
      reference_type,
      reference_id,
      notes,
      created_by
    )
    VALUES (
      v_release_row.holder_provider_id,
      v_release_row.resource_id,
      'release',
      v_release_row.total_release,
      'order_cancellation',
      p_order_id,
      'Reservation released on cancellation of ' || v_order.order_code || ': ' || v_clean_reason,
      p_admin_profile_id
    );

    v_released_count := v_released_count + 1;
  END LOOP;

  -- Restore request_items.allocated_quantity
  FOR v_item IN
    SELECT ai.request_item_id, SUM(ai.allocated_quantity)::INTEGER AS qty
    FROM public.allocation_items ai
    WHERE ai.allocation_id = v_order.allocation_id
    GROUP BY ai.request_item_id
  LOOP
    UPDATE public.request_items AS ri
    SET allocated_quantity = GREATEST(0, ri.allocated_quantity - v_item.qty)
    WHERE ri.id = v_item.request_item_id;
  END LOOP;

  -- Cancel transfers, contributors, order, and allocation
  UPDATE public.stock_transfers AS st
  SET transfer_status = 'cancelled', updated_at = NOW()
  WHERE st.order_id = p_order_id
    AND st.transfer_status = 'pending';

  UPDATE public.order_contributors AS oc
  SET contribution_status = 'cancelled', updated_at = NOW()
  WHERE oc.order_id = p_order_id;

  UPDATE public.orders AS o
  SET
    order_status = 'cancelled',
    cancelled_by = p_admin_profile_id,
    cancelled_at = NOW(),
    cancellation_reason = v_clean_reason,
    updated_at = NOW()
  WHERE o.id = p_order_id;

  UPDATE public.allocations AS a
  SET
    allocation_status = 'cancelled',
    cancellation_reason = v_clean_reason,
    updated_at = NOW()
  WHERE a.id = v_order.allocation_id;

  UPDATE public.allocation_items AS ai
  SET item_status = 'released', updated_at = NOW()
  WHERE ai.allocation_id = v_order.allocation_id;

  SELECT COALESCE(SUM(ri.allocated_quantity), 0)
  INTO v_remaining_allocated
  FROM public.request_items ri
  WHERE ri.request_id = v_order.request_id;

  UPDATE public.relief_requests AS rr
  SET
    request_status = CASE WHEN v_remaining_allocated > 0 THEN 'partially_allocated' ELSE 'approved' END,
    updated_at = NOW()
  WHERE rr.id = v_order.request_id;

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
    'order_cancelled_reservation_released',
    'order',
    p_order_id,
    jsonb_build_object(
      'order_code', v_order.order_code,
      'allocation_id', v_order.allocation_id,
      'reason', v_clean_reason,
      'released_transactions', v_released_count
    )
  );

  RETURN QUERY SELECT p_order_id, 'cancelled'::TEXT, v_released_count;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_order_and_release_reservations(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_order_and_release_reservations(UUID, UUID, TEXT) TO service_role;
