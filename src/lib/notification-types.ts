import type { NotificationEventKey } from "@/lib/notification-events";

export const notificationCabinets = ["instructor", "director"] as const;

export type NotificationCabinet = (typeof notificationCabinets)[number];

export function isNotificationCabinet(value: unknown): value is NotificationCabinet {
  return (
    typeof value === "string" &&
    notificationCabinets.includes(value as NotificationCabinet)
  );
}

export type NotificationItem = {
  id: string;
  cabinet: NotificationCabinet;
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
