import { useTenantContext } from "@academorix/api/react";
import { avatarRoleFor, fullName } from "@academorix/domain";
import { Bars, ChevronsExpandVertical, LayoutSideContentLeft, Magnifier } from "@gravity-ui/icons";
import { Breadcrumbs, Button, Skeleton } from "@heroui/react";
import { AppLayout } from "@heroui-pro/react/app-layout";
import { Sheet } from "@heroui-pro/react/sheet";
import { Sidebar } from "@heroui-pro/react/sidebar";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";

import { ACADEMORIX_ROLES, fromDomainRole } from "@academorix/iam";
import { useCanOpen } from "@/functions/access.function";
import { useConsoleSession } from "@/components/console-session/console-session";
import { WorkspaceHintSwitch } from "@/components/workspace-hint-switch/workspace-hint-switch";
import { TenantLabels, useI18n, useLabel, useT } from "@/components/i18n/i18n";
import { physicalSide } from "@academorix/i18n";
import { useTenant } from "@academorix/tenancy";
import {
  AccountDrawer,
  type AccountView,
  CommandCenter,
  isTypingTarget,
  LogoHandover,
  OPEN_ACCOUNT_EVENT,
  OPEN_PALETTE_EVENT,
  OPEN_PREFERENCES_EVENT,
  OPEN_SHORTCUTS_EVENT,
  rememberRecent,
  resolveSidebarShown,
  RouteBoundary,
  type ShortcutBinding,
  ShortcutKbd,
  SHORTCUTS,
  ShortcutsSheet,
  type SidebarMode,
  singleKeyShortcutsOn,
  StoryProvider,
  usePageCommandGroups,
  usePreferences,
  useShortcuts,
  useWorkRail,
  WhatsNewHost,
  WorkRailOverlay,
} from "@/components/platform";
import { BrandLogo } from "@/components/appearance/brand-logo";
import { PoweredBy } from "@/components/appearance/powered-by";
import { useSupportChat } from "@/functions/support-chat.function";
import { AcademyNotice } from "@/components/help/academy-notice";
import { HelpButton } from "@/components/help/help-panel";
import {
  ImpersonationBanner,
  SupportSessionWatch,
} from "@/components/impersonation-banner/impersonation-banner";

import { SuspendedGate } from "./plan/academy-suspended";
import { PlanBanner } from "./plan/plan-banner";
import { SetupBanner } from "./setup/setup-banner";
import { NotifyNavigateBridge } from "@/components/platform/notify-navigate-bridge";
import { FactorBanner, FactorGate } from "./security/factor-gate";
import { SampleBanner } from "@/components/onboarding/sample-banner";
import { WelcomeTour } from "@/components/onboarding/welcome-tour";
import { SandboxBanner } from "./sandbox/sandbox-banner";
import { WorkspaceLogo } from "./workspace/workspace-picker";
import { WorkspaceSwitcher } from "./workspace/workspace-switcher";
import { AppBanner } from "./apps/get-apps";
import { OpenInApp, OpenInAppHandoff } from "./apps/open-in-app";
import { DesktopMenuSync } from "./desktop-menu-lazy";
import { InstallNudge } from "./install-nudge";

import { useAssistant } from "./assistant";

// The assistant panel (and the HeroUI Pro chat parts it draws) loads on first open, not with the
// console's first page (row 30, bundle budget); once opened it stays mounted.
const AssistantPanel = lazy(() =>
  import("./assistant/assistant-panel").then((m) => ({ default: m.AssistantPanel })),
);
// The VAT reminders carry the settings form parts (Field, the VAT card): loaded after the first
// page, not with it (row 30, bundle budget). They show a notice only when VAT needs attention.
const VatBanner = lazy(() =>
  import("./settings/vat-status").then((m) => ({ default: m.VatBanner })),
);
import { useMediaQuery } from "./crud";
import { NAV, currentNavItem, groupOf } from "./nav";
import { NavTree } from "./nav-tree";
import { NotificationBell } from "./notifications/bell";
import { HeaderScopeCombobox } from "./pickers";
import { rememberRoute } from "./settings/last-route";
import { AvatarDefs } from "./role-avatar";
import { StaffAvatar } from "./staff-avatar";
import { ShellLayoutProvider, useShellLayout, useShellLayoutState } from "./layout/shell-layout";
import { Wordmark } from "@academorix/web-ui";
import { AiMark } from "@/components/platform/ai-mark";
import { GuideAnchor } from "@/components/platform/guide-anchor";
import { OPEN_ACADEMY_SWITCHER_EVENT } from "@/components/platform/ui-tools/runner-model";

