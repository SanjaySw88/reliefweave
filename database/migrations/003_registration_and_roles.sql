-- =============================================================================
-- RELIEFWEAVE — Stage 2 Database Migration: 003_registration_and_roles.sql
-- Target: Supabase PostgreSQL
-- Prerequisites: 001_profiles.sql and 002_core_schema.sql must be applied first.
--
-- Adds sequential code generators (PRV-000001, BEN-000001), safe SECURITY DEFINER
-- is_admin() helper, immutable-role trigger enforcement, and transactional signup
-- provisioning of profiles + providers/beneficiaries records.
-- =============================================================================

-- 1. Sequential code generators for providers and beneficiaries
CREATE SEQUENCE IF NOT EXISTS public.provider_code_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.beneficiary_code_seq START WITH 1 INCREMENT BY 1;

CREATE OR REPLACE FUNCTION public.generate_provider_code()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN 'PRV-' || lpad(nextval('public.provider_code_seq')::text, 6, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_beneficiary_code()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN 'BEN-' || lpad(nextval('public.beneficiary_code_seq')::text, 6, '0');
END;
$$;

ALTER TABLE public.providers
  ALTER COLUMN provider_code SET DEFAULT public.generate_provider_code();

ALTER TABLE public.beneficiaries
  ALTER COLUMN beneficiary_code SET DEFAULT public.generate_beneficiary_code();

-- 2. SECURITY DEFINER admin check helper (safe search_path prevents shadowing)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'admin'
      AND account_status = 'active'
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- 3. Trigger function preventing any user from modifying their own role or account_status
CREATE OR REPLACE FUNCTION public.prevent_profile_role_or_status_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := NOW();

  -- Enforce strictly for authenticated end-user sessions (JWT context).
  -- Privileged database roles (postgres / supabase_admin / service_role) without an
  -- authenticated end-user role remain able to administer accounts via SQL or server tools.
  IF auth.role() = 'authenticated' OR (auth.uid() IS NOT NULL AND current_user = 'authenticated') THEN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Profile ID cannot be modified.' USING ERRCODE = '42501';
    END IF;

    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Users cannot change their own role.' USING ERRCODE = '42501';
    END IF;

    IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
      RAISE EXCEPTION 'Users cannot change their own account_status.' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_update_guard ON public.profiles;
DROP TRIGGER IF EXISTS trg_profiles_prevent_role_or_status_change ON public.profiles;
CREATE TRIGGER trg_profiles_prevent_role_or_status_change
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_role_or_status_change();

-- 4. Guard triggers preventing non-admins from self-verifying or mutating immutable role codes
CREATE OR REPLACE FUNCTION public.guard_provider_restricted_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (auth.role() = 'authenticated' OR current_user = 'authenticated') AND NOT public.is_admin() THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'Provider user_id cannot be modified.' USING ERRCODE = '42501';
    END IF;

    IF NEW.provider_code IS DISTINCT FROM OLD.provider_code THEN
      RAISE EXCEPTION 'Provider code cannot be modified.' USING ERRCODE = '42501';
    END IF;

    IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
      RAISE EXCEPTION 'Only administrators can change provider verification_status.' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_providers_guard_restricted ON public.providers;
CREATE TRIGGER trg_providers_guard_restricted
  BEFORE UPDATE ON public.providers
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_provider_restricted_fields();

CREATE OR REPLACE FUNCTION public.guard_beneficiary_restricted_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (auth.role() = 'authenticated' OR current_user = 'authenticated') AND NOT public.is_admin() THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'Beneficiary user_id cannot be modified.' USING ERRCODE = '42501';
    END IF;

    IF NEW.beneficiary_code IS DISTINCT FROM OLD.beneficiary_code THEN
      RAISE EXCEPTION 'Beneficiary code cannot be modified.' USING ERRCODE = '42501';
    END IF;

    IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
      RAISE EXCEPTION 'Only administrators can change beneficiary verification_status.' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_beneficiaries_guard_restricted ON public.beneficiaries;
CREATE TRIGGER trg_beneficiaries_guard_restricted
  BEFORE UPDATE ON public.beneficiaries
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_beneficiary_restricted_fields();

CREATE OR REPLACE FUNCTION public.guard_relief_request_status_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (auth.role() = 'authenticated' OR current_user = 'authenticated') AND NOT public.is_admin() THEN
    IF NEW.request_status IS DISTINCT FROM OLD.request_status
       OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
       OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at THEN
      RAISE EXCEPTION 'Beneficiaries cannot modify request status or review fields.' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_relief_requests_guard_status ON public.relief_requests;
CREATE TRIGGER trg_relief_requests_guard_status
  BEFORE UPDATE ON public.relief_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_relief_request_status_update();

-- 5. Updated signup trigger: validates role metadata and creates profiles + provider/beneficiary row atomically
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_requested_role TEXT;
  v_provider TEXT;
  v_full_name TEXT;
  v_phone TEXT;
  v_organisation_name TEXT;
  v_avatar_url TEXT;
  v_address TEXT;
  v_city TEXT;
  v_state TEXT;
  v_postal_code TEXT;
  v_latitude DOUBLE PRECISION;
  v_longitude DOUBLE PRECISION;
BEGIN
  v_requested_role := NULLIF(lower(trim(COALESCE(NEW.raw_user_meta_data->>'role', ''))), '');
  v_provider := lower(trim(COALESCE(NEW.raw_app_meta_data->>'provider', 'email')));

  -- Strictly reject admin role in public signup metadata
  IF v_requested_role = 'admin' THEN
    RAISE EXCEPTION 'Administrator accounts cannot be created through public signup.'
      USING ERRCODE = '42501';
  END IF;

  -- First-time Google OAuth signups do not include a role yet; defer until onboarding
  IF v_requested_role IS NULL AND v_provider = 'google' THEN
    RETURN NEW;
  END IF;

  -- Accept ONLY provider or beneficiary; reject everything else
  IF v_requested_role IS NULL OR v_requested_role NOT IN ('provider', 'beneficiary') THEN
    RAISE EXCEPTION 'Invalid signup role: only provider or beneficiary accounts may register publicly.'
      USING ERRCODE = '22023';
  END IF;

  v_full_name := NULLIF(trim(COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    split_part(COALESCE(NEW.email, ''), '@', 1)
  )), '');

  IF v_full_name IS NULL OR char_length(v_full_name) < 2 THEN
    RAISE EXCEPTION 'A full name of at least 2 characters is required.'
      USING ERRCODE = '22023';
  END IF;

  v_phone := NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'phone', '')), '');
  v_organisation_name := NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'organisation_name', '')), '');
  v_avatar_url := NULLIF(trim(COALESCE(
    NEW.raw_user_meta_data->>'avatar_url',
    NEW.raw_user_meta_data->>'picture',
    ''
  )), '');

  -- Optional location fields (allowed to be empty at signup, completed later in profile)
  v_address := NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'address', '')), '');
  v_city := NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'city', '')), '');
  v_state := NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'state', '')), '');
  v_postal_code := NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'postal_code', '')), '');

  v_latitude := CASE
    WHEN NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'latitude', '')), '') IS NOT NULL
      THEN (NEW.raw_user_meta_data->>'latitude')::DOUBLE PRECISION
    ELSE NULL
  END;

  v_longitude := CASE
    WHEN NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'longitude', '')), '') IS NOT NULL
      THEN (NEW.raw_user_meta_data->>'longitude')::DOUBLE PRECISION
    ELSE NULL
  END;

  -- Create profile row and linked provider/beneficiary row in the same signup transaction
  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    phone,
    organisation_name,
    role,
    avatar_url,
    account_status
  )
  VALUES (
    NEW.id,
    v_full_name,
    COALESCE(NEW.email, ''),
    v_phone,
    CASE WHEN v_requested_role = 'provider' THEN v_organisation_name ELSE NULL END,
    v_requested_role,
    v_avatar_url,
    'active'
  );

  IF v_requested_role = 'provider' THEN
    INSERT INTO public.providers (
      user_id,
      provider_code,
      organisation_name,
      address,
      city,
      state,
      postal_code,
      latitude,
      longitude,
      availability_status,
      verification_status
    )
    VALUES (
      NEW.id,
      public.generate_provider_code(),
      v_organisation_name,
      v_address,
      v_city,
      v_state,
      v_postal_code,
      v_latitude,
      v_longitude,
      'available',
      'pending'
    )
    ON CONFLICT (user_id) DO UPDATE SET
      address = EXCLUDED.address,
      city = EXCLUDED.city,
      state = EXCLUDED.state,
      postal_code = EXCLUDED.postal_code,
      latitude = EXCLUDED.latitude,
      longitude = EXCLUDED.longitude;
  ELSIF v_requested_role = 'beneficiary' THEN
    INSERT INTO public.beneficiaries (
      user_id,
      beneficiary_code,
      address,
      city,
      state,
      postal_code,
      latitude,
      longitude,
      verification_status
    )
    VALUES (
      NEW.id,
      public.generate_beneficiary_code(),
      v_address,
      v_city,
      v_state,
      v_postal_code,
      v_latitude,
      v_longitude,
      'pending'
    )
    ON CONFLICT (user_id) DO UPDATE SET
      address = EXCLUDED.address,
      city = EXCLUDED.city,
      state = EXCLUDED.state,
      postal_code = EXCLUDED.postal_code,
      latitude = EXCLUDED.latitude,
      longitude = EXCLUDED.longitude;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- 6. Safety net trigger for OAuth profile inserts (ensures linked provider/beneficiary row exists atomically)
CREATE OR REPLACE FUNCTION public.ensure_linked_role_record_on_profile_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role = 'provider' THEN
    INSERT INTO public.providers (user_id, organisation_name)
    VALUES (NEW.id, NEW.organisation_name)
    ON CONFLICT (user_id) DO NOTHING;
  ELSIF NEW.role = 'beneficiary' THEN
    INSERT INTO public.beneficiaries (user_id)
    VALUES (NEW.id)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_ensure_linked_role_record ON public.profiles;
CREATE TRIGGER trg_profiles_ensure_linked_role_record
  AFTER INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.ensure_linked_role_record_on_profile_insert();
