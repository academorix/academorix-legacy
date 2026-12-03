import {
  ArrowRightFromSquare,
  Bars,
  ChartLine,
  ChevronLeft,
  ChevronRight,
  CircleInfo,
  CircleQuestion,
  Clock,
  Comment,
  CreditCard,
  CirclePlay,
  Cubes3,
  CircleDollar,
  Compass,
  Envelope,
  Flag,
  FileText,
  Font,
  Gear,
  House,
  Key,
  LayoutHeader,
  LayoutHeaderCells,
  LayoutSideContentLeft,
  ListCheck,
  Lock,
  Magnifier,
  Megaphone,
  Pulse,
  Rocket,
  ShieldCheck,
  ShieldKeyhole,
  Tag,
} from "@gravity-ui/icons";
import { useOperatorHealth } from "@academorix/api/react";
import { AppLayout } from "@heroui-pro/react/app-layout";
import { Sidebar, useSidebar } from "@heroui-pro/react/sidebar";
import { Breadcrumbs, Button, Chip, Kbd, Link, Popover, Tooltip } from "@heroui/react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
  type RefObject,
  type SVGProps,
} from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router";

import { usePageAbout } from "@/components/code-field/about-page";
import { AiMark } from "@/components/ai-mark/ai-mark";
import {
  CommandMenu,
  MenuKeys,
  useCommandMenuKeys,
  usesCommandKey,
} from "@/components/code-field/command-menu";
import { LanguageMenu, ThemeSegment } from "@/components/preferences/preferences";
import { PageActionsSlot } from "@/components/page-actions/page-actions";
import { InterimBanner } from "@/components/interim-banner/interim-banner";
import { STATUS_URL } from "@academorix/domain";
import { RailCount, useRailCountWords, useRailCounts } from "@/components/code-field/rail-counts";
import { Wordmark } from "@academorix/web-ui";
import { sessionLock } from "@/functions/backend.function";
import {
  backEntry,
  canBack,
  canForward,
  emptyTrack,
  entryPath,
  forwardEntry,
  historyIndex,
  historyShortcut,
  visit,
  type HistoryTrack,
} from "@/functions/history-nav";
import { useI18n } from "@/components/i18n/i18n";
import { crumbs, locate, titleKey, visibleSections, type NavIcon } from "@/functions/nav.function";
import type { RailCounts } from "@/functions/rail-counts";
import { SHELL_STATUS_COLOR, shellStatus, type ShellStatus } from "@/functions/shell-status";
import { NavGroup } from "@/screens/website/nav-group";

/*
 * The Ops shell: a collapsible HeroUI Pro sidebar on desktop (an icon rail when collapsed), the
 * same navigation in a drawer on a phone, and a top bar with Back and Forward, the breadcrumb, the
 * platform status, a slot for the page's actions, About this page, Help and the two browser
 * preferences. The items
 * come from `lib/nav.ts`, filtered by the roster capabilities the server returned (presentation
 * only — the server refuses anyway). A section with a `group` (Website) is one collapsible row that
 * opens its pages (`screens/website/nav-group.tsx`). The rail head (board OpsHome) names the
 * environment and holds the search ("Find an academy", ⌘K: `components/command-menu.tsx`); the
 * signed-in operator, Lock and sign-out sit at its foot. Leads, Support access and Requirement
 * reviews show how many wait (`components/rail-counts.tsx`, from the same reads as their pages).
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const ICONS: Record<NavIcon, Icon> = {
  dashboard: House,
  tenants: Cubes3,
  leads: ChartLine,
  requirements: ListCheck,
  path: Compass,
  invites: Envelope,
  subscriptions: CreditCard,
  prices: Tag,
  payments: CircleDollar,
  flags: Flag,
  settings: Gear,
  policies: FileText,
  // the Website words and Starter templates boards (sites revamp)
  words: Font,
  templates: LayoutHeaderCells,
  releases: Rocket,
  announcements: Megaphone,
  health: Pulse,
  jobs: ListCheck,
  tickets: Comment,
  support: Key,
  verification: ShieldCheck,
  operators: ShieldKeyhole,
  history: Clock,
  ai: AiMark,
  tours: CirclePlay,
  copy: Comment,
  website: LayoutHeader,
};

function useRail(): boolean {
  const { isOpen, isMobile } = useSidebar();
  return !isOpen && !isMobile;
}

/** The platform's environment, from the health answer (dev, staging, production); null until read. */
function useEnvironment(): string | null {
  return useOperatorHealth().data?.environment ?? null;
}

