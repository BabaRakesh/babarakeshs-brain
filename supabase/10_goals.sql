-- Run once in Supabase: SQL Editor > New query > paste > Run
alter table goals add column status text not null default 'active' check (status in ('active','paused','achieved'));
alter table goals add column achieved_at timestamptz;
alter table goals add column area text;   -- life area you define (health, creative, money...)

create table milestones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  goal_id uuid not null references goals(id) on delete cascade,
  title text not null, due_date date,
  done boolean not null default false, done_at timestamptz,
  position integer not null default 0,
  created_at timestamptz default now()
);
create table goal_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  goal_id uuid not null references goals(id) on delete cascade,
  body text not null,
  created_at timestamptz default now()
);
do $$ declare t text; begin
  foreach t in array array['milestones','goal_notes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "own rows" on %I for all using (auth.uid()=user_id) with check (auth.uid()=user_id)', t);
  end loop;
end $$;