/** Below this width the sidebar folds into the top bar + a nav sheet (brand rule). */
const WIDE = "(min-width: 900px)";

function AcademyHeader({ compact = false }: { compact?: boolean }) {
  const ctx = useTenantContext();
  // Name and logo come from TenantProvider (the session's active tenant); the season line
  // from the tenant bootstrap.
  const { tenant } = useTenant();
  const t = useT();
  const [open, setOpen] = useState(false);
  const self = useRef<HTMLButtonElement>(null);
  // ADR 0037 switch_academy (after the person's yes): open the switcher; the person picks.
  useEffect(() => {
    const on = () => {
      // The visible one of the header / sidebar copies opens.
      if (self.current?.offsetParent) setOpen(true);
    };
    window.addEventListener(OPEN_ACADEMY_SWITCHER_EVENT, on);
    return () => window.removeEventListener(OPEN_ACADEMY_SWITCHER_EVENT, on);
  }, []);
  const season = ctx.data?.seasons.find((s) => s.id === ctx.data?.activeSeasonId);
  const academy = tenant ?? ctx.data?.tenant ?? null;
  const seasonText = season ? season.name : ctx.isPending ? "" : t("console.shell.noActiveSeason");
  return (
    <>
      <button
        ref={self}
        aria-haspopup="dialog"
        // The name holds the words the button shows (academy, then season), so a voice command
        // that says them finds it (WCAG 2.5.3, axe label-content-name-mismatch).
        aria-label={t("console.shell.switchAcademy", {
          academy: [academy?.name ?? t("common.academy"), seasonText].filter(Boolean).join(" "),
        })}
        className={
          compact
            ? "flex size-11 shrink-0 items-center justify-center rounded-control hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:outline-focus sm:size-9"
            : "flex min-w-0 items-center gap-3 rounded-control border border-separator bg-surface px-2.5 py-2 text-start hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:outline-focus"
        }
        type="button"
        onClick={() => setOpen(true)}
      >
        {academy ? (
          <BrandLogo
            fallback={<WorkspaceLogo initialsAsArt size={compact ? 28 : 40} workspace={academy} />}
            size={compact ? 28 : 40}
          />
        ) : (
          <Skeleton className={compact ? "size-7" : "size-10 "} />
        )}
        <span className={compact ? "sr-only" : "min-w-0 flex-1"}>
          {!academy ? (
            <Skeleton className="h-4 w-32" />
          ) : (
            <span className="bidi-name block truncate type-body font-semibold" dir="auto">
              {academy.name}
            </span>
          )}{" "}
          <span className="type-small block truncate text-muted">{seasonText || " "}</span>
        </span>
        {compact ? null : (
          <ChevronsExpandVertical aria-hidden className="size-4 shrink-0 text-muted" />
        )}
      </button>
      <WorkspaceSwitcher isOpen={open} onOpenChange={setOpen} />
    </>
  );
}

function NavPanel({ rail = false }: { rail?: boolean }) {
  return (
    <>
      <Sidebar.Header>
        {rail ? (
          <div className="titlebar-pad-top flex justify-center pt-2 pb-2" data-tauri-drag-region>
            <AcademyHeader compact />
          </div>
        ) : (
          <div
            className="titlebar-pad-top flex flex-col gap-4 px-2 pt-2 pb-2"
            data-tauri-drag-region
          >
            <Wordmark className="h-5 type-h3" />
            <AcademyHeader />
          </div>
        )}
      </Sidebar.Header>
      <Sidebar.Content>
        <Sidebar.Group className="py-2">
          <NavTree rail={rail} />
        </Sidebar.Group>
      </Sidebar.Content>
      {rail ? null : (
        <Sidebar.Footer>
          {/* UX backlog A12: no footer text; the version lives in the account drawer.
              Spec 043, 4.1: the platform stays visible under an academy brand. */}
          <PoweredBy className="px-2" />
        </Sidebar.Footer>
      )}
    </>
  );
}

