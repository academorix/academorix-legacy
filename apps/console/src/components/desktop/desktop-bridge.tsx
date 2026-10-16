import { useApprovals } from "@academorix/api/react";
import { roleCan } from "@academorix/iam";
import { Button } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { notify } from "@/components/platform/notify";
import {
  OPEN_PALETTE_EVENT,
  OPEN_PREFERENCES_EVENT,
  OPEN_SHORTCUTS_EVENT,
} from "@/components/platform/events";
import { backend } from "@/lib/api";
import { reportError } from "@/lib/error-reporting";
import { safeNext, useConsoleSession } from "@/lib/console-session";
import { claimCallback } from "@/lib/desktop/browser-sign-in";
import { reachable } from "@/lib/desktop/connectivity";
import { parseDeepLink } from "@/lib/desktop/deep-link";
import { menuAction } from "@/lib/desktop/menu-actions";
import { nextPending, type PendingState } from "@/lib/desktop/notifications";
import { CONSOLE_ORIGIN, invoke, listen, windowLabel } from "@/lib/desktop/runtime";
import { checkForUpdate, installUpdate, UPDATE_CHECK_EVERY_MS } from "@/lib/desktop/updates";
import { FILE_SAVED_EVENT, FILE_SAVE_FAILED_EVENT } from "@/lib/desktop/save-file";
import { useI18n } from "@/lib/i18n";

/*
 * The desktop shell's glue (docs/adr/0021). Mounted once, inside the console session, only in the
 * desktop build. It owns everything the OS sends the app or the app asks of the OS:
 *
 *   deep links      `academorix://auth/callback` (browser sign-in), `academorix://open?path=…`
 *   native menu     ids from src-tauri/src/menu.rs → palette, new athlete, approvals, preferences…
 *   external links  an https link to another site opens the system browser, never replaces the app
 *   updates         a check at launch and every few hours; a toast offers "Restart to update"
 *   approvals       the dock / launcher badge and, when the window isn't focused, a notification
 *                   that carries a count only
 *   connection      the "can't reach Academorix" banner with retry (cached screens stay readable)
 *   file saves      the toasts for the native "Save as" (lib/desktop/save-file.ts)
 */

export default function DesktopBridge() {
  // Only the main window runs the bridge: the check-in station holds a smaller set of commands
  // (src-tauri/capabilities/kiosk.json) and must not drain links or run the updater.
  const [main, setMain] = useState(false);
  useEffect(() => {
    let live = true;
    void windowLabel().then((l) => live && setMain(l === "main"));
    return () => {
      live = false;
    };
  }, []);
  if (!main) return null;
  return (
    <>
      <Links />
      <MenuAndExternal />
      <Updates />
      <FileToasts />
      <ConnectionBanner />
      <PendingApprovals />
    </>
  );
}

// --- deep links ---------------------------------------------------------------------------------

function Links() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { completeBrowserSignIn } = useConsoleSession();

  const handle = useCallback(
    (raw: string) => {
      const link = parseDeepLink(raw, CONSOLE_ORIGIN);
      if (!link) return;
      if (link.kind === "path") {
        void navigate(link.path);
        return;
      }
      const claimed = claimCallback(link.code, link.state);
      if (!claimed) {
        notify.warning(t("console.desktop.signIn.notOurs"));
        return;
      }
      void completeBrowserSignIn({ code: claimed.code, verifier: claimed.verifier }).then((r) => {
        if (r.ok) void navigate(safeNext(claimed.next), { replace: true });
        else notify.danger(t("console.desktop.signIn.failed"));
      });
    },
    [navigate, t, completeBrowserSignIn],
  );
  const latest = useRef(handle);
  latest.current = handle;

  useEffect(() => {
    let off: (() => void) | null = null;
    let live = true;
    void (async () => {
      // Listen first, then drain what arrived before we were listening (a cold start from a link).
      off = await listen<string>("deep-link", (raw) => latest.current(raw));
      const queued = await invoke<string[]>("take_pending_deep_links").catch(() => []);
      if (live) for (const raw of queued) latest.current(raw);
    })();
    return () => {
      live = false;
      off?.();
    };
  }, []);
  return null;
}

// --- native menu + external links ---------------------------------------------------------------

