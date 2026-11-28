"use client";

import { AlertCircle, Bell, CheckCircle2, RefreshCw, Smartphone } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type PushNotificationHelpProps = {
  publicKey?: string;
};

type PushState =
  | "checking"
  | "enabled"
  | "not-enabled"
  | "blocked"
  | "ios-install"
  | "unsupported"
  | "insecure"
  | "missing-key";

type NavigatorWithStandalone = Navigator & {
  standalone?: boolean;
};

function isIosDevice() {
  const userAgent = navigator.userAgent;
  const isAppleMobileDevice = /iPhone|iPad|iPod/i.test(userAgent);
  const isTouchMac =
    navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;

  return isAppleMobileDevice || isTouchMac;
}

function isStandaloneApp() {
  const navigatorWithStandalone = navigator as NavigatorWithStandalone;

  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    navigatorWithStandalone.standalone === true
  );
}

function isPushSupported() {
  return (
    "Notification" in window &&
    "PushManager" in window &&
    "serviceWorker" in navigator &&
    typeof ServiceWorkerRegistration !== "undefined" &&
    "showNotification" in ServiceWorkerRegistration.prototype
  );
}

async function getServiceWorkerRegistration() {
  const existingRegistration = await navigator.serviceWorker.getRegistration("/");

  if (existingRegistration) {
    return existingRegistration;
  }

  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

export function PushNotificationHelp({ publicKey }: PushNotificationHelpProps) {
  const [state, setState] = useState<PushState>("checking");
  const [isRefreshing, setIsRefreshing] = useState(false);

  const checkState = useCallback(async () => {
    setIsRefreshing(true);

    try {
      if (!window.isSecureContext) {
        setState("insecure");
        return;
      }

      if (isIosDevice() && !isStandaloneApp()) {
        setState("ios-install");
        return;
      }

      if (!isPushSupported()) {
        setState("unsupported");
        return;
      }

      if (!publicKey) {
        setState("missing-key");
        return;
      }

      if (Notification.permission === "denied") {
        setState("blocked");
        return;
      }

      const registration = await getServiceWorkerRegistration();
      const subscription = await registration.pushManager.getSubscription();

      setState(subscription ? "enabled" : "not-enabled");
    } catch {
      setState("unsupported");
    } finally {
      setIsRefreshing(false);
    }
  }, [publicKey]);

  useEffect(() => {
    const initialCheck = window.setTimeout(() => {
      void checkState();
    }, 0);

    function refreshWhenVisible() {
      if (document.visibilityState === "visible") {
        void checkState();
      }
    }

    document.addEventListener("visibilitychange", refreshWhenVisible);
    window.addEventListener("focus", refreshWhenVisible);

    return () => {
      window.clearTimeout(initialCheck);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener("focus", refreshWhenVisible);
    };
  }, [checkState]);

  const isIos = typeof navigator !== "undefined" && isIosDevice();

  const stateCopy: Record<
    PushState,
    { title: string; description: string; tone: "muted" | "success" | "warning" }
  > = {
    checking: {
      title: "Проверяем уведомления на устройстве",
      description: "Подождите несколько секунд.",
      tone: "muted",
    },
    enabled: {
      title: "Уведомления на этом устройстве включены",
      description: "Новые важные события могут приходить даже при закрытой вкладке.",
      tone: "success",
    },
    "not-enabled": {
      title: "Уведомления на телефоне выключены",
      description: "Откройте меню ☰ → «Уведомления» → «Вкл.».",
      tone: "warning",
    },
    blocked: {
      title: "Уведомления запрещены в настройках",
      description: isIos
        ? "Разрешите уведомления для веб-приложения в настройках iPhone."
        : "Разрешите уведомления для этого сайта в настройках браузера.",
      tone: "warning",
    },
    "ios-install": {
      title: "Сначала добавьте сайт на экран «Домой»",
      description: "Это обязательный шаг для push-уведомлений на iPhone и iPad.",
      tone: "warning",
    },
    unsupported: {
      title: "Push-уведомления недоступны",
      description: "Попробуйте открыть приложение в Safari на iPhone или Chrome на Android.",
      tone: "warning",
    },
    insecure: {
      title: "Нужен защищённый адрес сайта",
      description: "Уведомления работают через HTTPS. Откройте приложение по защищённой ссылке.",
      tone: "warning",
    },
    "missing-key": {
      title: "Уведомления пока не настроены на сервере",
      description: "Публичный ключ push-уведомлений ещё не передан приложению.",
      tone: "warning",
    },
  };

  const copy = stateCopy[state];
  const Icon = state === "enabled" ? CheckCircle2 : state === "checking" ? Bell : AlertCircle;

  return (
    <div className="shrink-0 rounded-2xl border border-zinc-200 bg-white p-3 text-left shadow-sm">
      <div className="flex items-start gap-2.5">
        <span
          className={cn(
            "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
            copy.tone === "success"
              ? "bg-emerald-100 text-emerald-700"
              : copy.tone === "warning"
                ? "bg-amber-100 text-amber-700"
                : "bg-zinc-200 text-zinc-600",
          )}
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-zinc-950">
            Инструкция по уведомлениям
          </p>
          <p className="mt-1 text-xs font-semibold text-zinc-800">{copy.title}</p>
          <p className="mt-1 text-xs leading-relaxed text-zinc-600">{copy.description}</p>
        </div>
      </div>

      {state === "ios-install" ? (
        <ol className="mt-2 space-y-1 pl-5 text-xs leading-relaxed text-zinc-600">
          <li>В Safari нажмите «Поделиться».</li>
          <li>Выберите «На экран “Домой”».</li>
          <li>Откройте приложение с нового значка и включите уведомления.</li>
        </ol>
      ) : null}

      {state === "blocked" ? (
        <p className="mt-2 text-xs leading-relaxed text-zinc-600">
          На Android: настройки сайта в браузере → «Уведомления» → «Разрешить».
          На iPhone: настройки iPhone → «Уведомления» → приложение сайта → разрешить.
        </p>
      ) : null}

      {state === "not-enabled" ? (
        <div className="mt-2 flex items-start gap-2 text-xs leading-relaxed text-zinc-600">
          <Smartphone className="mt-0.5 size-3.5 shrink-0" />
          <p>После включения нажмите «Отправить тест» в настройках, чтобы проверить устройство.</p>
        </div>
      ) : null}

      <button
        type="button"
        className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 underline-offset-2 hover:underline disabled:opacity-60"
        onClick={() => void checkState()}
        disabled={isRefreshing}
      >
        <RefreshCw className={cn("size-3.5", isRefreshing && "animate-spin")} />
        Проверить снова
      </button>
    </div>
  );
}
