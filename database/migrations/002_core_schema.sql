-- =============================================================================
-- RELIEFWEAVE — Stage 2 Database Migration: 002_core_schema.sql
-- Target: Supabase PostgreSQL
-- Prerequisites: 001_profiles.sql must be applied first.
--
-- Creates all core Stage 2 domain tables plus Stages 4–5 operational tables
-- with UUID primary keys, foreign keys, timestamps, check constraints,
-- generated columns, append-only safeguards, and indexes.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Shared updated_at timestamp trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

-- Append-only guard trigger function (used for inventory_transactions and audit_logs)
CREATE OR REPLACE FUNCTION public.prevent_append_only_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table %.% is append-only; % operations are not permitted.',
    TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. providers
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider_code TEXT NOT NULL UNIQUE CHECK (char_length(trim(provider_code)) >= 3),
  organisation_name TEXT,
  address TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  latitude DOUBLE PRECISION CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
  longitude DOUBLE PRECISION CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180)),
  availability_status TEXT NOT NULL DEFAULT 'available'
    CHECK (availability_status IN ('available', 'limited', 'unavailable')),
  verification_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'verified', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_providers_availability_status ON public.providers (availability_status);
CREATE INDEX IF NOT EXISTS idx_providers_verification_status ON public.providers (verification_status);
CREATE INDEX IF NOT EXISTS idx_providers_city_state ON public.providers (city, state);

DROP TRIGGER IF EXISTS trg_providers_set_updated_at ON public.providers;
CREATE TRIGGER trg_providers_set_updated_at
  BEFORE UPDATE ON public.providers
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. beneficiaries
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.beneficiaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  beneficiary_code TEXT NOT NULL UNIQUE CHECK (char_length(trim(beneficiary_code)) >= 3),
  address TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  latitude DOUBLE PRECISION CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
  longitude DOUBLE PRECISION CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180)),
  verification_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'verified', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_beneficiaries_verification_status ON public.beneficiaries (verification_status);
CREATE INDEX IF NOT EXISTS idx_beneficiaries_city_state ON public.beneficiaries (city, state);

DROP TRIGGER IF EXISTS trg_beneficiaries_set_updated_at ON public.beneficiaries;
CREATE TRIGGER trg_beneficiaries_set_updated_at
  BEFORE UPDATE ON public.beneficiaries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. family_members (minimal household attributes only — no unnecessary PII)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.family_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  beneficiary_id UUID NOT NULL REFERENCES public.beneficiaries(id) ON DELETE CASCADE,
  member_label TEXT NOT NULL CHECK (char_length(trim(member_label)) >= 1 AND char_length(trim(member_label)) <= 80),
  age INTEGER NOT NULL CHECK (age >= 0 AND age <= 130),
  age_category TEXT NOT NULL CHECK (age_category IN ('infant', 'child', 'adult', 'elderly')),
  special_requirement TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_family_members_beneficiary_id ON public.family_members (beneficiary_id);

DROP TRIGGER IF EXISTS trg_family_members_set_updated_at ON public.family_members;
CREATE TRIGGER trg_family_members_set_updated_at
  BEFORE UPDATE ON public.family_members
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. resources
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.resources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_code TEXT NOT NULL UNIQUE CHECK (char_length(trim(resource_code)) >= 2),
  resource_name TEXT NOT NULL CHECK (char_length(trim(resource_name)) >= 2),
  category TEXT NOT NULL CHECK (char_length(trim(category)) >= 2),
  unit TEXT NOT NULL CHECK (char_length(trim(unit)) >= 1),
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_resources_category ON public.resources (category);
CREATE INDEX IF NOT EXISTS idx_resources_is_active ON public.resources (is_active);

-- -----------------------------------------------------------------------------
-- 5. inventory
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL REFERENCES public.providers(id) ON DELETE CASCADE,
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE RESTRICT,
  total_quantity INTEGER NOT NULL DEFAULT 0 CHECK (total_quantity >= 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  available_quantity INTEGER GENERATED ALWAYS AS (total_quantity - reserved_quantity) STORED,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_inventory_reserved_lte_total CHECK (reserved_quantity <= total_quantity),
  CONSTRAINT uq_inventory_provider_resource UNIQUE (provider_id, resource_id)
);

