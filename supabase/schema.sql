-- ============================================================================
-- Farm Manager — schéma Supabase
-- ----------------------------------------------------------------------------
-- Base vide et dédiée à Farm Manager (aucune table d'un autre projet).
-- Idempotent : peut être ré-exécuté sans erreur (create if not exists,
-- create or replace, drop policy if exists, publication vérifiée).
--
-- Exécution : Supabase > SQL Editor > coller ce fichier > Run.
-- ============================================================================

create extension if not exists pgcrypto;

-- ============================================================================
-- Profils et rôles
-- ----------------------------------------------------------------------------
-- Un profil par utilisateur Supabase Auth. Seul le rôle 'admin' accède
-- aux données (voir les politiques RLS plus bas).
-- ============================================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  role text not null default 'user' check (role in ('admin', 'user')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Vrai si l'utilisateur connecté a le rôle admin dans profiles.
-- Security definer : lit profiles même si la RLS la masquerait.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  )
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Garde-fou interne des fonctions atomiques : refuse les non-admins.
create or replace function public._assert_admin()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Accès réservé : compte administrateur requis.';
  end if;
end;
$$;

revoke all on function public._assert_admin() from public, anon;
grant execute on function public._assert_admin() to authenticated;

-- Prochaine échéance d'une récurrence de dépense (miroir de nextDueDate).
create or replace function public._next_due_date(p_date date, p_recurrence text)
returns date
language plpgsql
immutable
set search_path = public
as $$
begin
  if p_recurrence = 'semaine' then
    return p_date + 7;
  elsif p_recurrence = 'mois' then
    -- Même jour le mois suivant, borné au dernier jour du mois.
    return (p_date + interval '1 month')::date;
  end if;
  return null;
end;
$$;

revoke all on function public._next_due_date(date, text) from public, anon;
grant execute on function public._next_due_date(date, text) to authenticated;

-- ============================================================================
-- Tables métier
-- ----------------------------------------------------------------------------
-- Noms en snake_case, id uuid avec gen_random_uuid() par défaut
-- (les identifiants fournis à l'import sont conservés), created_at partout.
-- ============================================================================

-- Bandes (lots de pondeuses)
create table if not exists public.bands (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  breed text not null default '',
  egg_color text not null default 'blanc' check (egg_color in ('roux', 'blanc')),
  headcount integer,
  arrived_on date,
  status text not null default 'active' check (status in ('active', 'inactive')),
  caliber text check (caliber in ('petit', 'moyen', 'gros')),
  note text not null default '',
  created_at timestamptz not null default now()
);
-- La date d'arrivée est facultative dans l'application (comme en local).
alter table public.bands alter column arrived_on drop not null;
-- Nom de bande unique sans tenir compte de la casse.
create unique index if not exists bands_name_lower_key on public.bands (lower(name));

-- Historique des effectifs
create table if not exists public.headcount_changes (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references public.bands (id) on delete cascade,
  date date not null,
  headcount integer not null,
  reason text not null check (reason in ('arrivee', 'mortalite', 'vente', 'ajustement')),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Saisies de production
create table if not exists public.production_entries (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  band_id uuid not null references public.bands (id) on delete cascade,
  trays integer not null default 0,
  loose_eggs integer not null default 0,
  broken_eggs integer not null default 0,
  created_at timestamptz not null default now()
);

-- Mouvements d'œufs (signés : + entrées, - sorties)
create table if not exists public.egg_movements (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  band_id uuid not null references public.bands (id) on delete cascade,
  kind text not null check (kind in ('ponte', 'casse', 'vente', 'perte', 'don', 'ajustement', 'incubation')),
  eggs integer not null,
  note text not null default '',
  source_id uuid,
  created_at timestamptz not null default now()
);

-- Clients
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  type text not null default 'particulier' check (type in ('revendeur', 'boutique', 'particulier')),
  settlement text not null default 'enlevement' check (settlement in ('enlevement', 'fin_semaine', 'fin_mois')),
  archived boolean not null default false,
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Ventes
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  client_id uuid references public.clients (id) on delete set null,
  channel text not null default 'ferme' check (channel in ('ferme', 'boutique')),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Lignes de vente
create table if not exists public.sale_lines (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id) on delete cascade,
  band_id uuid not null references public.bands (id) on delete cascade,
  trays integer not null default 0,
  loose_eggs integer not null default 0,
  unit_price_fcfa integer not null,
  created_at timestamptz not null default now()
);

-- Paiements / encaissements clients
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients (id) on delete cascade,
  date date not null,
  amount_fcfa integer not null,
  method text not null default 'especes' check (method in ('especes', 'mobile', 'virement', 'autre')),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Répartition d'un encaissement sur les ventes
create table if not exists public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete cascade,
  sale_id uuid not null references public.sales (id) on delete cascade,
  amount_fcfa integer not null,
  created_at timestamptz not null default now()
);

-- Catégories de dépenses
create table if not exists public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- Dépenses
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  category_id uuid not null references public.expense_categories (id),
  amount_fcfa integer not null,
  note text not null default '',
  band_id uuid references public.bands (id) on delete set null,
  recurrence text not null default 'aucune' check (recurrence in ('aucune', 'semaine', 'mois')),
  next_due_on date,
  created_at timestamptz not null default now()
);

