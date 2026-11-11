import { useRegisterPushDevice, useSupportSession, useTenantContext } from "@academorix/api/react";
import { avatarRoleFor, fullName } from "@academorix/domain";
import {
  ArrowDownToSquare,
  ArrowRightFromSquare,
  Bars,
  Bell,
  ArrowRightArrowLeft,
  ChevronsExpandVertical,
  CircleQuestion,
  Keyboard,
  LayoutSideContentLeft,
  Lock,
  Magnifier,
  Person,
  Shield,
  ShieldKeyhole,
  Sliders,
  Sparkles,
} from "@gravity-ui/icons";
import { Breadcrumbs, Button, Dropdown, Kbd, Label, Skeleton } from "@heroui/react";
import { AppLayout } from "@heroui-pro/react/app-layout";
import { Sheet } from "@heroui-pro/react/sheet";
import { Sidebar } from "@heroui-pro/react/sidebar";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { useConsent, useTrack } from "@academorix/analytics/react";
import { ACADEMORIX_ROLES, fromDomainRole } from "@academorix/iam";
import { useCanOpen } from "@/lib/access";
import { useConsoleSession } from "@/lib/console-session";
import { WorkspaceHintSwitch } from "@/lib/workspace-hint-switch";
import { listenMenu } from "@/lib/desktop";
import { promptInstall, useCanInstall } from "@/lib/install-prompt";
import { currentWebPushToken, subscribeWebPush, webPushAvailable } from "@/lib/web-push";
import { TenantLabels, useI18n, useLabel, useT } from "@/lib/i18n";
import { physicalSide } from "@academorix/i18n";
import { useTenant } from "@academorix/tenancy";
import {
  LanguageMenu,
  notify,
  OPEN_HELP_EVENT,
  OPEN_PALETTE_EVENT,
  OPEN_PREFERENCES_EVENT,
  OPEN_SHORTCUTS_EVENT,
  isTypingTarget,
  PreferencesDrawer,
  resolveSidebarOpen,
  SHORTCUTS,
  ShortcutKbd,
  StoryProvider,
  type ShortcutBinding,
  WhatsNewHost,
  type SidebarMode,
  usePageCommandGroups,
  usePreferences,
  useShortcuts,
} from "@/components/platform";
import { BrandLogo } from "@/components/appearance/brand-logo";
import { PoweredBy } from "@/components/appearance/powered-by";
import {
  CommandCenter,
  RouteBoundary,
  ShortcutsSheet,
  rememberRecent,
} from "@/components/platform";
import { useIntercomMessenger } from "@/lib/intercom";
import { AcademyNotice } from "@/components/help/academy-notice";
import { HelpButton } from "@/components/help/help-panel";
import { ImpersonationBanner } from "@/components/impersonation-banner";

import { SuspendedGate } from "./plan/academy-suspended";
import { PlanBanner } from "./plan/plan-banner";
import { SetupBanner } from "./setup/setup-banner";
import { FactorBanner, FactorGate } from "./security/factor-gate";
import { SampleBanner } from "@/components/onboarding/sample-banner";
import { SandboxBanner } from "./sandbox/sandbox-banner";
import { WorkspaceLogo } from "./workspace/workspace-picker";
import { WorkspaceSwitcher } from "./workspace/workspace-switcher";
import { AccountQuickSettings, AccountVersion } from "./account-quick-settings";
import { InstallNudge } from "./install-nudge";

import { AssistantPanel, useAssistant } from "./assistant";
import { useMediaQuery } from "./crud/use-media-query";
import { OverlaySheet, ResourceDrawer } from "./drawer";
import {
  NAV,
  NAV_ITEMS,
  currentNavItem,
  groupOf,
  type NavEntry,
  type NavGroup,
  type NavItem,
} from "./nav";
import { NotificationBell } from "./notifications/bell";
import { HeaderScopeCombobox } from "./pickers";
import { Pictogram } from "./pictogram";
import { rememberRoute } from "./settings/last-route";
import { AvatarDefs, RoleAvatar } from "./role-avatar";
import { ShellLayoutProvider, useShellLayout, useShellLayoutState } from "./layout/shell-layout";
import { Wordmark } from "./wordmark";

/** Below this width the sidebar folds into the top bar + a nav sheet (brand rule). */
const WIDE = "(min-width: 900px)";

// --- navigation tree ------------------------------------------------------------------

