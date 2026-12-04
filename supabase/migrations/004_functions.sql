-- ============================================================================
-- 004_functions.sql — Fonctions SQL atomiques
-- ----------------------------------------------------------------------------
-- Toutes les fonctions sont en security definer avec search_path = public,
-- vérifient public.is_admin(), révoquent public/anon et accordent execute
-- uniquement au rôle authenticated. Elles reproduisent exactement la logique
-- de src/data/localStore.ts. Fichier idempotent.
-- ============================================================================

-- Garde-fou interne : refuse tout appelant non administrateur.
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

-- Calcul de la prochaine échéance (miroir de nextDueDate dans src/lib/calc.ts).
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
    -- Même jour le mois suivant, borné au dernier jour du mois par PostgreSQL.
    return (p_date + interval '1 month')::date;
  end if;
  return null;
end;
$$;

revoke all on function public._next_due_date(date, text) from public, anon;
grant execute on function public._next_due_date(date, text) to authenticated;

-- ============================================================================
-- Production d'œufs : ajout, modification et suppression atomiques
-- ============================================================================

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
    insert into public.production_entries (
      date, band_id, trays, loose_eggs, broken_eggs
    )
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

  -- Recrée les mouvements associés à cette saisie (ponte puis casse).
  delete from public.egg_movements
   where source_id = v_entry.id
     and kind in ('ponte', 'casse');

  if v_total > 0 then
    insert into public.egg_movements (
      date, band_id, kind, eggs, note, source_id
    )
    values (p_date, p_band_id, 'ponte', v_total, 'Production', v_entry.id);
  end if;

  if p_broken_eggs > 0 then
    insert into public.egg_movements (
      date, band_id, kind, eggs, note, source_id
    )
    values (
      p_date, p_band_id, 'casse', -p_broken_eggs, 'Œufs cassés', v_entry.id
    );
  end if;

  return v_entry;
end;
$$;

revoke all on function public.record_production(
  uuid, date, integer, integer, integer, uuid
) from public, anon;
grant execute on function public.record_production(
  uuid, date, integer, integer, integer, uuid
) to authenticated;

