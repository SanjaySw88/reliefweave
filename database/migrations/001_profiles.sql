-- =============================================================================
-- RELIEFWEAVE — Stage 1 Database Migration: 001_profiles.sql
-- Target: Supabase PostgreSQL
--
-- Creates the public.profiles table, role index, signup profile trigger,
-- immutable-role update guard, and strict Row Level Security (RLS) policies.
-- =============================================================================

-- 1. Profiles table
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  email TEXT NOT NULL CHECK (char_length(trim(email)) >= 3),
  phone TEXT,
  organisation_name TEXT,
  role TEXT NOT NULL CHECK (role IN ('admin', 'provider', 'beneficiary')),
  avatar_url TEXT,
  account_status TEXT NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active', 'suspended', 'pending')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Index on role for fast role-based lookups and administrative queries
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles (role);

-- 3. Trigger function to create a profile row on signup with strict role validation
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
BEGIN
  v_requested_role := NULLIF(lower(trim(COALESCE(NEW.raw_user_meta_data->>'role', ''))), '');
  v_provider := lower(trim(COALESCE(NEW.raw_app_meta_data->>'provider', 'email')));

  -- Hard reject any attempt to self-assign administrator via public signup
  IF v_requested_role = 'admin' THEN
    RAISE EXCEPTION 'Administrator accounts cannot be created through public signup.'
      USING ERRCODE = '42501';
  END IF;

  -- First-time OAuth signups (e.g. Google) do not supply a role yet.
  -- Defer profile creation until the user selects provider or beneficiary
  -- on the post-OAuth onboarding screen.
  IF v_requested_role IS NULL AND v_provider <> 'email' THEN
    RETURN NEW;
  END IF;

  -- Email signups (and any signup supplying role metadata) must specify a valid public role
  IF v_requested_role IS NULL OR v_requested_role NOT IN ('provider', 'beneficiary') THEN
    RAISE EXCEPTION 'A valid public role (provider or beneficiary) is required for signup.'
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

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- 4. Update guard trigger: keeps updated_at current and prevents users from escalating role/status
CREATE OR REPLACE FUNCTION public.enforce_profile_update_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := NOW();

  -- Block end-user (JWT-authenticated) mutations to protected fields.
  -- Privileged database roles (postgres / supabase_admin / service_role) remain able to administer accounts.
  IF auth.role() = 'authenticated' THEN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Profile ID cannot be modified.' USING ERRCODE = '42501';
    END IF;

    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Users cannot modify their own role.' USING ERRCODE = '42501';
    END IF;

    IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
      RAISE EXCEPTION 'Users cannot modify their own account status.' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_update_guard ON public.profiles;
CREATE TRIGGER trg_profiles_update_guard
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_profile_update_guard();

-- 5. Enable Row Level Security
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Users can read only their own profile row
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

-- First-time OAuth users can create their own profile ONLY with a public role (never admin)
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

-- Users can update only their own non-role fields; role and account_status cannot change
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

-- Explicit table grants for authenticated users (no DELETE permission on profiles)
REVOKE ALL ON public.profiles FROM anon;
REVOKE DELETE ON public.profiles FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
