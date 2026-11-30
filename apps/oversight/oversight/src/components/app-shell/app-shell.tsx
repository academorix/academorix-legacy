import type { OversightSession } from "@academorix/oversight-api";
import {
  Bars,
  Bell,
  Briefcase,
  ChartAreaStacked,
  CircleCheck,
  Headphones,
  ChartColumn,
  Display,
  Globe,
  Envelope,
  BookOpen,
  FileCheck,
  FileText,
  Eye,
  Gear,
  LayoutList,
  LayoutSideContentLeft,
  ListCheck,
  MapPin,
  Pin,
  ShieldCheck,
} from "@gravity-ui/icons";
import { AppLayout } from "@heroui-pro/react/app-layout";
import { Sidebar, useSidebar } from "@heroui-pro/react/sidebar";
import { Button, Chip } from "@heroui/react";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  type SVGProps,
} from "react";
import { useLocation, useNavigate } from "react-router";

import { AuthorityMark } from "@/components/authority-mark/authority-mark";
import {
  EnvironmentChip,
  EnvironmentStrip,
} from "@/components/environment-strip/environment-strip";
import {
  BarSearchIcon,
  CommandSearchProvider,
  RailSearch,
} from "@/components/command-search/command-search";
import { AiMark } from "@/components/ai-mark/ai-mark";
import { SetupStrip } from "@/components/first-run/first-run";
import { LiveIndicatorChip } from "@/components/live-feed/live-feed";
import { OfflineStrip, useOfflineBanner } from "@/components/offline-strip/offline-strip";
import { PoweredBy } from "@/components/powered-by/powered-by";
import { AccountMenu } from "@/components/preferences/preferences";
import {
  ASSISTANT_PANEL_ID,
  ASSISTANT_TOGGLE_ID,
  AssistantProvider,
  useAssistantPanel,
} from "@/components/assistant/assistant";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { isDemo } from "@/functions/mode.function";
import { locate, visibleNav, type NavIcon } from "@/functions/nav.function";
import { settingsSectionsFor, useSettingsWindow } from "@/functions/settings-window.function";
import { RailFold, RailSlot, railFold, useRailFold } from "@/components/work-surface/rail-fold";
import { TopBarViewSlot } from "@/components/work-surface/top-bar-view";

/*
 * The officials' shell (design canvas, part CcRail): the beta strip, a collapsible HeroUI Pro
 * sidebar whose band carries the authority's own name, and a top bar. The items come from
 * `lib/nav.ts`, filtered by the sections the server granted; the authority, the official and the
 * badge counts come from the session.
 *
 * The Assistant is a panel docked at the end side of the page (board CcAiAssist), opened from the
 * top bar or the rail on whatever page is open. It pushes the page and has no scrim.
 */

/*
 * The Demo menu (sample sign-ins, the second authority, the states of the product, Reset demo data) is the demo's
 * own: created only inside the `isDemo` branch, so a production build contains neither the menu nor the
 * dynamic import that loads it (`lib/mode.ts`).
 */
const DemoMenu = isDemo
  ? lazy(async () => ({ default: (await import("@/components/demo-menu/demo-menu")).DemoMenu }))
  : null;
// Its own chunk: the conversation parts load when the panel is first opened.
const AssistantPanel = lazy(async () => ({
  default: (await import("@/components/assistant-panel/assistant-panel")).AssistantPanel,
}));

// Settings is one window over the page; its chunk is asked for only once it is open.
const SettingsWindow = lazy(async () => ({
  default: (await import("@/components/settings/window")).SettingsWindow,
}));

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const ICONS: Record<NavIcon, Icon> = {
  audit: Eye,
  wall: Display,
  overview: ChartColumn,
  national: Globe,
  register: LayoutList,
  map: MapPin,
  alerts: Bell,
  inspections: ListCheck,
  cases: Briefcase,
  requests: Envelope,
  approvals: CircleCheck,
  standards: BookOpen,
  evidence: FileCheck,
  safeguarding: ShieldCheck,
  participation: ChartAreaStacked,
  calls: Headphones,
  reports: FileText,
  // The Assistant keeps the brand's AI mark in every authority's brand, never a stock glyph.
  assistant: AiMark,
};

function useRail(): boolean {
  const { isOpen, isMobile } = useSidebar();
  return !isOpen && !isMobile;
}

