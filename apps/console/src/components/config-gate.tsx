import { useTrack } from "@academorix/analytics/react";
import {
  cacheAgeBucket,
  configRenderSource,
  updateDecision,
  updateNoticeDue,
  type BootstrapInput,
} from "@academorix/api";
import { useBootstrapConfig, useConfigForeground, useMyConfig } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { setAcademyZone } from "@/components/dashboard/datetime";
import { notify } from "@/components/platform/notify";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useLocation } from "react-router";

import {
  APP_VERSION,
  cachedBootstrap,
  cachedMember,
  lastUpdateNotice,
  markUpdateNotice,
  setLiveMember,
  setMaintenance,
  storeBootstrap,
  storeMember,
} from "@/lib/remote-config";
import { useI18n } from "@/lib/i18n";
import { currentWorkspaceHint } from "@/lib/workspace-host";

/*
 * Remote config gates (spec 042) for the console and its installed PWA.
 *
 *   <ConfigGate>         before sign-in: the Bootstrap Config (workspace / invite hint). A build
 *                        below `forceUpdateBelow` shows <UpdateScreen> and nothing else (1.4);
 *                        maintenance shows <MaintenanceScreen> and the http client refuses every
 *                        non-config call (1.3); below `minimumVersion` a dismissible notice once a
 *                        day (1.5); unreachable → the cache (≤ 7 days) with an offline banner, else
 *                        built-in defaults, retried every 30 s (1.6, 6.8).
 *   <MemberConfigSync>   signed in: the Member Config, cached per academy (6.7) and applied live —
 *                        a new module set re-gates the navigation without a reload (5.5).
 *
 * Both re-validate after ≥ 5 minutes in a background tab (5.4). Display guidance only (7.4).
 */

/** The public authentication pages (spec 044): the offline bar there means the DEVICE is offline. */
const AUTH_PATHS = new Set([
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/reset-password",
  "/session-expired",
  "/signed-out",
]);

const subscribeOnline = (onChange: () => void) => {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
};
const browserOnline = () => navigator.onLine;
/** `navigator.onLine`, live. An unreachable API with the device online is NOT "offline". */
function useBrowserOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, browserOnline, () => true);
}

const subscribeVisibility = (onChange: (foreground: boolean) => void) => {
  const h = () => onChange(document.visibilityState === "visible");
  document.addEventListener("visibilitychange", h);
  return () => document.removeEventListener("visibilitychange", h);
};

/** The invite token on `/invite/accept?token=…` — a branding hint only. */
function inviteHint(): string | null {
  if (typeof window === "undefined" || window.location.pathname !== "/invite/accept") return null;
  return new URLSearchParams(window.location.search).get("token");
}

export function ConfigGate({ children }: { children: ReactNode }) {
  const track = useTrack();
  const input = useMemo<BootstrapInput>(
    () => ({
      platform: "web",
      version: APP_VERSION,
      hint: { workspace: currentWorkspaceHint(), invite: inviteHint() },
    }),
    [],
  );
  const [cached] = useState(cachedBootstrap);
  const [mountedAt] = useState(() => Date.now());
  const q = useBootstrapConfig(input, cached);
  useConfigForeground(subscribeVisibility);

  const live = q.isFetchedAfterMount && q.status === "success";
  // On the sign-in / sign-up pages an unreachable API is reported by the form that failed (a
  // translated "can't reach Academorix"); the bar there says only what the browser knows.
  const authPage = AUTH_PATHS.has(useLocation().pathname.replace(/\/+$/, "") || "/");
  const online = useBrowserOnline();
  const failed = q.isError;
  const source = configRenderSource({
    online: live,
    cachedAt: cached?.storedAt ?? null,
    now: mountedAt,
  });
  // With nothing live, a cache older than 7 days is not used (defaults instead).
  const config = live || source.source === "cache" ? q.data : undefined;
  setMaintenance(config?.status ?? null);

  const tracked = useRef<string | null>(null);
  useEffect(() => {
    if (!q.data || !live) return;
    storeBootstrap(q.data);
  }, [q.data, live]);
  useEffect(() => {
    const outcome = live ? "network" : failed ? source.source : null;
    if (!outcome || tracked.current === outcome) return;
    tracked.current = outcome;
    const props = {
      platform: "web" as const,
      app_version: APP_VERSION,
      cache_age: cacheAgeBucket(cached?.storedAt ?? null, Date.now()),
    };
    if (outcome === "network") track("config_loaded", { ...props, outcome: "network" });
    else track("config_offline_fallback", { ...props, outcome });
  }, [live, failed, source.source, cached, track]);

  // The update decision holds from the cache too, however old (6.4).
  const policy = q.data?.release ?? cached?.payload.release;
  const decision = policy ? updateDecision(APP_VERSION, policy) : "none";

  useEffect(() => {
    if (decision !== "notice" || !updateNoticeDue(lastUpdateNotice(), Date.now())) return;
    markUpdateNotice();
    notify.info("A newer version of the console is available.", {
      action: { label: "Reload", onPress: () => window.location.reload() },
    });
    track("config_update_required", {
      platform: "web",
      app_version: APP_VERSION,
      outcome: "notice",
      cache_age: cacheAgeBucket(cached?.storedAt ?? null, Date.now()),
    });
  }, [decision, cached, track]);

  const maintenance = config?.status.state === "maintenance";
  useEffect(() => {
    if (!maintenance && decision !== "force") return;
    const props = {
      platform: "web" as const,
      app_version: APP_VERSION,
      cache_age: cacheAgeBucket(cached?.storedAt ?? null, Date.now()),
    };
    if (decision === "force") track("config_update_required", { ...props, outcome: "force" });
    else track("config_maintenance_shown", { ...props, outcome: "maintenance" });
  }, [maintenance, decision, cached, track]);

  if (decision === "force") return <UpdateScreen url={policy?.updateUrl ?? null} />;
  if (maintenance)
    return (
      <MaintenanceScreen
        message={config?.status.message ?? null}
        until={config?.status.until ?? null}
      />
    );
  return (
    <>
      {authPage ? (
        online ? null : (
          <AuthOfflineBanner />
        )
      ) : failed ? (
        <OfflineBanner limited={source.limited} />
      ) : null}
      {children}
    </>
  );
}