function NavPanel({
  caps,
  counts,
  operatorName,
  onSearch,
  onSignOut,
}: {
  caps: readonly string[];
  counts: RailCounts;
  operatorName: string | null;
  onSearch: () => void;
  onSignOut: () => void;
}) {
  const { t } = useI18n();
  const countWords = useRailCountWords(counts);
  const environment = useEnvironment();
  // "Lock" (and ⌘L / Ctrl+L): every Ops tab shows the lock screen and the server refuses the
  // session everything but unlocking until the second factor is proved again (ui.md "Lock screen").
  const { pathname } = useLocation();
  const rail = useRail();
  const current = locate(pathname)?.item.id;
  return (
    <>
      <Sidebar.Header className="space-y-2">
        <div className="flex min-h-10 flex-col justify-center px-2">
          <Wordmark className={rail ? "h-5 text-base" : "h-5 text-xl"} markOnly={rail} />
          {/* Board OpsHome: "Staff only · production" under the name, so the environment is never a guess. */}
          {rail || !environment ? null : (
            <p className="truncate pt-0.5 text-xs text-muted" dir="auto">
              {t("ops.shell.staffOnly", { environment })}
            </p>
          )}
        </div>
        {/* Board OpsHome: "Find an academy ⌘K" full width under the name (ui.md 5g.3 rail head). */}
        <Button
          fullWidth={!rail}
          isIconOnly={rail}
          aria-keyshortcuts="Meta+K Control+K /"
          aria-label={t("ops.shell.searchLabel")}
          className={rail ? undefined : "justify-start text-muted"}
          size="sm"
          variant="secondary"
          onPress={onSearch}
        >
          <Magnifier aria-hidden className="size-4 shrink-0" />
          {rail ? null : (
            <>
              <span className="min-w-0 flex-1 truncate text-start">{t("ops.shell.search")}</span>
              <MenuKeys />
            </>
          )}
        </Button>
      </Sidebar.Header>
      <Sidebar.Content>
        {visibleSections(caps).map((section) =>
          section.group ? (
            // One collapsible row that opens the section's pages (Website).
            <Sidebar.Group key={section.id} className="py-1">
              <NavGroup
                caps={caps}
                current={current}
                Glyph={ICONS[section.group.icon]}
                rail={rail}
                section={section}
              />
            </Sidebar.Group>
          ) : (
            <Sidebar.Group key={section.id} className="py-1">
              {rail ? null : <Sidebar.GroupLabel>{t(section.labelKey)}</Sidebar.GroupLabel>}
              <Sidebar.Menu aria-label={t(section.labelKey)}>
                {section.items.map((item) => {
                  const Glyph = ICONS[item.icon];
                  const label = t(item.labelKey);
                  const waiting = countWords(item.badge);
                  return (
                    <Sidebar.MenuItem
                      key={item.id}
                      href={item.to}
                      id={item.id}
                      isCurrent={current === item.id}
                      textValue={label}
                    >
                      <Sidebar.MenuIcon>
                        <Glyph aria-hidden className="size-4" />
                        {/* The rail hides the label and the count: keep both named. */}
                        {rail ? (
                          <span className="sr-only">
                            {waiting ? `${label}, ${waiting}` : label}
                          </span>
                        ) : null}
                      </Sidebar.MenuIcon>
                      <Sidebar.MenuLabel>{label}</Sidebar.MenuLabel>
                      {rail ? null : <RailCount badge={item.badge} counts={counts} />}
                    </Sidebar.MenuItem>
                  );
                })}
              </Sidebar.Menu>
            </Sidebar.Group>
          ),
        )}
      </Sidebar.Content>
      <Sidebar.Footer className="border-t border-separator pt-3">
        {rail ? null : (
          // Board OpsHome: the operator's own name, the role, and "Everything here is recorded".
          <div className="px-2">
            <p className="truncate text-sm font-semibold" dir="auto">
              {operatorName ?? t("ops.shell.operator")}
            </p>
            <p className="truncate text-xs text-muted" dir="auto">
              {operatorName ? `${t("ops.shell.operator")} · ` : ""}
              {caps.length > 0
                ? t("ops.shell.capabilities", { list: caps.join(", ") })
                : t("ops.shell.noCapabilities")}
            </p>
            <p className="truncate text-xs text-muted">{t("ops.shell.recorded")}</p>
          </div>
        )}
        {/* ACA-2938: the public status page, one shared address (STATUS_URL). */}
        <Button
          fullWidth={!rail}
          isIconOnly={rail}
          aria-label={t("support.help.systemStatus")}
          size="sm"
          variant="tertiary"
          onPress={() => void window.open(STATUS_URL, "_blank", "noopener")}
        >
          <Pulse aria-hidden className="size-4" />
          {rail ? null : t("support.help.systemStatus")}
        </Button>
        <Button
          fullWidth={!rail}
          isIconOnly={rail}
          aria-label={t("lock.now")}
          size="sm"
          variant="tertiary"
          onPress={() => sessionLock.lock("manual")}
        >
          <Lock aria-hidden className="size-4" />
          {rail ? null : t("lock.now")}
        </Button>
        <Button
          fullWidth={!rail}
          isIconOnly={rail}
          aria-label={t("ops.signOut")}
          size="sm"
          variant="tertiary"
          onPress={onSignOut}
        >
          <ArrowRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
          {rail ? null : t("ops.signOut")}
        </Button>
      </Sidebar.Footer>
    </>
  );
}

