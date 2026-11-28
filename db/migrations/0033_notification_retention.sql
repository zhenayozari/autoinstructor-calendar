-- Keep in-app bell notifications for 30 days.
--
-- This migration does not touch lesson_reviews or any other business data.
-- The application also filters expired rows, so the retention rule remains
-- effective even if the daily cleanup job is temporarily delayed.

create index if not exists notifications_created_at_idx
  on public.notifications(created_at);

create or replace function public.cleanup_expired_notifications()
returns integer
language sql
security invoker
set search_path = public
as $$
  with deleted as (
    delete from public.notifications
    where created_at < now() - interval '30 days'
    returning id
  )
  select count(*)::int
  from deleted;
$$;
