# RELIEFWEAVE — Disaster Relief Coordination Platform

**Tagline:** Together, Weaving Hope.  
**Headline:** Together, Weaving Hope Into Every Life.

RELIEFWEAVE is a disaster relief coordination platform built with React, TypeScript, Vite, Tailwind CSS, Supabase Auth + PostgreSQL, and Vercel-compatible serverless functions in `/api`.

---

## Implemented Scope

### Stage 1 (Preserved)
- Branded UI and light / dark / system theme system persisted in `localStorage` with pre-paint theme initialization in `index.html` (no theme flash).
- Responsive entry screen with three role portals (`ADMINISTRATOR`, `PROVIDER`, `BENEFICIARY`) and clear Supabase setup screen when browser environment variables are missing.
- Supabase Authentication: email/password sign-in, forgot password + reset password screens, Google OAuth with callback and first-time role/profile completion, password visibility toggles, persistent sessions, session-expired handling, and logout.
- Database-verified role routing (`/admin`, `/provider`, `/beneficiary`) and an explicit Access Denied page when attempting to visit another role's URL.

### Stage 2 (Preserved)
- Full core and operational PostgreSQL schema (`002_core_schema.sql`) covering `providers`, `beneficiaries`, `family_members`, `resources`, `inventory` (with generated `available_quantity`), append-only `inventory_transactions`, `relief_requests`, `request_items`, and Stage 4–5 operational tables (`allocations`, `allocation_items`, `orders`, `order_contributors`, `stock_transfers`, `deliveries`, `delivery_events`, `notifications`, `audit_logs`).
- Transactional signup trigger and role protections (`003_registration_and_roles.sql`): validates public signup metadata (`provider` or `beneficiary` only; rejects `admin` and invalid values), creates linked `providers` (`PRV-000001`) or `beneficiaries` (`BEN-000001`) records atomically via PostgreSQL sequences, defines safe `SECURITY DEFINER` `is_admin()` with `SET search_path = public`, and enforces immutable `role`/`account_status` via triggers.
- Least-privilege Row Level Security across all 18 public schema tables (`004_rls_policies.sql`).
- Server-only auth endpoints (`/api/auth/register`, `/api/auth/me`, `/api/auth/verify-role`, `/api/auth/complete-oauth-profile`, `/api/health`) and Zod-validated registration forms.

### Stage 3 (Preserved)
- **Beneficiary Relief Request Workflow (`/beneficiary/requests`)**:
  - 4-step request form: Personal Details, Household Details (family size, infants, elderly, special needs), Relief Requirements (food packets, drinking water, blankets, hygiene kits, infant food, elderly-care kits), and Review & Submit.
  - Server-side validation (`POST /api/beneficiary/requests`) invoking an atomic PostgreSQL function (`submit_relief_request`) that generates a unique `REQ-000001` code, inserts `relief_requests` (`submitted`) and `request_items` together, and prevents duplicate submissions with a client-generated idempotency key (`409` on duplicates).
  - Personal request tracker (`GET /api/beneficiary/requests`) enforcing strict beneficiary ownership (`403` on cross-beneficiary access).
- **Provider Inventory & Transaction Ledger (`/provider/inventory`)**:
  - Live inventory table showing total, reserved, and available quantities alongside an immutable `inventory_transactions` history view (`GET /api/provider/inventory`).
  - Server-only stock addition (`POST /api/provider/inventory`) invoking `add_provider_stock` to append a `stock_added` ledger row and update `inventory` in a single database transaction. Client writes never touch quantities directly, and attempts to specify another provider's ID are rejected (`403`).
- **Administrator Request Review (`/admin/requests`)**:
  - Filterable relief requests queue (status, priority, search) and full request detail view with household composition, requested items, and audit trail (`GET /api/admin/requests`).
  - Audited approval or rejection (`POST /api/admin/request-review`, `action: 'review'`) requiring a written reason, setting `reviewed_by`/`reviewed_at`, and recording an `audit_logs` entry.
  - Per-item `approved_quantity` adjustments (`POST /api/admin/request-review`, `action: 'adjust_item'`) requiring an explanation and logging before/after values in `audit_logs`.

### Stage 4 (Current)
- **Proportional Allocation (`/admin/allocations`)**:
  - Computes proportional allocation per resource across approved requests using the largest remainder method (`Allocation_i = AvailableStock × (Demand_i / TotalDemand)`), never exceeding available stock or approved demand.
  - Persists calculated quantities separately from approved values in `allocations` (`pending`) and `allocation_items` (`calculated`) with an `audit_logs` entry via `calculate_proportional_allocations` using `SELECT ... FOR UPDATE` row locking to prevent double allocation.
