-- Run once in Supabase: SQL Editor > New query > paste > Run
create table quotes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  text text not null, author text, source text,
  themes text[] not null default '{}',
  favorite boolean not null default false,
  in_rotation boolean not null default true,
  created_at timestamptz default now()
);
alter table quotes enable row level security;
create policy "own rows" on quotes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- remembers which quote was chosen for each day, so every device shows the same one
alter table daily_entries add column quote_id uuid references quotes(id) on delete set null;
