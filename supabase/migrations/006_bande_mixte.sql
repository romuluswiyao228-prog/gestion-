-- ============================================================================
-- 006_bande_mixte.sql — Bandes mixtes et couleur de lot
-- ----------------------------------------------------------------------------
-- Une bande mixte regroupe des poules à œufs roux et des poules à œufs
-- blancs : Band.eggColor accepte 'mixte', headcountRoux/headcountBlanc
-- gardent la répartition, et chaque saisie, mouvement, ligne de vente,
-- changement de prix et sortie de stock porte une couleur de lot
-- ('roux' | 'blanc'). Fichier idempotent.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Bandes : contrainte de couleur élargie + répartition d'effectif
-- ---------------------------------------------------------------------------

alter table public.bands
  add column if not exists headcount_roux integer
    check (headcount_roux is null or headcount_roux >= 0);

alter table public.bands
  add column if not exists headcount_blanc integer
    check (headcount_blanc is null or headcount_blanc >= 0);

alter table public.bands
  drop constraint if exists bands_egg_color_check;

alter table public.bands
  add constraint bands_egg_color_check
  check (egg_color in ('roux', 'blanc', 'mixte'));

-- ---------------------------------------------------------------------------
-- 2. Historique d'effectif : répartition pour les bandes mixtes
-- ---------------------------------------------------------------------------

alter table public.headcount_changes
  add column if not exists headcount_roux integer
    check (headcount_roux is null or headcount_roux >= 0);

alter table public.headcount_changes
  add column if not exists headcount_blanc integer
    check (headcount_blanc is null or headcount_blanc >= 0);

-- ---------------------------------------------------------------------------
-- 3. Couleur de lot sur les tables concernées
--    production_entries, egg_movements (qui porte aussi les sorties de
--    stock : ventes, incubation, pertes, dons, ajustements), sale_lines
--    et price_changes. La colonne est d'abord nullable, renseignée depuis
--    la couleur de la bande, puis rendue obligatoire.
-- ---------------------------------------------------------------------------

alter table public.production_entries
  add column if not exists egg_color text;

alter table public.egg_movements
  add column if not exists egg_color text;

alter table public.sale_lines
  add column if not exists egg_color text;

alter table public.price_changes
  add column if not exists egg_color text;

-- Renseigne les lignes existantes avec la couleur de leur bande.
update public.production_entries t
   set egg_color = b.egg_color
  from public.bands b
 where b.id = t.band_id
   and t.egg_color is null;

update public.egg_movements t
   set egg_color = b.egg_color
  from public.bands b
 where b.id = t.band_id
   and t.egg_color is null;

update public.sale_lines t
   set egg_color = b.egg_color
  from public.bands b
 where b.id = t.band_id
   and t.egg_color is null;

update public.price_changes t
   set egg_color = b.egg_color
  from public.bands b
 where b.id = t.band_id
   and t.egg_color is null;

-- Les lignes orphelines (bande supprimée) prennent une couleur par défaut
-- pour permettre le passage en NOT NULL sans perdre de données.
alter table public.production_entries
  alter column egg_color set default 'blanc';
alter table public.egg_movements
  alter column egg_color set default 'blanc';
alter table public.sale_lines
  alter column egg_color set default 'blanc';
alter table public.price_changes
  alter column egg_color set default 'blanc';

update public.production_entries set egg_color = 'blanc' where egg_color is null;
update public.egg_movements set egg_color = 'blanc' where egg_color is null;
update public.sale_lines set egg_color = 'blanc' where egg_color is null;
update public.price_changes set egg_color = 'blanc' where egg_color is null;

alter table public.production_entries
  alter column egg_color set not null;
alter table public.egg_movements
  alter column egg_color set not null;
alter table public.sale_lines
  alter column egg_color set not null;
alter table public.price_changes
  alter column egg_color set not null;

alter table public.production_entries
  drop constraint if exists production_entries_egg_color_check;
alter table public.production_entries
  add constraint production_entries_egg_color_check
  check (egg_color in ('roux', 'blanc'));

alter table public.egg_movements
  drop constraint if exists egg_movements_egg_color_check;
alter table public.egg_movements
  add constraint egg_movements_egg_color_check
  check (egg_color in ('roux', 'blanc'));

alter table public.sale_lines
  drop constraint if exists sale_lines_egg_color_check;
alter table public.sale_lines
  add constraint sale_lines_egg_color_check
  check (egg_color in ('roux', 'blanc'));

alter table public.price_changes
  drop constraint if exists price_changes_egg_color_check;
alter table public.price_changes
  add constraint price_changes_egg_color_check
  check (egg_color in ('roux', 'blanc'));

