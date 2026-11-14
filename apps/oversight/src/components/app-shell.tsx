import type { OversightSession } from "@academorix/oversight-api";
import {
  Bars,
  Briefcase,
  ChartColumn,
  Display,
  Envelope,
  FileText,
  LayoutList,
  LayoutSideContentLeft,
  ListCheck,
  MapPin,
  ShieldCheck,
} from "@gravity-ui/icons";
import { AppLayout } from "@heroui-pro/react/app-layout";
import { Sidebar, useSidebar } from "@heroui-pro/react/sidebar";
import { Button, Chip } from "@heroui/react";
import { useEffect, type ComponentType, type ReactNode, type SVGProps } from "react";
import { useLocation, useNavigate } from "react-router";

import { BetaStrip } from "@/components/beta-strip";
import { AiMark } from "@/components/ai-mark";
import { DemoMenu } from "@/components/demo-menu";
import { InitialsTile } from "@/components/kit";
import { PoweredBy } from "@/components/powered-by";
import { LanguageMenu, ThemeToggle } from "@/components/preferences";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { locate, visibleNav, type NavIcon } from "@/lib/nav";

/*
 * The officials' shell (design canvas, part CcRail): the beta strip, a collapsible HeroUI Pro
 * sidebar whose band carries the authority's own name, and a top bar. The items come from
 * `lib/nav.ts`, filtered by the sections the server granted; the authority, the official and the
 * badge counts come from the session.
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const ICONS: Record<NavIcon, Icon> = {
  wall: Display,
  overview: ChartColumn,
  register: LayoutList,
  map: MapPin,
  inspections: ListCheck,
  cases: Briefcase,
  requests: Envelope,
  safeguarding: ShieldCheck,
  reports: FileText,
  // The Assistant keeps the brand's AI mark in every authority's brand, never a stock glyph.
  assistant: AiMark,
};

function useRail(): boolean {
  const { isOpen, isMobile } = useSidebar();
  return !isOpen && !isMobile;
}

function NavPanel({ session }: { session: OversightSession }) {
  const { t, td, text } = useI18n();
  const { n } = useFmt();
  const { pathname } = useLocation();
  const rail = useRail();
  const current = locate(pathname)?.section;
  const { authority, official } = session;
  return (
    <>
      {/* The band: the authority's colour behind its own name (board CcBrandSystem). */}
      <Sidebar.Header className="bg-accent pb-3 text-accent-foreground">
        <div className="flex min-h-12 items-center gap-2.5 px-2">
          <InitialsTile initials={authority.brand.markInitials} tone="brand-reversed" />
          {rail ? null : (
            <div className="min-w-0 leading-tight">
              <p className="type-section-title truncate">
                {t("oversight.shell.product", { authority: authority.shortName })}
              </p>
              <p className="text-xs text-balance opacity-90">{text(authority.name)}</p>
            </div>
          )}
        </div>
      </Sidebar.Header>
      <Sidebar.Content>
        {visibleNav(session.can.sections).map((group) => {
          const groupLabel = group.labelKey ? t(group.labelKey) : t("oversight.nav.label");
          return (
            <Sidebar.Group key={group.id} className="py-1">
              {rail || !group.labelKey ? null : (
                <Sidebar.GroupLabel>{groupLabel}</Sidebar.GroupLabel>
              )}
              <Sidebar.Menu aria-label={groupLabel}>
                {group.items.map((item) => {
                  const Glyph = ICONS[item.icon];
                  const label = t(item.labelKey);
                  const raw = item.count ? session.counts[item.count] : null;
                  const count = raw && typeof raw === "object" ? raw.open : raw;
                  return (
                    <Sidebar.MenuItem
                      key={item.section}
                      href={item.to}
                      id={item.section}
                      isCurrent={current === item.section}
                      textValue={label}
                    >
                      <Sidebar.MenuIcon>
                        <Glyph aria-hidden className="size-4" />
                        {/* The rail hides the label: keep the item named for assistive tech. */}
                        {rail ? <span className="sr-only">{label}</span> : null}
                      </Sidebar.MenuIcon>
                      <Sidebar.MenuLabel>{label}</Sidebar.MenuLabel>
                      {count && !rail ? (
                        <Chip
                          aria-label={t("oversight.nav.open", { count })}
                          className="ms-auto"
                          size="sm"
                          variant="soft"
                        >
                          <Chip.Label>{n(count)}</Chip.Label>
                        </Chip>
                      ) : null}
                    </Sidebar.MenuItem>
                  );
                })}
              </Sidebar.Menu>
            </Sidebar.Group>
          );
        })}
      </Sidebar.Content>
      <Sidebar.Footer className="space-y-3 border-t border-separator pt-3">
        <div className="flex items-center gap-2.5 px-2">
          <InitialsTile initials={official.initials} />
          {rail ? (
            <span className="sr-only">{text(official.name)}</span>
          ) : (
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold">{text(official.name)}</p>
              <p className="truncate text-xs text-muted">
                {td(`oversight.role.${official.role}`, official.role)}
              </p>
            </div>
          )}
        </div>
        {rail ? null : (
          <div className="space-y-1.5 px-2">
            <p className="text-xs text-muted">{t("oversight.shell.recorded")}</p>
            <PoweredBy />
          </div>
        )}
      </Sidebar.Footer>
    </>
  );
}

function TopBar({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const { isOpen, isMobile, toggleSidebar } = useSidebar();
  const found = locate(pathname);
  const item = found && session.can.sections.includes(found.section) ? found : null;
  const toggleLabel = isMobile
    ? t("oversight.shell.openNavigation")
    : isOpen
      ? t("oversight.shell.collapseSidebar")
      : t("oversight.shell.expandSidebar");
  return (
    <div className="bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur">
      {session.environment === "beta" ? <BetaStrip /> : null}
      <div className="flex min-h-14 items-center gap-2 border-b border-separator px-2 sm:px-4">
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
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">
          {item ? t(item.labelKey) : ""}
        </p>
        <DemoMenu />
        <ThemeToggle />
        <LanguageMenu />
      </div>
    </div>
  );
}

export function AppShell({
  session,
  children,
}: {
  session: OversightSession;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const product = t("oversight.shell.product", { authority: session.authority.shortName });

  useEffect(() => {
    const item = locate(pathname);
    document.title = item ? `${t(item.labelKey)} · ${product}` : product;
  }, [pathname, t, product]);

  return (
    <AppLayout
      navbar={<TopBar session={session} />}
      navigate={(href: string) => void navigate(href)}
      sidebarCollapsible="icon"
      toggleShortcut={false}
      sidebar={
        <>
          <Sidebar aria-label={t("oversight.nav.label")} className="max-md:hidden">
            <NavPanel session={session} />
          </Sidebar>
          <Sidebar.Mobile>
            <NavPanel session={session} />
          </Sidebar.Mobile>
        </>
      }
    >
      <div className="mx-auto w-full max-w-7xl px-4 py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6 lg:px-8">
        {children}
      </div>
    </AppLayout>
  );
}
