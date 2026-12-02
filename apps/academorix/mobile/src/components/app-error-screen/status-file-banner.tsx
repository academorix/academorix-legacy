import { STATUS_FILE_PATH, type StatusFile } from "@academorix/domain";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";
import * as WebBrowser from "expo-web-browser";
import { LinkButton } from "heroui-native";
import { CalendarClock, TriangleAlert } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { AppState, Text, View } from "react-native";

import { BannerBar } from "@/src/components/ui/banner-bar";
import { bannerTone } from "@/src/components/ui/banner-bar-model";
import { consoleUrl } from "@/src/functions/console-url.function";
import { time, weekdayDayMonth } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import {
  holdStatusFile,
  readStatusFile,
  STATUS_HOLD_EMPTY,
  startStatusPoller,
  statusBannerWords,
  statusView,
  type StatusFetch,
  type StatusView,
} from "@/src/functions/status-file.function";

/*
 * System status in the app (ACA-2938, promotion #10). `useStatusFile()` runs in the root stack next
 * to the remote-config gate and reads the edge's status file from the console's origin (the host
 * the app already links to) while the app is in the foreground, at most once a minute
 * (functions/status-file.function.ts decides everything; this file only wires AppState, fetch and the screen).
 *
 *   maintenance under way   the root renders the existing <MaintenanceScreen>
 *   incident / maintenance  <StatusFileBanner>: the existing feedback banner (BannerBar). The first
 *   to come                 line is the localised line for the stage; the posted title follows as a
 *                           muted line only when the post carries the app's language, otherwise
 *                           "Details on the status page" opens the post beside "System status"
 *                           (bb3, CTO 1 Dec 2026); a close control
 *   anything unreadable     nothing: the app behaves exactly as it did before, except that
 *                           maintenance under way already on screen is kept through up to two
 *                           failed reads in a row (functions/status-file.function.ts `holdStatusFile`)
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

/** Opens a page of the status page in the in-app browser. */
const openStatusPage = (url: string) =>
  void WebBrowser.openBrowserAsync(url).catch(() => undefined);

/** A link in the banner: underlined words in the bar's tone, a 44 pt target. */
function BannerLink({
  label,
  testID,
  fg,
  onPress,
}: {
  label: string;
  testID: string;
  fg: string;
  onPress: () => void;
}) {
  return (
    <LinkButton
      size="sm"
      testID={testID}
      accessibilityLabel={label}
      className="h-auto min-h-11 px-2"
      hitSlop={6}
      onPress={onPress}
    >
      <LinkButton.Label className={`font-body-semibold text-sm underline ${fg}`}>
        {label}
      </LinkButton.Label>
    </LinkButton>
  );
}

/**
 * The banner for an incident or maintenance to come; nothing for any other view. The localised line
 * is first; then the posted title (muted, one line) with "System status" at the trailing side, or,
 * when the post does not carry the app's language, "Details on the status page" beside
 * "System status" under the line.
 */
export function StatusFileBanner({
  view,
  onDismiss,
}: {
  view: StatusView;
  onDismiss: (key: string) => void;
}) {
  const { t, locale } = useI18n();
  if (view.kind !== "banner") return null;
  const { fg } = bannerTone(view.tone);
  const statusLabel = t("status.banner.open");
  const words = statusBannerWords(view, {
    language: ACADEMORIX_LOCALES.get(locale).catalog,
    t,
    date: (iso) => weekdayDayMonth(new Date(iso)),
    time,
  });
  const secondary = words.secondary;
  const postedOn = t("status.banner.postedOn");
  return (
    <BannerBar
      tone={view.tone}
      icon={view.state === "incident" ? TriangleAlert : CalendarClock}
      testID={view.state === "incident" ? "banner.statusIncident" : "banner.statusMaintenance"}
      role={view.state === "incident" ? "alert" : "summary"}
      accessibilityLabel={
        secondary.kind === "title" ? `${words.line} ${postedOn}: ${secondary.title}` : words.line
      }
      {...(secondary.kind === "title"
        ? {
            actionLabel: statusLabel,
            onAction: () => openStatusPage(view.url),
            actionTestID: "banner.status.open",
          }
        : {})}
      dismissLabel={t("status.banner.close")}
      onDismiss={() => onDismiss(view.dismissKey)}
      dismissTestID="banner.status.dismiss"
    >
      <View className="min-w-0 flex-1 gap-1">
        <Text testID="banner.status.line" className={`font-body text-sm leading-5 ${fg}`}>
          {words.line}
        </Text>
        {secondary.kind === "title" ? (
          <Text
            testID="banner.status.title"
            numberOfLines={1}
            ellipsizeMode="tail"
            className="font-body text-xs leading-4 text-muted"
          >
            {`${postedOn} `}
            <Text style={{ writingDirection: secondary.lang === "ar" ? "rtl" : "ltr" }}>
              {secondary.title}
            </Text>
          </Text>
        ) : (
          <View className="-ms-2 flex-row flex-wrap items-center">
            <BannerLink
              label={t("status.banner.details")}
              testID="banner.status.details"
              fg={fg}
              onPress={() => openStatusPage(secondary.url)}
            />
            <BannerLink
              label={statusLabel}
              testID="banner.status.open"
              fg={fg}
              onPress={() => openStatusPage(view.url)}
            />
          </View>
        )}
      </View>
    </BannerBar>
  );
}
