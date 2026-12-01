-- Run once in Supabase: SQL Editor > New query > paste > Run
create table mood_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  logged_at timestamptz not null default now(),
  log_date date not null,
  core text not null, secondary text, tertiary text,   -- feeling wheel levels 1 to 3
  energy smallint check (energy between 1 and 5),
  note text
);
create table gratitude_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  logged_at timestamptz not null default now(),
  log_date date not null,
  body text not null,
  mood_log_id uuid references mood_logs(id) on delete set null
);
do $$ declare t text; begin
  foreach t in array array['mood_logs','gratitude_entries'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "own rows" on %I for all using (auth.uid()=user_id) with check (auth.uid()=user_id)', t);
  end loop;
end $$;
