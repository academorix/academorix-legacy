import { useTrack } from "@academorix/analytics/react";
import {
  cacheAgeBucket,
  configRenderSource,
  updateDecision,
  updateNoticeDue,
  type BootstrapInput,
} from "@academorix/api";
import {
  useBootstrapConfig,
  useConfigForeground,
  useMyConfig,
  useWorkspaceSlugAvailability,
} from "@academorix/api/react";
import { Button } from "@heroui/react";
import { setAcademyZone } from "@/components/dashboard/datetime";
import { Notice } from "@/components/platform/notice";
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
  setHostAcademy,
  setMaintenance,
  storeBootstrap,
  storeMember,
} from "@/lib/remote-config";
import { formatDateTime } from "@/components/dashboard/format";
import { useI18n } from "@/lib/i18n";
import {
  CONSOLE_APEX,
  currentCustomDomainHint,
  currentWorkspaceHint,
  movedWorkspaceUrl,
  workspaceFromHost,
} from "@/lib/workspace-host";
import { landingUrl } from "@/lib/landing";
import { bootstrapSeed, inviteBrandToken, pendingInvite } from "@/lib/invite-flow";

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
  "/invite/accept",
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

/**
 * The invite token that brands this page — a branding hint only: `/invite/accept?token=…`, and
 * (ACA-2145) the sign-in and sign-up pages an invitee passes through on the way to accepting it
 * (`inviteBrandToken`), so they keep the inviting academy's brand instead of turning Academorix.
 */
export function inviteHint(): string | null {
  if (typeof window === "undefined") return null;
  return inviteBrandToken(
    window.location,
    pendingInvite(),
    !!(currentWorkspaceHint() || currentCustomDomainHint()),
  );
}