function MenuAndExternal() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const update = useUpdateCheck();

  useEffect(() => {
    let off: (() => void) | null = null;
    let live = true;
    void listen<string>("menu", (id) => {
      const action = menuAction(id);
      if (!action) return;
      switch (action.kind) {
        case "navigate":
          void navigate(action.to);
          break;
        case "palette":
          window.dispatchEvent(new Event(OPEN_PALETTE_EVENT));
          break;
        case "preferences":
          window.dispatchEvent(new Event(OPEN_PREFERENCES_EVENT));
          break;
        case "shortcuts":
          window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT));
          break;
        case "kiosk":
          void invoke("open_kiosk_window").catch((e) => reportError(e, { area: "desktop-kiosk" }));
          break;
        case "check-update":
          void update(true);
          break;
      }
    }).then((fn) => {
      if (live) off = fn;
      else fn();
    });
    return () => {
      live = false;
      off?.();
    };
  }, [navigate, update]);

  // A link to another site opens the system browser; the app itself never navigates away.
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

// --- updates ------------------------------------------------------------------------------------

/** Check for an update; `manual` also says so when there is none or the check failed. */
function useUpdateCheck() {
  const { t } = useI18n();
  return useCallback(
    async (manual: boolean) => {
      try {
        const found = await checkForUpdate();
        if (!found) {
          if (manual) notify.info(t("console.desktop.update.upToDate"));
          return;
        }
        notify.info(t("console.desktop.update.ready", { version: found.version }), {
          action: {
            label: t("console.desktop.update.restart"),
            onPress: () =>
              void installUpdate().catch(() =>
                notify.danger(t("console.desktop.update.installFailed")),
              ),
          },
        });
      } catch (e) {
        // A build without updater keys answers "not set up": nothing to tell at launch.
        if (manual) notify.warning(t("console.desktop.update.failed"));
        else reportError(e, { area: "desktop-update" });
      }
    },
    [t],
  );
}

function Updates() {
  const check = useUpdateCheck();
  useEffect(() => {
    const first = setTimeout(() => void check(false), 20_000);
    const every = setInterval(() => void check(false), UPDATE_CHECK_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [check]);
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

function ConnectionBanner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const origin = backend?.baseURL ?? null;
  const [up, setUp] = useState(true);
  const [checking, setChecking] = useState(false);
  const wasDown = useRef(false);

  const probe = useCallback(async () => {
    if (!origin) return;
    setChecking(true);
    const ok = await reachable(origin);
    setChecking(false);
    setUp(ok);
    if (ok && wasDown.current) {
      wasDown.current = false;
      notify.success(t("console.desktop.offline.back"));
      // Everything read while offline is stale: refetch what is on screen.
      void qc.invalidateQueries();
    }
    if (!ok) wasDown.current = true;
  }, [origin, qc, t]);

  useEffect(() => {
    const on = () => void probe();
    const off = () => {
      wasDown.current = true;
      setUp(false);
    };
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    // While up, a light check every minute catches an API that went away; while down, every 15 s.
    const timer = setInterval(() => void probe(), up ? 60_000 : 15_000);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      clearInterval(timer);
    };
  }, [probe, up]);

  if (up) return null;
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

// --- approvals: badge + notification ------------------------------------------------------------

function PendingApprovals() {
  const { status, me } = useConsoleSession();
  if (status !== "ready" || !roleCan(me?.consoleRole ?? null, "approvals.view")) return null;
  return <PendingApprovalsWatch />;
}

function PendingApprovalsWatch() {
  const { t } = useI18n();
  const inbox = useApprovals();
  const count = inbox.data?.counts.decidable ?? null;
  const state = useRef<PendingState>({ last: null });

  useEffect(() => {
    if (count === null) return;
    void invoke("set_pending_badge", { count }).catch(() => undefined);
    const r = nextPending(state.current, count, document.hasFocus());
    state.current = r.state;
    if (r.notify)
      void invoke("notify_pending", {
        title: t("console.desktop.approvals.title"),
        body: t("console.desktop.approvals.body", { count: r.notify.total }),
      }).catch(() => undefined);
  }, [count, t]);

  // Signing out clears the badge: the number belongs to the signed-in member.
  useEffect(() => () => void invoke("set_pending_badge", { count: 0 }).catch(() => undefined), []);
  return null;
}
