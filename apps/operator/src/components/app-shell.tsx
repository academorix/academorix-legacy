import {
  ArrowRightFromSquare,
  Bars,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleQuestion,
  TriangleExclamation,
  ChartLine,
  Clock,
  Comment,
  CreditCard,
  Cubes3,
  CircleDollar,
  Envelope,
  Flag,
  Font,
  House,
  Key,
  FileText,
  LayoutHeader,
  LayoutHeaderCells,
  LayoutSideContentLeft,
  ListCheck,
  Lock,
  Megaphone,
  Pulse,
  Rocket,
  ShieldCheck,
  ShieldKeyhole,
  Tag,
} from "@gravity-ui/icons";
import { AppLayout } from "@heroui-pro/react/app-layout";
import { Sidebar, useSidebar } from "@heroui-pro/react/sidebar";
import { useLockOperatorSession, useOperatorHealth } from "@academorix/api/react";
import { Breadcrumbs, Button, Chip, Popover } from "@heroui/react";
import { useEffect, useState, type ComponentType, type ReactNode, type SVGProps } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { AiMark } from "@/components/ai-mark";
import { LanguageMenu, ThemeToggle } from "@/components/preferences";
import { PageActionsSlot } from "@/components/page-actions";
import { KeyCap } from "@/components/website/controls";
import { Wordmark } from "@/components/wordmark";
import { useI18n } from "@/lib/i18n";
import { crumbs, locate, titleKey, visibleSections, type NavIcon } from "@/lib/nav";
import { NavGroup } from "@/screens/website/nav-group";

/*
 * The Ops shell: a collapsible HeroUI Pro sidebar on desktop (an icon rail when collapsed), the
 * same navigation in a drawer on a phone, and a top bar with the breadcrumb, a slot for the
 * page's actions, and the two browser preferences. The items come from `lib/nav.ts`, filtered by
 * the roster capabilities the server returned (presentation only — the server refuses anyway).
 * A section with a `group` (Website) is one collapsible row that opens its pages
 * (`screens/website/nav-group.tsx`). The signed-in operator and sign-out sit at the foot of the sidebar.
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const ICONS: Record<NavIcon, Icon> = {
  dashboard: House,
  tenants: Cubes3,
  leads: ChartLine,
  invites: Envelope,
  subscriptions: CreditCard,
  prices: Tag,
  payments: CircleDollar,
  flags: Flag,
  releases: Rocket,
  announcements: Megaphone,
  health: Pulse,
  jobs: ListCheck,
  tickets: Comment,
  support: Key,
  verification: ShieldCheck,
  operators: ShieldKeyhole,
  history: Clock,
  words: Font,
  templates: LayoutHeaderCells,
  policies: FileText,
  ai: AiMark,
  website: LayoutHeader,
};

function useRail(): boolean {
  const { isOpen, isMobile } = useSidebar();
  return !isOpen && !isMobile;
}

function NavPanel({ caps, onSignOut }: { caps: readonly string[]; onSignOut: () => void }) {
  const { t } = useI18n();
  // "Lock": the server withholds operator authority until the second factor is proved again.
  const lock = useLockOperatorSession();
  const { pathname } = useLocation();
  const rail = useRail();
  const current = locate(pathname)?.item.id;
  return (
    <>
      <Sidebar.Header>
        <div className="flex h-10 items-center px-2">
          <Wordmark className={rail ? "h-5 type-body" : "h-5 type-h2"} markOnly={rail} />
        </div>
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
                        {/* The rail hides the label: keep the item named for assistive tech. */}
                        {rail ? <span className="sr-only">{label}</span> : null}
                      </Sidebar.MenuIcon>
                      <Sidebar.MenuLabel>{label}</Sidebar.MenuLabel>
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
          <div className="px-2">
            <p className="type-small font-semibold">{t("ops.shell.operator")}</p>
            <p className="truncate type-caption text-muted" dir="auto">
              {caps.length > 0
                ? t("ops.shell.capabilities", { list: caps.join(", ") })
                : t("ops.shell.noCapabilities")}
            </p>
          </div>
        )}
        <Button
          fullWidth={!rail}
          isIconOnly={rail}
          aria-label={t("ops.lock.now")}
          isPending={lock.isPending}
          size="sm"
          variant="tertiary"
          onPress={() => lock.mutate()}
        >
          <Lock aria-hidden className="size-4" />
          {rail ? null : t("ops.lock.now")}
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

/*
 * The platform's state at a glance, at the end of the top bar (board OpsWordCatalogue): "All systems
 * normal" while nothing is failing, otherwise the word for what is wrong; it opens System health.
 * Counts come from the operator health answer; without it (no access, still loading) nothing shows.
 */