export function ConfigGate({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const track = useTrack();
  const input = useMemo<BootstrapInput>(
    () => ({
      platform: "web",
      version: APP_VERSION,
      // Same hint as useAuthAcademy, so both share one bootstrap request.
      hint: {
        workspace: currentWorkspaceHint(),
        invite: inviteHint(),
        host: currentCustomDomainHint(),
      },
    }),
    [],
  );
  const [cached] = useState(cachedBootstrap);
  const [mountedAt] = useState(() => Date.now());
  const invited = !!input.hint?.invite;
  const [seed] = useState(() => bootstrapSeed(cached, invited));
  const q = useBootstrapConfig(input, seed);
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
  // An invite's academy is not this tab's: only a host (or ?workspace=) hint names it.
  setHostAcademy(input.hint?.invite ? null : (config?.academy?.id ?? null));

  // An old workspace slug (changed within 90 days) brands the academy under its new slug: move
  // the browser there, path kept (ADR 0014 §2). Live answers only, never a cached one.
  const movedTo = live && !input.hint?.invite ? (config?.academy?.slug ?? null) : null;
  useEffect(() => {
    const to = movedTo ? movedWorkspaceUrl(window.location.href, movedTo) : null;
    if (to) window.location.replace(to);
  }, [movedTo]);

  const tracked = useRef<string | null>(null);
  useEffect(() => {
    if (!q.data || !live) return;
    storeBootstrap(invited ? { ...q.data, academy: null } : q.data);
  }, [q.data, live, invited]);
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
    notify.info(t("console.configGate.newerVersion"), {
      action: { label: t("console.configGate.reload"), onPress: () => window.location.reload() },
    });
    track("config_update_required", {
      platform: "web",
      app_version: APP_VERSION,
      outcome: "notice",
      cache_age: cacheAgeBucket(cached?.storedAt ?? null, Date.now()),
    });
  }, [decision, cached, track, t]);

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

  // A workspace or custom-domain host (#28): a renamed academy's old address moves on to the
  // new one (the effect above); an address no academy answers to gets a clean "not found" page,
  // never a blank form.
  // Only an academy host proves an address was typed; a null answer can also mean the hint was
  // rate-limited, so the public slug check confirms no academy holds it before saying so.
  const hostSlug = typeof window === "undefined" ? null : workspaceFromHost(window.location.host);
  const unknownHost =
    useWorkspaceSlugAvailability(hostSlug ?? "", live && hostSlug !== null && !q.data?.academy).data
      ?.available === true;

  if (decision === "force") return <UpdateScreen url={policy?.updateUrl ?? null} />;
  if (live && unknownHost && !q.data?.academy && !input.hint?.invite) return <AcademyNotFound />;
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
        <OfflineBanner limited={source.limited} online={online} onRetry={() => void q.refetch()} />
      ) : null}
      {!authPage && config?.status.state === "operational" && config.status.message ? (
        <PlatformNotice message={config.status.message} until={config.status.until} />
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
  const { t } = useI18n();
  return (
    <FullScreen>
      <h1 className="type-h2">{t("console.configGate.updateTitle")}</h1>
      <p className="type-small text-muted">{t("console.configGate.updateBody")}</p>
      <Button
        onPress={() => (url ? window.location.assign(url) : window.location.reload())}
        variant="primary"
      >
        {t("console.configGate.reload")}
      </Button>
    </FullScreen>
  );
}

/** An academy host no academy answers to (unknown, closed, or a custom domain not live yet). */
export function AcademyNotFound() {
  const { t } = useI18n();
  const app = CONSOLE_APEX ? `https://console.${CONSOLE_APEX}/sign-in` : "/sign-in";
  return (
    <FullScreen>
      <h1 className="type-h2">{t("console.configGate.notFoundTitle")}</h1>
      <p className="type-small text-muted">
        {t("console.configGate.notFoundBody", {
          host: typeof window === "undefined" ? "" : window.location.hostname,
        })}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <a className="button button--primary" href={app}>
          {t("console.configGate.notFoundSignIn")}
        </a>
        <a className="button button--secondary" href={landingUrl("/")}>
          {t("console.configGate.notFoundHome")}
        </a>
      </div>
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
  const { t } = useI18n();
  const back = until ? new Date(until) : null;
  return (
    <FullScreen>
      <h1 className="type-h2">{t("console.configGate.maintenanceTitle")}</h1>
      <p className="type-small text-muted">{message ?? t("console.configGate.maintenanceBody")}</p>
      {back && !Number.isNaN(back.getTime()) ? (
        <p className="type-small text-muted">
          {t("console.configGate.expectedBack", { time: formatDateTime(back.toISOString()) })}
        </p>
      ) : null}
    </FullScreen>
  );
}

function AuthOfflineBanner() {
  const { t } = useI18n();
  return (
    <Notice className="sticky top-0 z-50" kind="warning" layout="banner">
      {t("auth.offline.banner")}
    </Notice>
  );
}

const NOTICE_KEY = "academorix.platformNotice.dismissed";

/**
 * The Academorix announcement banner (ops console → Announcements, feedback #62): the platform
 * status's message while operational, until its `until`. Dismissing hides that exact message
 * in this browser; a new message shows again.
 */
function PlatformNotice({ message, until }: { message: string; until: string | null }) {
  const { t } = useI18n();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.localStorage.getItem(NOTICE_KEY) === message;
    } catch {
      return false;
    }
  });
  const [now] = useState(() => Date.now());
  const ended = until !== null && Date.parse(until) < now;
  if (dismissed || ended) return null;
  const dismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(NOTICE_KEY, message);
    } catch {
      /* storage blocked — hidden for this tab */
    }
  };
  return (
    <Notice
      dismissLabel={t("console.configGate.dismiss")}
      kind="tip"
      layout="banner"
      onDismiss={dismiss}
    >
      <span className="sr-only">{t("console.configGate.announcement")}</span>
      <span>{message}</span>
    </Notice>
  );
}

function OfflineBanner({
  limited,
  online,
  onRetry,
}: {
  limited: boolean;
  online: boolean;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  // Device online but the API failed: say so, not "offline".
  return (
    <Notice
      actions={
        <Button onPress={onRetry} size="sm" variant="secondary">
          {t("console.configGate.retry")}
        </Button>
      }
      className="sticky top-0 z-50"
      kind="warning"
      layout="banner"
    >
      {online
        ? t(
            limited
              ? "console.configGate.unreachableLimited"
              : "console.configGate.unreachableCached",
          )
        : limited
          ? t("console.configGate.offlineLimited")
          : t("console.configGate.offlineCached")}{" "}
    </Notice>
  );
}