-- Suppression d'une saisie de production et de ses mouvements d'œufs liés.
create or replace function public.delete_production(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public._assert_admin();

  delete from public.egg_movements
   where source_id = p_entry_id
     and kind in ('ponte', 'casse');

  delete from public.production_entries
   where id = p_entry_id;
end;
$$;

revoke all on function public.delete_production(uuid) from public, anon;
grant execute on function public.delete_production(uuid) to authenticated;

-- ============================================================================
-- Ventes et encaissements : création, modification, suppression, répartition
-- ============================================================================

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
    v_trays := (v_line ->> 'trays')::integer;
    v_loose := (v_line ->> 'looseEggs')::integer;
    v_price := (v_line ->> 'unitPriceFcfa')::integer;

    insert into public.sale_lines (
      sale_id, band_id, trays, loose_eggs, unit_price_fcfa
    )
    values (v_sale.id, v_band, v_trays, v_loose, v_price);

    v_qty := v_trays * v_ept + v_loose;
    if v_qty > 0 then
      insert into public.egg_movements (
        date, band_id, kind, eggs, note, source_id
      )
      values (p_date, v_band, 'vente', -v_qty, 'Vente', v_sale.id);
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
    v_trays := (v_line ->> 'trays')::integer;
    v_loose := (v_line ->> 'looseEggs')::integer;
    v_price := (v_line ->> 'unitPriceFcfa')::integer;

    insert into public.sale_lines (
      sale_id, band_id, trays, loose_eggs, unit_price_fcfa
    )
    values (p_sale_id, v_band, v_trays, v_loose, v_price);

    v_qty := v_trays * v_ept + v_loose;
    if v_qty > 0 then
      insert into public.egg_movements (
        date, band_id, kind, eggs, note, source_id
      )
      values (p_date, v_band, 'vente', -v_qty, 'Vente', p_sale_id);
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
   where not exists (
     select 1
     from public.payment_allocations pa
     where pa.payment_id = p.id
   );
  delete from public.egg_movements
   where source_id = p_sale_id
     and kind = 'vente';
  delete from public.sale_lines where sale_id = p_sale_id;
  delete from public.sales where id = p_sale_id;
end;
$$;

revoke all on function public.delete_sale(uuid) from public, anon;
grant execute on function public.delete_sale(uuid) to authenticated;

-- Encaissement client : répartition de la plus ancienne vente à la plus récente.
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
           + round((sl.unit_price_fcfa * sl.loose_eggs)::numeric / v_ept)::integer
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
  if p_amount is null or p_amount <= 0 or p_amount > v_balance then
    raise exception 'Montant supérieur au solde du client';
  end if;

  insert into public.payments (client_id, date, amount_fcfa, method, note)
  values (p_client_id, p_date, p_amount, p_method, coalesce(p_note, ''))
  returning * into v_payment;

  v_left := p_amount;
  for v_sale in
    select s.id,
           s.date,
           coalesce(sum(
             sl.unit_price_fcfa * sl.trays
             + round((sl.unit_price_fcfa * sl.loose_eggs)::numeric / v_ept)::integer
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
     order by s.date asc, s.id asc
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

revoke all on function public.receive_payment(
  uuid, integer, date, text, text
) from public, anon;
grant execute on function public.receive_payment(
  uuid, integer, date, text, text
) to authenticated;

-- ============================================================================
-- Dépenses : création avec prochaine échéance et validation d'échéance
-- ============================================================================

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

  insert into public.expenses (
    date, category_id, amount_fcfa, note, band_id, recurrence, next_due_on
  )
  values (
    p_date,
    p_category_id,
    p_amount,
    coalesce(p_note, ''),
    p_band_id,
    p_recurrence,
    public._next_due_date(p_date, p_recurrence)
  )
  returning * into v_expense;

  return v_expense;
end;
$$;

revoke all on function public.record_expense(
  date, uuid, integer, text, uuid, text
) from public, anon;
grant execute on function public.record_expense(
  date, uuid, integer, text, uuid, text
) to authenticated;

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

  insert into public.expenses (
    date, category_id, amount_fcfa, note, band_id, recurrence, next_due_on
  )
  values (
    p_date,
    v_src.category_id,
    p_amount,
    v_src.note,
    v_src.band_id,
    v_src.recurrence,
    null
  )
  returning * into v_expense;

  update public.expenses
     set next_due_on = public._next_due_date(next_due_on, recurrence)
   where id = p_source_id;

  return v_expense;
end;
$$;

revoke all on function public.post_due_expense(uuid, date, integer) from public, anon;
grant execute on function public.post_due_expense(uuid, date, integer) to authenticated;

-- ============================================================================
-- Approvisionnements : entrée avec dépense liée, sortie et fabrication
-- ============================================================================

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

    insert into public.expenses (
      date, category_id, amount_fcfa, note, band_id, recurrence, next_due_on
    )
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

  insert into public.supply_movements (
    item_id, date, qty, kind, unit_cost, band_id, expense_id, note
  )
  values (
    p_item_id,
    p_date,
    p_qty,
    'entree',
    p_unit_cost,
    null,
    v_expense_id,
    coalesce(p_note, '')
  );
end;
$$;

revoke all on function public.record_supply_entry(
  uuid, numeric, date, numeric, text, jsonb
) from public, anon;
grant execute on function public.record_supply_entry(
  uuid, numeric, date, numeric, text, jsonb
) to authenticated;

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
  if p_kind not in ('sortie', 'perte', 'ajustement') then
    raise exception 'Type de sortie invalide';
  end if;
  if p_kind = 'ajustement' and coalesce(btrim(p_note), '') = '' then
    raise exception 'Une note est obligatoire pour un ajustement.';
  end if;

  select coalesce(sum(qty), 0)
    into v_stock
    from public.supply_movements
   where item_id = p_item_id;

  if p_qty > v_stock then
    raise exception 'Stock insuffisant : il reste %.', v_stock;
  end if;

  insert into public.supply_movements (
    item_id, date, qty, kind, unit_cost, band_id, expense_id, note
  )
  values (
    p_item_id, p_date, -p_qty, p_kind, null, p_band_id, null, coalesce(p_note, '')
  );
end;
$$;

revoke all on function public.record_supply_exit(
  uuid, numeric, text, date, uuid, text
) from public, anon;
grant execute on function public.record_supply_exit(
  uuid, numeric, text, date, uuid, text
) to authenticated;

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
  v_agg record;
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

  -- Valide chaque ligne individuellement.
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_qty := (v_line ->> 'qty')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Quantité d’ingrédient invalide';
    end if;
  end loop;

  -- Vérifie le stock disponible agrégé par ingrédient.
  for v_agg in
    select (value ->> 'itemId')::uuid as item_id,
           sum((value ->> 'qty')::numeric) as total_qty
      from jsonb_array_elements(p_lines)
     group by (value ->> 'itemId')::uuid
  loop
    select coalesce(sum(qty), 0)
      into v_stock
      from public.supply_movements
     where item_id = v_agg.item_id;

    if v_agg.total_qty > v_stock then
      select name into v_name from public.supply_items where id = v_agg.item_id;
      raise exception 'Stock insuffisant pour % : il reste %.',
        coalesce(v_name, 'Ingrédient'), v_stock;
    end if;
  end loop;

  insert into public.supply_movements (
    item_id, date, qty, kind, unit_cost, band_id, expense_id, note
  )
  values (
    p_product_item_id,
    p_date,
    p_qty,
    'fabrication_entree',
    null,
    null,
    null,
    coalesce(p_note, '')
  );

  for v_line in select value from jsonb_array_elements(p_lines) loop
    insert into public.supply_movements (
      item_id, date, qty, kind, unit_cost, band_id, expense_id, note
    )
    values (
      (v_line ->> 'itemId')::uuid,
      p_date,
      -((v_line ->> 'qty')::numeric),
      'fabrication_sortie',
      null,
      null,
      null,
      coalesce(p_note, '')
    );
  end loop;
end;
$$;

revoke all on function public.record_fabrication(
  uuid, numeric, date, jsonb, text
) from public, anon;
grant execute on function public.record_fabrication(
  uuid, numeric, date, jsonb, text
) to authenticated;

-- ============================================================================
-- Incubation : mise en incubation et clôture (mirage / éclosion)
-- ============================================================================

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

  select coalesce(sum(eggs), 0)
    into v_stock
    from public.egg_movements
   where band_id = p_band_id;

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
    date, band_id, kind, eggs, note, source_id
  )
  values (
    p_started_on,
    p_band_id,
    'incubation',
    -p_eggs_set,
    'Mise en incubation (' || p_eggs_set || ' œufs)',
    v_inc.id
  );

  return v_inc;
end;
$$;

revoke all on function public.start_incubation(
  uuid, integer, date, integer, text
) from public, anon;
grant execute on function public.start_incubation(
  uuid, integer, date, integer, text
) to authenticated;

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

  -- Crée la bande de poussins uniquement si un nom est fourni et qu'il y a des éclos (> 0).
  if p_band_name is not null
     and btrim(p_band_name) <> ''
     and coalesce(v_inc.hatched_count, 0) > 0
  then
    v_arrived := coalesce(p_hatch_on, v_inc.expected_hatch_on);

    insert into public.bands (
      name, breed, egg_color, headcount, arrived_on, status
    )
    values (
      btrim(p_band_name), '', 'blanc', v_inc.hatched_count, v_arrived, 'active'
    )
    returning id into v_band_id;

    insert into public.headcount_changes (
      band_id, date, headcount, reason, note
    )
    values (
      v_band_id, v_arrived, v_inc.hatched_count, 'arrivee', 'Éclosion'
    );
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

revoke all on function public.finish_incubation(
  uuid, integer, integer, date, text, text
) from public, anon;
grant execute on function public.finish_incubation(
  uuid, integer, integer, date, text, text
) to authenticated;
