-- Run once in Supabase: SQL Editor > New query > paste > Run
-- Custom foods: nutrition is per serving
create table foods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null, serving_label text not null default '1 serving',
  kcal numeric not null default 0, protein numeric not null default 0, carbs numeric not null default 0,
  fat numeric not null default 0, fibre numeric not null default 0, sugar numeric not null default 0,
  created_at timestamptz default now()
);
-- Food log: one flat row per item eaten, nutrition totals already multiplied by qty (easy to analyse)
create table meal_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  log_date date not null,
  meal text not null check (meal in ('breakfast','lunch','dinner','snack')),
  name text not null, qty numeric not null default 1, serving_label text,
  kcal numeric not null default 0, protein numeric not null default 0, carbs numeric not null default 0,
  fat numeric not null default 0, fibre numeric not null default 0, sugar numeric not null default 0,
  food_id uuid references foods(id) on delete set null,
  created_at timestamptz default now()
);
create index on meal_logs (user_id, log_date);
create table meal_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  plan_date date not null,
  meal text not null check (meal in ('breakfast','lunch','dinner','snack')),
  name text not null, qty numeric not null default 1, serving_label text,
  kcal numeric not null default 0, protein numeric not null default 0, carbs numeric not null default 0,
  fat numeric not null default 0, fibre numeric not null default 0, sugar numeric not null default 0,
  food_id uuid references foods(id) on delete set null,
  done boolean not null default false,
  created_at timestamptz default now()
);
create table weights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  log_date date not null, kg numeric(5,2) not null,
  unique (user_id, log_date)
);
create table measurements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  log_date date not null, name text not null, cm numeric(5,1) not null
);
create table body_profile (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  height_cm numeric, birth_year integer, sex text check (sex in ('male','female')),
  activity numeric not null default 1.375,
  goal text not null default 'maintain' check (goal in ('lose','maintain','gain')),
  rate numeric not null default 0.5, goal_weight numeric
);
do $$ declare t text; begin
  foreach t in array array['foods','meal_logs','meal_plans','weights','measurements','body_profile'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "own rows" on %I for all using (auth.uid()=user_id) with check (auth.uid()=user_id)', t);
  end loop;
end $$;
