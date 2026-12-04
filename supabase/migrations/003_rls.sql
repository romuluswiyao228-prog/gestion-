-- ============================================================================
-- 003_rls.sql — Sécurité au niveau des lignes (RLS) sur toutes les tables
-- ----------------------------------------------------------------------------
-- Active la RLS sur l'ensemble des 21 tables, retire tout privilège au rôle
-- anonyme et réserve lecture, insertion, modification et suppression aux
-- utilisateurs authentifiés vérifiant public.is_admin(). Idempotent.
-- ============================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles',
    'app_settings',
    'bands',
    'headcount_changes',
    'production_entries',
    'egg_movements',
    'clients',
    'sales',
    'sale_lines',
    'payments',
    'payment_allocations',
    'expense_categories',
    'expenses',
    'cash_movements',
    'cash_counts',
    'farm_events',
    'price_changes',
    'supply_items',
    'supply_movements',
    'reminders',
    'incubations'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);
    execute format(
      'grant select, insert, update, delete on table public.%I to authenticated',
      t
    );

    -- Supprime l'éventuelle politique unifiée précédente avant recréation.
    execute format('drop policy if exists admin_all on public.%I', t);

    execute format('drop policy if exists admin_select on public.%I', t);
    execute format(
      'create policy admin_select on public.%I for select to authenticated '
      || 'using (public.is_admin())',
      t
    );

    execute format('drop policy if exists admin_insert on public.%I', t);
    execute format(
      'create policy admin_insert on public.%I for insert to authenticated '
      || 'with check (public.is_admin())',
      t
    );

    execute format('drop policy if exists admin_update on public.%I', t);
    execute format(
      'create policy admin_update on public.%I for update to authenticated '
      || 'using (public.is_admin()) with check (public.is_admin())',
      t
    );

    execute format('drop policy if exists admin_delete on public.%I', t);
    execute format(
      'create policy admin_delete on public.%I for delete to authenticated '
      || 'using (public.is_admin())',
      t
    );
  end loop;
end $$;
