-- Run once in Supabase: SQL Editor > New query > paste > Run
create table monthly_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  month_start date not null,
  went_well text, to_change text, word text,
  created_at timestamptz default now(),
  unique (user_id, month_start)
);
alter table monthly_reviews enable row level security;
create policy "own rows" on monthly_reviews for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