/**
 * An icon-only top bar button: named by `tip`, which its tooltip repeats with the key caps
 * (ui.md 5g.1 "icon-only buttons have a name and a matching tooltip").
 */
function TipButton({
  tip,
  keys,
  children,
  buttonRef,
  ...props
}: {
  tip: string;
  keys?: ReactNode;
  children: ReactNode;
  buttonRef?: RefObject<HTMLButtonElement | null>;
} & Omit<ComponentProps<typeof Button>, "children" | "aria-label" | "isIconOnly">) {
  return (
    <Tooltip delay={400}>
      <Tooltip.Trigger>
        <Button ref={buttonRef} isIconOnly aria-label={tip} size="sm" variant="ghost" {...props}>
          {children}
        </Button>
      </Tooltip.Trigger>
      <Tooltip.Content placement="bottom">
        <span className="flex items-center gap-2">
          {tip}
          {keys}
        </span>
      </Tooltip.Content>
    </Tooltip>
  );
}

/** The label for a stored history entry (the page it leads to), or null when unknown. */
function useEntryTitle() {
  const { t } = useI18n();
  return useCallback(
    (entry: string | null): string | null => {
      if (!entry) return null;
      const key = titleKey(entryPath(entry));
      return key ? t(key) : null;
    },
    [t],
  );
}

/**
 * Back and Forward (ui.md 5g.3, board OpsHome): react-router's history, off when there is no step,
 * named for the page they lead to; ⌘[ and ⌘] (Ctrl on Windows and Linux). Hidden on a phone, where
 * the browser's own back is at hand.
 */
function HistoryButtons() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { key, pathname, search } = useLocation();
  const action = useNavigationType();
  const titleOf = useEntryTitle();
  const [track, setTrack] = useState<HistoryTrack>(emptyTrack);
  const [seen, setSeen] = useState<string | null>(null);
  // One record per location change, made while rendering (React's "adjust state when a prop changes").
  if (seen !== key) {
    setSeen(key);
    setTrack((cur) =>
      visit(cur, { idx: historyIndex(window.history.state), entry: pathname + search, action }),
    );
  }
  const back = canBack(track);
  const forward = canForward(track);
  const backTitle = titleOf(backEntry(track));
  const forwardTitle = titleOf(forwardEntry(track));
  const backLabel = backTitle ? t("ops.shell.backTo", { page: backTitle }) : t("ops.shell.back");
  const forwardLabel = forwardTitle
    ? t("ops.shell.forwardTo", { page: forwardTitle })
    : t("ops.shell.forward");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = e.defaultPrevented ? null : historyShortcut(e);
      if (step === "back" && back) {
        e.preventDefault();
        void navigate(-1);
      } else if (step === "forward" && forward) {
        e.preventDefault();
        void navigate(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [back, forward, navigate]);
  return (
    <div
      aria-label={t("ops.shell.historyLabel")}
      className="hidden items-center gap-0.5 sm:flex"
      role="group"
    >
      <TipButton
        aria-keyshortcuts="Meta+[ Control+["
        isDisabled={!back}
        keys={<ModKey k="[" />}
        tip={backLabel}
        onPress={() => void navigate(-1)}
      >
        <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
      </TipButton>
      <TipButton
        aria-keyshortcuts="Meta+] Control+]"
        isDisabled={!forward}
        keys={<ModKey k="]" />}
        tip={forwardLabel}
        onPress={() => void navigate(1)}
      >
        <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
      </TipButton>
    </div>
  );
}

