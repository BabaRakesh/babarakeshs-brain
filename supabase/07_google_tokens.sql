-- Run once in Supabase: SQL Editor > New query > paste > Run
-- Holds the long-lived Google login so the Planner can stay connected.
create table google_tokens (
  user_id uuid primary key references auth.users on delete cascade,
  refresh_token text not null,
  updated_at timestamptz not null default now()
);
-- Row level security ON with no policies on purpose:
-- the app itself can never read this table. Only the Edge Function can.
alter table google_tokens enable row level security;
