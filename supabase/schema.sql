-- Run this once in Supabase: SQL Editor > New query > paste > Run
create table tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  created_at timestamptz default now(),
  unique (user_id, name)
);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  parent_id uuid references tasks(id) on delete cascade,   -- set for sub-tasks
  tag_id uuid references tags(id) on delete set null,      -- one tag per task
  title text not null,
  notes text,
  quadrant smallint not null default 2 check (quadrant between 1 and 4),
  -- 1 urgent+important, 2 not urgent+important, 3 urgent+not important, 4 neither
  status text not null default 'todo' check (status in ('todo','in_progress','done','skipped')),
  due_date date,
  effort_min integer,
  repeat jsonb,   -- {"type":"days","n":3} or {"type":"weekdays","days":[1,3,5]} (0=Sun)
  completed_at timestamptz,
  created_at timestamptz default now()
);

-- Privacy: each account can only see and change its own rows
alter table tags  enable row level security;
alter table tasks enable row level security;
create policy "own tags"  on tags  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own tasks" on tasks for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
