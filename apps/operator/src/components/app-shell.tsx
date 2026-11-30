import {
  ArrowRightFromSquare,
  Bars,
  ChartLine,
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
  Megaphone,
  Pulse,
  Rocket,
  ShieldCheck,
  ShieldKeyhole,
  Tag,
} from "@gravity-ui/icons";
import { AppLayout } from "@heroui-pro/react/app-layout";
import { Sidebar, useSidebar } from "@heroui-pro/react/sidebar";
import { Breadcrumbs, Button } from "@heroui/react";
import { useEffect, useState, type ComponentType, type ReactNode, type SVGProps } from "react";
import { useLocation, useNavigate } from "react-router";

import { AiMark } from "@/components/ai-mark";
import { LanguageMenu, ThemeSegment } from "@/components/preferences";
import { PageActionsSlot } from "@/components/page-actions";
import { STATUS_URL } from "@academorix/domain";
import { Wordmark } from "@academorix/web-ui";
import { sessionLock } from "@/lib/backend";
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

function NavPanel({ caps, onSignOut }: { caps: readonly string[]; onSignOut: () => void }) {
  const { t } = useI18n();
  // "Lock" (and ⌘L / Ctrl+L): every Ops tab shows the lock screen and the server refuses the
  // session everything but unlocking until the second factor is proved again (ui.md "Lock screen").
  const { pathname } = useLocation();
  const rail = useRail();
  const current = locate(pathname)?.item.id;
  return (
    <>
      <Sidebar.Header>
        <div className="flex h-10 items-center px-2">
          <Wordmark className={rail ? "h-5 text-base" : "h-5 text-xl"} markOnly={rail} />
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
            <p className="text-sm font-semibold">{t("ops.shell.operator")}</p>
            <p className="truncate text-xs text-muted" dir="auto">
              {caps.length > 0
                ? t("ops.shell.capabilities", { list: caps.join(", ") })
                : t("ops.shell.noCapabilities")}
            </p>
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
        {isMobile ? (
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">
            {trail.length > 0 ? t(trail[trail.length - 1]!.labelKey) : ""}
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
        <ThemeSegment />
        <LanguageMenu />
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