// --- top bar pieces ------------------------------------------------------------------------

/** "Coach" for `coach` — the iam role label (the catalog may not name every role). */
const roleLabel = (role: string) => {
  const key = fromDomainRole(role);
  return key ? ACADEMORIX_ROLES[key].label : role;
};

/** Academorix AI: the AI mark plus the word (UX backlog A11); opens the assistant (every width; ⌘J / Ctrl+J). */
function AssistantButton({ wide, showWord }: { wide: boolean; showWord: boolean }) {
  const { open, isOpen } = useAssistant();
  const t = useT();
  return (
    <Button
      isIconOnly={!showWord}
      aria-expanded={isOpen}
      aria-keyshortcuts="Meta+J Control+J"
      aria-label={t("console.shell.assistant")}
      className={
        showWord
          ? "h-9 shrink-0 gap-1.5 px-2.5"
          : wide
            ? "size-9 shrink-0"
            : "size-11 shrink-0 sm:size-9"
      }
      data-testid="assistant-button"
      size="sm"
      variant="ghost"
      onPress={() => open()}
    >
      <AiMark size={16} />
      {showWord ? (
        <span className="type-small font-medium">{t("console.shell.assistantShort")}</span>
      ) : null}
    </Button>
  );
}

/**
 * The account trigger (avatar, name, role). It opens the account drawer (UX backlog B1): the
 * drawer itself is rendered once by ConsoleShell so the command palette and the preferences
 * shortcut can open it on a view too.
 */
function UserMenu({ onOpen }: { onOpen: () => void }) {
  const { me } = useConsoleSession();
  const t = useT();
  if (!me) return null;
  const name = fullName(me.user);
  const role = me.consoleRole
    ? t.dynamic(`console.shell.role.${me.consoleRole}`, roleLabel(me.consoleRole))
    : "";
  return (
    <Button
      aria-haspopup="dialog"
      // The name holds the name and role the button shows beside the avatar (WCAG 2.5.3).
      aria-label={
        role
          ? t("console.shell.accountOfRole", { name, role })
          : t("console.shell.accountOf", { name })
      }
      className="h-11 min-w-11 gap-2 px-1.5 sm:h-9 sm:min-w-9"
      data-testid="account-trigger"
      size="sm"
      variant="ghost"
      onPress={onOpen}
    >
      <StaffAvatar
        className="size-7"
        name={name}
        role={avatarRoleFor(me.consoleRole ?? "viewer")}
        seed={me.user.id}
        avatar={me.user.avatar}
        userId={me.user.id}
      />
      <span className="hidden text-start lg:block">
        <span className="block type-small leading-tight font-semibold">{name}</span>{" "}
        <span className="block type-caption leading-tight text-muted">{role}</span>
      </span>
    </Button>
  );
}

/** Group › page, from the nav tree (wide screens only). */
function HeaderBreadcrumb({ pathname }: { pathname: string }) {
  const label = useLabel();
  const item = currentNavItem(pathname);
  if (!item) return null;
  const gid = groupOf(item.id);
  const group = NAV.find((e) => e.kind === "group" && e.id === gid);
  return (
    <Breadcrumbs className="min-w-0" data-testid="header-breadcrumb">
      {group ? (
        <Breadcrumbs.Item>{label("nav.group", group.id, group.label)}</Breadcrumbs.Item>
      ) : null}
      <Breadcrumbs.Item>{label("nav.item", item.id, item.label)}</Breadcrumbs.Item>
    </Breadcrumbs>
  );
}

/** Where ⌘N (and the desktop File > New Athlete item) goes. */
const NEW_ATHLETE = "/people/athletes/new";

