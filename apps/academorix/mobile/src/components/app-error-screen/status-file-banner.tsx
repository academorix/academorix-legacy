import { STATUS_FILE_PATH, type StatusFile } from "@academorix/domain";
import * as WebBrowser from "expo-web-browser";
import { CalendarClock, TriangleAlert } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";

import { BannerBar } from "@/src/components/ui/banner-bar";
import { consoleUrl } from "@/src/functions/console-url.function";
import { useI18n } from "@/src/components/i18n/i18n";
import {
  holdStatusFile,
  readStatusFile,
  STATUS_HOLD_EMPTY,
  startStatusPoller,
  statusView,
  type StatusFetch,
  type StatusView,
} from "@/src/functions/status-file";

/*
 * System status in the app (ACA-2938, promotion #10). `useStatusFile()` runs in the root stack next
 * to the remote-config gate and reads the edge's status file from the console's origin (the host
 * the app already links to) while the app is in the foreground, at most once a minute
 * (lib/status-file.ts decides everything; this file only wires AppState, fetch and the screen).
 *
 *   maintenance under way   the root renders the existing <MaintenanceScreen>
 *   incident / maintenance  <StatusFileBanner>: the existing feedback banner (BannerBar) with the
 *   to come                 status page's title (the owner-approved template text the operator
 *                           posted), "System status" to the report, and a close control
 *   anything unreadable     nothing: the app behaves exactly as it did before, except that
 *                           maintenance under way already on screen is kept through up to two
 *                           failed reads in a row (lib/status-file.ts `holdStatusFile`)
 *
 * The banner's visual is the existing feedback banner until the status banner board is approved
 * (ACA-2938 "board needed"). A closed banner stays closed for this app run, for that report and
 * state (domain `statusDismissKey`); the next state or report shows it again.
 */

/** What the person closed, for this app run (domain `statusDismissKey`). */
let dismissedKey: string | null = null;

const STATUS_FILE_URL = consoleUrl(STATUS_FILE_PATH);

const statusFetch: StatusFetch = (url, init) => fetch(url, init);

const subscribeForeground = (onChange: (foreground: boolean) => void) => {
  const sub = AppState.addEventListener("change", (s) => onChange(s === "active"));
  return () => sub.remove();
};

/** The status file's view for the root stack, and closing the banner. */
export function useStatusFile(): { view: StatusView; dismiss: (key: string) => void } {
  const [hold, setHold] = useState(STATUS_HOLD_EMPTY);
  const [dismissed, setDismissed] = useState<string | null>(dismissedKey);

  useEffect(
    () =>
      startStatusPoller({
        read: () => readStatusFile({ fetch: statusFetch, url: STATUS_FILE_URL, now: Date.now }),
        // A good read replaces what shows; maintenance under way rides out a short run of failed reads.
        onFile: (file: StatusFile | null) => setHold((prev) => holdStatusFile(prev, file)),
        subscribeForeground,
        // "unknown" at a cold start is the foreground (iOS reports it before the first change).
        foreground: AppState.currentState !== "background" && AppState.currentState !== "inactive",
        now: Date.now,
        setTimer: (run, ms) => setTimeout(run, ms),
        clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
      }),
    [],
  );

  const dismiss = useCallback((key: string) => {
    dismissedKey = key;
    setDismissed(key);
  }, []);

  return { view: statusView(hold.file, dismissed), dismiss };
}

/** The banner for an incident or maintenance to come; nothing for any other view. */
export function StatusFileBanner({
  view,
  onDismiss,
}: {
  view: StatusView;
  onDismiss: (key: string) => void;
}) {
  const { t } = useI18n();
  if (view.kind !== "banner") return null;
  const statusLabel = t("support.help.systemStatus");
  const line = view.title ?? statusLabel;
  return (
    <BannerBar
      tone={view.tone}
      icon={view.state === "incident" ? TriangleAlert : CalendarClock}
      testID={view.state === "incident" ? "banner.statusIncident" : "banner.statusMaintenance"}
      role={view.state === "incident" ? "alert" : "summary"}
      accessibilityLabel={line}
      actionLabel={statusLabel}
      onAction={() => void WebBrowser.openBrowserAsync(view.url).catch(() => undefined)}
      actionTestID="banner.status.open"
      dismissLabel={t("common.toast.dismiss")}
      onDismiss={() => onDismiss(view.dismissKey)}
      dismissTestID="banner.status.dismiss"
    >
      {line}
    </BannerBar>
  );
}