- **Stock Reservation & Multi-Provider Orders (`/admin/allocations` → Orders tab)**:
  - On admin confirmation with a required Lead Provider, `confirm_allocation_and_create_order` atomically locks inventory rows, increments `inventory.reserved_quantity`, appends `reservation` rows in `inventory_transactions`, creates one `orders` record (`ORD-000001`), creates `order_contributors` rows (one per provider), and creates `stock_transfers` (`TRF-000001`) for every contributor-to-lead handover.
  - Requires explicit admin order approval (`approve_order`) before handovers begin, and enforces valid `order_status` transitions via a PostgreSQL trigger.
  - Admin cancellation (`cancel_order_and_release_reservations`) requires a reason and atomically releases reserved stock with `release` transactions.
- **Provider Handover & Lead Receipt (`/provider/contributions`)**:
  - Contributing provider confirms handover (`confirm_transfer_handover`) writing `handover_out`; lead provider confirms receipt (`confirm_transfer_receipt`) writing `receipt_in`. Row locking and status checks prevent duplicate confirmations (`409`), and partial handovers hold orders in `collecting` until every transfer completes.

### Not Yet Built (Scheduled for Later Stages)
- Delivery dispatch scheduling, live event tracking, and beneficiary handover confirmation
- Notifications inbox, beneficiary family-member directory editor, and operational analytics dashboards

---

## Project Structure

```text
src/
  components/common/      BrandLogo, ThemeSwitcher, AlertBanner, LoadingScreen
  components/forms/       PasswordInput, GoogleAuthButton, SignInForm, SignUpForm
  components/navigation/  DashboardShell, ProtectedRoleRoute
  pages/auth/             LoginPage, SupabaseSetupPage, ForgotPasswordPage,
                          ResetPasswordPage, AuthCallbackPage, CompleteProfilePage,
                          AccessDeniedPage, SuspendedAccountPage
  pages/admin/            AdminDashboardPage, AdminRequestsView
  pages/provider/         ProviderDashboardPage, ProviderInventoryView
  pages/beneficiary/      BeneficiaryDashboardPage, BeneficiaryRequestsView
  services/auth/          supabaseClient.ts, authService.ts
  services/stage3/        stage3Service.ts
  hooks/                  useTheme.tsx, useAuth.tsx
  types/                  auth.ts, theme.ts, stage3.ts
  utils/                  roles.ts, theme.ts, env.ts, registrationValidation.ts,
                          stage3Validation.ts, stage3Formatting.ts
  styles/                 tokens.ts (Tailwind v4 theme tokens live in src/index.css)
api/
  _lib/                   http.ts, supabaseAdmin.ts, authGuard.ts (server-only)
  auth/                   register.ts, me.ts, verify-role.ts, complete-oauth-profile.ts
  resources/              index.ts
  beneficiary/            requests.ts
  provider/               inventory.ts
  admin/                  requests.ts, request-review.ts
  health.ts
database/
  migrations/             001_profiles.sql
                          002_core_schema.sql
                          003_registration_and_roles.sql
                          004_rls_policies.sql
                          005_stage3_workflows.sql
  seed/                   create_first_admin.sql
  tests/                  stage2_rls_and_constraints.sql
tests/
  unit/                   roles.test.ts, theme.test.ts, env.test.ts,
                          registrationValidation.test.ts, stage3Validation.test.ts
  integration/            apiHandlers.test.ts, schemaAndPolicies.test.ts,
                          stage3Workflows.test.ts
```

---

## 1. Local Setup Steps

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
3. Fill in the environment variables from your Supabase project:
   - `VITE_SUPABASE_URL` — Public Supabase project URL (used in browser).
   - `VITE_SUPABASE_PUBLISHABLE_KEY` — Public Supabase publishable / anon key (used in browser).
   - `SUPABASE_SERVICE_ROLE_KEY` — Server-only secret key (used exclusively inside `/api/*` serverless functions; **never** prefix with `VITE_` or import into `src/`).
   - `APP_URL` — Your application URL (e.g. `http://localhost:3000` locally or your Vercel domain in production).
4. Start the development server:
   ```bash
   npm run dev
   ```
   The app runs on `http://localhost:3000`. If `VITE_SUPABASE_URL` or `VITE_SUPABASE_PUBLISHABLE_KEY` is missing, RELIEFWEAVE displays the guided Supabase setup screen instead of the login form.
