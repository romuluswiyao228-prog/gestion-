
-- ============================================================================
-- 001_base.sql — Socle de base : extensions, profils, is_admin et paramètres
-- ----------------------------------------------------------------------------
-- Fichier idempotent : peut être exécuté plusieurs fois sans erreur.
-- ============================================================================

-- Extension utile pour gen_random_uuid() et le chiffrement PostgreSQL.
create extension if not exists pgcrypto;

-- ============================================================================
-- Profils utilisateurs
-- ----------------------------------------------------------------------------
-- Un profil par compte Supabase Auth. Seul le rôle 'admin' est autorisé à
-- consulter et modifier les données de la ferme.
-- ============================================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  role text not null default 'user' check (role in ('admin', 'user')),
  created_at timestamptz not null default now()
);

-- ============================================================================
-- Vérification du rôle administrateur
-- ----------------------------------------------------------------------------
-- Lit public.profiles avec security definer et search_path figé afin
-- d'éviter toute récursion avec les politiques RLS.
-- ============================================================================

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ============================================================================
-- Paramètres de l'application (ligne unique id = 1)
-- ----------------------------------------------------------------------------
-- Correspond au type Settings de src/data/types.ts et à la table
-- app_settings utilisée par src/data/supabaseStore.ts.
-- ============================================================================

create table if not exists public.app_settings (
  id smallint primary key default 1 check (id = 1),
  eggs_per_tray integer not null default 30 check (eggs_per_tray > 0),
  farm_name text not null default 'Ferme Avicole',
  incubation_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Assure l'existence de l'unique ligne de configuration (hors données fictives).
insert into public.app_settings (id)
values (1)
on conflict (id) do nothing;
