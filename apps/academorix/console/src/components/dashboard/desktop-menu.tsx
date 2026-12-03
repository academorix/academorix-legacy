import { useNotificationCounts } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router";

import { desktopCommandList } from "@/components/platform/command-center/command-registry";
import { clearRecents } from "@/components/platform/command-center/recents";
import { useCommandRegistry } from "@/components/platform/command-center/use-command-registry";
import { notify } from "@/components/platform/notify";
import { APP_ENV } from "@/functions/config.function";
import { useConsoleSession } from "@/components/console-session/console-session";
import {
  installDesktopUpdate,
  isDesktop,
  listenMenu,
  listenShell,
  MENU_ROUTES,
  notifyDesktop,
  setDesktopAttention,
  setDesktopCommands,
  setDesktopMenuState,
  setDesktopMenuText,
  SIGNED_OUT_MENU,
  trackDesktopTyping,
  type MenuContext,
} from "@/functions/desktop.function";
import { useDesktopT } from "@/functions/desktop-i18n.function";
import { welcomeLinkArrived } from "@/functions/desktop-welcome.function";
import { useI18n } from "@/components/i18n/i18n";
import { markWorkspaceActive } from "@/functions/workspace-directory.function";

/*
 * The desktop app's native menus (window menu, tray, macOS Dock menu) follow the console:
 * its language, whether someone is signed in, and what the server says this person may open.
 * The shell builds the menus (Tauri: src-tauri/src/native.rs; Electron: apps/desktop
 * functions/app-menu.function.ts, the window menu); the page only tells it these three things
 * and runs the items it is handed back. In the Electron app the module items (File's "new"
 * part, Go, the menu bar, the Dock) come from the command registry (ACA-2856): the modules'
 * declarations this person may use, in their words, sent with `menu.set_commands`; a click
 * comes back as the id alone. Everything here is inert in a browser.
 */

/** The product name the person sees; the staging build installs beside production. */
const APP_NAME = APP_ENV === "staging" ? "Academorix Staging" : "Academorix";

/**
 * Root level, inside the session: menu labels in the active language, the signed-out menu
 * whenever there is no ready session, and the shell's links and updates.
 */