function StatusChip() {
  const { t } = useI18n();
  const q = useOperatorHealth();
  if (!q.data) return null;
  const h = q.data;
  const failing =
    (h.deliveries?.failed24h ?? []).reduce((n, x) => n + x.count, 0) +
    (h.deliveries?.failedJobs24h ?? []).reduce((n, x) => n + x.count, 0) +
    (h.deliveries?.overdueQueued ?? 0);
  const state =
    h.platform?.state === "maintenance" ? "maintenance" : failing > 0 ? "attention" : "ok";
  return (
    <Link
      className="rounded-control outline-none transition-opacity duration-(--motion-quick) hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus max-sm:hidden"
      to="/health"
    >
      <Chip color={state === "ok" ? "success" : "warning"} size="md" variant="soft">
        {state === "ok" ? (
          <CircleCheck aria-hidden className="size-3.5" />
        ) : (
          <TriangleExclamation aria-hidden className="size-3.5" />
        )}
        <Chip.Label>
          {t(
            state === "ok"
              ? "ops.shell.statusOk"
              : state === "maintenance"
                ? "ops.shell.statusMaintenance"
                : "ops.shell.statusAttention",
          )}
        </Chip.Label>
      </Chip>
    </Link>
  );
}

/** Help: the keys the screens answer to (the boards' round question-mark button). */
function HelpButton() {
  const { t } = useI18n();
  return (
    <Popover>
      <Button isIconOnly aria-label={t("ops.shell.help")} size="sm" variant="ghost">
        <CircleQuestion aria-hidden className="size-[18px]" />
      </Button>
      <Popover.Content className="w-72 max-w-[calc(100vw-2rem)]" placement="bottom end">
        <Popover.Dialog aria-label={t("ops.shell.help")} className="space-y-3 p-3 outline-none">
          <Popover.Heading className="type-small font-semibold">
            {t("ops.shell.helpTitle")}
          </Popover.Heading>
          <dl className="space-y-2 type-small">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">{t("ops.shell.helpSearch")}</dt>
              <dd>
                <KeyCap>/</KeyCap>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">{t("ops.shell.helpClose")}</dt>
              <dd>
                <KeyCap>Esc</KeyCap>
              </dd>
            </div>
          </dl>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/** Back and forward through the pages the operator has seen (the board's two chevrons). */
function HistoryButtons() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { key } = useLocation();
  // React Router records the entry's place in the browser history: the first entry has no way back.
  const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  void key;
  return (
    <div className="flex items-center">
      <Button
        isIconOnly
        aria-label={t("ops.shell.back")}
        isDisabled={idx <= 0}
        size="sm"
        variant="ghost"
        onPress={() => void navigate(-1)}
      >
        <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>
      <Button
        isIconOnly
        aria-label={t("ops.shell.forward")}
        size="sm"
        variant="ghost"
        onPress={() => void navigate(1)}
      >
        <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>
    </div>
  );
}

function TopBar({ setSlot }: { setSlot: (el: HTMLElement | null) => void }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const { isOpen, isMobile, toggleSidebar } = useSidebar();
  const trail = crumbs(pathname);
  const toggleLabel = isMobile
    ? t("ops.shell.openNavigation")
    : isOpen
      ? t("ops.shell.collapseSidebar")
      : t("ops.shell.expandSidebar");
  return (
    <div className="bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur">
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
        {isMobile ? null : <HistoryButtons />}
        {isMobile ? (
          <p className="min-w-0 flex-1 truncate type-small font-semibold">
            {trail.length > 0 ? t(trail[trail.length - 1]!.labelKey) : ""}
          </p>
        ) : (
          <Breadcrumbs className="min-w-0 flex-1 [&_[aria-current]]:font-semibold [&_[aria-current]]:text-foreground">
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
        <ThemeToggle />
        <LanguageMenu />
        <HelpButton />
      </div>
    </div>
  );
}

export function AppShell({
  caps,
  onSignOut,
  children,
}: {
  caps: readonly string[];
  onSignOut: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const key = titleKey(pathname);
    document.title = key ? `${t(key)} · ${t("ops.app.title")}` : t("ops.app.title");
  }, [pathname, t]);

  return (
    <PageActionsSlot.Provider value={slot}>
      <AppLayout
        navbar={<TopBar setSlot={setSlot} />}
        navigate={(href: string) => void navigate(href)}
        sidebarCollapsible="icon"
        toggleShortcut={false}
        sidebar={
          <>
            <Sidebar aria-label={t("ops.nav.label")} className="max-md:hidden">
              <NavPanel caps={caps} onSignOut={onSignOut} />
            </Sidebar>
            <Sidebar.Mobile>
              <NavPanel caps={caps} onSignOut={onSignOut} />
            </Sidebar.Mobile>
          </>
        }
      >
        <div className="mx-auto w-full max-w-7xl px-4 py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6 lg:px-8">
          {children}
        </div>
      </AppLayout>
    </PageActionsSlot.Provider>
  );
}
