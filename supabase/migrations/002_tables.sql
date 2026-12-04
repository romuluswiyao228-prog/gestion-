-- ============================================================================
-- 002_tables.sql — Tables métier, contraintes et index
-- ----------------------------------------------------------------------------
-- Correspond exactement aux types de src/data/types.ts et aux collections
-- de DataStore (src/data/store.ts). Fichier idempotent.
-- ============================================================================

-- Bandes (lots de pondeuses)
create table if not exists public.bands (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  breed text not null default '',
  egg_color text not null default 'blanc' check (egg_color in ('roux', 'blanc')),
  headcount integer check (headcount is null or headcount >= 0),
  arrived_on date not null,
  status text not null default 'active' check (status in ('active', 'inactive')),
  caliber text check (caliber is null or caliber in ('petit', 'moyen', 'gros')),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Unicité du nom de bande sans tenir compte de la casse.
create unique index if not exists bands_name_lower_key
  on public.bands (lower(name));

-- Historique des changements d'effectif d'une bande
create table if not exists public.headcount_changes (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references public.bands (id) on delete cascade,
  date date not null,
  headcount integer not null check (headcount >= 0),
  reason text not null check (reason in ('arrivee', 'mortalite', 'vente', 'ajustement')),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Saisies de production journalières
create table if not exists public.production_entries (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  band_id uuid not null references public.bands (id) on delete cascade,
  trays integer not null default 0 check (trays >= 0),
  loose_eggs integer not null default 0 check (loose_eggs >= 0),
  broken_eggs integer not null default 0 check (broken_eggs >= 0),
  created_at timestamptz not null default now()
);

-- Mouvements d'œufs (signés : positif = entrée, négatif = sortie)
create table if not exists public.egg_movements (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  band_id uuid not null references public.bands (id) on delete cascade,
  kind text not null check (
    kind in ('ponte', 'casse', 'vente', 'perte', 'don', 'ajustement', 'incubation')
  ),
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
  type text not null default 'particulier' check (
    type in ('revendeur', 'boutique', 'particulier')
  ),
  settlement text not null default 'enlevement' check (
    settlement in ('enlevement', 'fin_semaine', 'fin_mois')
  ),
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
  trays integer not null default 0 check (trays >= 0),
  loose_eggs integer not null default 0 check (loose_eggs >= 0),
  unit_price_fcfa integer not null check (unit_price_fcfa >= 0),
  created_at timestamptz not null default now()
);

-- Encaissements / paiements clients (client_id null pour client de passage)
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients (id) on delete cascade,
  date date not null,
  amount_fcfa integer not null check (amount_fcfa > 0),
  method text not null default 'especes' check (
    method in ('especes', 'mobile', 'virement', 'autre')
  ),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Répartition d'un paiement sur les ventes
create table if not exists public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete cascade,
  sale_id uuid not null references public.sales (id) on delete cascade,
  amount_fcfa integer not null check (amount_fcfa > 0),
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
  amount_fcfa integer not null check (amount_fcfa > 0),
  note text not null default '',
  band_id uuid references public.bands (id) on delete set null,
  recurrence text not null default 'aucune' check (
    recurrence in ('aucune', 'semaine', 'mois')
  ),
  next_due_on date,
  created_at timestamptz not null default now()
);

-- Mouvements de caisse
create table if not exists public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  kind text not null check (
    kind in ('apport_promoteur', 'remboursement', 'retrait', 'autre_entree', 'autre_sortie')
  ),
  amount_fcfa integer not null check (amount_fcfa > 0),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Comptages physiques de la caisse
create table if not exists public.cash_counts (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  counted_fcfa integer not null check (counted_fcfa >= 0),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Événements de la ferme
create table if not exists public.farm_events (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  band_id uuid references public.bands (id) on delete set null,
  title text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Changements de prix du plateau par bande et canal
create table if not exists public.price_changes (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references public.bands (id) on delete cascade,
  channel text not null check (channel in ('ferme', 'boutique')),
  price_fcfa integer not null check (price_fcfa > 0),
  effective_from date not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Articles d'approvisionnement et de stock
create table if not exists public.supply_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default 'autre' check (
    category in ('aliment', 'ingredient', 'provende', 'medicament', 'vaccin', 'materiel', 'autre')
  ),
  unit text not null default 'unité',
  alert_threshold numeric check (alert_threshold is null or alert_threshold >= 0),
  expiry_date date,
  note text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Mouvements de stock d'approvisionnement (signés : + entrées, - sorties)
create table if not exists public.supply_movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.supply_items (id) on delete cascade,
  date date not null,
  qty numeric not null,
  kind text not null check (
    kind in ('entree', 'sortie', 'fabrication_entree', 'fabrication_sortie', 'perte', 'ajustement')
  ),
  unit_cost numeric check (unit_cost is null or unit_cost >= 0),
  band_id uuid references public.bands (id) on delete set null,
  expense_id uuid references public.expenses (id) on delete set null,
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Rappels et tâches récurrentes
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  due_on date not null,
  done boolean not null default false,
  note text not null default '',
  recurrence text not null default 'aucune' check (
    recurrence in ('aucune', 'semaine', 'mois')
  ),
  created_at timestamptz not null default now()
);

-- Incubations d'œufs
create table if not exists public.incubations (
  id uuid primary key default gen_random_uuid(),
  band_id uuid references public.bands (id) on delete set null,
  started_on date not null,
  eggs_set integer not null check (eggs_set > 0),
  incubation_days integer not null check (incubation_days > 0),
  expected_hatch_on date not null,
  fertile_count integer check (
    fertile_count is null or (fertile_count >= 0 and fertile_count <= eggs_set)
  ),
  hatched_count integer check (hatched_count is null or hatched_count >= 0),
  status text not null default 'en_cours' check (status in ('en_cours', 'terminee')),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- ============================================================================
-- Index sur les dates et les clés étrangères
-- ============================================================================

create index if not exists idx_bands_arrived_on on public.bands (arrived_on);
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
create index if not exists idx_expenses_band on public.expenses (band_id);
create index if not exists idx_expenses_due on public.expenses (next_due_on);
create index if not exists idx_cash_movements_date on public.cash_movements (date);
create index if not exists idx_cash_counts_date on public.cash_counts (date);
create index if not exists idx_farm_events_date on public.farm_events (date);
create index if not exists idx_farm_events_band on public.farm_events (band_id);
create index if not exists idx_price_changes_band on public.price_changes (band_id);
create index if not exists idx_price_changes_effective on public.price_changes (effective_from);
create index if not exists idx_supply_items_category on public.supply_items (category);
create index if not exists idx_supply_items_expiry on public.supply_items (expiry_date);
create index if not exists idx_supply_movements_item on public.supply_movements (item_id);
create index if not exists idx_supply_movements_date on public.supply_movements (date);
create index if not exists idx_supply_movements_band on public.supply_movements (band_id);
create index if not exists idx_supply_movements_expense on public.supply_movements (expense_id);
create index if not exists idx_reminders_due on public.reminders (due_on);
create index if not exists idx_incubations_band on public.incubations (band_id);
create index if not exists idx_incubations_started on public.incubations (started_on);
create index if not exists idx_incubations_hatch on public.incubations (expected_hatch_on);
create index if not exists idx_incubations_status on public.incubations (status);
