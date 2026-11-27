-- Persist in-app notifications for the instructor/director bell.
--
-- Notification rows are intentionally independent from notification_preferences:
-- disabling an event stops future rows from being created, but does not hide or
-- delete notifications that were already delivered to the bell.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations(id)
    on delete cascade,
  organization_member_id uuid not null
    references public.organization_members(id)
    on delete cascade,
  event_key text not null,
  title text not null,
  body text not null,
  action_url text,
  payload jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_event_key_check check (
    event_key in (
      'student_booking_created',
      'booking_cancelled',
      'lesson_review_created',
      'student_registration_requested',
      'staff_registration_requested'
    )
  ),
  constraint notifications_title_not_blank check (length(trim(title)) > 0),
  constraint notifications_body_not_blank check (length(trim(body)) > 0),
  constraint notifications_read_state_check check (
    (is_read = false and read_at is null)
    or (is_read = true and read_at is not null)
  )
);

create index notifications_member_created_idx
  on public.notifications(organization_member_id, created_at desc);

create index notifications_member_unread_idx
  on public.notifications(organization_member_id, created_at desc)
  where is_read = false;

create index notifications_organization_created_idx
  on public.notifications(organization_id, created_at desc);
