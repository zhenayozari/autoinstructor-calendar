"use server";

import { revalidatePath } from "next/cache";
import { requireActiveOrganizationMember } from "@/lib/auth";
import {
  getNotificationInboxForMember,
  markAllNotificationsReadForMember,
} from "@/lib/notifications";
import type { NotificationInbox } from "@/lib/notification-types";

export type MarkAllNotificationsReadState = {
  ok: boolean;
  updatedCount: number;
  message: string;
};

export async function getNotificationInboxAction(): Promise<NotificationInbox> {
  const membership = await requireActiveOrganizationMember();

  return getNotificationInboxForMember(membership);
}

export async function markAllNotificationsReadAction(): Promise<MarkAllNotificationsReadState> {
  const membership = await requireActiveOrganizationMember();
  const updatedCount = await markAllNotificationsReadForMember(membership);

  revalidatePath("/admin");
  revalidatePath("/director");

  return {
    ok: true,
    updatedCount,
    message: "Все уведомления отмечены прочитанными.",
  };
}