const STATUS_KEY = {
  normal: "ops.shell.statusOk",
  maintenance: "ops.shell.statusMaintenance",
  warning: "ops.shell.statusAttention",
  failing: "ops.dash.health.down",
} as const satisfies Record<ShellStatus, string>;

/**
 * The platform status (board OpsHome "All systems normal"): the same health answer as the dashboard,
 * one word with a dot, opening Health. No chip until the answer is in: never a claimed "normal".
 */
function StatusChip() {
  const { t } = useI18n();
  const status = shellStatus(useOperatorHealth().data);
  if (!status) return null;
  const word = t(STATUS_KEY[status]);
  return (
    <Link
      aria-label={t("ops.shell.statusOpen", { status: word })}
      className="hidden shrink-0 rounded-full no-underline md:inline-flex"
      href="/health"
    >
      <Chip color={SHELL_STATUS_COLOR[status]} size="sm" variant="soft">
        <span aria-hidden className="size-1.5 rounded-full bg-current" />
        <Chip.Label>{word}</Chip.Label>
      </Chip>
    </Link>
  );
}

/** A key cap with the platform's modifier (⌘ on Apple keyboards, Ctrl elsewhere) and one key. */
function ModKey({ k }: { k: string }) {
  return (
    <Kbd>
      <Kbd.Abbr keyValue={usesCommandKey() ? "command" : "ctrl"} />
      <Kbd.Content>{k}</Kbd.Content>
    </Kbd>
  );
}

/** One shortcut row in Help: what it does, then the key caps. */
function ShortcutRow({ keys, label }: { keys: ReactNode; label: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5">
      <dt className="text-sm">{label}</dt>
      <dd className="flex shrink-0 items-center gap-1">{keys}</dd>
    </div>
  );
}

/**
 * About this page (board OpsRail): what the page is for, its area, who may open and change it,
 * and that everything is recorded (`components/about-page.tsx`). No button with nothing to say.
 */
function AboutButton({ caps }: { caps: readonly string[] }) {
  const { t } = useI18n();
  const about = usePageAbout(caps);
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (!about) return null;
  return (
    <>
      <TipButton
        aria-expanded={open}
        aria-haspopup="dialog"
        buttonRef={anchor}
        tip={t("ops.shell.about")}
        onPress={() => setOpen((o) => !o)}
      >
        <CircleInfo aria-hidden className="size-4" />
      </TipButton>
      <Popover isOpen={open} onOpenChange={setOpen}>
        <Popover.Content
          className="w-96 max-w-[calc(100vw-2rem)]"
          placement="bottom end"
          triggerRef={anchor}
        >
          <Popover.Dialog aria-label={t("ops.shell.about")} className="space-y-2 p-3 outline-none">
            <Popover.Heading className="text-sm font-semibold" dir="auto">
              {about.title}
            </Popover.Heading>
            <p className="text-xs text-muted" dir="auto">
              {about.section}
            </p>
            <p className="text-sm" dir="auto">
              {about.text}
            </p>
            <p className="text-sm text-muted" dir="auto">
              {about.access}
            </p>
            <p className="text-xs text-muted">{t("ops.shell.recorded")}</p>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
    </>
  );
}

/** Help (board OpsHome top bar): the keyboard shortcuts Ops answers, in one popover. */
function HelpButton() {
  const { t } = useI18n();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <TipButton
        aria-expanded={open}
        aria-haspopup="dialog"
        buttonRef={anchor}
        tip={t("ops.shell.help")}
        onPress={() => setOpen((o) => !o)}
      >
        <CircleQuestion aria-hidden className="size-4" />
      </TipButton>
      <Popover isOpen={open} onOpenChange={setOpen}>
        <Popover.Content
          className="w-80 max-w-[calc(100vw-2rem)]"
          placement="bottom end"
          triggerRef={anchor}
        >
          <Popover.Dialog aria-label={t("ops.shell.helpTitle")} className="p-3 outline-none">
            <Popover.Heading className="pb-1 text-sm font-semibold">
              {t("ops.shell.helpTitle")}
            </Popover.Heading>
            <dl className="divide-y divide-separator">
              <ShortcutRow
                keys={
                  <>
                    <ModKey k="K" />
                    <Kbd>
                      <Kbd.Content>/</Kbd.Content>
                    </Kbd>
                  </>
                }
                label={t("ops.shell.searchLabel")}
              />
              <ShortcutRow keys={<ModKey k="[" />} label={t("ops.shell.back")} />
              <ShortcutRow keys={<ModKey k="]" />} label={t("ops.shell.forward")} />
              <ShortcutRow keys={<ModKey k="L" />} label={t("lock.now")} />
              <ShortcutRow
                keys={
                  <Kbd>
                    <Kbd.Abbr keyValue="escape" />
                  </Kbd>
                }
                label={t("ops.shell.helpClose")}
              />
            </dl>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
    </>
  );
}

