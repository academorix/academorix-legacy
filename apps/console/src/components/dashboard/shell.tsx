import { useSupportSession, useTenantContext } from "@academorix/api/react";
import { fullName, initials } from "@academorix/domain";
import {
  ArrowRightFromSquare,
  Bars,
  ChevronsExpandVertical,
  LayoutSideContentLeft,
  Magnifier,
  Person,
  Shield,
  ShieldKeyhole,
  Sliders,
  Sparkles,
} from "@gravity-ui/icons";
import { Breadcrumbs, Button, Dropdown, Kbd, Label, SearchField, Skeleton } from "@heroui/react";
import { AppLayout } from "@heroui-pro/react/app-layout";
import { Command } from "@heroui-pro/react/command";
import { Sheet } from "@heroui-pro/react/sheet";
import { Sidebar } from "@heroui-pro/react/sidebar";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { useConsent, useTrack } from "@academorix/analytics/react";
import { ACADEMORIX_ROLES, fromDomainRole } from "@academorix/iam";
import type { AssistantKind } from "@academorix/api";
import { useCanOpen } from "@/lib/access";
import { useConsoleSession } from "@/lib/console-session";
import { TenantLabels, useI18n, useLabel, useT } from "@/lib/i18n";
import { physicalSide } from "@academorix/i18n";
import { useTenant } from "@academorix/tenancy";
import {
  LanguageMenu,
  OPEN_PREFERENCES_EVENT,
  PreferencesDrawer,
  resolveSidebarOpen,
  type SidebarMode,
  usePreferences,
} from "@/components/platform";
import { BrandLogo } from "@/components/appearance/brand-logo";
import { PoweredBy } from "@/components/appearance/powered-by";
import { useIntercomMessenger } from "@/lib/intercom";
import { AcademyNotice } from "@/components/help/academy-notice";
import { HelpButton } from "@/components/help/help-panel";
import { ImpersonationBanner } from "@/components/impersonation-banner";

import { PlanBanner } from "./plan/plan-banner";
import { SampleBanner } from "@/components/onboarding/sample-banner";
import { WorkspaceLogo } from "./workspace/workspace-picker";
import { WorkspaceSwitcher } from "./workspace/workspace-switcher";

import { AssistantPanel, useAssistant } from "./assistant";
import { useMediaQuery } from "./crud/use-media-query";
import { OverlaySheet, ResourceDrawer } from "./drawer";
import {
  MODULES,
  NAV,
  NAV_ITEMS,
  currentNavItem,
  groupOf,
  type NavEntry,
  type NavItem,
} from "./nav";
import { NotificationBell } from "./notifications/bell";
import { HeaderScopeCombobox } from "./pickers";
import { Pictogram } from "./pictogram";
import { SETTINGS_ITEMS, settingsItemAllowed } from "./settings/registry";
import { rememberRoute } from "./settings/settings-shell";
import { InitialsAvatar } from "./ui";
import { ShellLayoutProvider, useShellLayout, useShellLayoutState } from "./layout/shell-layout";
import { Wordmark } from "./wordmark";

/** Below this width the sidebar folds into the top bar + a nav sheet (brand rule). */
const WIDE = "(min-width: 900px)";

/** Matches the translated label and the English label + keywords (people search in both). */
const matches = (item: NavItem, q: string, label: string) =>
  !q ||
  [label, item.label, ...(item.keywords ?? [])].some((s) => s.toLowerCase().includes(q)) ||
  MODULES[item.module].name.toLowerCase().includes(q);

// --- navigation tree ------------------------------------------------------------------

