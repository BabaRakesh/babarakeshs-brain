-- Run once in Supabase: SQL Editor > New query > paste > Run
-- One row per day: morning intention, evening journal, rating, tomorrow's top 3.
create table daily_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  entry_date date not null,
  intention text, highlight text, journal text,
  rating smallint check (rating between 1 and 5),
  top3 uuid[] not null default '{}',
  morning_done_at timestamptz, evening_done_at timestamptz,
  created_at timestamptz default now(),
  unique (user_id, entry_date)
);
alter table daily_entries enable row level security;
create policy "own rows" on daily_entries for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
