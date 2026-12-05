-- =============================================================================
-- RELIEFWEAVE — Stage 2 Database Migration: 004_rls_policies.sql
-- Target: Supabase PostgreSQL
-- Prerequisites: 001_profiles.sql, 002_core_schema.sql, and 003_registration_and_roles.sql.
--
-- Enables Row Level Security on every public schema table created in Stages 1–2
-- and defines least-privilege access policies.
-- =============================================================================

-- =============================================================================
-- 1. profiles
-- =============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Allows authenticated users to read their own profile row.
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

-- Allows active administrators to read all user profiles.
DROP POLICY IF EXISTS "profiles_select_admin" ON public.profiles;
CREATE POLICY "profiles_select_admin"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Allows first-time OAuth users to create their own profile strictly as provider or beneficiary (never admin).
DROP POLICY IF EXISTS "profiles_insert_own_public_role" ON public.profiles;
CREATE POLICY "profiles_insert_own_public_role"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = id
    AND role IN ('provider', 'beneficiary')
    AND account_status = 'active'
  );

-- Allows authenticated users to update their own non-role fields; role and account_status must remain unchanged.
DROP POLICY IF EXISTS "profiles_update_own_non_role" ON public.profiles;
CREATE POLICY "profiles_update_own_non_role"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (
    auth.uid() = id
    AND role = (SELECT p.role FROM public.profiles AS p WHERE p.id = auth.uid())
    AND account_status = (SELECT p.account_status FROM public.profiles AS p WHERE p.id = auth.uid())
  );

REVOKE ALL ON public.profiles FROM anon;
REVOKE DELETE ON public.profiles FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;

-- =============================================================================
-- 2. providers
-- =============================================================================
ALTER TABLE public.providers ENABLE ROW LEVEL SECURITY;

-- Allows a provider to read only their own provider record.
DROP POLICY IF EXISTS "providers_select_own" ON public.providers;
CREATE POLICY "providers_select_own"
  ON public.providers
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- Allows active administrators to read all provider records.
DROP POLICY IF EXISTS "providers_select_admin" ON public.providers;
CREATE POLICY "providers_select_admin"
  ON public.providers
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Allows a provider to update their own record (verification_status and provider_code remain guarded by trigger).
DROP POLICY IF EXISTS "providers_update_own" ON public.providers;
CREATE POLICY "providers_update_own"
  ON public.providers
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Allows active administrators to update provider verification_status and availability_status.
DROP POLICY IF EXISTS "providers_update_admin" ON public.providers;
CREATE POLICY "providers_update_admin"
  ON public.providers
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.providers FROM anon;
REVOKE INSERT, DELETE ON public.providers FROM authenticated;
GRANT SELECT, UPDATE ON public.providers TO authenticated;

-- =============================================================================
-- 3. beneficiaries
-- =============================================================================
ALTER TABLE public.beneficiaries ENABLE ROW LEVEL SECURITY;

-- Allows a beneficiary to read only their own beneficiary record.
DROP POLICY IF EXISTS "beneficiaries_select_own" ON public.beneficiaries;
CREATE POLICY "beneficiaries_select_own"
  ON public.beneficiaries
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- Allows active administrators to read all beneficiary records.
DROP POLICY IF EXISTS "beneficiaries_select_admin" ON public.beneficiaries;
CREATE POLICY "beneficiaries_select_admin"
  ON public.beneficiaries
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Allows a beneficiary to update their own record (verification_status and beneficiary_code remain guarded by trigger).
DROP POLICY IF EXISTS "beneficiaries_update_own" ON public.beneficiaries;
CREATE POLICY "beneficiaries_update_own"
  ON public.beneficiaries
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Allows active administrators to update beneficiary records (e.g. verification_status).
DROP POLICY IF EXISTS "beneficiaries_update_admin" ON public.beneficiaries;
CREATE POLICY "beneficiaries_update_admin"
  ON public.beneficiaries
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.beneficiaries FROM anon;
REVOKE INSERT, DELETE ON public.beneficiaries FROM authenticated;
GRANT SELECT, UPDATE ON public.beneficiaries TO authenticated;

-- =============================================================================
-- 4. family_members
-- =============================================================================
ALTER TABLE public.family_members ENABLE ROW LEVEL SECURITY;

-- Allows the owning beneficiary to read their own household members.
DROP POLICY IF EXISTS "family_members_select_own" ON public.family_members;
CREATE POLICY "family_members_select_own"
  ON public.family_members
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.beneficiaries b
      WHERE b.id = family_members.beneficiary_id
        AND b.user_id = auth.uid()
    )
  );