/** Signed in: the Member Config of the active academy, cached and applied live. */
export function MemberConfigSync({ tenantId }: { tenantId: string | null }) {
  const [cached] = useState(() => cachedMember(tenantId));
  const q = useMyConfig(true, cached);
  useEffect(() => {
    if (!q.data) return;
    setLiveMember(q.data);
    // "Academy time" in every formatter is the academy's own zone (S.32).
    setAcademyZone(q.data.academy?.timezone ?? null);
    if (q.isFetchedAfterMount && q.status === "success") storeMember(q.data);
  }, [q.data, q.isFetchedAfterMount, q.status]);
  return null;
}

/* Full-screen states render before i18n and the session are mounted: static English + Arabic,
   like the configuration-error screen in app/root.tsx. */

function FullScreen({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-background px-4" role="alert">
      <div className="max-w-md space-y-3 text-center">{children}</div>
    </div>
  );
}

export function UpdateScreen({ url }: { url: string | null }) {
  return (
    <FullScreen>
      <h1 className="type-h2">Update required</h1>
      <p className="type-small text-muted">
        This version of the console is no longer supported. Reload to get the latest one.
      </p>
      <p className="type-small text-muted" dir="rtl" lang="ar">
        لم يعد هذا الإصدار مدعومًا. أعد التحميل للحصول على أحدث إصدار.
      </p>
      <Button
        onPress={() => (url ? window.location.assign(url) : window.location.reload())}
        variant="primary"
      >
        Reload
      </Button>
    </FullScreen>
  );
}

export function MaintenanceScreen({
  message,
  until,
}: {
  message: string | null;
  until: string | null;
}) {
  const back = until ? new Date(until) : null;
  return (
    <FullScreen>
      <h1 className="type-h2">Down for maintenance</h1>
      <p className="type-small text-muted">
        {message ?? "Academorix is being updated. Your data is safe — please check back shortly."}
      </p>
      {back && !Number.isNaN(back.getTime()) ? (
        <p className="type-small text-muted">
          Expected back <time dateTime={back.toISOString()}>{back.toLocaleString()}</time>
        </p>
      ) : null}
      <p className="type-small text-muted" dir="rtl" lang="ar">
        نقوم بأعمال صيانة. بياناتك آمنة — يرجى المحاولة لاحقًا.
      </p>
    </FullScreen>
  );
}

function AuthOfflineBanner() {
  const { t } = useI18n();
  return (
    <div
      className="sticky top-0 z-50 bg-warning-soft px-4 py-2 text-center type-small text-warning-soft-foreground"
      role="status"
    >
      {t("auth.offline.banner")}
    </div>
  );
}

function OfflineBanner({ limited }: { limited: boolean }) {
  return (
    <div
      className="sticky top-0 z-50 bg-warning-soft px-4 py-2 text-center type-small text-warning-soft-foreground"
      role="status"
    >
      {limited
        ? "You're offline. Some settings may be out of date until the connection is back."
        : "You're offline — showing your academy's last saved settings."}
    </div>
  );
}