CREATE INDEX IF NOT EXISTS idx_inventory_provider_id ON public.inventory (provider_id);
CREATE INDEX IF NOT EXISTS idx_inventory_resource_id ON public.inventory (resource_id);

DROP TRIGGER IF EXISTS trg_inventory_set_updated_at ON public.inventory;
CREATE TRIGGER trg_inventory_set_updated_at
  BEFORE UPDATE ON public.inventory
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. inventory_transactions (append-only ledger)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL REFERENCES public.providers(id) ON DELETE CASCADE,
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE RESTRICT,
  transaction_type TEXT NOT NULL
    CHECK (transaction_type IN ('stock_added', 'correction', 'reservation', 'release', 'handover_out', 'receipt_in')),
  quantity INTEGER NOT NULL CHECK (quantity <> 0),
  reference_type TEXT,
  reference_id UUID,
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inventory_transactions_provider_created
  ON public.inventory_transactions (provider_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_transactions_resource_id
  ON public.inventory_transactions (resource_id);
CREATE INDEX IF NOT EXISTS idx_inventory_transactions_reference
  ON public.inventory_transactions (reference_type, reference_id);

REVOKE UPDATE, DELETE ON public.inventory_transactions FROM PUBLIC;
REVOKE UPDATE, DELETE ON public.inventory_transactions FROM anon;
REVOKE UPDATE, DELETE ON public.inventory_transactions FROM authenticated;

DROP TRIGGER IF EXISTS trg_inventory_transactions_append_only ON public.inventory_transactions;
CREATE TRIGGER trg_inventory_transactions_append_only
  BEFORE UPDATE OR DELETE ON public.inventory_transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_append_only_mutation();

-- -----------------------------------------------------------------------------
-- 7. relief_requests
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.relief_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_code TEXT NOT NULL UNIQUE CHECK (char_length(trim(request_code)) >= 3),
  beneficiary_id UUID NOT NULL REFERENCES public.beneficiaries(id) ON DELETE CASCADE,
  request_status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (request_status IN (
      'submitted',
      'under_review',
      'approved',
      'partially_allocated',
      'allocated',
      'collection_pending',
      'out_for_delivery',
      'delivered',
      'rejected',
      'cancelled'
    )),
  priority TEXT NOT NULL DEFAULT 'standard'
    CHECK (priority IN ('standard', 'urgent')),
  family_size INTEGER NOT NULL CHECK (family_size > 0),
  address TEXT NOT NULL CHECK (char_length(trim(address)) >= 3),
  additional_notes TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_relief_requests_beneficiary_id ON public.relief_requests (beneficiary_id);
CREATE INDEX IF NOT EXISTS idx_relief_requests_status ON public.relief_requests (request_status);
CREATE INDEX IF NOT EXISTS idx_relief_requests_priority_submitted ON public.relief_requests (priority, submitted_at DESC);

DROP TRIGGER IF EXISTS trg_relief_requests_set_updated_at ON public.relief_requests;
CREATE TRIGGER trg_relief_requests_set_updated_at
  BEFORE UPDATE ON public.relief_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 8. request_items
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.request_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES public.relief_requests(id) ON DELETE CASCADE,
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE RESTRICT,
  requested_quantity INTEGER NOT NULL CHECK (requested_quantity >= 0),
  approved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (approved_quantity >= 0),
  allocated_quantity INTEGER NOT NULL DEFAULT 0 CHECK (allocated_quantity >= 0),
  unit TEXT NOT NULL CHECK (char_length(trim(unit)) >= 1),
  CONSTRAINT uq_request_items_request_resource UNIQUE (request_id, resource_id)
);

CREATE INDEX IF NOT EXISTS idx_request_items_request_id ON public.request_items (request_id);
CREATE INDEX IF NOT EXISTS idx_request_items_resource_id ON public.request_items (resource_id);