5. Run checks and tests:
   ```bash
   npm run lint
   npm test
   npm run build
   ```

---

## 2. Create the Supabase Project

1. Sign in to [Supabase](https://supabase.com/) and select **New Project**.
2. Choose an organisation, name the project (for example, `reliefweave-prod`), set a strong database password, and pick the region closest to your users.
3. Open **Project Settings → API** and copy:
   - **Project URL** → `VITE_SUPABASE_URL`
   - **Publishable / anon key** → `VITE_SUPABASE_PUBLISHABLE_KEY`
   - **service_role secret key** → `SUPABASE_SERVICE_ROLE_KEY` (server-side only)
4. Open **Authentication → URL Configuration**:
   - Set **Site URL** to your deployment URL (`http://localhost:3000` or `https://your-app.vercel.app`).
   - Under **Redirect URLs**, add:
     - `http://localhost:3000/auth/callback`
     - `http://localhost:3000/reset-password`
     - `https://your-app.vercel.app/auth/callback`
     - `https://your-app.vercel.app/reset-password`

---

## 3. Run SQL Migrations (Strict Order)

Open **Supabase Dashboard → SQL Editor → New Query** and execute each migration file **one by one in exact numeric order**:

1. **`database/migrations/001_profiles.sql`**
   - Creates `public.profiles`, the `idx_profiles_role` index, initial signup trigger, and base RLS policies.
2. **`database/migrations/002_core_schema.sql`**
   - Creates all Stage 2 core tables (`providers`, `beneficiaries`, `family_members`, `resources`, `inventory` with generated `available_quantity`, append-only `inventory_transactions`, `relief_requests`, `request_items`) and Stages 4–5 operational tables (`allocations`, `allocation_items`, `orders`, `order_contributors`, `stock_transfers`, `deliveries`, `delivery_events`, `notifications`, `audit_logs`) with foreign keys, check constraints, and indexes.
3. **`database/migrations/003_registration_and_roles.sql`**
   - Creates `provider_code_seq` (`PRV-000001`) and `beneficiary_code_seq` (`BEN-000001`), safe `SECURITY DEFINER` `public.is_admin()` with `SET search_path = public`, trigger guards preventing users from changing `role` or `account_status` (or self-verifying), and updates `public.handle_new_user()` to create `profiles` + linked `providers`/`beneficiaries` records atomically in the signup transaction.
4. **`database/migrations/004_rls_policies.sql`**
   - Enables Row Level Security on every table in `public` and installs least-privilege policies across all 18 tables.
5. **`database/migrations/005_stage3_workflows.sql`**
   - Adds 3 additive columns to `public.relief_requests` (`idempotency_key` with unique partial index per beneficiary, `household_summary` JSONB, and `review_reason`), creates `request_code_seq` (`REQ-000001`), seeds the 6 core active relief resources, and defines 4 atomic `SECURITY DEFINER` RPC functions (`submit_relief_request`, `add_provider_stock`, `review_relief_request`, `adjust_request_item_quantity`) executable exclusively by `service_role`.
6. **`database/migrations/006_stage4_allocation.sql`**
   - Adds Stage 4 workflow columns on `allocations`, `allocation_items`, `orders`, `order_contributors`, and `stock_transfers`, creates `ALC-`/`ORD-`/`TRF-` sequences, installs `trg_orders_validate_status_transition`, and defines 7 row-locked (`SELECT ... FOR UPDATE`) atomic RPCs (`calculate_proportional_allocations`, `confirm_allocation_and_create_order`, `cancel_pending_allocation`, `approve_order`, `confirm_transfer_handover`, `confirm_transfer_receipt`, `cancel_order_and_release_reservations`) executable exclusively by `service_role`.

### Verify Database Security & Constraints in Supabase
After running migrations `001` through `004`, run **`database/tests/stage2_rls_and_constraints.sql`** in the Supabase SQL Editor. It runs inside `BEGIN; ... ROLLBACK;` (leaving zero test rows behind) and verifies:
1. `available_quantity` equals `total_quantity - reserved_quantity`.
2. `reserved_quantity` cannot exceed `total_quantity`.
3. Duplicate `provider_code` is rejected.
4. Signup with `role = 'admin'` fails with an exception.
5. A beneficiary cannot read another beneficiary's row.
6. A user cannot change their own role.
7. A provider cannot update `inventory` directly.

---

## 4. Configure Google OAuth (Google Cloud + Supabase)

### Step A — Google Cloud Console
1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create a project.
2. Go to **APIs & Services → OAuth consent screen**: choose **External**, set App Name to `RELIEFWEAVE`, and add scopes `userinfo.email`, `userinfo.profile`, and `openid`.
3. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID** (**Web application**):
   - **Authorized JavaScript origins**: `http://localhost:3000`, `https://your-app.vercel.app`
   - **Authorized redirect URIs**: `https://<YOUR_SUPABASE_PROJECT_REF>.supabase.co/auth/v1/callback`
4. Copy the **Client ID** and **Client Secret**.

### Step B — Supabase Dashboard
1. Open **Authentication → Providers → Google**, toggle **Enable Sign in with Google** ON, paste the Client ID and Client Secret, and click **Save**.

---

## 5. Create the First Administrator Account

Public registration never allows creating an `admin` account. To provision your first administrator:

1. Create the user account first (either register via RELIEFWEAVE as a Provider/Beneficiary using the administrator's email, or create the user in Supabase **Authentication → Users** with `{"full_name": "RELIEFWEAVE Administrator", "role": "provider"}` in user metadata and confirm the email).
2. Open `database/seed/create_first_admin.sql` and replace `admin@reliefweave.org` with the administrator's email address.
3. Run the script in **Supabase SQL Editor**.

---

## 6. Deploy to Vercel

1. Push this repository to GitHub, GitLab, or Bitbucket and import it into [Vercel](https://vercel.com/).
2. In **Project Settings → Environment Variables**, configure:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (Sensitive — server only)
   - `APP_URL` (your production `https://your-app.vercel.app` domain)
3. Deploy, then add your live `/auth/callback` and `/reset-password` URLs to Supabase **Authentication → URL Configuration** and Google Cloud OAuth settings.

---

## Automated Test Results

Run locally via `npm test`, `npm run lint`, and `npm run build`:

| Suite | File | Result |
| :--- | :--- | :--- |
| Registration validation (Zod, admin rejection, postal codes, coordinates) | `tests/unit/registrationValidation.test.ts` | **10 / 10 passed** |
| Stage 3 request, quantity, review decision, and adjustment validation | `tests/unit/stage3Validation.test.ts` | **12 / 12 passed** |
| Stage 4 largest remainder math, rounding edge cases, zero stock, invalid demand, transitions | `tests/unit/stage4AllocationMath.test.ts` | **7 / 7 passed** |
| Role validation & route access control | `tests/unit/roles.test.ts` | **8 / 8 passed** |
| Theme preference & resolution logic | `tests/unit/theme.test.ts` | **5 / 5 passed** |
| Client Supabase env validation | `tests/unit/env.test.ts` | **3 / 3 passed** |
| Stage 1–2 serverless API handlers | `tests/integration/apiHandlers.test.ts` | **10 / 10 passed** |
| Stage 3 workflows (duplicate submission, provider/beneficiary isolation, admin reject reason, RBAC) | `tests/integration/stage3Workflows.test.ts` | **6 / 6 passed** |
| Stage 4 workflows (double allocation, partial handover, duplicate confirmation, cancellation release, RBAC) | `tests/integration/stage4Workflows.test.ts` | **5 / 5 passed** |
| SQL migration & RLS policy structural checks (`002`–`006`) | `tests/integration/schemaAndPolicies.test.ts` | **8 / 8 passed** |
| **Total Automated Vitest Suite** | **10 files** | **74 / 74 passed** |
| TypeScript strict check (`tsc --noEmit`) | All `src`, `api`, `tests`, `server.ts` | **Passed (0 errors)** |
| Vite production build (`npm run build`) | Client bundle | **Passed** |
| Live PostgreSQL RLS & constraint suite | `database/tests/stage2_rls_and_constraints.sql` | **Manual execution required in Supabase SQL Editor** (requires live Supabase project) |

---

## External Configuration Still Required

- Provision a Supabase project and configure `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in `.env` or Vercel.
- Run migrations `001` → `002` → `003` → `004` → `005` → `006` in order in the Supabase SQL Editor.
- Run `database/tests/stage2_rls_and_constraints.sql` in the Supabase SQL Editor to verify live RLS and PostgreSQL constraints.
- Configure Supabase Auth URLs, Google Cloud OAuth credentials, and provision the first administrator via `database/seed/create_first_admin.sql`.
