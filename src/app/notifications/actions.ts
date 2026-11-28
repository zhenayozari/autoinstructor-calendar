"use server";

import { revalidatePath } from "next/cache";
import { requireActiveOrganizationMember } from "@/lib/auth";
import {
  getNotificationInboxForMember,
  getUnreadNotificationCountForMember,
  markAllNotificationsReadForMember,
  markNotificationReadForMember,
} from "@/lib/notifications";
import type { NotificationInbox } from "@/lib/notification-types";
import type { NotificationCabinet } from "@/lib/notification-types";

export type MarkAllNotificationsReadState = {
  ok: boolean;
  updatedCount: number;
  message: string;
};

export async function getNotificationInboxAction(
  cabinet: NotificationCabinet,
): Promise<NotificationInbox> {
  const membership = await requireActiveOrganizationMember();

  return getNotificationInboxForMember(membership, cabinet);
}

export async function getUnreadNotificationCountAction(
  cabinet: NotificationCabinet,
): Promise<number> {
  const membership = await requireActiveOrganizationMember();

  return getUnreadNotificationCountForMember(membership, cabinet);
}

export async function markNotificationReadAction(
  cabinet: NotificationCabinet,
  notificationId: string,
): Promise<{ ok: boolean }> {
  const membership = await requireActiveOrganizationMember();
  const updated = await markNotificationReadForMember(
    membership,
    cabinet,
    notificationId,
  );

  if (updated) {
    revalidatePath(cabinet === "director" ? "/director" : "/admin");
  }

  return { ok: true };
}

export async function markAllNotificationsReadAction(
  cabinet: NotificationCabinet,
): Promise<MarkAllNotificationsReadState> {
  const membership = await requireActiveOrganizationMember();
  const updatedCount = await markAllNotificationsReadForMember(membership, cabinet);

  revalidatePath(cabinet === "director" ? "/director" : "/admin");

  return {
    ok: true,
    updatedCount,
    message: "Все уведомления отмечены прочитанными.",
  };
}
