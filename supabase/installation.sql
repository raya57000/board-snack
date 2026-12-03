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
