-- Run once in Supabase: SQL Editor > New query > paste > Run
-- Lets a mood log remember which task it was logged after
alter table mood_logs add column task_id uuid references tasks(id) on delete set null;
