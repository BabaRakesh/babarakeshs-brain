-- Run once in Supabase: SQL Editor > New query > paste > Run
create table goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null, description text, target_date date,
  created_at timestamptz default now()
);
alter table tasks add column goal_id uuid references goals(id) on delete set null;

create table habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  goal_id uuid references goals(id) on delete set null,
  name text not null,
  kind text not null default 'check' check (kind in ('check','count')),
  target_count integer not null default 1,
  time_of_day text not null default 'anytime' check (time_of_day in ('morning','afternoon','evening','anytime')),
  schedule jsonb not null default '{"type":"daily"}', -- {"type":"weekdays","days":[1,3]} | {"type":"weekly","times":3}
  archived boolean not null default false,
  created_at timestamptz default now()
);

-- one row per habit per day (clean for export/analysis)
create table habit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  habit_id uuid not null references habits(id) on delete cascade,
  log_date date not null,
  count integer not null default 1,
  status text not null default 'done' check (status in ('done','rest')),
  unique (habit_id, log_date)
);

create table weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  week_start date not null, worked text, adjust text,
  created_at timestamptz default now()
);

do $$ declare t text; begin
  foreach t in array array['goals','habits','habit_logs','weekly_reviews'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "own rows" on %I for all using (auth.uid()=user_id) with check (auth.uid()=user_id)', t);
  end loop;
end $$;