-- ---------------------------------------------------------------------------
-- 4. Résolution de la couleur de lot côté base
--    Pour une bande simple, la couleur est toujours celle de la bande.
--    Pour une bande mixte, la couleur fournie est obligatoire.
-- ---------------------------------------------------------------------------

create or replace function public._lot_color(p_band_id uuid, p_egg_color text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_band_color text;
begin
  select egg_color into v_band_color
    from public.bands
   where id = p_band_id;

  if not found then
    raise exception 'Bande introuvable';
  end if;

  if v_band_color = 'mixte' then
    if p_egg_color is null or p_egg_color not in ('roux', 'blanc') then
      raise exception 'Choisissez la couleur des œufs : cette bande est mixte (roux et blanc).';
    end if;
    return p_egg_color;
  end if;

  return v_band_color;
end;
$$;

revoke all on function public._lot_color(uuid, text) from public, anon;
grant execute on function public._lot_color(uuid, text) to authenticated;

-- ============================================================================
-- 5. Fonctions atomiques mises à jour pour la couleur de lot
-- ============================================================================

-- Production : nouvelle signature avec p_egg_color (en dernier, défaut null).
drop function if exists public.record_production(
  uuid, date, integer, integer, integer, uuid
);

create or replace function public.record_production(
  p_band_id uuid,
  p_date date,
  p_trays integer,
  p_loose_eggs integer,
  p_broken_eggs integer,
  p_entry_id uuid default null,
  p_egg_color text default null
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
  v_color text;
begin
  perform public._assert_admin();

  v_color := public._lot_color(p_band_id, p_egg_color);

  select eggs_per_tray into v_ept from public.app_settings where id = 1;
  v_ept := coalesce(v_ept, 30);

  v_sains := p_trays * v_ept + p_loose_eggs;
  v_total := v_sains + p_broken_eggs;

  if p_entry_id is null then
    insert into public.production_entries (
      date, band_id, egg_color, trays, loose_eggs, broken_eggs
    )
    values (p_date, p_band_id, v_color, p_trays, p_loose_eggs, p_broken_eggs)
    returning * into v_entry;
  else
    update public.production_entries
       set date = p_date,
           band_id = p_band_id,
           egg_color = v_color,
           trays = p_trays,
           loose_eggs = p_loose_eggs,
           broken_eggs = p_broken_eggs
     where id = p_entry_id
    returning * into v_entry;

    if not found then
      raise exception 'Saisie de production introuvable';
    end if;
  end if;

  -- Recrée les mouvements associés à cette saisie (ponte puis casse).
  delete from public.egg_movements
   where source_id = v_entry.id
     and kind in ('ponte', 'casse');

  if v_total > 0 then
    insert into public.egg_movements (
      date, band_id, egg_color, kind, eggs, note, source_id
    )
    values (p_date, p_band_id, v_color, 'ponte', v_total, 'Production', v_entry.id);
  end if;

  if p_broken_eggs > 0 then
    insert into public.egg_movements (
      date, band_id, egg_color, kind, eggs, note, source_id
    )
    values (
      p_date, p_band_id, v_color, 'casse', -p_broken_eggs, 'Œufs cassés', v_entry.id
    );
  end if;

  return v_entry;
end;
$$;

revoke all on function public.record_production(
  uuid, date, integer, integer, integer, uuid, text
) from public, anon;
grant execute on function public.record_production(
  uuid, date, integer, integer, integer, uuid, text
) to authenticated;

-- Ventes : la couleur de lot arrive dans chaque ligne JSON (eggColor).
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
  v_band uuid;
  v_color text;
  v_trays integer;
  v_loose integer;
  v_price integer;
  v_qty integer;
  v_total integer := 0;
  v_pay_amount integer;
  v_payment_id uuid;
begin
  perform public._assert_admin();

  select eggs_per_tray into v_ept from public.app_settings where id = 1;
  v_ept := coalesce(v_ept, 30);

  insert into public.sales (date, client_id, channel, note)
  values (p_date, p_client_id, p_channel, coalesce(p_note, ''))
  returning * into v_sale;

  for v_line in select value from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_band := (v_line ->> 'bandId')::uuid;
    v_color := public._lot_color(v_band, v_line ->> 'eggColor');
    v_trays := (v_line ->> 'trays')::integer;
    v_loose := (v_line ->> 'looseEggs')::integer;
    v_price := (v_line ->> 'unitPriceFcfa')::integer;

    insert into public.sale_lines (
      sale_id, band_id, egg_color, trays, loose_eggs, unit_price_fcfa
    )
    values (v_sale.id, v_band, v_color, v_trays, v_loose, v_price);

    v_qty := v_trays * v_ept + v_loose;
    if v_qty > 0 then
      insert into public.egg_movements (
        date, band_id, egg_color, kind, eggs, note, source_id
      )
      values (p_date, v_band, v_color, 'vente', -v_qty, 'Vente', v_sale.id);
    end if;

    v_total := v_total
      + v_price * v_trays
      + round((v_price * v_loose)::numeric / v_ept)::integer;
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

revoke all on function public.create_sale(
  date, uuid, text, text, jsonb, jsonb
) from public, anon;
grant execute on function public.create_sale(
  date, uuid, text, text, jsonb, jsonb
) to authenticated;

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
  v_band uuid;
  v_color text;
  v_trays integer;
  v_loose integer;
  v_price integer;
  v_qty integer;
begin
  perform public._assert_admin();

  select eggs_per_tray into v_ept from public.app_settings where id = 1;
  v_ept := coalesce(v_ept, 30);

  update public.sales
     set date = p_date,
         client_id = p_client_id,
         channel = p_channel,
         note = coalesce(p_note, '')
   where id = p_sale_id;

  if not found then
    raise exception 'Vente introuvable';
  end if;

  delete from public.sale_lines where sale_id = p_sale_id;
  delete from public.egg_movements
   where source_id = p_sale_id
     and kind = 'vente';

  for v_line in select value from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_band := (v_line ->> 'bandId')::uuid;
    v_color := public._lot_color(v_band, v_line ->> 'eggColor');
    v_trays := (v_line ->> 'trays')::integer;
    v_loose := (v_line ->> 'looseEggs')::integer;
    v_price := (v_line ->> 'unitPriceFcfa')::integer;

    insert into public.sale_lines (
      sale_id, band_id, egg_color, trays, loose_eggs, unit_price_fcfa
    )
    values (p_sale_id, v_band, v_color, v_trays, v_loose, v_price);

    v_qty := v_trays * v_ept + v_loose;
    if v_qty > 0 then
      insert into public.egg_movements (
        date, band_id, egg_color, kind, eggs, note, source_id
      )
      values (p_date, v_band, v_color, 'vente', -v_qty, 'Vente', p_sale_id);
    end if;
  end loop;

  -- Supprime les répartitions liées à la vente et les paiements orphelins.
  delete from public.payment_allocations where sale_id = p_sale_id;
  delete from public.payments p
   where not exists (
     select 1
     from public.payment_allocations pa
     where pa.payment_id = p.id
   );
end;
$$;

revoke all on function public.update_sale(
  uuid, date, uuid, text, text, jsonb
) from public, anon;
grant execute on function public.update_sale(
  uuid, date, uuid, text, text, jsonb
) to authenticated;

-- Incubation : nouvelle signature avec p_egg_color et contrôle de stock
-- par couleur pour les bandes mixtes.
drop function if exists public.start_incubation(
  uuid, integer, date, integer, text
);

create or replace function public.start_incubation(
  p_band_id uuid,
  p_eggs_set integer,
  p_started_on date,
  p_incubation_days integer,
  p_note text,
  p_egg_color text default null
)
returns public.incubations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_band public.bands;
  v_stock integer;
  v_color text;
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

  v_color := public._lot_color(p_band_id, p_egg_color);

  select coalesce(sum(eggs), 0)
    into v_stock
    from public.egg_movements
   where band_id = p_band_id
     and egg_color = v_color;

  if p_eggs_set > v_stock then
    raise exception 'Stock insuffisant : il reste % œufs pour %.',
      v_stock, v_band.name;
  end if;

  insert into public.incubations (
    band_id,
    started_on,
    eggs_set,
    incubation_days,
    expected_hatch_on,
    fertile_count,
    hatched_count,
    status,
    note
  )
  values (
    p_band_id,
    p_started_on,
    p_eggs_set,
    p_incubation_days,
    p_started_on + p_incubation_days,
    null,
    null,
    'en_cours',
    coalesce(p_note, '')
  )
  returning * into v_inc;

  insert into public.egg_movements (
    date, band_id, egg_color, kind, eggs, note, source_id
  )
  values (
    p_started_on,
    p_band_id,
    v_color,
    'incubation',
    -p_eggs_set,
    'Mise en incubation (' || p_eggs_set || ' œufs)',
    v_inc.id
  );

  return v_inc;
end;
$$;

revoke all on function public.start_incubation(
  uuid, integer, date, integer, text, text
) from public, anon;
grant execute on function public.start_incubation(
  uuid, integer, date, integer, text, text
) to authenticated;
