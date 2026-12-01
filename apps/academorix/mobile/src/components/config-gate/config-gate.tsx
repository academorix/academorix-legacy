import { useTrack } from "@academorix/analytics/native";
import {
  cacheAgeBucket,
  configRenderSource,
  updateDecision,
  updateNoticeDue,
  type BootstrapInput,
  type UpdateDecision,
} from "@academorix/api";
import { useBootstrapConfig, useConfigForeground, useMyConfig } from "@academorix/api/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, Linking, Text, View } from "react-native";

import { BannerBar } from "@/src/components/ui/banner-bar";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { formatDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import {
  APP_PLATFORM,
  APP_VERSION,
  configStore,
  setLiveMember,
  setMaintenance,
} from "@/src/functions/remote-config.function";

/*
 * Remote config gates for the mobile app (spec 042). `useConfigGate()` runs in the root stack:
 *
 *   force     a build below `forceUpdateBelow` (live policy, else the cached one however old —
 *             6.4) renders <UpdateScreen> instead of any tab (1.4)
 *   notice    below `minimumVersion`: a dismissible alert at most once a day (1.5)
 *   status    maintenance → <MaintenanceScreen>; the http client refuses every non-config call
 *             (1.3)
 *   offline   the Cached Config when it is ≤ 7 days old (6.2), else built-in defaults with the
 *             "limited mode" notice (6.3); a failed fetch with nothing cached retries every 30 s
 *
 * <MemberConfigSync> (signed in) caches the Member Config and applies its module set live (5.5).
 * Foreground after ≥ 5 minutes re-validates both with their ETags (5.4).
 */

const subscribeAppState = (onChange: (foreground: boolean) => void) => {
  const sub = AppState.addEventListener("change", (s) => onChange(s === "active"));
  return () => sub.remove();
};

export interface ConfigGateState {
  decision: UpdateDecision;
  updateUrl: string | null;
  maintenance: { message: string | null; until: string | null } | null;
  /** Offline with no usable cache: built-in defaults (show the limited-mode notice). */
  limited: boolean;
}

export function useConfigGate(): ConfigGateState {
  const { t } = useI18n();
  const track = useTrack();
  const input = useMemo<BootstrapInput>(
    () => ({ platform: APP_PLATFORM, version: APP_VERSION }),
    [],
  );
  const [cached] = useState(() => configStore.bootstrap());
  const [mountedAt] = useState(() => Date.now());
  const q = useBootstrapConfig(input, cached);
  useConfigForeground(subscribeAppState);

  const live = q.isFetchedAfterMount && q.status === "success";
  const source = configRenderSource({
    online: live,
    cachedAt: cached?.storedAt ?? null,
    now: mountedAt,
  });
  const config = live || source.source === "cache" ? q.data : undefined;
  setMaintenance(config?.status ?? null);

  useEffect(() => {
    if (live && q.data) configStore.saveBootstrap(q.data);
  }, [live, q.data]);

  const policy = q.data?.release ?? cached?.payload.release;
  const decision: UpdateDecision = policy ? updateDecision(APP_VERSION, policy) : "none";
  const maintenance =
    config?.status.state === "maintenance"
      ? { message: config.status.message, until: config.status.until }
      : null;
  const limited = q.isError && source.limited;
  const inMaintenance = maintenance !== null;

  const tracked = useRef(new Set<string>());
  useEffect(() => {
    const props = {
      platform: APP_PLATFORM,
      app_version: APP_VERSION,
      cache_age: cacheAgeBucket(cached?.storedAt ?? null, Date.now()),
    };
    const once = (key: string, send: () => void) => {
      if (tracked.current.has(key)) return;
      tracked.current.add(key);
      send();
    };
    if (live) once("loaded", () => track("config_loaded", { ...props, outcome: "network" }));
    if (q.isError && source.source !== "network")
      once("offline", () =>
        track("config_offline_fallback", {
          ...props,
          outcome: source.source === "cache" ? "cache" : "defaults",
        }),
      );
    if (decision === "force")
      once("force", () => track("config_update_required", { ...props, outcome: "force" }));
    if (inMaintenance)
      once("maintenance", () =>
        track("config_maintenance_shown", { ...props, outcome: "maintenance" }),
      );
  }, [live, q.isError, source.source, decision, inMaintenance, cached, track]);

  useEffect(() => {
    if (decision !== "notice" || !updateNoticeDue(configStore.lastNotice(), Date.now())) return;
    configStore.markNotice();
    track("config_update_required", {
      platform: APP_PLATFORM,
      app_version: APP_VERSION,
      outcome: "notice",
      cache_age: cacheAgeBucket(cached?.storedAt ?? null, Date.now()),
    });
    const url = policy?.updateUrl ?? null;
    Alert.alert(
      t("mobile.configGate.updateAvailable"),
      t("mobile.configGate.newerVersion"),
      url
        ? [
            { text: t("mobile.configGate.later"), style: "cancel" },
            { text: t("mobile.configGate.update"), onPress: () => void Linking.openURL(url) },
          ]
        : [{ text: t("mobile.configGate.ok") }],
    );
  }, [decision, policy, cached, track, t]);

  return { decision, updateUrl: policy?.updateUrl ?? null, maintenance, limited };
}

/** Signed in: the Member Config for the active academy, cached and applied live. */
export function MemberConfigSync() {
  const [cached] = useState(() => configStore.member());
  const q = useMyConfig(true, cached);
  useEffect(() => {
    if (!q.data) return;
    setLiveMember(q.data);
    if (q.isFetchedAfterMount && q.status === "success") configStore.saveMember(q.data);
  }, [q.data, q.isFetchedAfterMount, q.status]);
  return null;
}

/* The full-screen states render before the signed-in app, in the device language, each as the shared
   whole-screen message with its brand illustration (apps/academorix/help/src/internal/standards/ui.md, "Full-page states always
   carry a brand illustration"). The set has no drawing of an update or of maintenance: `onboarding`
   and `error` are the nearest. */

export function UpdateScreen({ url }: { url: string | null }) {
  const { t } = useI18n();
  return (
    <View accessibilityRole="alert" className="flex-1 bg-background">
      <MessageScreen
        shell="plain"
        illustration="onboarding"
        testID="state.updateRequired"
        title={t("mobile.configGate.updateRequired")}
        description={t("mobile.configGate.unsupported")}
        {...(url
          ? {
              action: {
                label: t("mobile.configGate.update"),
                accessibilityLabel: t("mobile.configGate.updateA11y"),
                onPress: () => void Linking.openURL(url),
              },
            }
          : {})}
      >
        {url ? null : (
          <Text className="px-8 pb-10 text-center text-sm text-muted">
            {t("mobile.configGate.updateFromStore")}
          </Text>
        )}
      </MessageScreen>
    </View>
  );
}

export function MaintenanceScreen({
  message,
  until,
}: {
  message: string | null;
  until: string | null;
}) {
  const { t } = useI18n();
  const back = until ? new Date(until) : null;
  return (
    <View accessibilityRole="alert" className="flex-1 bg-background">
      <MessageScreen
        shell="plain"
        illustration="error"
        testID="state.maintenance"
        title={t("mobile.configGate.maintenance")}
        description={message ?? t("mobile.configGate.maintenanceBody")}
      >
        {back && !Number.isNaN(back.getTime()) ? (
          <Text className="px-8 pb-10 text-center text-sm text-muted">
            {t("mobile.configGate.expectedBack", {
              when: formatDate(back, { dateStyle: "short", timeStyle: "medium" }),
            })}
          </Text>
        ) : null}
      </MessageScreen>
    </View>
  );
}

/** Offline with no cache younger than 7 days: the app runs on built-in defaults (6.3). */
export function LimitedModeNotice() {
  const { t } = useI18n();
  return (
    <BannerBar tone="warning" centered snug testID="banner.unreachable">
      {t("mobile.configGate.limited")}
    </BannerBar>
  );
}