/**
 * Console app shell. ≥900px: a nested, searchable HeroUI Pro sidebar. Below 900px the
 * sidebar folds into the top bar; its menu button opens the same nav in a Sheet. ⌘K (or
 * Ctrl+K) opens the command palette to jump to any section from anywhere; ⌘J (Ctrl+J) or
 * the ✨ header button opens the Academorix Assistant. The nav and the palette list only
 * the areas the role may open (a coach: their teams' areas).
 */
/** "G" then a letter (spec #61). Keep in step with the ShortcutsSheet rows. */
const GO_TO: Record<string, string> = {
  o: "/",
  t: "/teams",
  a: "/people/athletes",
  s: "/schedule/training",
  f: "/finance/invoices",
  r: "/reports",
};

export function ConsoleShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const canOpenRoute = useCanOpen();
  const { pathname, search } = useLocation();
  const wide = useMediaQuery(WIDE);
  // Header tiers: phone (< 640) · compact (640–1023) · full (≥ 1024).
  const sm = useMediaQuery("(min-width: 640px)");
  const lg = useMediaQuery("(min-width: 1024px)");
  const label = useLabel();
  const navItem = currentNavItem(pathname);
  // Settings collapses the primary sidebar to its icon rail (only while inside settings).
  const inSettings = pathname === "/settings" || pathname.startsWith("/settings/");
  // Pages declare their frame through PageShell (document / list / canvas); a canvas
  // page in Focus collapses the sidebar to its icon rail, like Settings does.
  const layout = useShellLayoutState();
  // The top bar slots a work surface fills (useTopBarSlots): callback refs, set once drawn.
  const { setBreadcrumbEl, setViewsEl } = layout;
  // A work surface (rule W1): the rail is icons by itself, opens over the content, pins per person.
  const railUserId = useConsoleSession().me?.user.id ?? null;
  const workRail = useWorkRail({
    active: layout.workSurface && wide && !inSettings,
    userId: railUserId,
  });
  // Sidebar mode (spec 056 §2): expanded / collapsed are the person's choice; auto folds the
  // sidebar to its icon rail below 1280px. Settings and a page's Focus rail it regardless.
  const xl = useMediaQuery("(min-width: 1280px)");
  const { prefs } = usePreferences();
  // The header toggle is a session-only override: it never overwrites the stored mode (so Auto
  // keeps folding at < 1280px); picking a mode in Preferences clears it.
  const [override, setOverride] = useState<{ open: boolean; mode: SidebarMode } | null>(null);
  // "Automatic" (A7 / C2): full from 1280px, the icon rail below it; hovering or focusing the
  // rail expands it until pointer and focus leave (`peek`). A header toggle override wins.
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setPeekSoon = (on: boolean) => {
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeek(on), on ? 120 : 200);
  };
  useEffect(
    () => () => {
      if (peekTimer.current) clearTimeout(peekTimer.current);
    },
    [],
  );
  const sidebarOpen =
    override?.mode === prefs.sidebar ? override.open : resolveSidebarShown(prefs.sidebar, xl, peek);
  // The toggle flips what the person sees at rest, not the transient hover state.
  const toggleSidebar = () =>
    workRail.active
      ? workRail.toggle()
      : setOverride({ open: !resolveSidebarShown(prefs.sidebar, xl, false), mode: prefs.sidebar });
  const sidebarForced = inSettings || layout.focus;
  // Pinned open on a work surface the rail is expanded like anywhere else; unpinned it is icons.
  const railed = wide && !workRail.pinnedOpen && (sidebarForced || !sidebarOpen);
  // What the top bar's rail button reports: the menu is showing (expanded, or over the content).
  const railExpanded = workRail.active ? workRail.pinnedOpen || workRail.over : !railed;
  // The pointer on the rail (or on the open menu): peek in the usual way, or open over the content.
  const peekRail = (on: boolean) => (workRail.active ? workRail.hover(on) : setPeekSoon(on));
  // The account drawer: one instance, opened by the avatar, by the preferences shortcut and the
  // palette (Preferences view) and by deep links such as /me/notifications.
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountView, setAccountView] = useState<AccountView>("root");
  const [switchOpen, setSwitchOpen] = useState(false);
  const openAccount = (view: AccountView = "root") => {
    setAccountView(view);
    setAccountOpen(true);
  };
  useEffect(() => {
    const openPrefs = () => {
      setAccountView("preferences");
      setAccountOpen(true);
    };
    const openView = (e: Event) => {
      setAccountView((e as CustomEvent<{ view?: AccountView }>).detail?.view ?? "root");
      setAccountOpen(true);
    };
    window.addEventListener(OPEN_PREFERENCES_EVENT, openPrefs);
    window.addEventListener(OPEN_ACCOUNT_EVENT, openView);
    return () => {
      window.removeEventListener(OPEN_PREFERENCES_EVENT, openPrefs);
      window.removeEventListener(OPEN_ACCOUNT_EVENT, openView);
    };
  }, []);
  useEffect(() => rememberRoute(pathname, search), [pathname, search]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // ⌘K "Recent": the nav area the person is in (ids only).
  const userId = useConsoleSession().me?.user.id ?? null;
  const navId = navItem?.id;
  useEffect(() => {
    if (navId) rememberRecent(userId, navId);
  }, [userId, navId]);
  const { t, dir } = useI18n();
  // Support chat for staff (spec 046; Chatwoot when `support.chat.provider` says so, default
  // none): loads / shuts down by route, session and impersonation.
  const chat = useSupportChat();

  // Close the nav sheet once a destination is chosen, or when the window grows wide (adjusted
  // while rendering, not in an effect).
  const [seenPath, setSeenPath] = useState(pathname);
  const [seenWide, setSeenWide] = useState(wide);
  if (seenPath !== pathname || seenWide !== wide) {
    setSeenPath(pathname);
    setSeenWide(wide);
    if (seenPath !== pathname || wide) setSheetOpen(false);
  }

  const assistant = useAssistant();
  const toggleAssistant = assistant.toggle;
  // Mounted from its first open on (state adjusted during render, React's documented pattern).
  const [assistantMounted, setAssistantMounted] = useState(false);
  if (assistant.isOpen && !assistantMounted) setAssistantMounted(true);
  // ?assistant=… (old /ai/* links redirect here): open the assistant, then drop the param.
  const [params, setParams] = useSearchParams();
  const wanted = params.get("assistant");
  const openAssistant = assistant.open;
  useEffect(() => {
    if (wanted === null) return;
    openAssistant();
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete("assistant");
        return n;
      },
      { replace: true },
    );
  }, [wanted, openAssistant, setParams]);

  // A tour's "open the command center" button (and anything else) asks by event.
  useEffect(() => {
    const open = () => setPaletteOpen(true);
    window.addEventListener(OPEN_PALETTE_EVENT, open);
    return () => window.removeEventListener(OPEN_PALETTE_EVENT, open);
  }, []);

  useEffect(() => {
    const open = () => setShortcutsOpen(true);
    window.addEventListener(OPEN_SHORTCUTS_EVENT, open);
    return () => window.removeEventListener(OPEN_SHORTCUTS_EVENT, open);
  }, []);

  // One keyboard map (3D.17): the open page's own command shortcuts first, then the shell's,
  // every key from the shared table (ShortcutsSheet and the desktop menu read it too).
  const pageGroups = usePageCommandGroups();
  const canCreate = canOpenRoute(NEW_ATHLETE);
  // Rebuilt each render on purpose: useShortcuts reads the latest list through a ref.
  const own: [keyof typeof SHORTCUTS, () => void][] = [
    ["palette", () => setPaletteOpen((o) => !o)],
    ["quickSearch", () => setPaletteOpen(true)],
    ["assistant", toggleAssistant],
    ["assistantAlt", toggleAssistant],
    ["sidebar", toggleSidebar],
    ["sidebarAlt", toggleSidebar],
    ["preferences", () => openAccount("preferences")],
    ["shortcuts", () => setShortcutsOpen(true)],
  ];
  if (canCreate) own.push(["create", () => void navigate(NEW_ATHLETE)]);
  useShortcuts([
    ...pageGroups.flatMap((g) =>
      g.commands.flatMap((c) =>
        c.shortcut ? [{ id: c.id, shortcut: c.shortcut, run: c.run }] : [],
      ),
    ),
    ...own.map(([id, run]): ShortcutBinding => ({ id, shortcut: SHORTCUTS[id], run })),
  ]);

  // "G" then a letter (within 1.2 s) goes to a page; the registry has no key sequences.
  useEffect(() => {
    let armedAt = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      // "G then a letter" is a single-key shortcut: off with the others (WCAG 2.1.4).
      if (!singleKeyShortcutsOn()) return;
      if (e.code === "KeyG") {
        armedAt = Date.now();
        return;
      }
      if (!armedAt || Date.now() - armedAt > 1200) return;
      armedAt = 0;
      const to = GO_TO[e.code.replace(/^Key/, "").toLowerCase()];
      if (!to) return;
      // Capture phase + preventDefault: "G then F" must not also fire the page's F (add filter).
      e.preventDefault();
      void navigate(to);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [navigate]);

  return (
    <TenantLabels>
      <AvatarDefs>
        <StoryProvider>
          <ShellLayoutProvider value={layout}>
            {/* HeroUI Pro App Layout: sidebar + navbar + main + the right contextual aside. */}
            <AppLayout
              aside={layout.asideTitle ? <ContextAside title={layout.asideTitle} /> : undefined}
              asideMobile="sheet"
              defaultAsideOpen={false}
              navbar={
                <div className="glass pt-[env(safe-area-inset-top)]">
                  {/* The Impersonation Banner (spec 046) sits above the top bar and sticks with it, so
                    it stays on screen on every page while a support session is active. */}
                  <SupportSessionWatch />
                  <ImpersonationBanner />
                  <WorkspaceHintSwitch />
                  <div
                    className="titlebar-nav flex min-h-14 items-center gap-1 border-b border-separator ps-1.5 pe-1.5 sm:gap-1.5 sm:px-4"
                    data-tauri-drag-region
                  >
                    <Button
                      isIconOnly
                      aria-expanded={wide ? railExpanded : sheetOpen}
                      aria-label={
                        wide
                          ? railExpanded
                            ? t("console.shell.collapseSidebar")
                            : t("console.shell.expandSidebar")
                          : t("console.shell.openNavigation")
                      }
                      className="size-11 shrink-0 sm:size-9"
                      data-testid="sidebar-toggle"
                      isDisabled={wide && sidebarForced && !workRail.active}
                      size="sm"
                      variant="ghost"
                      onPress={() => (wide ? toggleSidebar() : setSheetOpen(true))}
                    >
                      {wide ? (
                        <LayoutSideContentLeft aria-hidden className="size-5 rtl:-scale-x-100" />
                      ) : (
                        <Bars aria-hidden className="size-5" />
                      )}
                    </Button>
                    {/* A work surface declares its own breadcrumb and views (useTopBarSlots): the
                        breadcrumb replaces the path-derived one while the page is mounted. */}
                    <div className="contents" ref={setBreadcrumbEl} />
                    {wide ? (
                      lg && !layout.breadcrumbDeclared ? (
                        <HeaderBreadcrumb pathname={pathname} />
                      ) : null
                    ) : (
                      <>
                        <span className="flex h-6 shrink-0 items-center">
                          {/* Phone: the A mark only (never clipped); tablet: the full lockup. */}
                          <Wordmark className="h-5 type-body" markOnly={!sm} />
                        </span>
                        {sm ? <AcademyHeader compact /> : null}
                        <p
                          className={`min-w-0 flex-1 truncate ps-1.5 type-small font-semibold sm:hidden ${layout.breadcrumbDeclared ? "hidden" : ""}`}
                          data-testid="header-title"
                        >
                          {inSettings
                            ? label("nav.item", "settings", "Settings")
                            : navItem
                              ? label("nav.item", navItem.id, navItem.label)
                              : ""}
                        </p>
                      </>
                    )}
                    <div className="contents" ref={setViewsEl} />
                    <div className="min-w-0 flex-1" />
                    {/* Filters every list to a scope inside the caller's grants; hidden with one
                    scope. Phones: at the top of the nav sheet instead. */}
                    {sm ? (
                      <GuideAnchor guideId="header.scopeSwitcher">
                        <HeaderScopeCombobox
                          className={lg ? "me-1 w-60" : "me-1 w-40"}
                          label={t("console.shell.scope")}
                        />
                      </GuideAnchor>
                    ) : null}
                    <GuideAnchor guideId="header.search">
                      {/* The key hint sits beside the button, not inside it: it is decoration, so the
                      button's visible words stay "Jump to…", which its name contains. */}
                      <span className="relative inline-flex">
                        <Button
                          aria-label={t("console.shell.jumpLabel")}
                          className={
                            lg ? "min-w-56 justify-start text-muted" : "size-11 shrink-0 sm:size-9"
                          }
                          isIconOnly={!lg}
                          size="sm"
                          variant={lg ? "secondary" : "ghost"}
                          onPress={() => setPaletteOpen(true)}
                        >
                          <Magnifier aria-hidden className="size-4" />
                          {lg ? (
                            <span className="flex-1 text-start">{t("console.shell.jumpTo")}</span>
                          ) : null}
                        </Button>
                        {lg ? (
                          <ShortcutKbd
                            className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2"
                            shortcut={SHORTCUTS.palette}
                          />
                        ) : null}
                      </span>
                    </GuideAnchor>
                    <GuideAnchor guideId="header.assistant">
                      <AssistantButton showWord={lg} wide={sm} />
                    </GuideAnchor>
                    <GuideAnchor guideId="header.help">
                      <HelpButton chat={chat} wide={sm} />
                    </GuideAnchor>
                    <NotificationBell />
                    {layout.asideTitle ? (
                      <AppLayout.AsideTrigger
                        aria-label={layout.asideTitle}
                        className="size-11 shrink-0 sm:size-9"
                      />
                    ) : null}
                    <UserMenu onOpen={() => openAccount("root")} />
                  </div>
                </div>
              }
              navigate={(href: string) => void navigate(href)}
              scrollMode={layout.chrome === "canvas" && !inSettings ? "content" : "page"}
              sidebar={
                <Sidebar
                  aria-label={t("console.shell.consoleNavigation")}
                  className="max-[899px]:!hidden"
                  // Automatic mode: the rail opens on hover or keyboard focus and closes on leave.
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                      setPeekSoon(false);
                  }}
                  onFocus={() => (workRail.active ? undefined : setPeekSoon(true))}
                  onPointerEnter={() => peekRail(true)}
                  onPointerLeave={(e) => {
                    // Keyboard focus keeps it open; a mouse click's leftover focus does not.
                    const a = document.activeElement;
                    if (!(a && e.currentTarget.contains(a) && a.matches(":focus-visible")))
                      peekRail(false);
                  }}
                >
                  <NavPanel rail={railed} />
                </Sidebar>
              }
              sidebarCollapsible="icon"
              sidebarOpen={!railed}
              toggleShortcut={false}
              onSidebarOpenChange={() => undefined}
            >
              <div
                className={`flex flex-col ${layout.chrome === "canvas" && !inSettings ? "h-full min-h-0" : "min-h-full"}`}
              >
                <SandboxBanner />
                <PlanBanner />
                <NotifyNavigateBridge />
                <Suspense fallback={null}>
                  <VatBanner />
                </Suspense>
                <SetupBanner />
                <FactorBanner />
                <SampleBanner />
                <AcademyNotice />
                <AppBanner />
                <OpenInApp />
                <OpenInAppHandoff />
                {/* Desktop app: the native menus follow this session, and their items (⌘N, ⌘K …)
                    arrive as events; nothing in a browser. */}
                <DesktopMenuSync
                  actions={{ assistant: toggleAssistant, "toggle-sidebar": toggleSidebar }}
                />
                {inSettings ? (
                  // The settings shell brings its own secondary sidebar and centred column.
                  <SuspendedGate>
                    <FactorGate>
                      <RouteBoundary>{children}</RouteBoundary>
                    </FactorGate>
                  </SuspendedGate>
                ) : (
                  <div
                    className={
                      layout.chrome === "canvas"
                        ? // Full-bleed, the rest of the viewport under the top bar (and the plan
                          // banner, when shown); the page scrolls inside.
                          "flex min-h-0 w-full flex-1 flex-col overflow-hidden"
                        : `mx-auto w-full max-w-content px-4 py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-8 sm:py-6 lg:px-12`
                    }
                    data-shell-chrome={layout.chrome}
                  >
                    <SuspendedGate>
                      <FactorGate>
                        <RouteBoundary>{children}</RouteBoundary>
                      </FactorGate>
                    </SuspendedGate>
                  </div>
                )}
              </div>

              {/* The nav sheet slides from the start edge: left in LTR, right in RTL. */}
              <Sheet
                isOpen={sheetOpen}
                placement={physicalSide("start", dir)}
                onOpenChange={setSheetOpen}
              >
                <Sheet.Backdrop>
                  <Sheet.Content className="h-dvh w-[86vw] max-w-xs">
                    <Sheet.Dialog
                      aria-label={t("console.shell.navigation")}
                      className="flex h-full flex-col"
                    >
                      <Sheet.Header className="flex flex-row items-center justify-between pt-[max(0.75rem,env(safe-area-inset-top))]">
                        <Sheet.Heading className="type-label text-muted">
                          {t("console.shell.menu")}
                        </Sheet.Heading>
                        <span className="flex items-center gap-1">
                          <Sheet.CloseTrigger />
                        </span>
                      </Sheet.Header>
                      <Sheet.Body className="flex min-h-0 flex-1 flex-col p-0">
                        {!sm ? (
                          // Phones: the scope switcher lives at the top of the nav sheet.
                          <div className="border-b border-separator px-4 pb-3">
                            <HeaderScopeCombobox
                              hideLabel={false}
                              label={t("console.shell.scope")}
                            />
                          </div>
                        ) : null}
                        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[env(safe-area-inset-bottom)]">
                          <NavPanel />
                        </div>
                      </Sheet.Body>
                    </Sheet.Dialog>
                  </Sheet.Content>
                </Sheet.Backdrop>
              </Sheet>

              {/* A work surface: the full menu over the content, opened by hover or its button. */}
              <WorkRailOverlay rail={workRail}>
                <NavPanel />
              </WorkRailOverlay>

              <CommandCenter
                isOpen={paletteOpen}
                onOpenChange={setPaletteOpen}
                onOpenPreferences={() => openAccount("preferences")}
                onOpenShortcuts={() => setShortcutsOpen(true)}
                onToggleSidebar={
                  wide && (!sidebarForced || workRail.active) ? toggleSidebar : undefined
                }
              />
              <ShortcutsSheet isOpen={shortcutsOpen} onOpenChange={setShortcutsOpen} />
              {assistantMounted ? (
                <Suspense fallback={null}>
                  <AssistantPanel />
                </Suspense>
              ) : null}
              <AccountDrawer
                isOpen={accountOpen}
                phone={!sm}
                view={accountView}
                onOpenChange={setAccountOpen}
                onSwitchAcademy={() => setSwitchOpen(true)}
                onViewChange={setAccountView}
              />
              <WorkspaceSwitcher isOpen={switchOpen} onOpenChange={setSwitchOpen} />
              <WhatsNewHost />
              <LogoHandover />
              <WelcomeTour />
              <InstallNudge />
            </AppLayout>
          </ShellLayoutProvider>
        </StoryProvider>
      </AvatarDefs>
    </TenantLabels>
  );
}

/** The right contextual sidebar's frame: a page's `ContextSidebar` content lands in the slot. */
function ContextAside({ title }: { title: string }) {
  const setEl = useShellLayout()?.setAsideEl;
  return (
    <div className="flex flex-col gap-3 p-4">
      <h2 className="type-h3">{title}</h2>
      <div ref={setEl} />
    </div>
  );
}
