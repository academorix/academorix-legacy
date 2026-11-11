import { useNotificationCounts } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router";

import { notify } from "@/components/platform/notify";
import { useCanOpen } from "@/lib/access";
import { APP_ENV } from "@/lib/config";
import { useConsoleSession } from "@/lib/console-session";
import {
  installDesktopUpdate,
  isDesktop,
  listenMenu,
  listenShell,
  MENU_ROUTES,
  notifyDesktop,
  setDesktopAttention,
  setDesktopMenuState,
  setDesktopMenuText,
  SIGNED_OUT_MENU,
  trackDesktopTyping,
  type MenuContext,
} from "@/lib/desktop";
import { useI18n } from "@/lib/i18n";
import { markWorkspaceActive } from "@/lib/workspace-directory";

/*
 * The desktop app's native menus (window menu, tray, macOS Dock menu) follow the console:
 * its language, whether someone is signed in, and what the server says this person may open.
 * Rust builds the menus (src-tauri/src/native.rs); the page only tells it these three things
 * and runs the items it is handed back. Everything here is inert in a browser.
 */

/** The product name the person sees; the staging build installs beside production. */
const APP_NAME = APP_ENV === "staging" ? "Academorix Staging" : "Academorix";

/**
 * Root level, inside the session: menu labels in the active language, the signed-out menu
 * whenever there is no ready session, and the shell's links and updates.
 */
export function DesktopBridge() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const { status } = useConsoleSession();

  useEffect(() => {
    if (!isDesktop()) return;
    const name = { name: APP_NAME };
    setDesktopMenuText({
      "menu-file": t("console.desktop.menu.file"),
      "menu-edit": t("console.desktop.menu.edit"),
      "menu-view": t("console.desktop.menu.view"),
      "menu-go": t("console.desktop.menu.go"),
      "menu-window": t("console.desktop.menu.window"),
      "menu-help": t("console.desktop.menu.help"),
      "menu-academies": t("mobile.brand.switchAcademy"),
      // The same words as the in-app shortcuts sheet, in the same order.
      palette: t("console.shortcuts.palette"),
      search: t("console.shortcuts.search"),
      "new-athlete": t("console.shortcuts.create"),
      assistant: t("console.shortcuts.assistant"),
      "toggle-sidebar": t("console.shortcuts.sidebar"),
      preferences: t("console.desktop.menu.preferences"),
      shortcuts: t("console.shortcuts.title"),
      "help-site": t("console.desktop.menu.helpSite"),
      contact: t("console.desktop.menu.contact"),
      "privacy-policy": t("console.desktop.menu.privacy"),
      terms: t("console.desktop.menu.terms"),
      "sign-in": t("console.desktop.menu.signIn"),
      "mute-hour": t("console.desktop.menu.muteHour"),
      "mute-day": t("console.desktop.menu.muteDay"),
      "open-at-login": t("console.desktop.menu.openAtLogin"),
      today: t("console.desktop.menu.today"),
      reception: t("console.desktop.menu.reception"),
      "sign-out": t("console.shell.signOut"),
      kiosk: t("console.desktop.menu.station"),
      "schedule-window": t("console.desktop.menu.scheduleWindow"),
      reload: t("console.desktop.menu.reload"),
      "zoom-reset": t("console.desktop.menu.actualSize"),
      "zoom-in": t("console.desktop.menu.zoomIn"),
      "zoom-out": t("console.desktop.menu.zoomOut"),
      "check-updates": t("console.desktop.menu.checkUpdates"),
      "update-none": t("console.desktop.update.none"),
      "tray-open": t("console.desktop.menu.open", name),
      "os-about": t("console.desktop.menu.about", name),
      "os-hide": t("console.desktop.menu.hide", name),
      "os-hide-others": t("console.desktop.menu.hideOthers"),
      "os-show-all": t("console.desktop.menu.showAll"),
      "os-services": t("console.desktop.menu.services"),
      "os-quit": t("console.desktop.menu.quit", name),
      "os-close-window": t("console.desktop.menu.closeWindow"),
      "os-undo": t("console.desktop.menu.undo"),
      "os-redo": t("console.desktop.menu.redo"),
      "os-cut": t("console.desktop.menu.cut"),
      "os-copy": t("console.desktop.menu.copy"),
      "os-paste": t("console.desktop.menu.paste"),
      "os-select-all": t("console.desktop.menu.selectAll"),
      "os-fullscreen": t("console.desktop.menu.fullScreen"),
      "os-minimize": t("console.desktop.menu.minimize"),
      "os-zoom": t("console.desktop.menu.zoom"),
      "os-bring-all-to-front": t("console.desktop.menu.bringAllToFront"),
    });
    // `locale` is the trigger: `t` keeps its identity across some language changes.
  }, [t, locale]);

  // No ready session (loading, signed out, expired): nothing that needs one is offered.
  useEffect(() => {
    if (status !== "ready") {
      setDesktopMenuState(SIGNED_OUT_MENU);
      setDesktopAttention(0, "");
    }
  }, [status]);

  // Links opened in the app and a downloaded update; `desktop_ready` drains a cold start's.
  const latest = useRef({ navigate, t });
  useEffect(() => {
    latest.current = { navigate, t };
  });
  useEffect(
    () =>
      listenShell({
        onNavigate: (path) => void latest.current.navigate(path),
        onUpdate: (version) =>
          notify.info(latest.current.t("console.desktop.update.ready", { version }), {
            action: {
              label: latest.current.t("console.desktop.update.restart"),
              onPress: () => void installDesktopUpdate(),
            },
            timeout: 0,
          }),
      }),
    [],
  );

  // A text field has the focus: the shell lifts the accelerators that must not fire then.
  useEffect(() => trackDesktopTyping(), []);
  // Signed out there is no shell to hear the menus: "Sign in…" still has to work.
  useEffect(() => {
    if (status === "ready") return;
    return listenMenu(() => ({ navigate: (to) => void latest.current.navigate(to) }));
  }, [status]);

  return null;
}