function TopBar({
  caps,
  setSlot,
}: {
  caps: readonly string[];
  setSlot: (el: HTMLElement | null) => void;
}) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const { isOpen, isMobile, toggleSidebar } = useSidebar();
  const trail = crumbs(pathname);
  const page = trail.at(-1);
  const toggleLabel = isMobile
    ? t("ops.shell.openNavigation")
    : isOpen
      ? t("ops.shell.collapseSidebar")
      : t("ops.shell.expandSidebar");
  return (
    <div className="glass pt-[env(safe-area-inset-top)]">
      <div className="flex min-h-14 flex-wrap items-center gap-2 border-b border-separator px-2 py-1 sm:px-4">
        <Button
          isIconOnly
          aria-expanded={isMobile ? false : isOpen}
          aria-label={toggleLabel}
          size="sm"
          variant="ghost"
          onPress={toggleSidebar}
        >
          {isMobile ? (
            <Bars aria-hidden className="size-5" />
          ) : (
            <LayoutSideContentLeft aria-hidden className="size-5 rtl:-scale-x-100" />
          )}
        </Button>
        <HistoryButtons />
        {isMobile ? (
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">
            {page ? t(page.labelKey) : ""}
          </p>
        ) : (
          <Breadcrumbs className="min-w-0 flex-1">
            {trail.map((c) => (
              <Breadcrumbs.Item key={c.labelKey} href={c.to}>
                {t(c.labelKey)}
              </Breadcrumbs.Item>
            ))}
          </Breadcrumbs>
        )}
        {/* The page's own actions land here (`<PageActions>`). */}
        {/* On a phone the page's actions take their own line under the title and the two preferences. */}
        <div
          ref={setSlot}
          className="flex shrink-0 flex-wrap items-center gap-2 max-sm:order-last max-sm:w-full max-sm:justify-end empty:max-sm:hidden"
        />
        <StatusChip />
        <AboutButton caps={caps} />
        <HelpButton />
        <ThemeSegment />
        <LanguageMenu />
      </div>
    </div>
  );
}

export function AppShell({
  caps,
  operatorName = null,
  onSignOut,
  children,
}: {
  caps: readonly string[];
  /** The signed-in operator's own name (`GET /support/session` `self`); null when not given. */
  operatorName?: string | null;
  onSignOut: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [searching, setSearching] = useState(false);
  const openSearch = useCallback(() => setSearching(true), []);
  useCommandMenuKeys(openSearch);
  // Read once for both sidebars (desktop and phone).
  const counts = useRailCounts();

  useEffect(() => {
    const key = titleKey(pathname);
    document.title = key ? `${t(key)} · ${t("ops.app.title")}` : t("ops.app.title");
  }, [pathname, t]);

  return (
    <PageActionsSlot.Provider value={slot}>
      <AppLayout
        navbar={<TopBar caps={caps} setSlot={setSlot} />}
        navigate={(href: string) => void navigate(href)}
        sidebarCollapsible="icon"
        toggleShortcut={false}
        sidebar={
          <>
            <Sidebar aria-label={t("ops.nav.label")} className="max-md:hidden">
              <NavPanel
                caps={caps}
                counts={counts}
                operatorName={operatorName}
                onSearch={openSearch}
                onSignOut={onSignOut}
              />
            </Sidebar>
            <Sidebar.Mobile>
              <NavPanel
                caps={caps}
                counts={counts}
                operatorName={operatorName}
                onSearch={openSearch}
                onSignOut={onSignOut}
              />
            </Sidebar.Mobile>
          </>
        }
      >
        <div className="mx-auto w-full max-w-7xl px-4 py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6 lg:px-8">
          <InterimBanner />
          {children}
        </div>
      </AppLayout>
      <CommandMenu caps={caps} isOpen={searching} onOpenChange={setSearching} />
    </PageActionsSlot.Provider>
  );
}