-- -----------------------------------------------------------------------------
-- 9. Operational tables for Stages 4–5 (schema structure & constraints only)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  allocation_code TEXT NOT NULL UNIQUE CHECK (char_length(trim(allocation_code)) >= 3),
  request_id UUID NOT NULL REFERENCES public.relief_requests(id) ON DELETE CASCADE,
  allocation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (allocation_status IN ('pending', 'confirmed', 'partially_fulfilled', 'fulfilled', 'cancelled')),
  allocated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT,
  allocated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_allocations_request_id ON public.allocations (request_id);
CREATE INDEX IF NOT EXISTS idx_allocations_status ON public.allocations (allocation_status);

DROP TRIGGER IF EXISTS trg_allocations_set_updated_at ON public.allocations;
CREATE TRIGGER trg_allocations_set_updated_at
  BEFORE UPDATE ON public.allocations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.allocation_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  allocation_id UUID NOT NULL REFERENCES public.allocations(id) ON DELETE CASCADE,
  request_item_id UUID NOT NULL REFERENCES public.request_items(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES public.providers(id) ON DELETE RESTRICT,
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE RESTRICT,
  allocated_quantity INTEGER NOT NULL CHECK (allocated_quantity > 0),
  unit TEXT NOT NULL CHECK (char_length(trim(unit)) >= 1),
  item_status TEXT NOT NULL DEFAULT 'reserved'
    CHECK (item_status IN ('reserved', 'ready_for_collection', 'collected', 'delivered', 'released', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_allocation_items_allocation_id ON public.allocation_items (allocation_id);
CREATE INDEX IF NOT EXISTS idx_allocation_items_provider_id ON public.allocation_items (provider_id);
CREATE INDEX IF NOT EXISTS idx_allocation_items_request_item_id ON public.allocation_items (request_item_id);

DROP TRIGGER IF EXISTS trg_allocation_items_set_updated_at ON public.allocation_items;
CREATE TRIGGER trg_allocation_items_set_updated_at
  BEFORE UPDATE ON public.allocation_items
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code TEXT NOT NULL UNIQUE CHECK (char_length(trim(order_code)) >= 3),
  allocation_id UUID NOT NULL REFERENCES public.allocations(id) ON DELETE RESTRICT,
  request_id UUID NOT NULL REFERENCES public.relief_requests(id) ON DELETE RESTRICT,
  beneficiary_id UUID NOT NULL REFERENCES public.beneficiaries(id) ON DELETE RESTRICT,
  order_status TEXT NOT NULL DEFAULT 'created'
    CHECK (order_status IN (
      'created',
      'awaiting_collection',
      'collecting',
      'ready_for_dispatch',
      'out_for_delivery',
      'delivered',
      'cancelled'
    )),
  delivery_address TEXT NOT NULL CHECK (char_length(trim(delivery_address)) >= 3),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_allocation_id ON public.orders (allocation_id);
CREATE INDEX IF NOT EXISTS idx_orders_beneficiary_id ON public.orders (beneficiary_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders (order_status);

DROP TRIGGER IF EXISTS trg_orders_set_updated_at ON public.orders;
CREATE TRIGGER trg_orders_set_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.order_contributors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES public.providers(id) ON DELETE RESTRICT,
  contribution_status TEXT NOT NULL DEFAULT 'assigned'
    CHECK (contribution_status IN ('assigned', 'preparing', 'ready', 'collected', 'cancelled')),
  pickup_address TEXT,
  confirmed_at TIMESTAMPTZ,
  collected_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_order_contributors_order_provider UNIQUE (order_id, provider_id)
);

CREATE INDEX IF NOT EXISTS idx_order_contributors_order_id ON public.order_contributors (order_id);
CREATE INDEX IF NOT EXISTS idx_order_contributors_provider_id ON public.order_contributors (provider_id);

DROP TRIGGER IF EXISTS trg_order_contributors_set_updated_at ON public.order_contributors;
CREATE TRIGGER trg_order_contributors_set_updated_at
  BEFORE UPDATE ON public.order_contributors
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.stock_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_code TEXT NOT NULL UNIQUE CHECK (char_length(trim(transfer_code)) >= 3),
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  from_provider_id UUID NOT NULL REFERENCES public.providers(id) ON DELETE RESTRICT,
  to_provider_id UUID REFERENCES public.providers(id) ON DELETE RESTRICT,
  resource_id UUID NOT NULL REFERENCES public.resources(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  transfer_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (transfer_status IN ('pending', 'in_transit', 'completed', 'cancelled')),
  initiated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  completed_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_stock_transfers_distinct_providers CHECK (
    to_provider_id IS NULL OR from_provider_id <> to_provider_id
  )
);

CREATE INDEX IF NOT EXISTS idx_stock_transfers_from_provider ON public.stock_transfers (from_provider_id);
CREATE INDEX IF NOT EXISTS idx_stock_transfers_to_provider ON public.stock_transfers (to_provider_id);
CREATE INDEX IF NOT EXISTS idx_stock_transfers_status ON public.stock_transfers (transfer_status);

DROP TRIGGER IF EXISTS trg_stock_transfers_set_updated_at ON public.stock_transfers;
CREATE TRIGGER trg_stock_transfers_set_updated_at
  BEFORE UPDATE ON public.stock_transfers
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_code TEXT NOT NULL UNIQUE CHECK (char_length(trim(delivery_code)) >= 3),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE RESTRICT,
  beneficiary_id UUID NOT NULL REFERENCES public.beneficiaries(id) ON DELETE RESTRICT,
  delivery_status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (delivery_status IN (
      'scheduled',
      'collection_pending',
      'in_transit',
      'out_for_delivery',
      'delivered',
      'failed',
      'cancelled'
    )),
  assigned_coordinator_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  destination_address TEXT NOT NULL CHECK (char_length(trim(destination_address)) >= 3),
  scheduled_for TIMESTAMPTZ,
  dispatched_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  recipient_confirmation_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_deliveries_beneficiary_id ON public.deliveries (beneficiary_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_status ON public.deliveries (delivery_status);
CREATE INDEX IF NOT EXISTS idx_deliveries_coordinator ON public.deliveries (assigned_coordinator_id);

DROP TRIGGER IF EXISTS trg_deliveries_set_updated_at ON public.deliveries;
CREATE TRIGGER trg_deliveries_set_updated_at
  BEFORE UPDATE ON public.deliveries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.delivery_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id UUID NOT NULL REFERENCES public.deliveries(id) ON DELETE CASCADE,
  event_status TEXT NOT NULL
    CHECK (event_status IN (
      'scheduled',
      'collection_pending',
      'collected',
      'in_transit',
      'out_for_delivery',
      'delivered',
      'failed',
      'cancelled',
      'note'
    )),
  event_notes TEXT,
  recorded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_events_delivery_recorded
  ON public.delivery_events (delivery_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  notification_type TEXT NOT NULL DEFAULT 'system'
    CHECK (notification_type IN (
      'system',
      'request_update',
      'allocation_update',
      'delivery_update',
      'verification_update'
    )),
  title TEXT NOT NULL CHECK (char_length(trim(title)) >= 1),
  message TEXT NOT NULL CHECK (char_length(trim(message)) >= 1),
  reference_type TEXT,
  reference_id UUID,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
  ON public.notifications (recipient_id, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT CHECK (actor_role IS NULL OR actor_role IN ('admin', 'provider', 'beneficiary', 'system')),
  action TEXT NOT NULL CHECK (char_length(trim(action)) >= 1),
  entity_type TEXT NOT NULL CHECK (char_length(trim(entity_type)) >= 1),
  entity_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created ON public.audit_logs (actor_id, created_at DESC);

REVOKE UPDATE, DELETE ON public.audit_logs FROM PUBLIC;
REVOKE UPDATE, DELETE ON public.audit_logs FROM anon;
REVOKE UPDATE, DELETE ON public.audit_logs FROM authenticated;

DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_append_only
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_append_only_mutation();