-- Mouvements de caisse
create table if not exists public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  kind text not null check (kind in ('apport_promoteur', 'remboursement', 'retrait', 'autre_entree', 'autre_sortie')),
  amount_fcfa integer not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Comptages physiques de caisse
create table if not exists public.cash_counts (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  counted_fcfa integer not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Événements de ferme
create table if not exists public.farm_events (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  band_id uuid references public.bands (id) on delete set null,
  title text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Changements de prix du plateau
create table if not exists public.price_changes (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references public.bands (id) on delete cascade,
  channel text not null check (channel in ('ferme', 'boutique')),
  price_fcfa integer not null,
  effective_from date not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Articles de stock (approvisionnements)
create table if not exists public.supply_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default 'autre' check (category in ('aliment', 'ingredient', 'provende', 'medicament', 'vaccin', 'materiel', 'autre')),
  unit text not null default 'unité',
  alert_threshold numeric,
  expiry_date date,
  note text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Mouvements de stock (approvisionnements, signés)
create table if not exists public.supply_movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.supply_items (id) on delete cascade,
  date date not null,
  qty numeric not null,
  kind text not null check (kind in ('entree', 'sortie', 'fabrication_entree', 'fabrication_sortie', 'perte', 'ajustement')),
  unit_cost numeric,
  band_id uuid references public.bands (id) on delete set null,
  expense_id uuid references public.expenses (id) on delete set null,
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Rappels
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  due_on date not null,
  done boolean not null default false,
  note text not null default '',
  recurrence text not null default 'aucune' check (recurrence in ('aucune', 'semaine', 'mois')),
  created_at timestamptz not null default now()
);

-- Incubations
create table if not exists public.incubations (
  id uuid primary key default gen_random_uuid(),
  band_id uuid references public.bands (id) on delete set null,
  started_on date not null,
  eggs_set integer not null,
  incubation_days integer not null,
  expected_hatch_on date not null,
  fertile_count integer,
  hatched_count integer,
  status text not null default 'en_cours' check (status in ('en_cours', 'terminee')),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Réglages : une seule ligne (id = 1)
create table if not exists public.app_settings (
  id smallint primary key default 1 check (id = 1),
  eggs_per_tray integer not null default 30,
  farm_name text not null default 'Ferme Avicole',
  incubation_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (id) values (1) on conflict (id) do nothing;

-- ============================================================================
-- Index (dates et clés étrangères)
-- ============================================================================

create index if not exists idx_headcount_changes_band on public.headcount_changes (band_id);
create index if not exists idx_headcount_changes_date on public.headcount_changes (date);
create index if not exists idx_production_entries_band on public.production_entries (band_id);
create index if not exists idx_production_entries_date on public.production_entries (date);
create index if not exists idx_egg_movements_band on public.egg_movements (band_id);
create index if not exists idx_egg_movements_date on public.egg_movements (date);
create index if not exists idx_egg_movements_source on public.egg_movements (source_id);
create index if not exists idx_clients_name on public.clients (name);
create index if not exists idx_sales_date on public.sales (date);
create index if not exists idx_sales_client on public.sales (client_id);
create index if not exists idx_sale_lines_sale on public.sale_lines (sale_id);
create index if not exists idx_sale_lines_band on public.sale_lines (band_id);
create index if not exists idx_payments_client on public.payments (client_id);
create index if not exists idx_payments_date on public.payments (date);
create index if not exists idx_payment_allocations_payment on public.payment_allocations (payment_id);
create index if not exists idx_payment_allocations_sale on public.payment_allocations (sale_id);
create index if not exists idx_expenses_date on public.expenses (date);
create index if not exists idx_expenses_category on public.expenses (category_id);
create index if not exists idx_expenses_due on public.expenses (next_due_on);
create index if not exists idx_cash_movements_date on public.cash_movements (date);
create index if not exists idx_cash_counts_date on public.cash_counts (date);
create index if not exists idx_farm_events_date on public.farm_events (date);
create index if not exists idx_farm_events_band on public.farm_events (band_id);
create index if not exists idx_price_changes_band on public.price_changes (band_id);
create index if not exists idx_price_changes_effective on public.price_changes (effective_from);
create index if not exists idx_supply_items_category on public.supply_items (category);
create index if not exists idx_supply_movements_item on public.supply_movements (item_id);
create index if not exists idx_supply_movements_date on public.supply_movements (date);
create index if not exists idx_reminders_due on public.reminders (due_on);
create index if not exists idx_incubations_status on public.incubations (status);
create index if not exists idx_incubations_hatch on public.incubations (expected_hatch_on);

-- ============================================================================
-- Row Level Security : tout est réservé aux admins authentifiés
-- ----------------------------------------------------------------------------
-- Une politique « pour tout » par table : lecture, insertion, modification
-- et suppression exigent un utilisateur connecté avec is_admin() vrai.
-- Aucun accès anonyme.
-- ============================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'bands', 'headcount_changes', 'production_entries',
    'egg_movements', 'clients', 'sales', 'sale_lines', 'payments',
    'payment_allocations', 'expense_categories', 'expenses',
    'cash_movements', 'cash_counts', 'farm_events', 'price_changes',
    'supply_items', 'supply_movements', 'reminders', 'incubations',
    'app_settings'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format(
      'create policy admin_all on public.%I for all to authenticated '
      || 'using (public.is_admin()) with check (public.is_admin())',
      t
    );
  end loop;
end $$;

-- ============================================================================
-- Fonctions atomiques (security definer, is_admin vérifié)
-- ----------------------------------------------------------------------------
-- Elles reproduisent exactement la logique du store local : mêmes calculs,
-- mêmes mouvements dérivés, mêmes messages d'erreur en français.
-- ============================================================================

-- Saisie de production : crée ou met à jour l'entrée et recrée les
-- mouvements d'œufs associés (ponte = sains + cassés, casse = - cassés).
create or replace function public.record_production(
  p_band_id uuid,
  p_date date,
  p_trays integer,
  p_loose_eggs integer,
  p_broken_eggs integer,
  p_entry_id uuid default null
)
returns public.production_entries
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ept integer;
  v_entry public.production_entries;
  v_sains integer;
  v_total integer;
begin
  perform public._assert_admin();
  select eggs_per_tray into v_ept from public.app_settings where id = 1;
  v_ept := coalesce(v_ept, 30);
  v_sains := p_trays * v_ept + p_loose_eggs;
  v_total := v_sains + p_broken_eggs;

  if p_entry_id is null then
    insert into public.production_entries (date, band_id, trays, loose_eggs, broken_eggs)
    values (p_date, p_band_id, p_trays, p_loose_eggs, p_broken_eggs)
    returning * into v_entry;
  else
    update public.production_entries
       set date = p_date,
           band_id = p_band_id,
           trays = p_trays,
           loose_eggs = p_loose_eggs,
           broken_eggs = p_broken_eggs
     where id = p_entry_id
    returning * into v_entry;
    if not found then
      raise exception 'Saisie de production introuvable';
    end if;
  end if;

  -- Recrée les mouvements liés à cette saisie (ponte + casse).
  delete from public.egg_movements
   where source_id = v_entry.id and kind in ('ponte', 'casse');
  if v_total > 0 then
    insert into public.egg_movements (date, band_id, kind, eggs, note, source_id)
    values (p_date, p_band_id, 'ponte', v_total, 'Production', v_entry.id);
  end if;
  if p_broken_eggs > 0 then
    insert into public.egg_movements (date, band_id, kind, eggs, note, source_id)
    values (p_date, p_band_id, 'casse', -p_broken_eggs, 'Œufs cassés', v_entry.id);
  end if;

  return v_entry;
end;
$$;

revoke all on function public.record_production(uuid, date, integer, integer, integer, uuid) from public, anon;
grant execute on function public.record_production(uuid, date, integer, integer, integer, uuid) to authenticated;

-- Création de vente : vente + lignes + mouvements « vente » + paiement
-- éventuel réparti sur la vente. p_lines : jsonb [{bandId,trays,looseEggs,unitPriceFcfa}].
create or replace function public.create_sale(
  p_date date,
  p_client_id uuid,
  p_channel text,
  p_note text,
  p_lines jsonb,
  p_payment jsonb default null
)
returns public.sales
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ept integer;
  v_sale public.sales;
  v_line jsonb;
  v_trays integer;
  v_loose integer;
  v_price integer;
  v_band uuid;
  v_qty integer;
  v_total integer := 0;
  v_pay_amount integer;
  v_payment_id uuid;
begin
  perform public._assert_admin();
  select eggs_per_tray into v_ept from public.app_settings where id = 1;
  v_ept := coalesce(v_ept, 30);

  insert into public.sales (date, client_id, channel, note)
  values (p_date, p_client_id, p_channel, p_note)
  returning * into v_sale;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_band := (v_line ->> 'bandId')::uuid;
    v_trays := (v_line ->> 'trays')::integer;
    v_loose := (v_line ->> 'looseEggs')::integer;
    v_price := (v_line ->> 'unitPriceFcfa')::integer;

    insert into public.sale_lines (sale_id, band_id, trays, loose_eggs, unit_price_fcfa)
    values (v_sale.id, v_band, v_trays, v_loose, v_price);

    v_qty := v_trays * v_ept + v_loose;
    if v_qty > 0 then
      insert into public.egg_movements (date, band_id, kind, eggs, note, source_id)
      values (p_date, v_band, 'vente', -v_qty, 'Vente', v_sale.id);
    end if;

    v_total := v_total + v_price * v_trays + round(v_price * v_loose::numeric / v_ept);
  end loop;

  if p_payment is not null then
    v_pay_amount := coalesce((p_payment ->> 'amountFcfa')::integer, 0);
    if v_pay_amount > 0 then
      insert into public.payments (client_id, date, amount_fcfa, method, note)
      values (
        p_client_id,
        p_date,
        v_pay_amount,
        coalesce(p_payment ->> 'method', 'especes'),
        coalesce(p_payment ->> 'note', '')
      )
      returning id into v_payment_id;
      insert into public.payment_allocations (payment_id, sale_id, amount_fcfa)
      values (v_payment_id, v_sale.id, least(v_pay_amount, v_total));
    end if;
  end if;

  return v_sale;
end;
$$;

revoke all on function public.create_sale(date, uuid, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.create_sale(date, uuid, text, text, jsonb, jsonb) to authenticated;

-- Modification de vente : remplace lignes et mouvements, supprime les
-- répartitions de la vente et les paiements orphelins.
create or replace function public.update_sale(
  p_sale_id uuid,
  p_date date,
  p_client_id uuid,
  p_channel text,
  p_note text,
  p_lines jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ept integer;
  v_line jsonb;
  v_trays integer;
  v_loose integer;
  v_price integer;
  v_band uuid;
  v_qty integer;
begin
  perform public._assert_admin();
  select eggs_per_tray into v_ept from public.app_settings where id = 1;
  v_ept := coalesce(v_ept, 30);

  update public.sales
     set date = p_date, client_id = p_client_id, channel = p_channel, note = p_note
   where id = p_sale_id;
  if not found then
    raise exception 'Vente introuvable';
  end if;

  delete from public.sale_lines where sale_id = p_sale_id;
  delete from public.egg_movements
   where source_id = p_sale_id and kind = 'vente';

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_band := (v_line ->> 'bandId')::uuid;
    v_trays := (v_line ->> 'trays')::integer;
    v_loose := (v_line ->> 'looseEggs')::integer;
    v_price := (v_line ->> 'unitPriceFcfa')::integer;

    insert into public.sale_lines (sale_id, band_id, trays, loose_eggs, unit_price_fcfa)
    values (p_sale_id, v_band, v_trays, v_loose, v_price);

    v_qty := v_trays * v_ept + v_loose;
    if v_qty > 0 then
      insert into public.egg_movements (date, band_id, kind, eggs, note, source_id)
      values (p_date, v_band, 'vente', -v_qty, 'Vente', p_sale_id);
    end if;
  end loop;

  -- Encaissements recalculés : on retire les répartitions de cette vente
  -- puis les paiements qui n'ont plus aucune répartition.
  delete from public.payment_allocations where sale_id = p_sale_id;
  delete from public.payments p
   where not exists (select 1 from public.payment_allocations pa where pa.payment_id = p.id);
end;
$$;

revoke all on function public.update_sale(uuid, date, uuid, text, text, jsonb) from public, anon;
grant execute on function public.update_sale(uuid, date, uuid, text, text, jsonb) to authenticated;

-- Suppression de vente : retire lignes, mouvements, répartitions et
-- paiements orphelins (les œufs reviennent en stock).
create or replace function public.delete_sale(p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public._assert_admin();
  delete from public.payment_allocations where sale_id = p_sale_id;
  delete from public.payments p
   where not exists (select 1 from public.payment_allocations pa where pa.payment_id = p.id);
  delete from public.egg_movements
   where source_id = p_sale_id and kind = 'vente';
  delete from public.sale_lines where sale_id = p_sale_id;
  delete from public.sales where id = p_sale_id;
end;
$$;

revoke all on function public.delete_sale(uuid) from public, anon;
grant execute on function public.delete_sale(uuid) to authenticated;

-- Encaissement client : répartit le montant sur les ventes impayées du
-- client, de la plus ancienne à la plus récente.
create or replace function public.receive_payment(
  p_client_id uuid,
  p_amount integer,
  p_date date,
  p_method text,
  p_note text
)
returns public.payments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ept integer;
  v_total integer;
  v_paid integer;
  v_balance integer;
  v_left integer;
  v_payment public.payments;
  v_sale record;
  v_rem integer;
  v_take integer;
begin
  perform public._assert_admin();
  select eggs_per_tray into v_ept from public.app_settings where id = 1;
  v_ept := coalesce(v_ept, 30);

  if not exists (select 1 from public.clients where id = p_client_id) then
    raise exception 'Client introuvable';
  end if;

  select coalesce(sum(
           sl.unit_price_fcfa * sl.trays
           + round(sl.unit_price_fcfa * sl.loose_eggs::numeric / v_ept)
         ), 0)
    into v_total
    from public.sales s
    join public.sale_lines sl on sl.sale_id = s.id
   where s.client_id = p_client_id;

  select coalesce(sum(pa.amount_fcfa), 0)
    into v_paid
    from public.payment_allocations pa
    join public.sales s on s.id = pa.sale_id
   where s.client_id = p_client_id;

  v_balance := greatest(v_total - v_paid, 0);
  if p_amount <= 0 or p_amount > v_balance then
    raise exception 'Montant supérieur au solde du client';
  end if;

  insert into public.payments (client_id, date, amount_fcfa, method, note)
  values (p_client_id, p_date, p_amount, p_method, p_note)
  returning * into v_payment;

  v_left := p_amount;
  for v_sale in
    select s.id,
           s.date,
           coalesce(sum(
             sl.unit_price_fcfa * sl.trays
             + round(sl.unit_price_fcfa * sl.loose_eggs::numeric / v_ept)
           ), 0) as total,
           coalesce((
             select sum(pa.amount_fcfa)
               from public.payment_allocations pa
              where pa.sale_id = s.id
           ), 0) as paid
      from public.sales s
      left join public.sale_lines sl on sl.sale_id = s.id
     where s.client_id = p_client_id
     group by s.id, s.date
     order by s.date, s.id
  loop
    exit when v_left <= 0;
    v_rem := v_sale.total - v_sale.paid;
    if v_rem > 0 then
      v_take := least(v_rem, v_left);
      insert into public.payment_allocations (payment_id, sale_id, amount_fcfa)
      values (v_payment.id, v_sale.id, v_take);
      v_left := v_left - v_take;
    end if;
  end loop;

  return v_payment;
end;
$$;

revoke all on function public.receive_payment(uuid, integer, date, text, text) from public, anon;
grant execute on function public.receive_payment(uuid, integer, date, text, text) to authenticated;

-- Dépense : calcule next_due_on pour les récurrences.
create or replace function public.record_expense(
  p_date date,
  p_category_id uuid,
  p_amount integer,
  p_note text,
  p_band_id uuid,
  p_recurrence text
)
returns public.expenses
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expense public.expenses;
begin
  perform public._assert_admin();
  insert into public.expenses (date, category_id, amount_fcfa, note, band_id, recurrence, next_due_on)
  values (
    p_date, p_category_id, p_amount, p_note, p_band_id, p_recurrence,
    public._next_due_date(p_date, p_recurrence)
  )
  returning * into v_expense;
  return v_expense;
end;
$$;

revoke all on function public.record_expense(date, uuid, integer, text, uuid, text) from public, anon;
grant execute on function public.record_expense(date, uuid, integer, text, uuid, text) to authenticated;

-- « Enregistrer cette dépense » depuis une échéance : crée la dépense et
-- avance l'échéance de la dépense source.
create or replace function public.post_due_expense(
  p_source_id uuid,
  p_date date,
  p_amount integer
)
returns public.expenses
language plpgsql
security definer
set search_path = public
as $$
declare
  v_src public.expenses;
  v_expense public.expenses;
begin
  perform public._assert_admin();
  select * into v_src from public.expenses where id = p_source_id;
  if not found or v_src.next_due_on is null then
    raise exception 'Échéance introuvable';
  end if;

  insert into public.expenses (date, category_id, amount_fcfa, note, band_id, recurrence, next_due_on)
  values (p_date, v_src.category_id, p_amount, v_src.note, v_src.band_id, v_src.recurrence, null)
  returning * into v_expense;

  update public.expenses
     set next_due_on = public._next_due_date(next_due_on, recurrence)
   where id = p_source_id;

  return v_expense;
end;
$$;

revoke all on function public.post_due_expense(uuid, date, integer) from public, anon;
grant execute on function public.post_due_expense(uuid, date, integer) to authenticated;

-- Entrée de stock d'approvisionnement ; dépense liée éventuelle.
create or replace function public.record_supply_entry(
  p_item_id uuid,
  p_qty numeric,
  p_date date,
  p_unit_cost numeric,
  p_note text,
  p_expense jsonb default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expense_id uuid;
  v_amount integer;
begin
  perform public._assert_admin();
  if p_qty is null or p_qty <= 0 then
    raise exception 'Quantité invalide';
  end if;
  if not exists (select 1 from public.supply_items where id = p_item_id) then
    raise exception 'Article introuvable';
  end if;

  if p_expense is not null then
    v_amount := coalesce(round((p_expense ->> 'amountFcfa')::numeric), 0)::integer;
    if v_amount <= 0 then
      raise exception 'Montant de dépense invalide';
    end if;
    insert into public.expenses (date, category_id, amount_fcfa, note, band_id, recurrence, next_due_on)
    values (
      p_date,
      (p_expense ->> 'categoryId')::uuid,
      v_amount,
      coalesce(p_expense ->> 'note', ''),
      null,
      'aucune',
      null
    )
    returning id into v_expense_id;
  end if;

  insert into public.supply_movements (item_id, date, qty, kind, unit_cost, band_id, expense_id, note)
  values (p_item_id, p_date, p_qty, 'entree', p_unit_cost, null, v_expense_id, p_note);
end;
$$;

revoke all on function public.record_supply_entry(uuid, numeric, date, numeric, text, jsonb) from public, anon;
grant execute on function public.record_supply_entry(uuid, numeric, date, numeric, text, jsonb) to authenticated;

-- Sortie / perte / ajustement d'approvisionnement ; stock vérifié.
create or replace function public.record_supply_exit(
  p_item_id uuid,
  p_qty numeric,
  p_kind text,
  p_date date,
  p_band_id uuid,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stock numeric;
begin
  perform public._assert_admin();
  if p_qty is null or p_qty <= 0 then
    raise exception 'Quantité invalide';
  end if;
  if p_kind = 'ajustement' and coalesce(btrim(p_note), '') = '' then
    raise exception 'Une note est obligatoire pour un ajustement.';
  end if;

  select coalesce(sum(qty), 0) into v_stock
    from public.supply_movements
   where item_id = p_item_id;

  if p_qty > v_stock then
    raise exception 'Stock insuffisant : il reste %.', v_stock;
  end if;

  insert into public.supply_movements (item_id, date, qty, kind, unit_cost, band_id, expense_id, note)
  values (p_item_id, p_date, -p_qty, p_kind, null, p_band_id, null, p_note);
end;
$$;

revoke all on function public.record_supply_exit(uuid, numeric, text, date, uuid, text) from public, anon;
grant execute on function public.record_supply_exit(uuid, numeric, text, date, uuid, text) to authenticated;

-- Fabrication de provende : entrée produit + sorties ingrédients.
create or replace function public.record_fabrication(
  p_product_item_id uuid,
  p_qty numeric,
  p_date date,
  p_lines jsonb,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product public.supply_items;
  v_line jsonb;
  v_item_id uuid;
  v_qty numeric;
  v_stock numeric;
  v_name text;
begin
  perform public._assert_admin();
  if p_qty is null or p_qty <= 0 then
    raise exception 'Quantité invalide';
  end if;

  select * into v_product from public.supply_items where id = p_product_item_id;
  if not found or v_product.category <> 'provende' then
    raise exception 'Choisissez un article de catégorie « provende ».';
  end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then
    raise exception 'Ajoutez au moins un ingrédient.';
  end if;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_item_id := (v_line ->> 'itemId')::uuid;
    v_qty := (v_line ->> 'qty')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Quantité d’ingrédient invalide';
    end if;
    select coalesce(sum(qty), 0) into v_stock
      from public.supply_movements
     where item_id = v_item_id;
    if v_qty > v_stock then
      select name into v_name from public.supply_items where id = v_item_id;
      raise exception 'Stock insuffisant pour % : il reste %.', coalesce(v_name, 'Ingrédient'), v_stock;
    end if;
  end loop;

  insert into public.supply_movements (item_id, date, qty, kind, unit_cost, band_id, expense_id, note)
  values (p_product_item_id, p_date, p_qty, 'fabrication_entree', null, null, null, p_note);

  for v_line in select value from jsonb_array_elements(p_lines) loop
    insert into public.supply_movements (item_id, date, qty, kind, unit_cost, band_id, expense_id, note)
    values (
      (v_line ->> 'itemId')::uuid,
      p_date,
      -((v_line ->> 'qty')::numeric),
      'fabrication_sortie',
      null,
      null,
      null,
      p_note
    );
  end loop;
end;
$$;

revoke all on function public.record_fabrication(uuid, numeric, date, jsonb, text) from public, anon;
grant execute on function public.record_fabrication(uuid, numeric, date, jsonb, text) to authenticated;

-- Mise en incubation : incubation + mouvement d'œufs « incubation ».
create or replace function public.start_incubation(
  p_band_id uuid,
  p_eggs_set integer,
  p_started_on date,
  p_incubation_days integer,
  p_note text
)
returns public.incubations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_band public.bands;
  v_stock integer;
  v_inc public.incubations;
begin
  perform public._assert_admin();
  if p_eggs_set is null or p_eggs_set <= 0 then
    raise exception 'Nombre d’œufs invalide';
  end if;
  if p_incubation_days is null or p_incubation_days <= 0 then
    raise exception 'Durée d’incubation invalide';
  end if;

  select * into v_band from public.bands where id = p_band_id;
  if not found then
    raise exception 'Bande introuvable';
  end if;

  select coalesce(sum(eggs), 0) into v_stock
    from public.egg_movements
   where band_id = p_band_id;
  if p_eggs_set > v_stock then
    raise exception 'Stock insuffisant : il reste % œufs pour %.', v_stock, v_band.name;
  end if;

  insert into public.incubations (
    band_id, started_on, eggs_set, incubation_days, expected_hatch_on,
    fertile_count, hatched_count, status, note
  )
  values (
    p_band_id, p_started_on, p_eggs_set, p_incubation_days,
    p_started_on + p_incubation_days, null, null, 'en_cours', p_note
  )
  returning * into v_inc;

  insert into public.egg_movements (date, band_id, kind, eggs, note, source_id)
  values (
    p_started_on, p_band_id, 'incubation', -p_eggs_set,
    'Mise en incubation (' || p_eggs_set || ' œufs)', v_inc.id
  );

  return v_inc;
end;
$$;

revoke all on function public.start_incubation(uuid, integer, date, integer, text) from public, anon;
grant execute on function public.start_incubation(uuid, integer, date, integer, text) to authenticated;

-- Fin d'incubation : mirage/éclosion, bande de poussins éventuelle.
create or replace function public.finish_incubation(
  p_incubation_id uuid,
  p_fertile_count integer default null,
  p_hatched_count integer default null,
  p_hatch_on date default null,
  p_band_name text default null,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inc public.incubations;
  v_band_id uuid;
  v_arrived date;
begin
  perform public._assert_admin();
  select * into v_inc from public.incubations where id = p_incubation_id;
  if not found then
    raise exception 'Incubation introuvable';
  end if;

  if p_fertile_count is not null then
    if p_fertile_count < 0 or p_fertile_count > v_inc.eggs_set then
      raise exception 'Nombre de fertiles invalide';
    end if;
    v_inc.fertile_count := p_fertile_count;
  end if;
  if p_hatched_count is not null then
    if p_hatched_count < 0 then
      raise exception 'Nombre d’éclos invalide';
    end if;
    v_inc.hatched_count := p_hatched_count;
    v_inc.status := 'terminee';
  end if;
  if p_hatch_on is not null then
    v_inc.expected_hatch_on := p_hatch_on;
  end if;
  if p_note is not null then
    v_inc.note := p_note;
  end if;

  -- Bande de poussins : créée seulement si un nom est fourni et qu'il y a
  -- un effectif d'éclos.
  if p_band_name is not null and btrim(p_band_name) <> '' and v_inc.hatched_count is not null then
    v_arrived := coalesce(p_hatch_on, v_inc.expected_hatch_on);
    insert into public.bands (name, breed, egg_color, headcount, arrived_on, status)
    values (btrim(p_band_name), '', 'blanc', v_inc.hatched_count, v_arrived, 'active')
    returning id into v_band_id;
    insert into public.headcount_changes (band_id, date, headcount, reason, note)
    values (v_band_id, v_arrived, v_inc.hatched_count, 'arrivee', 'Éclosion');
  end if;

  update public.incubations
     set fertile_count = v_inc.fertile_count,
         hatched_count = v_inc.hatched_count,
         status = v_inc.status,
         expected_hatch_on = v_inc.expected_hatch_on,
         note = v_inc.note
   where id = p_incubation_id;
end;
$$;

revoke all on function public.finish_incubation(uuid, integer, integer, date, text, text) from public, anon;
grant execute on function public.finish_incubation(uuid, integer, integer, date, text, text) to authenticated;

-- ============================================================================
-- Realtime : publication de toutes les tables métier (idempotent)
-- ----------------------------------------------------------------------------
-- Le client s'abonne à postgres_changes ; le repli est le rechargement
-- périodique côté application si le canal tombe.
-- ============================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'bands', 'headcount_changes', 'production_entries', 'egg_movements',
    'clients', 'sales', 'sale_lines', 'payments', 'payment_allocations',
    'expense_categories', 'expenses', 'cash_movements', 'cash_counts',
    'farm_events', 'price_changes', 'supply_items', 'supply_movements',
    'reminders', 'incubations', 'app_settings'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';

-- ============================================================================
-- Administration : donner le rôle admin à un utilisateur par son e-mail
-- ----------------------------------------------------------------------------
-- Après la connexion du premier compte (Supabase Auth > Users > Add user),
-- exécutez par exemple :
--
--   insert into public.profiles (id, display_name, role)
--   select id, split_part(email, '@', 1), 'admin'
--     from auth.users
--    where email = 'admin@exemple.com'
--   on conflict (id) do update set role = 'admin';
--
-- Sans profil admin, l'application affiche « Accès réservé ».
-- ============================================================================
