-- Run once in Supabase: SQL Editor > New query > paste > Run
create table accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null, opening_balance numeric(14,2) not null default 0,
  archived boolean not null default false, created_at timestamptz default now()
);
create table categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null, kind text not null default 'expense' check (kind in ('expense','income')),
  parent_id uuid references categories(id) on delete cascade, created_at timestamptz default now()
);
alter table goals add column target_amount numeric(14,2);

create table recurring (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('expense','income')), amount numeric(14,2) not null check (amount > 0),
  account_id uuid not null references accounts(id) on delete cascade,
  category_id uuid references categories(id) on delete set null, note text,
  freq text not null check (freq in ('weekly','monthly')), dom smallint,  -- day of month for monthly
  next_date date not null, active boolean not null default true, created_at timestamptz default now()
);
-- kind: expense | income | transfer (between accounts) | saving (into a goal)
create table transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  txn_date date not null,
  kind text not null check (kind in ('expense','income','transfer','saving')),
  amount numeric(14,2) not null check (amount > 0),
  account_id uuid not null references accounts(id) on delete cascade,
  to_account_id uuid references accounts(id) on delete set null,
  category_id uuid references categories(id) on delete set null,
  goal_id uuid references goals(id) on delete set null,
  recurring_id uuid references recurring(id) on delete set null,
  note text, created_at timestamptz default now()
);
create index on transactions (user_id, txn_date);
create table budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  category_id uuid not null references categories(id) on delete cascade,
  monthly_amount numeric(14,2) not null, unique (user_id, category_id)
);

do $$ declare t text; begin
  foreach t in array array['accounts','categories','recurring','transactions','budgets'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "own rows" on %I for all using (auth.uid()=user_id) with check (auth.uid()=user_id)', t);
  end loop;
end $$;

-- Flat, readable table for analysis tools (Python, Metabase, Sheets via Supabase connection)
create view transactions_export with (security_invoker = true) as
select t.txn_date, t.kind, t.amount, a.name as account, ta.name as to_account,
       coalesce(p.name, c.name) as category, case when p.id is not null then c.name end as subcategory,
       g.name as goal, t.note
from transactions t
join accounts a on a.id = t.account_id
left join accounts ta on ta.id = t.to_account_id
left join categories c on c.id = t.category_id
left join categories p on p.id = c.parent_id
left join goals g on g.id = t.goal_id;