/**
 * In the console shell (a ready session), rendered only in the desktop app: the signed-in menu, the items this person may use,
 * their academies, the unread badge, and the menu / tray / Dock clicks. `actions` are the
 * shell's own toggles by menu id (`assistant`, `toggle-sidebar`).
 */
export function DesktopMenuSync({ actions }: { actions: Readonly<Record<string, () => void>> }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const canOpen = useCanOpen();
  const { me, signOut } = useConsoleSession();
  const { switchTenant } = useTenant();
  const desktop = isDesktop();

  // What the server lets this person open (resolved permissions + the academy's modules);
  // an id missing here is an item the menus do not build.
  const enabled = useMemo(() => {
    const ids = Object.entries(MENU_ROUTES)
      .filter(([id, path]) => id !== "sign-in" && canOpen(path))
      .map(([id]) => id);
    if (canOpen(MENU_ROUTES.today!)) ids.push("schedule-window");
    return ids;
  }, [canOpen]);
  const memberships = me?.memberships;
  const activeTenantId = me?.activeTenantId ?? null;
  const academies = useMemo(
    () =>
      (memberships ?? []).map((m) => ({
        id: m.tenant.id,
        label: m.tenant.name,
        current: m.tenant.id === activeTenantId,
      })),
    [memberships, activeTenantId],
  );

  useEffect(() => {
    if (desktop) setDesktopMenuState({ signedIn: true, enabled, academies });
  }, [desktop, enabled, academies]);
  // Leaving the shell (sign-out, a full-screen journey) takes the session's items away.
  useEffect(() => () => setDesktopMenuState(SIGNED_OUT_MENU), []);

  const context: MenuContext = {
    navigate: (to) => void navigate(to),
    actions: {
      ...actions,
      "sign-out": () => void signOut().then(() => navigate("/signed-out", { replace: true })),
    },
    // The id is only a hint: `identity.switchTenant` checks it against the memberships.
    switchAcademy: (tenantId) => {
      if (tenantId === activeTenantId) return;
      void switchTenant(tenantId)
        .then(() => {
          const slug = memberships?.find((m) => m.tenant.id === tenantId)?.tenant.slug;
          if (slug) markWorkspaceActive(slug);
          void navigate("/", { replace: true });
        })
        .catch((e: unknown) => notify.apiError(e));
    },
  };
  const latest = useRef(context);
  useEffect(() => {
    latest.current = context;
  });
  useEffect(() => listenMenu(() => latest.current), []);

  // Unread inbox items: the Dock / taskbar badge, and one quiet native notification when the
  // number grows while the window is in the background. The text names no one (PII table).
  const unread = useNotificationCounts(desktop).data?.unread;
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (!desktop || unread === undefined) return;
    setDesktopAttention(unread, t("console.desktop.attention.tooltip", { count: unread }));
    if (seen.current !== null && unread > seen.current && !document.hasFocus())
      notifyDesktop(
        t("console.desktop.attention.title"),
        t("console.desktop.attention.body", { count: unread }),
      );
    seen.current = unread;
  }, [desktop, unread, t]);

  return null;
}
