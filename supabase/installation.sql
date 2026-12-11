-- Board du snack : table de synchronisation. À coller une seule fois dans Supabase > SQL Editor > Run.
create table if not exists public.docs (
  chemin text primary key,
  data   jsonb not null,
  maj    bigint not null default 0,
  recu   timestamptz not null default clock_timestamp()
);

-- L'heure de réception est toujours donnée par le serveur (insensible à l'heure de la tablette).
create or replace function public.docs_recu() returns trigger language plpgsql as $$
begin new.recu := clock_timestamp(); return new; end $$;
drop trigger if exists docs_recu on public.docs;
create trigger docs_recu before insert or update on public.docs for each row execute function public.docs_recu();

create index if not exists docs_recu_idx on public.docs (recu);

-- Accès : seulement les comptes connectés (la tablette et le gérant). Personne d'autre.
alter table public.docs enable row level security;
drop policy if exists "connectes" on public.docs;
create policy "connectes" on public.docs for all to authenticated using (true) with check (true);

-- Mise à jour du 11/12/2026 : accès limité à une liste de comptes (voir migrations board_snack_synchro et board_snack_droits
-- appliquées sur le projet Supabase « Raya »). La clé publique dans www/config/serveur.json ne donne accès à rien sans compte autorisé.