function NavPanel({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const { pathname } = useLocation();
  const rail = useRail();
  const { isMobile } = useSidebar();
  const assistant = useAssistantPanel();
  const settings = useSettingsWindow();
  const settingsSections = settingsSectionsFor(session.can);
  const current = locate(pathname)?.section;
  const onSurface = locate(pathname)?.workspace === true;
  const fold = useRailFold();
  const { authority } = session;
  return (
    <>
      {/* The band: the authority's colour behind its own name (board CcBrandSystem). */}
      <Sidebar.Header className="bg-accent pb-3 text-accent-foreground">
        <div className="flex min-h-12 items-center gap-2.5 px-2">
          <AuthorityMark authority={authority} tone="brand-reversed" />
          {rail ? null : (
            <div className="min-w-0 leading-tight">
              <p className="type-section-title wrap-break-word">
                {t("oversight.shell.product", { authority: authority.shortName })}
              </p>
              <p className="text-xs text-balance opacity-90">{text(authority.name)}</p>
            </div>
          )}
        </div>
      </Sidebar.Header>
      {/* Board CcRail's rail-tools: the search sits under the band, above the pages. On a phone
          the rail is a drawer and the search is an icon in the top bar. */}
      {isMobile ? null : <RailSearch rail={rail} />}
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
                  // Board CcRail: the count of alerts is hot while one is serious, and the one of
                  // evidence while any waits; the words say so too, never the colour alone.
                  const serious = raw && typeof raw === "object" ? raw.serious : 0;
                  // What waits for the official's own decision is hot too: it is theirs to act on.
                  const hot =
                    item.count === "evidence" || item.count === "approvals" || serious > 0;
                  return (
                    <Sidebar.MenuItem
                      key={item.section}
                      // The Assistant opens beside the page that is open; every other item is a page.
                      {...(item.panel ? { onAction: assistant.open } : { href: item.to })}
                      id={item.section}
                      isCurrent={!item.panel && current === item.section}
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
                          aria-label={
                            serious > 0
                              ? t("oversight.nav.openSerious", { count, serious })
                              : item.count === "approvals"
                                ? t("oversight.nav.waitingForYou", { count })
                                : t("oversight.nav.open", { count })
                          }
                          className="ms-auto"
                          color={hot ? "danger" : "default"}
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
        {settingsSections.length > 0 || onSurface ? (
          <Sidebar.Menu aria-label={t("oversight.settings.title")}>
            {/* On a work surface the rail folds by itself; this keeps it open there (W1). */}
            {onSurface && !isMobile ? (
              <Sidebar.MenuItem
                id="keep-open"
                isCurrent={fold.pinned}
                textValue={t("oversight.surface.rail.keepOpen")}
                onAction={railFold.togglePin}
              >
                <Sidebar.MenuIcon>
                  <Pin aria-hidden className="size-4" />
                  {rail ? (
                    <span className="sr-only">{t("oversight.surface.rail.keepOpen")}</span>
                  ) : null}
                </Sidebar.MenuIcon>
                <Sidebar.MenuLabel>{t("oversight.surface.rail.keepOpen")}</Sidebar.MenuLabel>
              </Sidebar.MenuItem>
            ) : null}
            {settingsSections.length > 0 ? (
              <Sidebar.MenuItem
                id="settings"
                isCurrent={settings.isOpen}
                textValue={t("oversight.settings.title")}
                onAction={() => settings.open(settingsSections[0]!)}
              >
                <Sidebar.MenuIcon>
                  <Gear aria-hidden className="size-4" />
                  {rail ? <span className="sr-only">{t("oversight.settings.title")}</span> : null}
                </Sidebar.MenuIcon>
                <Sidebar.MenuLabel>{t("oversight.settings.title")}</Sidebar.MenuLabel>
              </Sidebar.MenuItem>
            ) : null}
          </Sidebar.Menu>
        ) : null}
        <AccountMenu rail={rail} session={session} />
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

function TopBar({
  session,
  barRef,
}: {
  session: OversightSession;
  barRef: RefObject<HTMLDivElement | null>;
}) {
  const { t } = useI18n();
  const assistant = useAssistantPanel();
  const offline = useOfflineBanner() !== null;
  const { pathname } = useLocation();
  const { isOpen, isMobile, toggleSidebar } = useSidebar();
  const found = locate(pathname);
  const item = found && session.can.sections.includes(found.section) ? found : null;
  // On a work surface the rail is folded by itself; this button opens it over the page (W1).
  const onSurface = found?.workspace === true && !isMobile;
  const fold = useRailFold();
  const toggleLabel = isMobile
    ? t("oversight.shell.openNavigation")
    : onSurface
      ? t(fold.peek ? "oversight.surface.rail.close" : "oversight.surface.rail.open")
      : isOpen
        ? t("oversight.shell.collapseSidebar")
        : t("oversight.shell.expandSidebar");
  return (
    <div ref={barRef} className="shell-bar glass pt-[env(safe-area-inset-top)]">
      {/* Never two strips: no connection is the most severe and takes the place; while the set-up strip
          or that one shows, the beta notice is a chip in the bar. */}
      {offline ? (
        <OfflineStrip />
      ) : session.setup ? (
        <SetupStrip setup={session.setup} />
      ) : session.environment === "beta" ? (
        <EnvironmentStrip environment={session.environment} />
      ) : null}
      {/* The bar's side padding is the page column's (sm:px-6, lg:px-8 from the tablet up), so the bar's end and the page's end are one edge (UI standard L17). */}
      <div className="flex min-h-14 items-center gap-2 border-b border-separator px-2 sm:px-6 lg:px-8">
        <Button
          isIconOnly
          aria-expanded={isMobile ? false : onSurface ? fold.peek : isOpen}
          aria-label={toggleLabel}
          data-slot="rail-toggle"
          size="sm"
          variant="ghost"
          onPress={onSurface ? railFold.toggle : toggleSidebar}
        >
          {isMobile || onSurface ? (
            <Bars aria-hidden className="size-5" />
          ) : (
            <LayoutSideContentLeft aria-hidden className="size-5 rtl:-scale-x-100" />
          )}
        </Button>
        <p
          className={`text-sm leading-tight font-semibold ${found?.workspace ? "shrink-0" : "min-w-0 wrap-break-word"}`}
        >
          {item ? t(item.labelKey) : ""}
        </p>
        {/* A work surface puts its views here, after the breadcrumb (Register | Map). */}
        <TopBarViewSlot />
        <span aria-hidden className="min-w-0 flex-1" />
        {/* The quiet slot: live, delayed or offline, from the shell's one change feed. */}
        <LiveIndicatorChip />
        {(session.setup || offline) && session.environment === "beta" ? (
          <EnvironmentChip environment={session.environment} />
        ) : null}
        {/* On a phone the search is an icon here; elsewhere it is the field at the head of the rail. */}
        {isMobile ? <BarSearchIcon /> : null}
        {/* Where the Assistant is off the top bar has no entry for it (board CcAiOff). */}
        {assistant.available && session.can.useAssistant ? (
          <Button
            aria-controls={assistant.isOpen ? ASSISTANT_PANEL_ID : undefined}
            aria-expanded={assistant.isOpen}
            id={ASSISTANT_TOGGLE_ID}
            size="sm"
            variant={assistant.isOpen ? "secondary" : "ghost"}
            onPress={assistant.isOpen ? assistant.close : assistant.open}
          >
            <AiMark className="h-4 w-auto" />
            <span className="max-sm:sr-only">{t("oversight.assistant.title")}</span>
          </Button>
        ) : null}
        {DemoMenu ? (
          <Suspense fallback={null}>
            <DemoMenu />
          </Suspense>
        ) : null}
      </div>
    </div>
  );
}

/** The panel's chunk is asked for only once the panel is open. */
function DockedAssistant({ session }: { session: OversightSession }) {
  const { isOpen } = useAssistantPanel();
  return isOpen ? <AssistantPanel session={session} /> : null;
}

/** The Settings window's chunk is asked for only once the address names it. */
function DockedSettings({ session }: { session: OversightSession }) {
  const { isOpen } = useSettingsWindow();
  return isOpen ? <SettingsWindow session={session} /> : null;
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
  // The docked panel starts under the top bar, whatever height the strip gives it.
  const bar = useRef<HTMLDivElement>(null);
  const [barHeight, setBarHeight] = useState(56);
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const measure = () => setBarHeight(Math.round(el.getBoundingClientRect().height));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The map is a workspace, not a page in the column (nav.ts marks it).
  const workspace = locate(pathname)?.workspace === true;

  useEffect(() => {
    const item = locate(pathname);
    document.title = item ? `${t(item.labelKey)} · ${product}` : product;
  }, [pathname, t, product]);

  return (
    <AssistantProvider session={session}>
      <CommandSearchProvider session={session}>
        <AppLayout
          navbar={<TopBar barRef={bar} session={session} />}
          navigate={(href: string) => void navigate(href)}
          sidebarCollapsible="icon"
          toggleShortcut={false}
          sidebar={
            <>
              <RailSlot onSurface={workspace}>
                <Sidebar aria-label={t("oversight.nav.label")} className="max-md:hidden">
                  <NavPanel session={session} />
                </Sidebar>
              </RailSlot>
              <Sidebar.Mobile>
                <NavPanel session={session} />
              </Sidebar.Mobile>
            </>
          }
        >
          <RailFold onSurface={workspace} />
          <div
            className="flex items-start"
            style={{ "--shell-top": `${barHeight}px` } as CSSProperties}
          >
            {workspace ? (
              // A workspace fills the region under the top bar edge to edge and never scrolls the
              // page; it resizes beside the docked Assistant.
              <div className="relative h-[calc(100dvh-var(--shell-top))] min-w-0 flex-1 overflow-hidden">
                {children}
              </div>
            ) : (
              // A page sits in the shell at the list width; `PageShell` narrows a document page.
              <div className="mx-auto w-full max-w-[1600px] min-w-0 flex-1 px-4 py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6 lg:px-8">
                {children}
              </div>
            )}
            <Suspense fallback={null}>
              <DockedAssistant session={session} />
            </Suspense>
            <Suspense fallback={null}>
              <DockedSettings session={session} />
            </Suspense>
          </div>
        </AppLayout>
      </CommandSearchProvider>
    </AssistantProvider>
  );
}
