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
import { useI18n } from "@/lib/i18n";

/*
 * "Can't reach Academorix" (spec 059 R7, backlog 3D.9, docs/adr/0025). Mounted once inside the
 * console session, only in the desktop build (`app/root.tsx`), so both the main window and the
 * check-in station show it: the station must say so before a desk keeps scanning.
 *
 * Screens already loaded stay readable, nothing is queued or written to disk, and reconnecting
 * refetches whatever is on screen.
 */

/** While the API answers, ask again this often (an API that went away is noticed within a minute). */
const WATCH_EVERY_MS = 60_000;

export default function ConnectionBanner() {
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