/** The collapsed rail's hover/focus card for a group: each item's title + one-line description. */
function GroupPeek({ group }: { group: NavGroup }) {
  const t = useT();
  const label = useLabel();
  return (
    <div className="flex max-w-72 flex-col gap-2 py-1 text-start">
      <p className="type-small font-semibold">{label("nav.group", group.id, group.label)}</p>
      <ul className="flex flex-col gap-2">
        {group.items.map((i) => (
          <li key={i.id} className="flex items-start gap-2">
            <Pictogram name={i.pictogram} size={16} />
            <span className="min-w-0">
              <span className="type-small block font-medium">
                {label("nav.item", i.id, i.label)}
              </span>
              <span className="type-caption block text-muted">
                {t.dynamic(`nav.desc.${i.id}`, "")}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NavTree({ rail = false }: { rail?: boolean }) {
  const track = useTrack();
  const navigate = useNavigate();
  const wide = useMediaQuery(WIDE);
  const { pathname, search } = useLocation();
  const current = currentNavItem(pathname, search);
  const t = useT();
  const label = useLabel();
  const canOpen = useCanOpen();

  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const g = current ? groupOf(current.id) : null;
    return new Set(g ? [g] : []);
  });

  // Follow navigation: open the group that holds the current page.
  useEffect(() => {
    const g = current ? groupOf(current.id) : null;
    if (g) setExpanded((s) => (s.has(g) ? s : new Set(s).add(g)));
  }, [current]);

  const entries = useMemo<NavEntry[]>(
    () =>
      NAV.flatMap<NavEntry>((e) => {
        // A role sees only the areas it may open (a coach: their teams' areas).
        if (e.kind === "link") return canOpen(e.href) ? [e] : [];
        const items = e.items.filter((i) => canOpen(i.href));
        return items.length ? [{ ...e, items }] : [];
      }),
    [canOpen],
  );

  // Wide sidebar: a group header opens its group and its first page (owner ask 2026-10-17 §9);
  // the chevron still toggles it. The phone sheet closes on navigation, so there it only toggles.
  const openGroup = (id: string, first: NavItem) => {
    if (!wide)
      return setExpanded((s) => {
        const n = new Set(s);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      });
    setExpanded((s) => (s.has(id) ? s : new Set(s).add(id)));
    track("click", { target: `nav.${first.id}`, area: "sidebar", href: first.href });
    void navigate(first.href);
  };

  if (entries.length === 0) return null;

  // The collapsed rail hides Sidebar.MenuLabel (display: none), which leaves the item's tooltip
  // trigger (role="button") without a name (axe aria-command-name): name it for assistive tech.
  const railName = (text: string) => (rail ? <span className="sr-only">{text}</span> : null);

  const leaf = (item: NavItem) => (
    <Sidebar.MenuItem
      key={item.id}
      href={item.href}
      id={item.id}
      isCurrent={current?.id === item.id}
      onAction={() =>
        track("click", { target: `nav.${item.id}`, area: "sidebar", href: item.href })
      }
      textValue={label("nav.item", item.id, item.label)}
    >
      <Sidebar.MenuIcon>
        <Pictogram name={item.pictogram} size={16} />
        {railName(label("nav.item", item.id, item.label))}
      </Sidebar.MenuIcon>
      <Sidebar.MenuLabel>{label("nav.item", item.id, item.label)}</Sidebar.MenuLabel>
    </Sidebar.MenuItem>
  );

  return (
    <Sidebar.Menu
      aria-label={t("console.shell.consoleSections")}
      expandedKeys={expanded}
      showGuideLines="hover"
      onExpandedChange={(keys) => setExpanded(new Set([...keys].map(String)))}
    >
      {entries.map((e) =>
        e.kind === "link" ? (
          leaf(e)
        ) : rail ? (
          // Icon rail: the group is a link to its first page; hover/focus shows its items.
          <Sidebar.MenuItem
            key={e.id}
            href={e.items[0]!.href}
            id={e.id}
            isCurrent={e.items.some((i) => i.id === current?.id)}
            onAction={() =>
              track("click", {
                target: `nav.${e.items[0]!.id}`,
                area: "sidebar",
                href: e.items[0]!.href,
              })
            }
            textValue={label("nav.group", e.id, e.label)}
            tooltip={<GroupPeek group={e} />}
          >
            <Sidebar.MenuIcon>
              <Pictogram name={e.pictogram} size={16} />
              {railName(label("nav.group", e.id, e.label))}
            </Sidebar.MenuIcon>
            <Sidebar.MenuLabel>{label("nav.group", e.id, e.label)}</Sidebar.MenuLabel>
          </Sidebar.MenuItem>
        ) : (
          <Sidebar.MenuItem
            key={e.id}
            id={e.id}
            textValue={label("nav.group", e.id, e.label)}
            onAction={() => openGroup(e.id, e.items[0]!)}
          >
            <Sidebar.MenuIcon>
              <Pictogram name={e.pictogram} size={16} />
            </Sidebar.MenuIcon>
            <Sidebar.MenuLabel>{label("nav.group", e.id, e.label)}</Sidebar.MenuLabel>
            <Sidebar.MenuTrigger>
              <Sidebar.MenuIndicator />
            </Sidebar.MenuTrigger>
            <Sidebar.Submenu>{e.items.map(leaf)}</Sidebar.Submenu>
          </Sidebar.MenuItem>
        ),
      )}
    </Sidebar.Menu>
  );
}

/**
 * The sidebar's search field opens the command center (spec 051 2.4): one search for sections,
 * commands and records (athletes, guardians, staff, teams, invoices) instead of a nav-only filter.
 */
function NavSearch({ onPress }: { onPress: () => void }) {
  const t = useT();
  return (
    <Button
      aria-label={t("console.shell.jumpLabel")}
      className="w-full justify-start text-muted"
      size="sm"
      variant="secondary"
      onPress={onPress}
    >
      <Magnifier aria-hidden className="size-4" />
      <span className="flex-1 text-start">{t("console.shell.jumpTo")}</span>
      <Kbd className="ms-auto">
        <Kbd.Abbr keyValue="command" />
        <Kbd.Content>K</Kbd.Content>
      </Kbd>
    </Button>
  );
}

function AcademyHeader({ compact = false }: { compact?: boolean }) {
  const ctx = useTenantContext();
  // Name and logo come from TenantProvider (the session's active tenant); the season line
  // from the tenant bootstrap.
  const { tenant } = useTenant();
  const t = useT();
  const [open, setOpen] = useState(false);
  const season = ctx.data?.seasons.find((s) => s.id === ctx.data?.activeSeasonId);
  const academy = tenant ?? ctx.data?.tenant ?? null;
  return (
    <>
      <button
        aria-haspopup="dialog"
        aria-label={t("console.shell.switchAcademy", {
          academy: academy?.name ?? t("common.academy"),
        })}
        className={
          compact
            ? "flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus sm:size-9"
            : "flex min-w-0 items-center gap-3 rounded-lg border border-separator bg-surface px-2.5 py-2 text-start hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus"
        }
        type="button"
        onClick={() => setOpen(true)}
      >
        {academy ? (
          <BrandLogo
            fallback={<WorkspaceLogo size={compact ? 28 : 40} workspace={academy} />}
            size={compact ? 28 : 40}
          />
        ) : (
          <Skeleton className={compact ? "size-7 rounded-md" : "size-10 rounded-md"} />
        )}
        <span className={compact ? "sr-only" : "min-w-0 flex-1"}>
          {!academy ? (
            <Skeleton className="h-4 w-32 rounded-sm" />
          ) : (
            <span className="bidi-name block truncate text-base font-semibold" dir="auto">
              {academy.name}
            </span>
          )}
          <span className="type-small block truncate text-muted">
            {season ? season.name : ctx.isPending ? " " : t("console.shell.noActiveSeason")}
          </span>
        </span>
        {compact ? null : (
          <ChevronsExpandVertical aria-hidden className="size-4 shrink-0 text-muted" />
        )}
      </button>
      <WorkspaceSwitcher isOpen={open} onOpenChange={setOpen} />
    </>
  );
}

function NavPanel({
  onSearch,
  rail = false,
}: {
  /** Opens the command center. */
  onSearch: () => void;
  /** Icon rail (inside Settings): icons + tooltips only. */
  rail?: boolean;
}) {
  const t = useT();
  return (
    <>
      <Sidebar.Header>
        {rail ? (
          <div className="flex justify-center pt-2 pb-2">
            <AcademyHeader compact />
          </div>
        ) : (
          <div className="flex flex-col gap-4 px-2 pt-2 pb-2">
            <Wordmark className="h-5 text-xl" />
            <AcademyHeader />
            <NavSearch onPress={onSearch} />
          </div>
        )}
      </Sidebar.Header>
      <Sidebar.Content>
        <Sidebar.Group className="py-2">
          <NavTree rail={rail} />
        </Sidebar.Group>
      </Sidebar.Content>
      {rail ? null : (
        <Sidebar.Footer className="border-t border-separator pt-3">
          <p className="type-caption px-2 text-muted">{t("console.shell.footer")}</p>
          {/* Spec 043, 4.1: the platform stays visible under an academy brand. */}
          <PoweredBy className="px-2 pt-2" />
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

/** ✨ — opens the Academorix Assistant (every width; ⌘J / Ctrl+J). */
function AssistantButton({ wide }: { wide: boolean }) {
  const { open, isOpen } = useAssistant();
  const t = useT();
  return (
    <Button
      isIconOnly
      aria-expanded={isOpen}
      aria-keyshortcuts="Meta+J Control+J"
      aria-label={t("console.shell.assistant")}
      className={wide ? "size-9 shrink-0" : "size-11 shrink-0 sm:size-9"}
      data-testid="assistant-button"
      size="sm"
      variant="ghost"
      onPress={() => open()}
    >
      <Sparkles aria-hidden className="size-4 text-(--mark)" />
    </Button>
  );
}

/**
 * The academy's brand banner at the top of the phone account sheet: its logo (or monogram)
 * and name on the brand's soft accent, with the member's role, so the sheet says which
 * academy this account is acting in.
 */
function AccountBrandBanner({ role }: { role: string | null | undefined }) {
  const ctx = useTenantContext();
  const { tenant } = useTenant();
  const t = useT();
  const academy = tenant ?? ctx.data?.tenant ?? null;
  if (!academy) return null;
  return (
    <div
      className="mb-3 flex items-center gap-3 rounded-lg bg-accent-soft px-3 py-3 text-accent-soft-foreground"
      data-testid="account-brand-banner"
    >
      <BrandLogo fallback={<WorkspaceLogo size={40} workspace={academy} />} size={40} />
      <span className="min-w-0 flex-1">
        <span className="bidi-name block truncate text-base font-semibold" dir="auto">
          {academy.name}
        </span>
        {role ? (
          <span className="type-small block truncate">
            {t.dynamic(`console.shell.role.${role}`, roleLabel(role))}
          </span>
        ) : null}
      </span>
    </div>
  );
}

/** The account menu (spec 056 §2, launch feedback #33): who you are, theme + language, the
 * academy switch, help and shortcuts, sign-out and the build. A bottom sheet on phones. */
function UserMenu({ phone }: { phone: boolean }) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const { me, signOut } = useConsoleSession();
  const navigate = useNavigate();
  const t = useT();
  const { openSettings: openPrivacyChoices } = useConsent();
  // The operator console entry: only when the server's Operator Flag is set (spec 046, 3.1).
  const support = useSupportSession().data;
  const operator = support?.operator === true && !support.actingFor;
  const canInstall = useCanInstall();
  // Browser push (11.17): offered until this browser is subscribed; refused ⇒ never offered again.
  const registerPush = useRegisterPushDevice();
  const [pushOn, setPushOn] = useState(true);
  useEffect(() => {
    void currentWebPushToken()
      .then((token) => setPushOn(token !== null))
      .catch(() => undefined);
  }, []);
  const turnOnPush = async () => {
    try {
      const token = await subscribeWebPush();
      if (!token) {
        notify.danger(t("console.shell.pushRefused"));
        return;
      }
      await registerPush.mutateAsync({ platform: "web", token });
      setPushOn(true);
      notify.success(t("console.shell.pushOn"));
    } catch (e) {
      notify.danger(t("console.shell.pushFailed"), {
        description: e instanceof Error ? e.message : undefined,
      });
    }
  };
  if (!me) return null;
  const name = fullName(me.user);
  const run = (key: string) => {
    if (key === "preferences") window.dispatchEvent(new Event(OPEN_PREFERENCES_EVENT));
    if (key === "profile") void navigate("/me");
    if (key === "security") void navigate("/me/security");
    if (key === "notifications") void navigate("/me/notifications");
    if (key === "operator") void navigate("/operator");
    if (key === "privacy") openPrivacyChoices();
    if (key === "install") void promptInstall();
    if (key === "push") void turnOnPush();
    if (key === "switch") setSwitchOpen(true);
    if (key === "help") window.dispatchEvent(new Event(OPEN_HELP_EVENT));
    if (key === "shortcuts") window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT));
    if (key === "sign-out") void signOut().then(() => navigate("/signed-out", { replace: true }));
  };
  const entries = [
    {
      id: "profile",
      label: t("console.shell.myProfile"),
      icon: <Person aria-hidden className="size-4" />,
    },
    {
      id: "security",
      label: t("auth.security.title"),
      icon: <Lock aria-hidden className="size-4" />,
    },
    {
      id: "preferences",
      label: t("console.prefs.title"),
      icon: <Sliders aria-hidden className="size-4" />,
    },
    {
      id: "notifications",
      label: t("console.me.notifications.title"),
      icon: <Bell aria-hidden className="size-4" />,
    },
    {
      id: "privacy",
      label: t("console.shell.privacyChoices"),
      icon: <Shield aria-hidden className="size-4" />,
    },
    ...(me.memberships.length > 1
      ? [
          {
            id: "switch",
            label: t("console.shell.switchAcademyItem"),
            icon: <ArrowRightArrowLeft aria-hidden className="size-4" />,
          },
        ]
      : []),
    {
      id: "help",
      label: t("console.shell.helpItem"),
      icon: <CircleQuestion aria-hidden className="size-4" />,
    },
    // Phones rarely have a keyboard.
    ...(phone
      ? []
      : [
          {
            id: "shortcuts",
            label: t("console.shell.shortcutsItem"),
            icon: <Keyboard aria-hidden className="size-4" />,
          },
        ]),
    ...(canInstall
      ? [
          {
            id: "install",
            label: t("console.shell.installApp"),
            icon: <ArrowDownToSquare aria-hidden className="size-4" />,
          },
        ]
      : []),
    ...(!pushOn && webPushAvailable()
      ? [
          {
            id: "push",
            label: t("console.shell.enablePush"),
            icon: <Bell aria-hidden className="size-4" />,
          },
        ]
      : []),
    ...(operator
      ? [
          {
            id: "operator",
            label: t("support.operator.title"),
            icon: <ShieldKeyhole aria-hidden className="size-4" />,
          },
        ]
      : []),
    {
      id: "sign-out",
      label: t("console.shell.signOut"),
      icon: <ArrowRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />,
    },
  ];
  const avatar = (
    <RoleAvatar
      className="size-10"
      name={name}
      role={avatarRoleFor(me.consoleRole ?? "viewer")}
      seed={me.user.id}
      avatar={me.user.avatar}
    />
  );
  const role = me.consoleRole
    ? t.dynamic(`console.shell.role.${me.consoleRole}`, roleLabel(me.consoleRole))
    : "";
  const switcher = <WorkspaceSwitcher isOpen={switchOpen} onOpenChange={setSwitchOpen} />;
  const trigger = (
    <Button
      aria-label={t("console.shell.accountOf", { name })}
      className="h-11 min-w-11 gap-2 px-1.5 sm:h-9 sm:min-w-9"
      size="sm"
      variant="ghost"
      onPress={phone ? () => setSheetOpen(true) : undefined}
    >
      <RoleAvatar
        className="size-7"
        name={name}
        role={avatarRoleFor(me.consoleRole ?? "viewer")}
        seed={me.user.id}
        avatar={me.user.avatar}
      />
      <span className="hidden text-start lg:block">
        <span className="block text-sm leading-tight font-semibold">{name}</span>
        <span className="block text-xs leading-tight text-muted">
          {me.consoleRole
            ? t.dynamic(`console.shell.role.${me.consoleRole}`, roleLabel(me.consoleRole))
            : ""}
        </span>
      </span>
    </Button>
  );
  // Phones get a bottom sheet instead of a popover (spec 056 §2).
  if (phone)
    return (
      <>
        {trigger}
        <OverlaySheet
          ariaLabel={t("console.shell.account")}
          isOpen={sheetOpen}
          size="sm"
          onOpenChange={setSheetOpen}
        >
          <ResourceDrawer hideCancel subtitle={me.user.email} title={name}>
            <AccountBrandBanner role={me.consoleRole} />
            <div className="mb-3">
              <AccountQuickSettings />
            </div>
            <ul className="flex flex-col gap-1">
              {entries.map((e) => (
                <li key={e.id}>
                  <Button
                    className={`h-11 w-full justify-start gap-3 ${e.id === "sign-out" ? "text-danger" : ""}`}
                    variant="ghost"
                    onPress={() => {
                      setSheetOpen(false);
                      run(e.id);
                    }}
                  >
                    {e.icon}
                    {e.label}
                  </Button>
                </li>
              ))}
            </ul>
            <AccountVersion />
          </ResourceDrawer>
        </OverlaySheet>
        {switcher}
      </>
    );
  return (
    <>
      <Dropdown>
        {trigger}
        <Dropdown.Popover className="min-w-72" placement="bottom end">
          <div className="space-y-3 px-3 pt-2 pb-2">
            <div className="flex items-center gap-3">
              {avatar}
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{name}</p>
                <p className="truncate text-xs text-muted">{me.user.email}</p>
                {role ? <p className="text-xs text-muted">{role}</p> : null}
              </div>
            </div>
            <AccountQuickSettings />
          </div>
          <Dropdown.Menu
            aria-label={t("console.shell.account")}
            onAction={(key) => run(String(key))}
          >
            <Dropdown.Section>
              {entries
                .filter((e) => e.id !== "sign-out" && e.id !== "operator")
                .map((e) => (
                  <Dropdown.Item key={e.id} id={e.id} textValue={e.label}>
                    {e.icon}
                    <Label>{e.label}</Label>
                  </Dropdown.Item>
                ))}
            </Dropdown.Section>
            {operator ? (
              <Dropdown.Section>
                {entries
                  .filter((e) => e.id === "operator")
                  .map((e) => (
                    <Dropdown.Item key={e.id} id={e.id} textValue={e.label}>
                      {e.icon}
                      <Label>{e.label}</Label>
                    </Dropdown.Item>
                  ))}
              </Dropdown.Section>
            ) : null}
            <Dropdown.Section>
              <Dropdown.Item id="sign-out" textValue={t("console.shell.signOut")} variant="danger">
                {entries[entries.length - 1]!.icon}
                <Label>{t("console.shell.signOut")}</Label>
              </Dropdown.Item>
            </Dropdown.Section>
          </Dropdown.Menu>
          <AccountVersion />
        </Dropdown.Popover>
      </Dropdown>
      {switcher}
    </>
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
  // Sidebar mode (spec 056 §2): expanded / collapsed are the person's choice; auto folds the
  // sidebar to its icon rail below 1280px. Settings and a page's Focus rail it regardless.
  const xl = useMediaQuery("(min-width: 1280px)");
  const { prefs } = usePreferences();
  // The header toggle is a session-only override: it never overwrites the stored mode (so Auto
  // keeps folding at < 1280px); picking a mode in Preferences clears it.
  const [override, setOverride] = useState<{ open: boolean; mode: SidebarMode } | null>(null);
  const sidebarOpen =
    override?.mode === prefs.sidebar ? override.open : resolveSidebarOpen(prefs.sidebar, xl);
  const toggleSidebar = () => setOverride({ open: !sidebarOpen, mode: prefs.sidebar });
  const sidebarForced = inSettings || layout.focus;
  const railed = wide && (sidebarForced || !sidebarOpen);
  const [prefsOpen, setPrefsOpen] = useState(false);
  useEffect(() => {
    const open = () => setPrefsOpen(true);
    window.addEventListener(OPEN_PREFERENCES_EVENT, open);
    return () => window.removeEventListener(OPEN_PREFERENCES_EVENT, open);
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
  // Intercom chat for staff (spec 046): loads / shuts down by route, session and impersonation.
  const chat = useIntercomMessenger();

  // Close the nav sheet once a destination is chosen.
  useEffect(() => setSheetOpen(false), [pathname]);
  useEffect(() => {
    if (wide) setSheetOpen(false);
  }, [wide]);

  const assistant = useAssistant();
  const toggleAssistant = assistant.toggle;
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

  // Desktop app: native menu items (⌘N, ⌘K …) arrive as events; a no-op in a browser.
  useEffect(() => listenMenu((to) => void navigate(to)), [navigate]);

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
    ["search", () => setPaletteOpen(true)],
    ["quickSearch", () => setPaletteOpen(true)],
    ["assistant", toggleAssistant],
    ["assistantAlt", toggleAssistant],
    ["sidebar", toggleSidebar],
    ["sidebarAlt", toggleSidebar],
    ["preferences", () => setPrefsOpen(true)],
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
                <div className="bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur">
                  {/* The Impersonation Banner (spec 046) sits above the top bar and sticks with it, so
                    it stays on screen on every page while a support session is active. */}
                  <ImpersonationBanner />
                  <WorkspaceHintSwitch />
                  <div className="flex min-h-14 items-center gap-1 border-b border-separator ps-1.5 pe-1.5 sm:gap-1.5 sm:px-4">
                    <Button
                      isIconOnly
                      aria-expanded={wide ? !railed : sheetOpen}
                      aria-label={
                        wide
                          ? !railed
                            ? t("console.shell.collapseSidebar")
                            : t("console.shell.expandSidebar")
                          : t("console.shell.openNavigation")
                      }
                      className="size-11 shrink-0 sm:size-9"
                      data-testid="sidebar-toggle"
                      isDisabled={wide && sidebarForced}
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
                    {wide ? (
                      lg ? (
                        <HeaderBreadcrumb pathname={pathname} />
                      ) : null
                    ) : (
                      <>
                        <span className="flex h-6 shrink-0 items-center">
                          {/* Phone: the A mark only (never clipped); tablet: the full lockup. */}
                          <Wordmark className="h-5 text-base" markOnly={!sm} />
                        </span>
                        {sm ? <AcademyHeader compact /> : null}
                        <p
                          className="min-w-0 flex-1 truncate ps-1.5 text-sm font-semibold sm:hidden"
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
                    <div className="min-w-0 flex-1" />
                    {/* Filters every list to a scope inside the caller's grants; hidden with one
                    scope. Phones: at the top of the nav sheet instead. */}
                    {sm ? (
                      <HeaderScopeCombobox
                        className={lg ? "me-1 w-60" : "me-1 w-40"}
                        compact={!lg}
                        label={t("console.shell.scope")}
                      />
                    ) : null}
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
                        <>
                          <span className="flex-1 text-start">{t("console.shell.jumpTo")}</span>
                          <ShortcutKbd className="ms-auto" shortcut={SHORTCUTS.palette} />
                        </>
                      ) : null}
                    </Button>
                    <AssistantButton wide={sm} />
                    <HelpButton chat={chat} wide={sm} />
                    <NotificationBell />
                    {layout.asideTitle ? (
                      <AppLayout.AsideTrigger
                        aria-label={layout.asideTitle}
                        className="size-11 shrink-0 sm:size-9"
                      />
                    ) : null}
                    {/* The language switcher lives in the header (spec 056 §2). At 375px a seventh
                      44px target would clip the page title, so phones carry it in the nav
                      sheet's header, beside its close button. */}
                    {sm ? <LanguageMenu /> : null}
                    <UserMenu phone={!sm} />
                  </div>
                </div>
              }
              navigate={(href: string) => void navigate(href)}
              scrollMode={layout.chrome === "canvas" && !inSettings ? "content" : "page"}
              sidebar={
                <Sidebar
                  aria-label={t("console.shell.consoleNavigation")}
                  className="max-[899px]:!hidden"
                >
                  <NavPanel rail={railed} onSearch={() => setPaletteOpen(true)} />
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
                <SetupBanner />
                <FactorBanner />
                <SampleBanner />
                <AcademyNotice />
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
                        : `mx-auto w-full ${layout.chrome === "list" ? "max-w-[1600px]" : "max-w-7xl"} px-4 py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6 lg:px-8`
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
                          {!sm ? <LanguageMenu /> : null}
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
                          <NavPanel
                            onSearch={() => {
                              setSheetOpen(false);
                              setPaletteOpen(true);
                            }}
                          />
                        </div>
                      </Sheet.Body>
                    </Sheet.Dialog>
                  </Sheet.Content>
                </Sheet.Backdrop>
              </Sheet>

              <CommandCenter
                isOpen={paletteOpen}
                onOpenChange={setPaletteOpen}
                onOpenPreferences={() => setPrefsOpen(true)}
                onOpenShortcuts={() => setShortcutsOpen(true)}
                onToggleSidebar={wide && !sidebarForced ? toggleSidebar : undefined}
              />
              <ShortcutsSheet isOpen={shortcutsOpen} onOpenChange={setShortcutsOpen} />
              <AssistantPanel />
              <PreferencesDrawer isOpen={prefsOpen} onOpenChange={setPrefsOpen} />
              <WhatsNewHost />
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
