-- =============================================================================
-- RELIEFWEAVE — Stage 5 Database Migration: 007_stage5_deliveries_notifications.sql
-- Target: Supabase PostgreSQL
-- Prerequisites: 001_profiles.sql through 006_stage4_allocation.sql
--
-- Additive schema updates (migrations 001–006 and RLS policies untouched):
--   1. public.deliveries: allow 'dispatched' status, add lead_provider_id and
--      delivery_notes columns, plus strict status transition trigger.
--   2. public.delivery_events: allow 'dispatched' event_status.
--   3. public.orders: allow 'completed' status and extend transition trigger so
--      out_for_delivery -> completed is valid on delivery completion.
--   4. public.inventory_transactions: allow 'delivery_out' transaction_type for
--      deducting lead provider reserved stock when delivery is completed.
--   5. Sequence & code generator for DEL-000001 delivery codes.
--
-- Atomic server-only RPC functions (row-locked with SELECT ... FOR UPDATE):
--   - public.create_order_delivery
--   - public.advance_delivery_status
--   - public.mark_notifications_read
-- =============================================================================

-- 1. Additive constraints & columns on existing Stage 2 tables
ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS lead_provider_id UUID REFERENCES public.providers(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS delivery_notes TEXT;

CREATE INDEX IF NOT EXISTS idx_deliveries_lead_provider_id
  ON public.deliveries (lead_provider_id);

ALTER TABLE public.deliveries
  DROP CONSTRAINT IF EXISTS deliveries_delivery_status_check;

ALTER TABLE public.deliveries
  ADD CONSTRAINT deliveries_delivery_status_check
  CHECK (delivery_status IN (
    'scheduled',
    'collection_pending',
    'dispatched',
    'in_transit',
    'out_for_delivery',
    'delivered',
    'failed',
    'cancelled'
  ));

ALTER TABLE public.delivery_events
  DROP CONSTRAINT IF EXISTS delivery_events_event_status_check;

ALTER TABLE public.delivery_events
  ADD CONSTRAINT delivery_events_event_status_check
  CHECK (event_status IN (
    'scheduled',
    'collection_pending',
    'collected',
    'dispatched',
    'in_transit',
    'out_for_delivery',
    'delivered',
    'failed',
    'cancelled',
    'note'
  ));

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_order_status_check;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_order_status_check
  CHECK (order_status IN (
    'created',
    'awaiting_collection',
    'collecting',
    'ready_for_dispatch',
    'out_for_delivery',
    'delivered',
    'completed',
    'cancelled'
  ));

ALTER TABLE public.inventory_transactions
  DROP CONSTRAINT IF EXISTS inventory_transactions_transaction_type_check;

ALTER TABLE public.inventory_transactions
  ADD CONSTRAINT inventory_transactions_transaction_type_check
  CHECK (transaction_type IN (
    'stock_added',
    'correction',
    'reservation',
    'release',
    'handover_out',
    'receipt_in',
    'delivery_out'
  ));

-- 2. Delivery code sequence (DEL-000001)
CREATE SEQUENCE IF NOT EXISTS public.delivery_code_seq START WITH 1 INCREMENT BY 1;

CREATE OR REPLACE FUNCTION public.generate_delivery_code()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN 'DEL-' || lpad(nextval('public.delivery_code_seq')::text, 6, '0');
END;
$$;

-- 3. Extend order status transition trigger to support completed on delivery completion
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
  ELSIF OLD.order_status = 'out_for_delivery' AND NEW.order_status IN ('delivered', 'completed', 'cancelled') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Invalid order status transition from % to %.', OLD.order_status, NEW.order_status
    USING ERRCODE = '22023';
END;
$$;

-- 4. Strict Delivery Status State Machine Trigger (dispatched -> out_for_delivery -> delivered)
CREATE OR REPLACE FUNCTION public.validate_delivery_status_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.delivery_status = NEW.delivery_status THEN
    RETURN NEW;
  END IF;

  IF OLD.delivery_status = 'dispatched' AND NEW.delivery_status = 'out_for_delivery' THEN
    RETURN NEW;
  ELSIF OLD.delivery_status = 'out_for_delivery' AND NEW.delivery_status = 'delivered' THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Invalid delivery status transition from % to %.', OLD.delivery_status, NEW.delivery_status
    USING ERRCODE = '22023';
END;
$$;

DROP TRIGGER IF EXISTS trg_deliveries_validate_status_transition ON public.deliveries;
CREATE TRIGGER trg_deliveries_validate_status_transition
  BEFORE UPDATE OF delivery_status ON public.deliveries
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_delivery_status_transition();

-- -----------------------------------------------------------------------------
-- 5. Create Delivery for a Ready-for-Dispatch Order (Lead Provider Only)
-- Sets delivery_status = 'dispatched' and dispatched_at = NOW(), logs a
-- delivery_events row, writes an audit_logs entry, and notifies beneficiary
-- and active administrators.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_delivery(
  p_order_id UUID,
  p_lead_provider_id UUID,
  p_actor_profile_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS TABLE (
  delivery_id UUID,
  delivery_code TEXT,
  order_id UUID,
  order_code TEXT,
  delivery_status TEXT,
  dispatched_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_existing_delivery_code TEXT;
  v_delivery_id UUID;
  v_delivery_code TEXT;
  v_dispatched_at TIMESTAMPTZ := NOW();
  v_clean_notes TEXT;
  v_event_desc TEXT;
  v_beneficiary_user_id UUID;
  v_request_code TEXT;
BEGIN
  -- Verify active provider profile matches p_lead_provider_id
  IF NOT EXISTS (
    SELECT 1
    FROM public.providers prv
    JOIN public.profiles pr ON pr.id = prv.user_id
    WHERE prv.id = p_lead_provider_id
      AND prv.user_id = p_actor_profile_id
      AND pr.role = 'provider'
      AND pr.account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only the active assigned lead provider may create a delivery.'
      USING ERRCODE = '42501';
  END IF;

  -- Lock order row to prevent concurrent duplicate delivery creation
  SELECT o.*
  INTO v_order
  FROM public.orders o
  WHERE o.id = p_order_id
  FOR UPDATE;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Order not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.lead_provider_id IS DISTINCT FROM p_lead_provider_id THEN
    RAISE EXCEPTION 'Only the designated lead provider for order % may dispatch its delivery.', v_order.order_code
      USING ERRCODE = '42501';
  END IF;

  IF v_order.order_status <> 'ready_for_dispatch' THEN
    RAISE EXCEPTION 'Order % must be in Ready for Dispatch status before creating a delivery (current status: %).',
      v_order.order_code, v_order.order_status
      USING ERRCODE = '22023';
  END IF;

  -- Prevent duplicate delivery creation for the same order
  SELECT d.delivery_code
  INTO v_existing_delivery_code
  FROM public.deliveries d
  WHERE d.order_id = p_order_id
  LIMIT 1;

  IF v_existing_delivery_code IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate delivery blocked: delivery % already exists for order %.',
      v_existing_delivery_code, v_order.order_code
      USING ERRCODE = '23505';
  END IF;

  v_clean_notes := NULLIF(trim(COALESCE(p_notes, '')), '');
  v_delivery_code := public.generate_delivery_code();

  INSERT INTO public.deliveries (
    delivery_code,
    order_id,
    beneficiary_id,
    lead_provider_id,
    delivery_status,
    assigned_coordinator_id,
    destination_address,
    dispatched_at,
    delivery_notes
  )
  VALUES (
    v_delivery_code,
    v_order.id,
    v_order.beneficiary_id,
    p_lead_provider_id,
    'dispatched',
    p_actor_profile_id,
    v_order.delivery_address,
    v_dispatched_at,
    v_clean_notes
  )
  RETURNING id INTO v_delivery_id;

  v_event_desc := COALESCE(
    v_clean_notes,
    'Delivery ' || v_delivery_code || ' created and dispatched for order ' || v_order.order_code || '.'
  );

  INSERT INTO public.delivery_events (
    delivery_id,
    event_status,
    event_notes,
    recorded_by,
    recorded_at
  )
  VALUES (
    v_delivery_id,
    'dispatched',
    v_event_desc,
    p_actor_profile_id,
    v_dispatched_at
  );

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
    'delivery_dispatched',
    'delivery',
    v_delivery_id,
    jsonb_build_object(
      'delivery_code', v_delivery_code,
      'order_id', v_order.id,
      'order_code', v_order.order_code,
      'request_id', v_order.request_id,
      'lead_provider_id', p_lead_provider_id,
      'delivery_status', 'dispatched',
      'notes', v_clean_notes
    )
  );

  SELECT b.user_id INTO v_beneficiary_user_id
  FROM public.beneficiaries b
  WHERE b.id = v_order.beneficiary_id;

  SELECT rr.request_code INTO v_request_code
  FROM public.relief_requests rr
  WHERE rr.id = v_order.request_id;

  -- Notify beneficiary
  IF v_beneficiary_user_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      recipient_id,
      notification_type,
      title,
      message,
      reference_type,
      reference_id
    )
    VALUES (
      v_beneficiary_user_id,
      'delivery_update',
      'Relief delivery dispatched',
      'Delivery ' || v_delivery_code || ' for request ' || COALESCE(v_request_code, v_order.order_code) || ' has been dispatched by the lead provider.',
      'delivery',
      v_delivery_id
    );
  END IF;

  -- Notify active administrators
  INSERT INTO public.notifications (
    recipient_id,
    notification_type,
    title,
    message,
    reference_type,
    reference_id
  )
  SELECT
    pr.id,
    'delivery_update',
    'Delivery dispatched (' || v_delivery_code || ')',
    'Lead provider dispatched delivery ' || v_delivery_code || ' for order ' || v_order.order_code || '.',
    'delivery',
    v_delivery_id
  FROM public.profiles pr
  WHERE pr.role = 'admin'
    AND pr.account_status = 'active';

  RETURN QUERY
  SELECT
    v_delivery_id,
    v_delivery_code,
    v_order.id,
    v_order.order_code,
    'dispatched'::TEXT,
    v_dispatched_at;
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_delivery(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_delivery(UUID, UUID, UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 6. Advance Delivery Status (dispatched -> out_for_delivery -> delivered)
-- Rejects duplicate or out-of-order updates. Every transition writes a
-- delivery_events row, an audit_logs row, and notifications.
-- Completing delivery marks order as 'completed', relief_request as 'delivered',
-- allocation as 'fulfilled', allocation_items as 'delivered', and deducts the
-- lead provider's reserved & total inventory with 'delivery_out' ledger rows.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.advance_delivery_status(
  p_delivery_id UUID,
  p_lead_provider_id UUID,
  p_actor_profile_id UUID,
  p_next_status TEXT,
  p_delivery_notes TEXT DEFAULT NULL
)
RETURNS TABLE (
  delivery_id UUID,
  delivery_code TEXT,
  order_id UUID,
  order_status TEXT,
  request_id UUID,
  request_status TEXT,
  delivery_status TEXT,
  delivered_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_delivery public.deliveries%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_clean_notes TEXT;
  v_now TIMESTAMPTZ := NOW();
  v_delivered_at TIMESTAMPTZ := NULL;
  v_new_order_status TEXT;
  v_new_request_status TEXT;
  v_event_desc TEXT;
  v_audit_action TEXT;
  v_notif_title TEXT;
  v_notif_message TEXT;
  v_beneficiary_user_id UUID;
  v_request_code TEXT;
  v_item RECORD;
BEGIN
  IF p_next_status NOT IN ('out_for_delivery', 'delivered') THEN
    RAISE EXCEPTION 'Next delivery status must be out_for_delivery or delivered.'
      USING ERRCODE = '22023';
  END IF;

  -- Verify active provider profile matches p_lead_provider_id
  IF NOT EXISTS (
    SELECT 1
    FROM public.providers prv
    JOIN public.profiles pr ON pr.id = prv.user_id
    WHERE prv.id = p_lead_provider_id
      AND prv.user_id = p_actor_profile_id
      AND pr.role = 'provider'
      AND pr.account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only the active assigned lead provider may update delivery status.'
      USING ERRCODE = '42501';
  END IF;

  -- Lock delivery and order rows in deterministic order
  SELECT d.*
  INTO v_delivery
  FROM public.deliveries d
  WHERE d.id = p_delivery_id
  FOR UPDATE;

  IF v_delivery.id IS NULL THEN
    RAISE EXCEPTION 'Delivery not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT o.*
  INTO v_order
  FROM public.orders o
  WHERE o.id = v_delivery.order_id
  FOR UPDATE;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Associated order not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.lead_provider_id IS DISTINCT FROM p_lead_provider_id THEN
    RAISE EXCEPTION 'Only the designated lead provider for order % may update delivery %.',
      v_order.order_code, v_delivery.delivery_code
      USING ERRCODE = '42501';
  END IF;

  -- Explicit duplicate and out-of-order transition guards
  IF v_delivery.delivery_status = p_next_status THEN
    RAISE EXCEPTION 'Duplicate delivery update blocked: delivery % is already %.',
      v_delivery.delivery_code, v_delivery.delivery_status
      USING ERRCODE = '23505';
  END IF;

  IF v_delivery.delivery_status = 'delivered' THEN
    RAISE EXCEPTION 'Duplicate delivery update blocked: delivery % has already been delivered.',
      v_delivery.delivery_code
      USING ERRCODE = '23505';
  END IF;

  IF p_next_status = 'out_for_delivery' AND v_delivery.delivery_status <> 'dispatched' THEN
    RAISE EXCEPTION 'Out-of-order transition rejected: delivery % must be dispatched before out_for_delivery (current status: %).',
      v_delivery.delivery_code, v_delivery.delivery_status
      USING ERRCODE = '22023';
  END IF;

  IF p_next_status = 'delivered' AND v_delivery.delivery_status <> 'out_for_delivery' THEN
    RAISE EXCEPTION 'Out-of-order transition rejected: delivery % must be out_for_delivery before delivered (current status: %).',
      v_delivery.delivery_code, v_delivery.delivery_status
      USING ERRCODE = '22023';
  END IF;

  -- Lock relief request row
  PERFORM rr.id
  FROM public.relief_requests rr
  WHERE rr.id = v_order.request_id
  FOR UPDATE;

  v_clean_notes := NULLIF(trim(COALESCE(p_delivery_notes, '')), '');

  IF p_next_status = 'out_for_delivery' THEN
    v_new_order_status := 'out_for_delivery';
    v_new_request_status := 'out_for_delivery';
    v_audit_action := 'delivery_out_for_delivery';
    v_event_desc := COALESCE(
      v_clean_notes,
      'Delivery ' || v_delivery.delivery_code || ' is now out for delivery to ' || v_delivery.destination_address || '.'
    );

    UPDATE public.deliveries AS d
    SET
      delivery_status = 'out_for_delivery',
      delivery_notes = COALESCE(v_clean_notes, d.delivery_notes),
      updated_at = v_now
    WHERE d.id = p_delivery_id;

    UPDATE public.orders AS o
    SET
      order_status = 'out_for_delivery',
      updated_at = v_now
    WHERE o.id = v_order.id;

    UPDATE public.relief_requests AS rr
    SET
      request_status = 'out_for_delivery',
      updated_at = v_now
    WHERE rr.id = v_order.request_id;
  ELSE
    -- Completing delivery: out_for_delivery -> delivered
    v_delivered_at := v_now;
    v_new_order_status := 'completed';
    v_new_request_status := 'delivered';
    v_audit_action := 'delivery_completed';
    v_event_desc := COALESCE(
      v_clean_notes,
      'Delivery ' || v_delivery.delivery_code || ' completed and confirmed at ' || v_delivery.destination_address || '.'
    );

    UPDATE public.deliveries AS d
    SET
      delivery_status = 'delivered',
      delivered_at = v_delivered_at,
      delivery_notes = COALESCE(v_clean_notes, d.delivery_notes),
      recipient_confirmation_notes = COALESCE(v_clean_notes, d.recipient_confirmation_notes),
      updated_at = v_now
    WHERE d.id = p_delivery_id;

    UPDATE public.orders AS o
    SET
      order_status = 'completed',
      updated_at = v_now
    WHERE o.id = v_order.id;

    UPDATE public.relief_requests AS rr
    SET
      request_status = 'delivered',
      updated_at = v_now
    WHERE rr.id = v_order.request_id;

    UPDATE public.allocations AS a
    SET
      allocation_status = 'fulfilled',
      updated_at = v_now
    WHERE a.id = v_order.allocation_id;

    UPDATE public.allocation_items AS ai
    SET
      item_status = 'delivered',
      updated_at = v_now
    WHERE ai.allocation_id = v_order.allocation_id
      AND ai.item_status <> 'cancelled';

    UPDATE public.order_contributors AS oc
    SET
      contribution_status = 'collected',
      collected_at = COALESCE(oc.collected_at, v_delivered_at),
      updated_at = v_now
    WHERE oc.order_id = v_order.id
      AND oc.contribution_status <> 'cancelled';

    -- Deduct consolidated reserved stock from lead provider inventory and record delivery_out ledger entries
    FOR v_item IN
      SELECT
        ai.resource_id,
        SUM(ai.allocated_quantity)::INTEGER AS total_qty
      FROM public.allocation_items ai
      WHERE ai.allocation_id = v_order.allocation_id
        AND ai.item_status <> 'cancelled'
      GROUP BY ai.resource_id
      ORDER BY ai.resource_id
    LOOP
      UPDATE public.inventory AS inv
      SET
        total_quantity = GREATEST(0, inv.total_quantity - v_item.total_qty),
        reserved_quantity = GREATEST(0, inv.reserved_quantity - v_item.total_qty),
        updated_at = v_now
      WHERE inv.provider_id = p_lead_provider_id
        AND inv.resource_id = v_item.resource_id;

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
        p_lead_provider_id,
        v_item.resource_id,
        'delivery_out',
        -v_item.total_qty,
        'delivery',
        p_delivery_id,
        'Delivered ' || v_item.total_qty || ' units under ' || v_delivery.delivery_code || ' (' || v_order.order_code || ').',
        p_actor_profile_id
      );
    END LOOP;
  END IF;

  INSERT INTO public.delivery_events (
    delivery_id,
    event_status,
    event_notes,
    recorded_by,
    recorded_at
  )
  VALUES (
    p_delivery_id,
    p_next_status,
    v_event_desc,
    p_actor_profile_id,
    v_now
  );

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
    v_audit_action,
    'delivery',
    p_delivery_id,
    jsonb_build_object(
      'delivery_code', v_delivery.delivery_code,
      'order_id', v_order.id,
      'order_code', v_order.order_code,
      'order_status', v_new_order_status,
      'request_id', v_order.request_id,
      'request_status', v_new_request_status,
      'previous_status', v_delivery.delivery_status,
      'delivery_status', p_next_status,
      'delivery_notes', v_clean_notes
    )
  );

  SELECT b.user_id INTO v_beneficiary_user_id
  FROM public.beneficiaries b
  WHERE b.id = v_delivery.beneficiary_id;

  SELECT rr.request_code INTO v_request_code
  FROM public.relief_requests rr
  WHERE rr.id = v_order.request_id;

  IF p_next_status = 'out_for_delivery' THEN
    v_notif_title := 'Relief supplies are out for delivery';
    v_notif_message := 'Delivery ' || v_delivery.delivery_code || ' for request ' || COALESCE(v_request_code, v_order.order_code) || ' is on its way to your address.';
  ELSE
    v_notif_title := 'Relief delivery completed';
    v_notif_message := 'Delivery ' || v_delivery.delivery_code || ' for request ' || COALESCE(v_request_code, v_order.order_code) || ' has been marked as delivered.';
  END IF;

  IF v_beneficiary_user_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      recipient_id,
      notification_type,
      title,
      message,
      reference_type,
      reference_id
    )
    VALUES (
      v_beneficiary_user_id,
      'delivery_update',
      v_notif_title,
      v_notif_message,
      'delivery',
      p_delivery_id
    );
  END IF;

  INSERT INTO public.notifications (
    recipient_id,
    notification_type,
    title,
    message,
    reference_type,
    reference_id
  )
  SELECT
    pr.id,
    'delivery_update',
    CASE
      WHEN p_next_status = 'out_for_delivery' THEN 'Out for delivery (' || v_delivery.delivery_code || ')'
      ELSE 'Delivery completed (' || v_delivery.delivery_code || ')'
    END,
    'Order ' || v_order.order_code || ' (' || COALESCE(v_request_code, 'request') || ') moved to ' || p_next_status || '.',
    'delivery',
    p_delivery_id
  FROM public.profiles pr
  WHERE pr.role = 'admin'
    AND pr.account_status = 'active';

  RETURN QUERY
  SELECT
    p_delivery_id,
    v_delivery.delivery_code,
    v_order.id,
    v_new_order_status,
    v_order.request_id,
    v_new_request_status,
    p_next_status,
    v_delivered_at;
END;
$$;

REVOKE ALL ON FUNCTION public.advance_delivery_status(UUID, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.advance_delivery_status(UUID, UUID, UUID, TEXT, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 7. Mark Notifications as Read (Scoped Strictly to Recipient)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_notifications_read(
  p_recipient_profile_id UUID,
  p_notification_id UUID DEFAULT NULL
)
RETURNS TABLE (
  updated_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated INTEGER := 0;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.id = p_recipient_profile_id
      AND pr.account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only active users may update notification read status.'
      USING ERRCODE = '42501';
  END IF;

  IF p_notification_id IS NOT NULL THEN
    UPDATE public.notifications AS n
    SET
      is_read = TRUE,
      read_at = v_now
    WHERE n.id = p_notification_id
      AND n.recipient_id = p_recipient_profile_id
      AND n.is_read = FALSE;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
  ELSE
    UPDATE public.notifications AS n
    SET
      is_read = TRUE,
      read_at = v_now
    WHERE n.recipient_id = p_recipient_profile_id
      AND n.is_read = FALSE;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
  END IF;

  RETURN QUERY SELECT v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_notifications_read(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_notifications_read(UUID, UUID) TO service_role;
