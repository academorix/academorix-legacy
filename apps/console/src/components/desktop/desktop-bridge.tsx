import { Button } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { notify } from "@/components/platform/notify";
import { backend } from "@/lib/api";
import {
  BACKOFF_FIRST_MS,
  DOWN_AFTER_MS,
  nextBackoff,
  reachable,
} from "@/lib/desktop/connectivity";
import { invoke, windowLabel } from "@/lib/desktop/runtime";
import { FILE_SAVED_EVENT, FILE_SAVE_FAILED_EVENT } from "@/lib/desktop/save-file";
import { useI18n } from "@/lib/i18n";

/*
 * What the desktop app adds to the page itself (docs/adr/0023). Mounted once, inside the console
 * session, only in the desktop build. Deep links, the updater, the menu, the tray and native
 * notifications are the shell's own (`lib/desktop-shell.ts`, `lib/desktop.ts`); this is the rest:
 *
 *   external links  an https link to another site opens the system browser, never replaces the app
 *   file saves      the toasts for the native "Save as" (lib/desktop/save-file.ts)
 *   connection      the "can't reach Academorix" banner with retry; screens already loaded stay
 *                   readable and nothing is written to disk (spec 059 R7). Both windows show it:
 *                   the check-in station must say so before a desk keeps scanning.
 *
 * The check-in station window holds a smaller set of commands (capabilities/kiosk.json), so it
 * only runs the banner.
 */
export default function DesktopBridge() {
  const main = windowLabel() === "main";
  return (
    <>
      {main ? <ExternalLinks /> : null}
      {main ? <FileToasts /> : null}
      <ConnectionBanner />
    </>
  );
}

// --- external links -----------------------------------------------------------------------------

function ExternalLinks() {
  const { t } = useI18n();
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement) || e.defaultPrevented) return;
      let url: URL;
      try {
        url = new URL(a.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin === window.location.origin || !/^https?:$/.test(url.protocol)) return;
      e.preventDefault();
      void invoke("open_external", { url: url.toString() }).catch(() =>
        notify.danger(t("console.desktop.signIn.openFailed")),
      );
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [t]);
  return null;
}

// --- file toasts --------------------------------------------------------------------------------

function FileToasts() {
  const { t } = useI18n();
  useEffect(() => {
    const name = (e: Event) => String((e as CustomEvent<{ name?: string }>).detail?.name ?? "");
    const saved = (e: Event) => notify.success(t("console.desktop.file.saved", { name: name(e) }));
    const failed = (e: Event) => notify.danger(t("console.desktop.file.failed", { name: name(e) }));
    window.addEventListener(FILE_SAVED_EVENT, saved);
    window.addEventListener(FILE_SAVE_FAILED_EVENT, failed);
    return () => {
      window.removeEventListener(FILE_SAVED_EVENT, saved);
      window.removeEventListener(FILE_SAVE_FAILED_EVENT, failed);
    };
  }, [t]);
  return null;
}

// --- connection ---------------------------------------------------------------------------------

/** While the API answers, ask again this often (an API that went away is noticed within a minute). */
const WATCH_EVERY_MS = 60_000;

function ConnectionBanner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const origin = backend?.baseURL ?? null;
  // The banner shows after the API has been unreachable for DOWN_AFTER_MS, not on a single blip.
  const [down, setDown] = useState(false);
  const [checking, setChecking] = useState(false);
  const failingSince = useRef<number | null>(null);
  const wait = useRef(BACKOFF_FIRST_MS);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const probeRef = useRef<() => Promise<void>>(async () => undefined);

  const schedule = useCallback((ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void probeRef.current(), ms);
  }, []);

  const probe = useCallback(async () => {
    if (!origin) return;
    setChecking(true);
    const ok = await reachable(origin);
    setChecking(false);
    if (ok) {
      const wasDown =
        failingSince.current !== null && Date.now() - failingSince.current >= DOWN_AFTER_MS;
      failingSince.current = null;
      wait.current = BACKOFF_FIRST_MS;
      setDown(false);
      if (wasDown) {
        notify.success(t("console.desktop.offline.back"));
        // Everything read while offline is stale: refetch what is on screen.
        void qc.invalidateQueries();
      }
      schedule(WATCH_EVERY_MS);
      return;
    }
    failingSince.current ??= Date.now();
    setDown(Date.now() - failingSince.current >= DOWN_AFTER_MS);
    const delay = wait.current;
    wait.current = nextBackoff(delay);
    schedule(delay);
  }, [origin, qc, schedule, t]);
  probeRef.current = probe;

  useEffect(() => {
    schedule(WATCH_EVERY_MS);
    const offline = () => {
      failingSince.current ??= Date.now() - DOWN_AFTER_MS;
      setDown(true);
      schedule(BACKOFF_FIRST_MS);
    };
    const online = () => void probeRef.current();
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, [schedule]);

  if (!down) return null;
  return (
    <div
      className="fixed inset-x-0 top-0 z-[60] flex flex-wrap items-center justify-center gap-3 bg-warning-soft px-4 py-2 text-center type-small text-warning-soft-foreground"
      role="status"
    >
      <span>{t("console.desktop.offline.banner")}</span>
      <Button isPending={checking} size="sm" variant="secondary" onPress={() => void probe()}>
        {checking ? t("console.desktop.offline.checking") : t("console.desktop.offline.retry")}
      </Button>
    </div>
  );
}