-- Allows active administrators to read all household member records.
DROP POLICY IF EXISTS "family_members_select_admin" ON public.family_members;
CREATE POLICY "family_members_select_admin"
  ON public.family_members
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Allows the owning beneficiary to insert new household members under their beneficiary record.
DROP POLICY IF EXISTS "family_members_insert_own" ON public.family_members;
CREATE POLICY "family_members_insert_own"
  ON public.family_members
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.beneficiaries b
      WHERE b.id = family_members.beneficiary_id
        AND b.user_id = auth.uid()
    )
  );

-- Allows the owning beneficiary to update their own household members.
DROP POLICY IF EXISTS "family_members_update_own" ON public.family_members;
CREATE POLICY "family_members_update_own"
  ON public.family_members
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.beneficiaries b
      WHERE b.id = family_members.beneficiary_id
        AND b.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.beneficiaries b
      WHERE b.id = family_members.beneficiary_id
        AND b.user_id = auth.uid()
    )
  );

-- Allows the owning beneficiary to delete their own household members.
DROP POLICY IF EXISTS "family_members_delete_own" ON public.family_members;
CREATE POLICY "family_members_delete_own"
  ON public.family_members
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.beneficiaries b
      WHERE b.id = family_members.beneficiary_id
        AND b.user_id = auth.uid()
    )
  );

REVOKE ALL ON public.family_members FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.family_members TO authenticated;

-- =============================================================================
-- 5. resources
-- =============================================================================
ALTER TABLE public.resources ENABLE ROW LEVEL SECURITY;

-- Allows any authenticated user to read active resources in the catalogue.
DROP POLICY IF EXISTS "resources_select_active_authenticated" ON public.resources;
CREATE POLICY "resources_select_active_authenticated"
  ON public.resources
  FOR SELECT
  TO authenticated
  USING (is_active = TRUE);

-- Allows active administrators to read all resources, including inactive ones.
DROP POLICY IF EXISTS "resources_select_admin" ON public.resources;
CREATE POLICY "resources_select_admin"
  ON public.resources
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Allows only active administrators to add new resources.
DROP POLICY IF EXISTS "resources_insert_admin" ON public.resources;
CREATE POLICY "resources_insert_admin"
  ON public.resources
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

-- Allows only active administrators to update existing resources.
DROP POLICY IF EXISTS "resources_update_admin" ON public.resources;
CREATE POLICY "resources_update_admin"
  ON public.resources
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.resources FROM anon;
REVOKE DELETE ON public.resources FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.resources TO authenticated;

-- =============================================================================
-- 6. inventory
-- =============================================================================
ALTER TABLE public.inventory ENABLE ROW LEVEL SECURITY;

-- Allows a provider to read only their own inventory rows.
DROP POLICY IF EXISTS "inventory_select_own_provider" ON public.inventory;
CREATE POLICY "inventory_select_own_provider"
  ON public.inventory
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.providers p
      WHERE p.id = inventory.provider_id
        AND p.user_id = auth.uid()
    )
  );

-- Allows active administrators to read all inventory rows across providers.
DROP POLICY IF EXISTS "inventory_select_admin" ON public.inventory;
CREATE POLICY "inventory_select_admin"
  ON public.inventory
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Allows only active administrators (and server service_role) to insert inventory rows.
DROP POLICY IF EXISTS "inventory_insert_admin" ON public.inventory;
CREATE POLICY "inventory_insert_admin"
  ON public.inventory
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

-- Allows only active administrators (and server service_role) to update inventory quantities; providers cannot update directly.
DROP POLICY IF EXISTS "inventory_update_admin" ON public.inventory;
CREATE POLICY "inventory_update_admin"
  ON public.inventory
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.inventory FROM anon;
REVOKE DELETE ON public.inventory FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.inventory TO authenticated;

-- =============================================================================
-- 7. inventory_transactions (append-only; inserts strictly via server service_role)
-- =============================================================================
ALTER TABLE public.inventory_transactions ENABLE ROW LEVEL SECURITY;

-- Allows a provider to read only their own inventory transaction history.
DROP POLICY IF EXISTS "inventory_transactions_select_own_provider" ON public.inventory_transactions;
CREATE POLICY "inventory_transactions_select_own_provider"
  ON public.inventory_transactions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.providers p
      WHERE p.id = inventory_transactions.provider_id
        AND p.user_id = auth.uid()
    )
  );

