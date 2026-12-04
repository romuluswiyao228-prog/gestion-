-- ============================================================================
-- 005_realtime.sql — Publication Realtime et rechargement du schéma PostgREST
-- ----------------------------------------------------------------------------
-- Ajoute toutes les tables de l'application à la publication supabase_realtime
-- de manière idempotente, puis force PostgREST à recharger le cache de schéma.
-- ============================================================================

do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array[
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
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';
