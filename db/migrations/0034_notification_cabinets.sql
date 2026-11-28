-- Keep the instructor and director cabinets independent for the same member.
--
-- The same owner account can open both cabinets.  A notification therefore
-- needs its own cabinet scope so reading it in one cabinet cannot consume it
-- in the other cabinet.

alter table public.notifications
  add column if not exists cabinet text not null default 'instructor';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.notifications'::regclass
      and conname = 'notifications_cabinet_check'
  ) then
    alter table public.notifications
      add constraint notifications_cabinet_check
      check (cabinet in ('instructor', 'director'));
  end if;
end
$$;

create index if not exists notifications_member_cabinet_created_idx
  on public.notifications(organization_member_id, cabinet, created_at desc);

create index if not exists notifications_member_cabinet_unread_idx
  on public.notifications(organization_member_id, cabinet, created_at desc)
  where is_read = false;