export function DesktopBridge() {
  const { t, locale } = useI18n();
  const dt = useDesktopT();
  const navigate = useNavigate();
  const { status } = useConsoleSession();

  useEffect(() => {
    if (!isDesktop()) return;
    const name = { name: APP_NAME };
    setDesktopMenuText({
      "menu-file": dt("console.desktop.menu.file"),
      "menu-edit": dt("console.desktop.menu.edit"),
      "menu-view": dt("console.desktop.menu.view"),
      "menu-go": dt("console.desktop.menu.go"),
      "menu-window": dt("console.desktop.menu.window"),
      "menu-help": dt("console.desktop.menu.help"),
      "menu-academies": t("mobile.brand.switchAcademy"),
      // The same words as the in-app shortcuts sheet, in the same order.
      palette: t("console.shortcuts.palette"),
      search: t("console.shortcuts.search"),
      "new-athlete": t("console.shortcuts.create"),
      assistant: t("console.shortcuts.assistant"),
      "toggle-sidebar": t("console.shortcuts.sidebar"),
      preferences: dt("console.desktop.menu.preferences"),
      shortcuts: t("console.shortcuts.title"),
      "help-site": dt("console.desktop.menu.helpSite"),
      "whats-new": dt("console.desktop.menu.whatsNew"),
      contact: dt("console.desktop.menu.contact"),
      "privacy-policy": dt("console.desktop.menu.privacy"),
      terms: dt("console.desktop.menu.terms"),
      "sign-in": dt("console.desktop.menu.signIn"),
      "mute-hour": dt("console.desktop.menu.muteHour"),
      "mute-day": dt("console.desktop.menu.muteDay"),
      "open-at-login": dt("console.desktop.menu.openAtLogin"),
      "show-welcome": dt("console.desktop.menu.showWelcome"),
      "venue-wall": dt("console.desktop.menu.venueWall"),
      "venue-wall-forget": dt("console.desktop.menu.venueWallForget"),
      today: dt("console.desktop.menu.today"),
      reception: dt("console.desktop.menu.reception"),
      "sign-out": t("console.shell.signOut"),
      kiosk: dt("console.desktop.menu.station"),
      "schedule-window": dt("console.desktop.menu.scheduleWindow"),
      reload: dt("console.desktop.menu.reload"),
      "zoom-reset": dt("console.desktop.menu.actualSize"),
      "zoom-in": dt("console.desktop.menu.zoomIn"),
      "zoom-out": dt("console.desktop.menu.zoomOut"),
      "check-updates": dt("console.desktop.menu.checkUpdates"),
      "update-none": dt("console.desktop.update.none"),
      "tray-open": dt("console.desktop.menu.open", name),
      "os-about": dt("console.desktop.menu.about", name),
      "os-hide": dt("console.desktop.menu.hide", name),
      "os-hide-others": dt("console.desktop.menu.hideOthers"),
      "os-show-all": dt("console.desktop.menu.showAll"),
      "os-services": dt("console.desktop.menu.services"),
      "os-quit": dt("console.desktop.menu.quit", name),
      "os-close-window": dt("console.desktop.menu.closeWindow"),
      "os-undo": dt("console.desktop.menu.undo"),
      "os-redo": dt("console.desktop.menu.redo"),
      "os-cut": dt("console.desktop.menu.cut"),
      "os-copy": dt("console.desktop.menu.copy"),
      "os-paste": dt("console.desktop.menu.paste"),
      "os-select-all": dt("console.desktop.menu.selectAll"),
      "os-fullscreen": dt("console.desktop.menu.fullScreen"),
      "os-minimize": dt("console.desktop.menu.minimize"),
      "os-zoom": dt("console.desktop.menu.zoom"),
      "os-bring-all-to-front": dt("console.desktop.menu.bringAllToFront"),
    });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `locale` is the trigger: `t` keeps its identity across some language changes
  }, [t, dt, locale]);

  // No ready session (loading, signed out, expired): nothing that needs one is offered.
  useEffect(() => {
    if (status !== "ready") {
      // Recent (⌘K) is the person's own: it does not outlive the session.
      if (status === "signed_out") clearRecents();
      setDesktopMenuState(SIGNED_OUT_MENU);
      setDesktopAttention(0, "");
    }
  }, [status]);

  // Links opened in the app and a downloaded update; `desktop_ready` drains a cold start's.
  const latest = useRef({ navigate, dt });
  useEffect(() => {
    latest.current = { navigate, dt };
  });
  useEffect(
    () =>
      listenShell({
        onNavigate: (path) => {
          // A link the shell held while loading wins over the first-run welcome (ACA-2835).
          welcomeLinkArrived();
          void latest.current.navigate(path);
        },
        onUpdate: (version) =>
          notify.info(latest.current.dt("console.desktop.update.ready", { version }), {
            action: {
              label: latest.current.dt("console.desktop.update.restart"),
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
  const dt = useDesktopT();
  const navigate = useNavigate();
  const { me, signOut } = useConsoleSession();
  const { switchTenant } = useTenant();
  const desktop = isDesktop();
  // The commands this person may use (the server's grants and the academy's flags), in their words.
  const commands = useCommandRegistry();

  // The Tauri shell's optional items: the registry's commands that open a route, and the
  // schedule's own window beside today's schedule; an id missing here is an item it does not build.
  const enabled = useMemo(() => {
    const ids = commands
      .filter((c) => Object.hasOwn(MENU_ROUTES, c.declaration.id))
      .map((c) => c.declaration.id);
    if (ids.includes("today")) ids.push("schedule-window");
    return ids;
  }, [commands]);
  // The Electron shell's module items: the native part of the same list (checked with the contract's schema).
  const nativeList = useMemo(() => desktopCommandList(commands), [commands]);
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
  useEffect(() => {
    if (desktop && nativeList) setDesktopCommands(nativeList);
  }, [desktop, nativeList]);
  // Leaving the shell (sign-out, a full-screen journey) takes the session's items away.
  useEffect(() => () => setDesktopMenuState(SIGNED_OUT_MENU), []);

  const context: MenuContext = {
    navigate: (to) => void navigate(to),
    actions: {
      ...actions,
      "sign-out": () => void signOut().then(() => navigate("/sign-in", { replace: true })),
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
    setDesktopAttention(unread, dt("console.desktop.attention.tooltip", { count: unread }));
    if (seen.current !== null && unread > seen.current && !document.hasFocus())
      notifyDesktop(
        dt("console.desktop.attention.title"),
        dt("console.desktop.attention.body", { count: unread }),
      );
    seen.current = unread;
  }, [desktop, unread, dt]);

  return null;
}
