-- Store the gearbox on the individual lesson slot and expose it through the
-- public schedule view.
--
-- schedule_days.transmission is kept for backwards compatibility and remains
-- a fallback for legacy rows without a slot-level value.

alter table public.slots
  add column if not exists transmission text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.slots'::regclass
      and conname = 'slots_transmission_check'
  ) then
    alter table public.slots
      add constraint slots_transmission_check
      check (transmission in ('automatic', 'manual') or transmission is null);
  end if;
end $$;

-- Preserve the current behaviour for all existing driving lessons.  Theory
-- slots intentionally remain NULL because a gearbox is not relevant to them.
update public.slots s
set transmission = d.transmission
from public.schedule_days d,
     public.lesson_types lt
where d.id = s.schedule_day_id
  and lt.id = s.lesson_type_id
  and lt.kind = 'driving'
  and s.transmission is null;

-- Do not finish with a partially migrated schedule.  The current schema
-- requires a day-level gearbox for every driving slot, so every existing
-- driving slot must receive one before the application is switched to the
-- slot-level value.
do $$
begin
  if exists (
    select 1
    from public.slots s
    join public.lesson_types lt on lt.id = s.lesson_type_id
    where lt.kind = 'driving'
      and s.transmission is null
  ) then
    raise exception
      '0031_slot_transmission: some existing driving slots have no day-level transmission to copy';
  end if;
end $$;

-- Expose the gearbox of the individual slot to public/student schedule views.
-- Keep the day-level value as a fallback for legacy rows created before the
-- slot-level transmission column was introduced.

create or replace view public.public_schedule_slots
with (security_barrier = true)
as
select
  slots.id,
  slots.instructor_id,
  coalesce(instructors.public_name, 'Инструктор') as instructor_name,
  instructors.slug as instructor_slug,
  instructors.timezone,
  schedule_days.date,
  coalesce(slots.transmission, schedule_days.transmission) as transmission,
  slots.lesson_type_id,
  lesson_types.code as lesson_type_code,
  lesson_types.name as lesson_type_name,
  lesson_types.description as lesson_type_description,
  lesson_types.color as lesson_type_color,
  lesson_types.kind as lesson_kind,
  lesson_types.tags as lesson_type_tags,
  lesson_types.sort_order as lesson_type_sort_order,
  slots.start_time,
  slots.end_time,
  slots.location_type,
  slots.status,
  exists (
    select 1
    from public.bookings
    where bookings.slot_id = slots.id
      and bookings.status = 'confirmed'
  ) as is_booked,
  slots.school_id
from public.slots
join public.schedule_days
  on schedule_days.id = slots.schedule_day_id
  and schedule_days.instructor_id = slots.instructor_id
join public.instructors
  on instructors.id = slots.instructor_id
join public.lesson_types
  on lesson_types.id = slots.lesson_type_id
where schedule_days.published_at is not null
  and schedule_days.published_at <= now()
  and slots.status <> 'cancelled'
  and instructors.is_active
  and instructors.public_is_visible
  and lesson_types.is_active;
