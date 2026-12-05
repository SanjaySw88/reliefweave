-- =============================================================================
-- RELIEFWEAVE — Provision First Administrator Account (Database-Level Process)
--
-- Public signup NEVER allows creating an 'admin' account.
-- Follow these steps in Supabase Dashboard:
--   1. Go to Authentication -> Users -> Add user -> Create new user
--      (provide the administrator's email and a strong password, and check
--      "Auto Confirm User"). Note: Because no public role metadata is passed
--      on manual Dashboard creation, leave metadata empty OR create via the
--      SQL block below after creating the auth user.
--      Tip: If creating via Supabase Dashboard fails because the email signup
--      trigger expects a role, pass {"full_name": "Operations Admin", "role": "provider"}
--      in User Metadata when creating the user, then immediately run this script
--      in the SQL Editor to promote that user to 'admin'.
--   2. Replace the email placeholder below with the administrator's exact email
--      address and run this script in Supabase SQL Editor.
-- =============================================================================

DO $$
DECLARE
  v_admin_email CONSTANT TEXT := 'admin@reliefweave.org';
  v_admin_name  CONSTANT TEXT := 'RELIEFWEAVE Administrator';
  v_admin_phone CONSTANT TEXT := NULL;
  v_user_id UUID;
BEGIN
  SELECT id
  INTO v_user_id
  FROM auth.users
  WHERE lower(email) = lower(v_admin_email)
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'No auth.users record found for %. Create the user in Supabase Authentication first.', v_admin_email;
  END IF;

  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    phone,
    organisation_name,
    role,
    account_status
  )
  VALUES (
    v_user_id,
    v_admin_name,
    v_admin_email,
    v_admin_phone,
    NULL,
    'admin',
    'active'
  )
  ON CONFLICT (id) DO UPDATE
  SET
    role = 'admin',
    account_status = 'active',
    organisation_name = NULL,
    updated_at = NOW();

  RAISE NOTICE 'Administrator profile provisioned for % (user id: %).', v_admin_email, v_user_id;
END;
$$;
