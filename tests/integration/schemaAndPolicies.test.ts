import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(process.cwd());

function readSql(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

describe('Stage 2 SQL migrations and RLS structural verification', () => {
  const migration002 = readSql('database/migrations/002_core_schema.sql');
  const migration003 = readSql('database/migrations/003_registration_and_roles.sql');
  const migration004 = readSql('database/migrations/004_rls_policies.sql');
  const sqlTests = readSql('database/tests/stage2_rls_and_constraints.sql');

  const ALL_PUBLIC_TABLES = [
    'profiles',
    'providers',
    'beneficiaries',
    'family_members',
    'resources',
    'inventory',
    'inventory_transactions',
    'relief_requests',
    'request_items',
    'allocations',
    'allocation_items',
    'orders',
    'order_contributors',
    'stock_transfers',
    'deliveries',
    'delivery_events',
    'notifications',
    'audit_logs',
  ] as const;

  it('002_core_schema.sql creates all required Stage 2 and Stages 4-5 tables idempotently', () => {
    for (const table of ALL_PUBLIC_TABLES.filter((t) => t !== 'profiles')) {
      expect(migration002).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
    }
  });

  it('002_core_schema.sql enforces generated available_quantity and inventory quantity invariants', () => {
    expect(migration002).toContain(
      'available_quantity INTEGER GENERATED ALWAYS AS (total_quantity - reserved_quantity) STORED'
    );
    expect(migration002).toContain('CHECK (reserved_quantity <= total_quantity)');
    expect(migration002).toContain('UNIQUE (provider_id, resource_id)');
  });

  it('002_core_schema.sql makes inventory_transactions append-only', () => {
    expect(migration002).toContain('REVOKE UPDATE, DELETE ON public.inventory_transactions FROM authenticated');
    expect(migration002).toContain('trg_inventory_transactions_append_only');
  });

  it('003_registration_and_roles.sql defines sequential PRV/BEN codes, safe is_admin(), and role-change trigger guard', () => {
    expect(migration003).toContain('CREATE SEQUENCE IF NOT EXISTS public.provider_code_seq');
    expect(migration003).toContain('CREATE SEQUENCE IF NOT EXISTS public.beneficiary_code_seq');
    expect(migration003).toContain("'PRV-' || lpad(nextval('public.provider_code_seq')::text, 6, '0')");
    expect(migration003).toContain("'BEN-' || lpad(nextval('public.beneficiary_code_seq')::text, 6, '0')");
    expect(migration003).toMatch(/CREATE OR REPLACE FUNCTION public\.is_admin\(\)[\s\S]*SECURITY DEFINER[\s\S]*SET search_path = public/);
    expect(migration003).toContain('trg_profiles_prevent_role_or_status_change');
    expect(migration003).toContain("IF v_requested_role = 'admin' THEN");
    expect(migration003.match(/ON CONFLICT \(user_id\) DO UPDATE SET/g)?.length).toBe(2);
    expect(migration003).toContain('trg_profiles_ensure_linked_role_record');
  });

  it('004_rls_policies.sql enables RLS on every public schema table and protects inventory writes', () => {
    for (const table of ALL_PUBLIC_TABLES) {
      expect(migration004).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    }

    // Inventory updates/inserts must be restricted to admins (never providers)
    expect(migration004).toContain('CREATE POLICY "inventory_select_own_provider"');
    expect(migration004).not.toContain('inventory_update_own_provider');
    expect(migration004).toContain('REVOKE INSERT, UPDATE, DELETE ON public.inventory_transactions FROM authenticated;');
  });

  it('database/tests/stage2_rls_and_constraints.sql is repeatable and covers all 7 required live PostgreSQL assertions', () => {
    expect(sqlTests).toContain("WHERE email LIKE 'test-%@reliefweave.test'");
    expect(sqlTests).toContain('gen_random_uuid()');
    expect(sqlTests).toContain('BEGIN;');
    expect(sqlTests).toContain('PASS [1/7]');
    expect(sqlTests).toContain('PASS [2/7]');
    expect(sqlTests).toContain('PASS [3/7]');
    expect(sqlTests).toContain('PASS [4/7]');
    expect(sqlTests).toContain('PASS [5/7]');
    expect(sqlTests).toContain('PASS [6/7]');
    expect(sqlTests).toContain('PASS [7/7]');
    expect(sqlTests).toContain('SUMMARY: %/% Stage 2 database security and constraint tests passed.');
    expect(sqlTests).toContain('ROLLBACK;');
  });

  it('005_stage3_workflows.sql defines idempotency guard, REQ sequence, 6 core resources, and service_role-only atomic RPCs', () => {
    const migration005 = readSql('database/migrations/005_stage3_workflows.sql');
    expect(migration005).toContain('uq_relief_requests_beneficiary_idempotency');
    expect(migration005).toContain('CREATE SEQUENCE IF NOT EXISTS public.request_code_seq');
    expect(migration005).toContain("'REQ-' || lpad(nextval('public.request_code_seq')::text, 6, '0')");
    for (const code of ['RES-FOOD', 'RES-WATER', 'RES-BLANKET', 'RES-HYGIENE', 'RES-INFANT', 'RES-ELDERLY']) {
      expect(migration005).toContain(`'${code}'`);
    }
    expect(migration005).toContain('CREATE OR REPLACE FUNCTION public.submit_relief_request');
    expect(migration005).toContain('CREATE OR REPLACE FUNCTION public.add_provider_stock');
    expect(migration005).toContain('CREATE OR REPLACE FUNCTION public.review_relief_request');
    expect(migration005).toContain('CREATE OR REPLACE FUNCTION public.adjust_request_item_quantity');
    expect(migration005).toContain('GRANT EXECUTE ON FUNCTION public.submit_relief_request');
    expect(migration005).toContain('TO service_role;');
  });

  it('006_stage4_allocation.sql defines row-locked proportional allocation, order transition trigger, handover/receipt, and cancellation release RPCs', () => {
    const migration006 = readSql('database/migrations/006_stage4_allocation.sql');
    expect(migration006).toContain('uq_allocations_one_pending_per_request');
    expect(migration006).toContain('trg_orders_validate_status_transition');
    expect(migration006).toContain('FOR UPDATE');
    expect(migration006).toContain('CREATE OR REPLACE FUNCTION public.calculate_proportional_allocations');
    expect(migration006).toContain('CREATE OR REPLACE FUNCTION public.confirm_allocation_and_create_order');
    expect(migration006).toContain('CREATE OR REPLACE FUNCTION public.approve_order');
    expect(migration006).toContain('CREATE OR REPLACE FUNCTION public.confirm_transfer_handover');
    expect(migration006).toContain('CREATE OR REPLACE FUNCTION public.confirm_transfer_receipt');
    expect(migration006).toContain('CREATE OR REPLACE FUNCTION public.cancel_order_and_release_reservations');
    expect(migration006).toContain('tmp_stage4_provider_split');
    expect(migration006).toContain('v_prov_remainder_slots');
    expect(migration006).toContain('v_req_assigned_total <> v_effective_stock');
    expect(migration006).toContain('v_prov_assigned_total <> v_need');
    expect(migration006).toContain('v_resource_inserted_total <> v_effective_stock');
    expect(migration006).toContain("'reservation'");
    expect(migration006).toContain("'handover_out'");
    expect(migration006).toContain("'receipt_in'");
    expect(migration006).toContain("'release'");
    expect(migration006).toContain('TO service_role;');
  });

  it('006_stage4_allocation.sql includes an aliased, explicit WHERE clause on every standalone UPDATE statement (pg_safeupdate & PL/pgSQL scope safe)', () => {
    const migration006 = readSql('database/migrations/006_stage4_allocation.sql');
    expect(migration006.toLowerCase()).not.toContain('safeupdate');
    expect(migration006).not.toMatch(/tmp_stage4_calc[\s\S]{0,120}\bbatch_id\b/);

    const updateStatements = migration006.match(/^\s*UPDATE\s+[\s\S]*?;/gm) ?? [];
    expect(updateStatements.length).toBeGreaterThanOrEqual(30);

    for (const stmt of updateStatements) {
      const aliasMatch = stmt.match(/^\s*UPDATE\s+[\w.]+\s+AS\s+(\w+)\b/i);
      expect(aliasMatch, `UPDATE statement missing table alias:\n${stmt}`).not.toBeNull();
      const alias = aliasMatch![1];
      const wherePart = stmt.split(/\bWHERE\b/i)[1];
      expect(wherePart, `UPDATE statement missing WHERE clause:\n${stmt}`).toBeDefined();
      expect(wherePart, `UPDATE WHERE clause must qualify columns with "${alias}.":\n${stmt}`).toContain(`${alias}.`);
    }
  });

  it('007_stage5_deliveries_notifications.sql defines delivery transitions, events, audit logs, notifications, and pg_safeupdate-safe aliased UPDATEs', () => {
    const migration007 = readSql('database/migrations/007_stage5_deliveries_notifications.sql');
    expect(migration007).toContain('CREATE SEQUENCE IF NOT EXISTS public.delivery_code_seq');
    expect(migration007).toContain("'DEL-' || lpad(nextval('public.delivery_code_seq')::text, 6, '0')");
    expect(migration007).toContain('trg_deliveries_validate_status_transition');
    expect(migration007).toContain('CREATE OR REPLACE FUNCTION public.create_order_delivery');
    expect(migration007).toContain('CREATE OR REPLACE FUNCTION public.advance_delivery_status');
    expect(migration007).toContain('CREATE OR REPLACE FUNCTION public.mark_notifications_read');
    expect(migration007).toContain("'dispatched'");
    expect(migration007).toContain("'out_for_delivery'");
    expect(migration007).toContain("'delivered'");
    expect(migration007).toContain("'completed'");
    expect(migration007).toContain("'delivery_out'");
    expect(migration007).toContain('INSERT INTO public.delivery_events');
    expect(migration007).toContain('INSERT INTO public.audit_logs');
    expect(migration007).toContain('INSERT INTO public.notifications');
    expect(migration007).toContain('TO service_role;');

    const updateStatements = migration007.match(/^\s*UPDATE\s+[\s\S]*?;/gm) ?? [];
    expect(updateStatements.length).toBeGreaterThanOrEqual(10);
    for (const stmt of updateStatements) {
      const aliasMatch = stmt.match(/^\s*UPDATE\s+[\w.]+\s+AS\s+(\w+)\b/i);
      expect(aliasMatch, `Stage 5 UPDATE missing table alias:\n${stmt}`).not.toBeNull();
      const alias = aliasMatch![1];
      const wherePart = stmt.split(/\bWHERE\b/i)[1];
      expect(wherePart, `Stage 5 UPDATE missing WHERE clause:\n${stmt}`).toBeDefined();
      expect(wherePart, `Stage 5 UPDATE WHERE must qualify "${alias}.":\n${stmt}`).toContain(`${alias}.`);
    }
  });
});

