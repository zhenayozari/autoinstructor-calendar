import "server-only";

import type { ActiveOrganizationMembership } from "@/lib/auth";
import type { NotificationEventKey } from "@/lib/notification-events";
import { queryOne, queryRows } from "@/lib/db/postgres";
import type {
  NotificationCabinet,
  NotificationInbox,
  NotificationItem,
} from "@/lib/notification-types";

const DEFAULT_NOTIFICATION_LIMIT = 50;
const MAX_NOTIFICATION_LIMIT = 100;
const NOTIFICATION_RETENTION_DAYS = 30;

type NotificationRow = {
  id: string;
  cabinet: NotificationCabinet;
  event_key: NotificationEventKey;
  title: string;
  body: string;
  action_url: string | null;
  payload: Record<string, unknown>;
  is_read: boolean;
  read_at: Date | null;
  created_at: Date;
};

function canReceiveNotifications(membership: ActiveOrganizationMembership) {
  return membership.role === "owner" || membership.role === "instructor";
}

function normalizeLimit(limit: number | undefined) {
  if (!Number.isInteger(limit)) {
    return DEFAULT_NOTIFICATION_LIMIT;
  }

  return Math.min(Math.max(limit as number, 1), MAX_NOTIFICATION_LIMIT);
}

function toIsoString(value: Date | string | null) {
  if (!value) {
    return null;
  }

  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function resolveActionUrl(
  actionUrl: string | null,
  eventKey: NotificationEventKey,
  cabinet: NotificationCabinet,
) {
  if (cabinet === "instructor") {
    if (eventKey === "student_booking_created" || eventKey === "booking_cancelled") {
      return "/admin/schedule";
    }

    if (eventKey === "lesson_review_created") {
      return "/admin/rating";
    }

    if (eventKey === "student_registration_requested") {
      return "/admin/students";
    }
  }

  return actionUrl;
}

function mapNotification(
  row: NotificationRow,
  cabinet: NotificationCabinet,
): NotificationItem {
  return {
    id: row.id,
    cabinet,
    eventKey: row.event_key,
    title: row.title,
    body: row.body,
    actionUrl: resolveActionUrl(row.action_url, row.event_key, cabinet),
    payload: row.payload,
    isRead: row.is_read,
    readAt: toIsoString(row.read_at),
    createdAt: toIsoString(row.created_at) ?? new Date(0).toISOString(),
  };
}

export async function getNotificationsForMember(
  membership: ActiveOrganizationMembership,
  cabinet: NotificationCabinet,
  limit = DEFAULT_NOTIFICATION_LIMIT,
): Promise<NotificationItem[]> {
  if (!canReceiveNotifications(membership)) {
    return [];
  }

  const rows = await queryRows<NotificationRow>(
    `
      select id, cabinet, event_key, title, body, action_url, payload,
             is_read, read_at, created_at
      from public.notifications
      where organization_id = $1
        and organization_member_id = $2
        and cabinet = $3
        and created_at >= now() - ($4::int * interval '1 day')
      order by created_at desc, id desc
      limit ${normalizeLimit(limit)}
    `,
    [membership.organizationId, membership.id, cabinet, NOTIFICATION_RETENTION_DAYS],
  );

  return rows.map((row) => mapNotification(row, cabinet));
}

export async function getUnreadNotificationCountForMember(
  membership: ActiveOrganizationMembership,
  cabinet: NotificationCabinet,
): Promise<number> {
  if (!canReceiveNotifications(membership)) {
    return 0;
  }

  const row = await queryOne<{ unread_count: number }>(
    `
      select count(*)::int as unread_count
      from public.notifications
      where organization_id = $1
        and organization_member_id = $2
        and cabinet = $3
        and is_read = false
        and created_at >= now() - ($4::int * interval '1 day')
    `,
    [membership.organizationId, membership.id, cabinet, NOTIFICATION_RETENTION_DAYS],
  );

  return row?.unread_count ?? 0;
}

export async function getNotificationInboxForMember(
  membership: ActiveOrganizationMembership,
  cabinet: NotificationCabinet,
  limit = DEFAULT_NOTIFICATION_LIMIT,
): Promise<NotificationInbox> {
  if (!canReceiveNotifications(membership)) {
    return { items: [], unreadCount: 0 };
  }

  const [items, unreadCount] = await Promise.all([
    getNotificationsForMember(membership, cabinet, limit),
    getUnreadNotificationCountForMember(membership, cabinet),
  ]);

  return { items, unreadCount };
}

export async function markAllNotificationsReadForMember(
  membership: ActiveOrganizationMembership,
  cabinet: NotificationCabinet,
): Promise<number> {
  if (!canReceiveNotifications(membership)) {
    return 0;
  }

  const row = await queryOne<{ updated_count: number }>(
    `
      with updated as (
        update public.notifications
        set is_read = true,
            read_at = coalesce(read_at, now())
        where organization_id = $1
          and organization_member_id = $2
          and cabinet = $3
          and is_read = false
          and created_at >= now() - ($4::int * interval '1 day')
        returning id
      )
      select count(*)::int as updated_count
      from updated
    `,
    [membership.organizationId, membership.id, cabinet, NOTIFICATION_RETENTION_DAYS],
  );

  return row?.updated_count ?? 0;
}

export async function markNotificationReadForMember(
  membership: ActiveOrganizationMembership,
  cabinet: NotificationCabinet,
  notificationId: string,
): Promise<boolean> {
  if (!canReceiveNotifications(membership)) {
    return false;
  }

  const row = await queryOne<{ id: string }>(
    `
      update public.notifications
      set is_read = true,
          read_at = coalesce(read_at, now())
      where id = $4
        and organization_id = $1
        and organization_member_id = $2
        and cabinet = $3
        and is_read = false
        and created_at >= now() - ($5::int * interval '1 day')
      returning id
    `,
    [
      membership.organizationId,
      membership.id,
      cabinet,
      notificationId,
      NOTIFICATION_RETENTION_DAYS,
    ],
  );

  return Boolean(row);
}

type BookingNotificationEventKey = Extract<
  NotificationEventKey,
  "student_booking_created" | "booking_cancelled"
>;

async function createBookingNotifications({
  organizationId,
  instructorId,
  bookingId,
  eventKey,
  bookingStatus,
  title,
  bodyFormat,
}: {
  organizationId: string;
  instructorId: string;
  bookingId: string;
  eventKey: BookingNotificationEventKey;
  bookingStatus: "confirmed" | "cancelled";
  title: string;
  bodyFormat: string;
}): Promise<number> {
  const rows = await queryRows<{ id: string }>(
    `
      with booking_context as (
        select
          b.id as booking_id,
          b.student_label,
          s.id as slot_id,
          s.instructor_id,
          d.date,
          s.start_time,
          s.end_time,
          coalesce(i.timezone, 'Europe/Moscow') as timezone
        from public.bookings b
        join public.slots s
          on s.id = b.slot_id
        join public.schedule_days d
          on d.id = s.schedule_day_id
         and d.instructor_id = s.instructor_id
        join public.instructors i
          on i.id = s.instructor_id
        where b.id = $3
          and b.status = $4
          and s.instructor_id = $2
      )
      insert into public.notifications (
        organization_id,
        organization_member_id,
        event_key,
        title,
        body,
        action_url,
        cabinet,
        payload
      )
      select
        m.organization_id,
        m.id,
        $5,
        $7,
        format(
          $6,
          context.student_label,
          to_char(context.date, 'DD.MM.YYYY'),
          to_char(context.start_time at time zone context.timezone, 'HH24:MI'),
          to_char(context.end_time at time zone context.timezone, 'HH24:MI')
        ),
        '/admin/schedule',
        'instructor',
        jsonb_build_object(
          'bookingId', context.booking_id,
          'slotId', context.slot_id,
          'instructorId', context.instructor_id,
          'date', context.date::text
        )
      from booking_context context
      join public.organization_members m
        on m.organization_id = $1
       and m.is_active = true
       and (
         (m.role = 'owner' and m.instructor_id = context.instructor_id)
         or (m.role = 'instructor' and m.instructor_id = context.instructor_id)
       )
      left join public.notification_preferences preference
        on preference.organization_member_id = m.id
       and preference.event_key = $5
      where coalesce(preference.is_enabled, true)
        and not exists (
          select 1
          from public.notifications existing
          where existing.organization_member_id = m.id
            and existing.cabinet = 'instructor'
            and existing.event_key = $5
            and existing.payload ->> 'bookingId' = context.booking_id::text
        )
      returning id
    `,
    [
      organizationId,
      instructorId,
      bookingId,
      bookingStatus,
      eventKey,
      bodyFormat,
      title,
    ],
  );

  return rows.length;
}

export function createStudentBookingNotifications({
  organizationId,
  instructorId,
  bookingId,
}: {
  organizationId: string;
  instructorId: string;
  bookingId: string;
}) {
  return createBookingNotifications({
    organizationId,
    instructorId,
    bookingId,
    eventKey: "student_booking_created",
    bookingStatus: "confirmed",
    title: "Ученик записался на занятие",
    bodyFormat: "Ученик %s записался на занятие %s, %s–%s.",
  });
}

export function createBookingCancellationNotifications({
  organizationId,
  instructorId,
  bookingId,
}: {
  organizationId: string;
  instructorId: string;
  bookingId: string;
}) {
  return createBookingNotifications({
    organizationId,
    instructorId,
    bookingId,
    eventKey: "booking_cancelled",
    bookingStatus: "cancelled",
    title: "Запись отменена",
    bodyFormat: "Запись ученика %s отменена: занятие %s, %s–%s.",
  });
}

export async function createLessonReviewNotifications({
  organizationId,
  instructorId,
  reviewId,
}: {
  organizationId: string;
  instructorId: string;
  reviewId: string;
}): Promise<number> {
  const rows = await queryRows<{ id: string }>(
    `
      with review_context as (
        select
          lesson_reviews.id as review_id,
          lesson_reviews.booking_id,
          lesson_reviews.rating,
          bookings.student_label
        from public.lesson_reviews
        join public.bookings
          on bookings.id = lesson_reviews.booking_id
        where lesson_reviews.id = $3
          and lesson_reviews.organization_id = $1
          and lesson_reviews.instructor_id = $2
      )
      insert into public.notifications (
        organization_id,
        organization_member_id,
        event_key,
        title,
        body,
        action_url,
        cabinet,
        payload
      )
      select
        m.organization_id,
        m.id,
        $4,
        $6,
        format($5, context.student_label, context.rating),
        '/admin/rating',
        'instructor',
        jsonb_build_object(
          'reviewId', context.review_id,
          'bookingId', context.booking_id,
          'instructorId', $2,
          'rating', context.rating
        )
      from review_context context
      join public.organization_members m
        on m.organization_id = $1
       and m.is_active = true
       and (
         (m.role = 'owner' and m.instructor_id = $2)
         or (m.role = 'instructor' and m.instructor_id = $2)
       )
      left join public.notification_preferences preference
        on preference.organization_member_id = m.id
       and preference.event_key = $4
      where coalesce(preference.is_enabled, true)
        and not exists (
          select 1
          from public.notifications existing
          where existing.organization_member_id = m.id
            and existing.cabinet = 'instructor'
            and existing.event_key = $4
            and existing.payload ->> 'reviewId' = context.review_id::text
        )
      returning id
    `,
    [
      organizationId,
      instructorId,
      reviewId,
      "lesson_review_created",
      "Ученик %s оставил отзыв: %s/5.",
      "Новый отзыв",
    ],
  );

  return rows.length;
}

export async function createStudentRegistrationNotifications({
  organizationId,
  instructorId,
  requestId,
}: {
  organizationId: string;
  instructorId: string;
  requestId: string;
}): Promise<number> {
  const rows = await queryRows<{ id: string }>(
    `
      with request_context as (
        select
          id as request_id,
          instructor_id,
          concat_ws(' ', first_name, last_name) as student_name
        from public.student_registration_requests
        where id = $3
          and organization_id = $1
          and instructor_id = $2
      )
      insert into public.notifications (
        organization_id,
        organization_member_id,
        event_key,
        title,
        body,
        action_url,
        cabinet,
        payload
      )
      select
        m.organization_id,
        m.id,
        'student_registration_requested',
        'Заявка ученика',
        format('Ученик %s отправил заявку на доступ.', context.student_name),
        '/admin/students',
        'instructor',
        jsonb_build_object(
          'requestId', context.request_id,
          'instructorId', context.instructor_id
        )
      from request_context context
      join public.organization_members m
        on m.organization_id = $1
       and m.is_active = true
       and (
         (m.role = 'owner' and m.instructor_id = context.instructor_id)
         or (m.role = 'instructor' and m.instructor_id = context.instructor_id)
       )
      left join public.notification_preferences preference
        on preference.organization_member_id = m.id
       and preference.event_key = 'student_registration_requested'
      where coalesce(preference.is_enabled, true)
        and not exists (
          select 1
          from public.notifications existing
          where existing.organization_member_id = m.id
            and existing.cabinet = 'instructor'
            and existing.event_key = 'student_registration_requested'
            and existing.payload ->> 'requestId' = context.request_id::text
        )
      returning id
    `,
    [organizationId, instructorId, requestId],
  );

  return rows.length;
}

export async function createStaffRegistrationNotifications({
  organizationId,
  invitationId,
  staffName,
}: {
  organizationId: string;
  invitationId: string;
  staffName: string;
}): Promise<number> {
  const rows = await queryRows<{ id: string }>(
    `
      insert into public.notifications (
        organization_id,
        organization_member_id,
        event_key,
        title,
        body,
        action_url,
        cabinet,
        payload
      )
      select
        m.organization_id,
        m.id,
        'staff_registration_requested',
        'Заявка сотрудника',
        format('Сотрудник %s отправил заявку на доступ.', $3),
        '/director/staff',
        'director',
        jsonb_build_object('invitationId', $2)
      from public.organization_members m
      left join public.notification_preferences preference
        on preference.organization_member_id = m.id
       and preference.event_key = 'staff_registration_requested'
      where m.organization_id = $1
        and m.role = 'owner'
        and m.is_active = true
        and coalesce(preference.is_enabled, true)
        and not exists (
          select 1
          from public.notifications existing
          where existing.organization_member_id = m.id
            and existing.cabinet = 'director'
            and existing.event_key = 'staff_registration_requested'
            and existing.payload ->> 'invitationId' = $2
        )
      returning id
    `,
    [organizationId, invitationId, staffName],
  );

  return rows.length;
}