-- Allows active administrators to read all inventory transactions.
DROP POLICY IF EXISTS "inventory_transactions_select_admin" ON public.inventory_transactions;
CREATE POLICY "inventory_transactions_select_admin"
  ON public.inventory_transactions
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- No INSERT/UPDATE/DELETE policies for authenticated clients; inserts occur only through server functions.
REVOKE ALL ON public.inventory_transactions FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.inventory_transactions FROM authenticated;
GRANT SELECT ON public.inventory_transactions TO authenticated;

-- =============================================================================
-- 8. relief_requests
-- =============================================================================
ALTER TABLE public.relief_requests ENABLE ROW LEVEL SECURITY;

-- Allows a beneficiary to read only their own relief requests.
DROP POLICY IF EXISTS "relief_requests_select_own_beneficiary" ON public.relief_requests;
CREATE POLICY "relief_requests_select_own_beneficiary"
  ON public.relief_requests
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.beneficiaries b
      WHERE b.id = relief_requests.beneficiary_id
        AND b.user_id = auth.uid()
    )
  );

-- Allows active administrators to read all relief requests.
DROP POLICY IF EXISTS "relief_requests_select_admin" ON public.relief_requests;
CREATE POLICY "relief_requests_select_admin"
  ON public.relief_requests
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Allows a beneficiary to submit a new relief request strictly with status 'submitted' and no review fields set.
DROP POLICY IF EXISTS "relief_requests_insert_own_submitted" ON public.relief_requests;
CREATE POLICY "relief_requests_insert_own_submitted"
  ON public.relief_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    request_status = 'submitted'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.beneficiaries b
      WHERE b.id = relief_requests.beneficiary_id
        AND b.user_id = auth.uid()
    )
  );

-- Allows only active administrators to update relief requests (beneficiaries cannot update status fields).
DROP POLICY IF EXISTS "relief_requests_update_admin" ON public.relief_requests;
CREATE POLICY "relief_requests_update_admin"
  ON public.relief_requests
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.relief_requests FROM anon;
REVOKE DELETE ON public.relief_requests FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.relief_requests TO authenticated;

-- =============================================================================
-- 9. request_items
-- =============================================================================
ALTER TABLE public.request_items ENABLE ROW LEVEL SECURITY;

-- Allows a beneficiary to read request items belonging to their own relief requests.
DROP POLICY IF EXISTS "request_items_select_own_beneficiary" ON public.request_items;
CREATE POLICY "request_items_select_own_beneficiary"
  ON public.request_items
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.relief_requests rr
      JOIN public.beneficiaries b ON b.id = rr.beneficiary_id
      WHERE rr.id = request_items.request_id
        AND b.user_id = auth.uid()
    )
  );

-- Allows active administrators to read all request items.
DROP POLICY IF EXISTS "request_items_select_admin" ON public.request_items;
CREATE POLICY "request_items_select_admin"
  ON public.request_items
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Allows a beneficiary to insert items only for their own request while its status is still 'submitted'.
DROP POLICY IF EXISTS "request_items_insert_own_submitted" ON public.request_items;
CREATE POLICY "request_items_insert_own_submitted"
  ON public.request_items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    approved_quantity = 0
    AND allocated_quantity = 0
    AND EXISTS (
      SELECT 1
      FROM public.relief_requests rr
      JOIN public.beneficiaries b ON b.id = rr.beneficiary_id
      WHERE rr.id = request_items.request_id
        AND b.user_id = auth.uid()
        AND rr.request_status = 'submitted'
    )
  );

-- Allows a beneficiary to update items only for their own request while its status is still 'submitted'.
DROP POLICY IF EXISTS "request_items_update_own_submitted" ON public.request_items;
CREATE POLICY "request_items_update_own_submitted"
  ON public.request_items
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.relief_requests rr
      JOIN public.beneficiaries b ON b.id = rr.beneficiary_id
      WHERE rr.id = request_items.request_id
        AND b.user_id = auth.uid()
        AND rr.request_status = 'submitted'
    )
  )
  WITH CHECK (
    approved_quantity = 0
    AND allocated_quantity = 0
    AND EXISTS (
      SELECT 1
      FROM public.relief_requests rr
      JOIN public.beneficiaries b ON b.id = rr.beneficiary_id
      WHERE rr.id = request_items.request_id
        AND b.user_id = auth.uid()
        AND rr.request_status = 'submitted'
    )
  );

-- Allows active administrators to update any request item (e.g. approved_quantity and allocated_quantity).
DROP POLICY IF EXISTS "request_items_update_admin" ON public.request_items;
CREATE POLICY "request_items_update_admin"
  ON public.request_items
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.request_items FROM anon;
REVOKE DELETE ON public.request_items FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.request_items TO authenticated;

