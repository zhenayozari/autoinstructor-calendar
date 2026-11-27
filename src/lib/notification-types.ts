import type { NotificationEventKey } from "@/lib/notification-events";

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