function NavTree({ filter }: { filter: string }) {
  const track = useTrack();
  const { pathname } = useLocation();
  const current = currentNavItem(pathname);
  const q = filter.trim().toLowerCase();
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
        if (e.kind === "link")
          return canOpen(e.href) && matches(e, q, label("nav.item", e.id, e.label)) ? [e] : [];
        const allowed = e.items.filter((i) => canOpen(i.href));
        const groupHit =
          q &&
          [label("nav.group", e.id, e.label), e.label].some((s) => s.toLowerCase().includes(q));
        const items = groupHit
          ? allowed
          : allowed.filter((i) => matches(i, q, label("nav.item", i.id, i.label)));
        return items.length ? [{ ...e, items }] : [];
      }),
    [q, label, canOpen],
  );

  // While searching, every group with a hit is open.
  const expandedKeys = q
    ? new Set(entries.filter((e) => e.kind === "group").map((e) => e.id))
    : expanded;

  const toggle = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  if (entries.length === 0)
    return (
      <p className="type-small px-3 py-4 text-muted">
        {t("console.shell.noSectionsMatch", { filter })}
      </p>
    );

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
      </Sidebar.MenuIcon>
      <Sidebar.MenuLabel>{label("nav.item", item.id, item.label)}</Sidebar.MenuLabel>
      {item.status === "soon" ? (
        <Sidebar.MenuChip aria-label={t("console.shell.soonChip")} className="flex items-center">
          <span aria-hidden className="size-1.5 rounded-full bg-(--mark)" />
        </Sidebar.MenuChip>
      ) : item.status === "planned" ? (
        <Sidebar.MenuChip
          aria-label={t("console.shell.plannedChip", { module: MODULES[item.module].label })}
          className="text-[11px] font-medium text-muted tabular-nums"
        >
          {MODULES[item.module].label}
        </Sidebar.MenuChip>
      ) : null}
    </Sidebar.MenuItem>
  );

  return (
    <Sidebar.Menu
      aria-label={t("console.shell.consoleSections")}
      expandedKeys={expandedKeys}
      showGuideLines="hover"
      onExpandedChange={(keys) => !q && setExpanded(new Set([...keys].map(String)))}
    >
      {entries.map((e) =>
        e.kind === "link" ? (
          leaf(e)
        ) : (
          <Sidebar.MenuItem
            key={e.id}
            id={e.id}
            textValue={label("nav.group", e.id, e.label)}
            onAction={() => toggle(e.id)}
          >
            <Sidebar.MenuIcon>
              <Pictogram name={e.pictogram} size={16} />
            </Sidebar.MenuIcon>
            <Sidebar.MenuLabel>{label("nav.group", e.id, e.label)}</Sidebar.MenuLabel>
            {e.badge ? (
              <Sidebar.MenuChip className="rounded-sm bg-surface-secondary px-1.5 text-[11px] font-medium text-muted">
                {e.badge === "Coming soon" ? t("common.comingSoon") : e.badge}
              </Sidebar.MenuChip>
            ) : null}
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

function NavSearch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();
  return (
    <SearchField
      aria-label={t("console.shell.filterSections")}
      className="w-full"
      value={value}
      onChange={onChange}
    >
      <SearchField.Group>
        <SearchField.SearchIcon />
        <SearchField.Input placeholder={t("console.shell.filterSections")} />
        <SearchField.ClearButton />
      </SearchField.Group>
    </SearchField>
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
  filter,
  onFilter,
  rail = false,
}: {
  filter: string;
  onFilter: (v: string) => void;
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
            <NavSearch value={filter} onChange={onFilter} />
          </div>
        )}
      </Sidebar.Header>
      <Sidebar.Content>
        <Sidebar.Group className="py-2">
          <NavTree filter={filter} />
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

// --- ⌘K ---------------------------------------------------------------------------------

function CommandPalette({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const navigate = useNavigate();
  const track = useTrack();
  const t = useT();
  const label = useLabel();
  const canOpen = useCanOpen();
  const assistant = useAssistant();
  // One palette group per nav group (top-level links share "Console"), headings translated.
  const groups = useMemo(() => {
    const m = new Map<string, { heading: string; items: NavItem[] }>();
    for (const e of NAV) {
      const key = e.kind === "link" ? "" : e.id;
      const heading =
        e.kind === "link" ? t("console.palette.console") : label("nav.group", e.id, e.label);
      const g = m.get(key) ?? { heading, items: [] };
      g.items.push(...(e.kind === "link" ? [e] : e.items).filter((i) => canOpen(i.href)));
      m.set(key, g);
    }
    return [...m.values()].filter((g) => g.items.length);
  }, [t, label, canOpen]);
  const role = useConsoleSession().me?.consoleRole ?? null;
  const settingsItems = SETTINGS_ITEMS.filter(
    (i) => canOpen(`/settings/${i.id}`) && settingsItemAllowed(i, role),
  );
  return (
    <Command>
      <Command.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
        <Command.Container>
          <Command.Dialog aria-label={t("console.palette.dialog")}>
            <Command.InputGroup aria-label={t("console.palette.search")}>
              <Command.InputGroup.Prefix>
                <Magnifier aria-hidden className="size-4 text-muted" />
              </Command.InputGroup.Prefix>
              <Command.InputGroup.Input placeholder={t("console.palette.placeholder")} />
              <Command.InputGroup.ClearButton />
            </Command.InputGroup>
            <Command.List
              aria-label={t("console.palette.sections")}
              renderEmptyState={() => t("console.palette.empty")}
              onAction={(key) => {
                const k = String(key);
                if (k === "preferences") {
                  onOpenChange(false);
                  window.dispatchEvent(new Event(OPEN_PREFERENCES_EVENT));
                  return;
                }
                if (k === "assistant") {
                  onOpenChange(false);
                  assistant.open();
                  return;
                }
                const href = k.startsWith("settings:")
                  ? `/settings/${k.slice("settings:".length)}`
                  : NAV_ITEMS.find((i) => i.id === k)?.href;
                if (href) {
                  track("click", { target: `nav.${k.replace(":", ".")}`, area: "palette", href });
                  onOpenChange(false);
                  void navigate(href);
                }
              }}
            >
              {groups.map(({ heading, items }) => (
                <Command.Group key={heading} heading={heading}>
                  {items.map((i) => (
                    <Command.Item
                      key={i.id}
                      id={i.id}
                      textValue={[
                        label("nav.item", i.id, i.label),
                        heading,
                        i.label,
                        ...(i.keywords ?? []),
                      ].join(" ")}
                    >
                      <Pictogram className="shrink-0 text-muted" name={i.pictogram} size={16} />
                      <span className="flex-1 truncate">{label("nav.item", i.id, i.label)}</span>
                      {i.status === "soon" ? (
                        <span className="type-small text-muted">{t("common.comingSoon")}</span>
                      ) : i.status !== "live" ? (
                        <span className="type-small text-muted tabular-nums">
                          {i.status === "planned"
                            ? t("console.palette.planned", { module: MODULES[i.module].label })
                            : MODULES[i.module].label}
                        </span>
                      ) : null}
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
              <Command.Group heading={t("console.palette.assistant")}>
                <Command.Item id="assistant" textValue={t("console.palette.assistantKeywords")}>
                  <Sparkles aria-hidden className="size-4 shrink-0 text-(--mark)" />
                  <span className="flex-1 truncate">{t("console.palette.askAssistant")}</span>
                  <span className="type-small bidi-ltr text-muted">⌘J</span>
                </Command.Item>
              </Command.Group>
              <Command.Group heading={t("console.prefs.title")} key="preferences">
                <Command.Item id="preferences" textValue={t("console.palette.preferencesKeywords")}>
                  <Sliders aria-hidden className="size-4 shrink-0 text-muted" />
                  <span className="flex-1 truncate">{t("console.prefs.title")}</span>
                </Command.Item>
              </Command.Group>
              {settingsItems.length ? (
                <Command.Group heading={t("console.palette.settings")}>
                  {settingsItems.map((i) => (
                    <Command.Item
                      key={i.id}
                      id={`settings:${i.id}`}
                      textValue={[
                        t("console.palette.settings"),
                        label("settings.item", i.id, i.label),
                        i.label,
                        i.description,
                        ...(i.keywords ?? []),
                      ].join(" ")}
                    >
                      <i.icon aria-hidden className="size-4 shrink-0 text-muted" />
                      <span className="flex-1 truncate">
                        {label("settings.item", i.id, i.label)}
                      </span>
                      <span className="type-small text-muted">
                        {i.level === "tenant" ? t("scope.academy.one") : t("scope.branch.one")}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null}
            </Command.List>
          </Command.Dialog>
        </Command.Container>
      </Command.Backdrop>
    </Command>
  );
}

// --- top bar pieces ------------------------------------------------------------------------

/** "Coach" for `coach` — the iam role label (the catalog may not name every role). */
const roleLabel = (role: string) => {
  const key = fromDomainRole(role);
  return key ? ACADEMORIX_ROLES[key].label : role;
};

const ASSISTANT_KINDS: readonly AssistantKind[] = ["coach", "academy", "athlete", "parent"];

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

/** The account menu: account things only (spec 056 §2). Language and display choices live in
 * the header language switcher and the Preferences drawer. */
function UserMenu({ phone }: { phone: boolean }) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const { me, signOut } = useConsoleSession();
  const navigate = useNavigate();
  const t = useT();
  const { openSettings: openPrivacyChoices } = useConsent();
  // The operator console entry: only when the server's Operator Flag is set (spec 046, 3.1).
  const support = useSupportSession().data;
  const operator = support?.operator === true && !support.actingFor;
  if (!me) return null;
  const name = fullName(me.user);
  const run = (key: string) => {
    if (key === "preferences") window.dispatchEvent(new Event(OPEN_PREFERENCES_EVENT));
    if (key === "profile") void navigate("/me");
    if (key === "operator") void navigate("/operator");
    if (key === "privacy") openPrivacyChoices();
    if (key === "sign-out") void signOut().then(() => navigate("/signed-out", { replace: true }));
  };
  const entries = [
    {
      id: "profile",
      label: t("console.shell.myProfile"),
      icon: <Person aria-hidden className="size-4" />,
    },
    {
      id: "preferences",
      label: t("console.prefs.title"),
      icon: <Sliders aria-hidden className="size-4" />,
    },
    {
      id: "privacy",
      label: t("console.shell.privacyChoices"),
      icon: <Shield aria-hidden className="size-4" />,
    },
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
  const trigger = (
    <Button
      aria-label={t("console.shell.accountOf", { name })}
      className="h-11 min-w-11 gap-2 px-1.5 sm:h-9 sm:min-w-9"
      size="sm"
      variant="ghost"
      onPress={phone ? () => setSheetOpen(true) : undefined}
    >
      <InitialsAvatar className="size-7" text={initials(me.user)} />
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
          </ResourceDrawer>
        </OverlaySheet>
      </>
    );
  return (
    <Dropdown>
      {trigger}
      <Dropdown.Popover placement="bottom end">
        <div className="px-3 pt-2 pb-1">
          <p className="text-sm font-semibold">{name}</p>
          <p className="text-xs text-muted">{me.user.email}</p>
        </div>
        <Dropdown.Menu aria-label={t("console.shell.account")} onAction={(key) => run(String(key))}>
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
      </Dropdown.Popover>
    </Dropdown>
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

/**
 * Console app shell. ≥900px: a nested, searchable HeroUI Pro sidebar. Below 900px the
 * sidebar folds into the top bar; its menu button opens the same nav in a Sheet. ⌘K (or
 * Ctrl+K) opens the command palette to jump to any section from anywhere; ⌘J (Ctrl+J) or
 * the ✨ header button opens the Academorix Assistant. The nav and the palette list only
 * the areas the role may open (a coach: their teams' areas).
 */
export function ConsoleShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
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
  const [filter, setFilter] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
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
    const kind = ASSISTANT_KINDS.find((k) => k === wanted);
    openAssistant(kind ? { assistant: kind } : {});
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete("assistant");
        return n;
      },
      { replace: true },
    );
  }, [wanted, openAssistant, setParams]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        toggleAssistant();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleAssistant]);

  return (
    <TenantLabels>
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
                      <Kbd className="ms-auto">
                        <Kbd.Abbr keyValue="command" />
                        <Kbd.Content>K</Kbd.Content>
                      </Kbd>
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
                {/* The language switcher lives in the header (spec 056 §2); phones keep it in
                    the Preferences sheet to leave room for the title. */}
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
              <NavPanel filter={railed ? "" : filter} rail={railed} onFilter={setFilter} />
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
            <PlanBanner />
            <SampleBanner />
            <AcademyNotice />
            {inSettings ? (
              // The settings shell brings its own secondary sidebar and centred column.
              children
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
                {children}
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
                    <Sheet.CloseTrigger />
                  </Sheet.Header>
                  <Sheet.Body className="flex min-h-0 flex-1 flex-col p-0">
                    {!sm ? (
                      // Phones: the scope switcher lives at the top of the nav sheet.
                      <div className="border-b border-separator px-4 pb-3">
                        <HeaderScopeCombobox hideLabel={false} label={t("console.shell.scope")} />
                      </div>
                    ) : null}
                    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[env(safe-area-inset-bottom)]">
                      <NavPanel filter={filter} onFilter={setFilter} />
                    </div>
                  </Sheet.Body>
                </Sheet.Dialog>
              </Sheet.Content>
            </Sheet.Backdrop>
          </Sheet>

          <CommandPalette isOpen={paletteOpen} onOpenChange={setPaletteOpen} />
          <AssistantPanel />
          <PreferencesDrawer isOpen={prefsOpen} onOpenChange={setPrefsOpen} />
        </AppLayout>
      </ShellLayoutProvider>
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