-- =============================================================================
-- 10. Operational tables (Stages 4–5): Admin read-only for clients; no client writes yet
-- =============================================================================

-- allocations
ALTER TABLE public.allocations ENABLE ROW LEVEL SECURITY;
-- Allows only active administrators to read allocation records.
DROP POLICY IF EXISTS "allocations_select_admin" ON public.allocations;
CREATE POLICY "allocations_select_admin"
  ON public.allocations
  FOR SELECT
  TO authenticated
  USING (public.is_admin());
REVOKE ALL ON public.allocations FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.allocations FROM authenticated;
GRANT SELECT ON public.allocations TO authenticated;

-- allocation_items
ALTER TABLE public.allocation_items ENABLE ROW LEVEL SECURITY;
-- Allows only active administrators to read allocation item records.
DROP POLICY IF EXISTS "allocation_items_select_admin" ON public.allocation_items;
CREATE POLICY "allocation_items_select_admin"
  ON public.allocation_items
  FOR SELECT
  TO authenticated
  USING (public.is_admin());
REVOKE ALL ON public.allocation_items FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.allocation_items FROM authenticated;
GRANT SELECT ON public.allocation_items TO authenticated;

-- orders
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
-- Allows only active administrators to read order records.
DROP POLICY IF EXISTS "orders_select_admin" ON public.orders;
CREATE POLICY "orders_select_admin"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (public.is_admin());
REVOKE ALL ON public.orders FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.orders FROM authenticated;
GRANT SELECT ON public.orders TO authenticated;

-- order_contributors
ALTER TABLE public.order_contributors ENABLE ROW LEVEL SECURITY;
-- Allows only active administrators to read order contributor records.
DROP POLICY IF EXISTS "order_contributors_select_admin" ON public.order_contributors;
CREATE POLICY "order_contributors_select_admin"
  ON public.order_contributors
  FOR SELECT
  TO authenticated
  USING (public.is_admin());
REVOKE ALL ON public.order_contributors FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.order_contributors FROM authenticated;
GRANT SELECT ON public.order_contributors TO authenticated;

-- stock_transfers
ALTER TABLE public.stock_transfers ENABLE ROW LEVEL SECURITY;
-- Allows only active administrators to read stock transfer records.
DROP POLICY IF EXISTS "stock_transfers_select_admin" ON public.stock_transfers;
CREATE POLICY "stock_transfers_select_admin"
  ON public.stock_transfers
  FOR SELECT
  TO authenticated
  USING (public.is_admin());
REVOKE ALL ON public.stock_transfers FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.stock_transfers FROM authenticated;
GRANT SELECT ON public.stock_transfers TO authenticated;

-- deliveries
ALTER TABLE public.deliveries ENABLE ROW LEVEL SECURITY;
-- Allows only active administrators to read delivery records.
DROP POLICY IF EXISTS "deliveries_select_admin" ON public.deliveries;
CREATE POLICY "deliveries_select_admin"
  ON public.deliveries
  FOR SELECT
  TO authenticated
  USING (public.is_admin());
REVOKE ALL ON public.deliveries FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.deliveries FROM authenticated;
GRANT SELECT ON public.deliveries TO authenticated;

-- delivery_events
ALTER TABLE public.delivery_events ENABLE ROW LEVEL SECURITY;
-- Allows only active administrators to read delivery event logs.
DROP POLICY IF EXISTS "delivery_events_select_admin" ON public.delivery_events;
CREATE POLICY "delivery_events_select_admin"
  ON public.delivery_events
  FOR SELECT
  TO authenticated
  USING (public.is_admin());
REVOKE ALL ON public.delivery_events FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.delivery_events FROM authenticated;
GRANT SELECT ON public.delivery_events TO authenticated;

-- notifications
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
-- Allows only active administrators to read notifications (recipient policies added in later stages).
DROP POLICY IF EXISTS "notifications_select_admin" ON public.notifications;
CREATE POLICY "notifications_select_admin"
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING (public.is_admin());
REVOKE ALL ON public.notifications FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.notifications FROM authenticated;
GRANT SELECT ON public.notifications TO authenticated;

-- audit_logs
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
-- Allows only active administrators to read system audit logs.
DROP POLICY IF EXISTS "audit_logs_select_admin" ON public.audit_logs;
CREATE POLICY "audit_logs_select_admin"
  ON public.audit_logs
  FOR SELECT
  TO authenticated
  USING (public.is_admin());
REVOKE ALL ON public.audit_logs FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.audit_logs FROM authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;
