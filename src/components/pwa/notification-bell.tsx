"use client";

import Link from "next/link";
import { Bell, CheckCheck, LoaderCircle, X } from "lucide-react";
import { useState } from "react";
import { usePathname } from "next/navigation";
import {
  getNotificationInboxAction,
  markAllNotificationsReadAction,
} from "@/app/notifications/actions";
import { Button } from "@/components/ui/button";
import type {
  NotificationInbox,
  NotificationItem,
} from "@/lib/notification-types";
import { cn } from "@/lib/utils";

type NotificationBellProps = {
  initialInbox: NotificationInbox;
};

function formatNotificationDate(value: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function NotificationContent({ notification }: { notification: NotificationItem }) {
  return (
    <div
      className={cn(
        "rounded-xl border px-3 py-3 transition-colors",
        notification.isRead
          ? "border-zinc-200 bg-white"
          : "border-blue-200 bg-blue-50/70",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold text-zinc-950">{notification.title}</p>
        {!notification.isRead && (
          <span
            className="mt-1 size-2 shrink-0 rounded-full bg-blue-600"
            aria-label="Непрочитано"
          />
        )}
      </div>
      <p className="mt-1 text-sm leading-5 text-zinc-700">{notification.body}</p>
      <p className="mt-2 text-xs text-zinc-500">
        {formatNotificationDate(notification.createdAt)}
      </p>
    </div>
  );
}

export function NotificationBell({ initialInbox }: NotificationBellProps) {
  const pathname = usePathname();
  const [openPathname, setOpenPathname] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isMarkingRead, setIsMarkingRead] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [inbox, setInbox] = useState(initialInbox);
  const isOpen = openPathname === pathname;

  async function toggleInbox() {
    setErrorMessage(null);

    if (isOpen) {
      setOpenPathname(null);
      return;
    }

    setOpenPathname(pathname);
    setIsLoading(true);

    try {
      setInbox(await getNotificationInboxAction());
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Не удалось загрузить уведомления.",
      );
    } finally {
      setIsLoading(false);
    }
  }

  async function markAllAsRead() {
    setErrorMessage(null);
    setIsMarkingRead(true);

    try {
      const result = await markAllNotificationsReadAction();

      if (!result.ok) {
        setErrorMessage(result.message);
        return;
      }

      const readAt = new Date().toISOString();
      setInbox((current) => ({
        unreadCount: 0,
        items: current.items.map((item) =>
          item.isRead ? item : { ...item, isRead: true, readAt },
        ),
      }));
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Не удалось отметить уведомления прочитанными.",
      );
    } finally {
      setIsMarkingRead(false);
    }
  }

  return (
    <div className="relative shrink-0">
      <Button
        variant="outline"
        size="icon-sm"
        onClick={toggleInbox}
        aria-label={
          inbox.unreadCount > 0
            ? `Уведомления, непрочитанных: ${inbox.unreadCount}`
            : "Уведомления"
        }
        aria-expanded={isOpen}
        aria-haspopup="dialog"
      >
        <Bell className="size-4" />
        {inbox.unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold leading-4 text-white">
            {inbox.unreadCount > 99 ? "99+" : inbox.unreadCount}
          </span>
        )}
      </Button>

      {isOpen && (
        <div
          className="fixed left-3 right-3 top-[calc(env(safe-area-inset-top,0px)+3.75rem)] z-50 overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[min(92vw,420px)]"
          role="dialog"
          aria-label="Уведомления"
        >
          <div className="flex items-start justify-between gap-3 border-b px-4 py-3">
            <div>
              <p className="font-semibold text-zinc-950">Уведомления</p>
              <p className="mt-1 text-xs text-zinc-500">
                {inbox.unreadCount > 0
                  ? `Непрочитанных: ${inbox.unreadCount}`
                  : "Непрочитанных уведомлений нет"}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setOpenPathname(null)}
              aria-label="Закрыть уведомления"
            >
              <X className="size-4" />
            </Button>
          </div>

          <div className="flex items-center justify-end border-b px-4 py-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={markAllAsRead}
              disabled={
                isMarkingRead || isLoading || inbox.unreadCount === 0
              }
            >
              {isMarkingRead ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <CheckCheck />
              )}
              Отметить всё прочитанным
            </Button>
          </div>

          {errorMessage && (
            <p className="mx-4 mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {errorMessage}
            </p>
          )}

          <div className="max-h-[min(60vh,480px)] space-y-2 overflow-y-auto p-3">
            {isLoading ? (
              <div className="flex items-center justify-center gap-2 px-3 py-8 text-sm text-zinc-500">
                <LoaderCircle className="size-4 animate-spin" />
                Загружаем уведомления…
              </div>
            ) : inbox.items.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-zinc-500">
                Уведомлений пока нет.
              </p>
            ) : (
              inbox.items.map((notification) =>
                notification.actionUrl ? (
                  <Link
                    key={notification.id}
                    href={notification.actionUrl}
                    onClick={() => setOpenPathname(null)}
                    className="block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    <NotificationContent notification={notification} />
                  </Link>
                ) : (
                  <div key={notification.id}>
                    <NotificationContent notification={notification} />
                  </div>
                ),
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}
