import "server-only";

import type { ActiveOrganizationMembership } from "@/lib/auth";
import type { NotificationEventKey } from "@/lib/notification-events";
import { queryOne, queryRows } from "@/lib/db/postgres";

const DEFAULT_NOTIFICATION_LIMIT = 50;
const MAX_NOTIFICATION_LIMIT = 100;

type NotificationRow = {
  id: string;
  event_key: NotificationEventKey;
  title: string;
  body: string;
  action_url: string | null;
  payload: Record<string, unknown>;
  is_read: boolean;
  read_at: Date | null;
  created_at: Date;
};

export type NotificationItem = {
  id: string;
  eventKey: NotificationEventKey;
  title: string;
  body: string;
  actionUrl: string | null;
  payload: Record<string, unknown>;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
};

export type NotificationInbox = {
  items: NotificationItem[];
  unreadCount: number;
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

function mapNotification(row: NotificationRow): NotificationItem {
  return {
    id: row.id,
    eventKey: row.event_key,
    title: row.title,
    body: row.body,
    actionUrl: row.action_url,
    payload: row.payload,
    isRead: row.is_read,
    readAt: toIsoString(row.read_at),
    createdAt: toIsoString(row.created_at) ?? new Date(0).toISOString(),
  };
}

export async function getNotificationsForMember(
  membership: ActiveOrganizationMembership,
  limit = DEFAULT_NOTIFICATION_LIMIT,
): Promise<NotificationItem[]> {
  if (!canReceiveNotifications(membership)) {
    return [];
  }

  const rows = await queryRows<NotificationRow>(
    `
      select id, event_key, title, body, action_url, payload,
             is_read, read_at, created_at
      from public.notifications
      where organization_id = $1
        and organization_member_id = $2
      order by created_at desc, id desc
      limit ${normalizeLimit(limit)}
    `,
    [membership.organizationId, membership.id],
  );

  return rows.map(mapNotification);
}

export async function getUnreadNotificationCountForMember(
  membership: ActiveOrganizationMembership,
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
        and is_read = false
    `,
    [membership.organizationId, membership.id],
  );

  return row?.unread_count ?? 0;
}

export async function getNotificationInboxForMember(
  membership: ActiveOrganizationMembership,
  limit = DEFAULT_NOTIFICATION_LIMIT,
): Promise<NotificationInbox> {
  if (!canReceiveNotifications(membership)) {
    return { items: [], unreadCount: 0 };
  }

  const [items, unreadCount] = await Promise.all([
    getNotificationsForMember(membership, limit),
    getUnreadNotificationCountForMember(membership),
  ]);

  return { items, unreadCount };
}

export async function markAllNotificationsReadForMember(
  membership: ActiveOrganizationMembership,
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
          and is_read = false
        returning id
      )
      select count(*)::int as updated_count
      from updated
    `,
    [membership.organizationId, membership.id],
  );

  return row?.updated_count ?? 0;
}
