import { AppLayout } from "@heroui-pro/react/app-layout";
import { Sheet } from "@heroui-pro/react/sheet";
import { Sidebar } from "@heroui-pro/react/sidebar";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

import { AvatarDefs } from "@/components/dashboard/role-avatar";
import { AssistantRegistrar, useAssistant } from "@/components/dashboard/assistant";
import { DesktopMenuSync } from "@/components/dashboard/desktop-menu-lazy";
import {
  ShellLayoutProvider,
  useShellLayoutState,
} from "@/components/dashboard/layout/shell-layout";
import { currentNavItem } from "@/components/dashboard/nav";
import { SuspendedGate } from "@/components/dashboard/plan/academy-suspended";
import { FactorGate } from "@/components/dashboard/security/factor-gate";
import { rememberRoute } from "@/components/dashboard/settings/last-route";
import { useConsoleSession } from "@/lib/console-session";
import { TenantLabels, useT } from "@/lib/i18n";
import { useSupportChat } from "@/lib/support-chat";

import { CommandCenter, rememberRecent } from "@/components/platform";
import { OPEN_PALETTE_EVENT } from "../events";
import { NotifyNavigateBridge } from "../notify-navigate-bridge";
import { RouteBoundary } from "../route-boundary";
import { StoryProvider } from "../story-host";
import { SHORTCUTS } from "../command-center/shortcuts";
import { useShortcuts } from "../command-center/use-shortcuts";

import { ActivityRegistrar } from "../activity";
import { PageOutletHide, PageOutletProvider, PageOutletSlot } from "./page-outlet";
import { PanelSlot, PanelSlotProvider, usePanelSlot } from "./panel-slot";
import { usePanelWidth } from "./panel-width";
import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { PHONE_QUERY } from "@/components/dashboard/drawer/drawer-model";
import { BottomBar } from "./bottom-bar";
import { PhoneSheet } from "./phone-sheet";
import { ShellRail } from "./rail";
import { StripHost } from "./strip-host";
import { ShellV2Provider } from "../page-info/shell-v2";
import { WelcomeTour } from "@/components/onboarding/welcome-tour";
import { TopBar } from "./top-bar";
import {
  WorkSurfaceProvider,
  useWorkSurfaceRail,
  useWorkSurfaceRegistration,
} from "./work-surface";

/**
 * The new console frame (R1-04, R1-05), chosen in app/root.tsx by the `console.shell.v2` flag and
 * loaded as its own chunk: HeroUI Pro AppLayout with the rail, the sticky glass top bar (strips
 * above it), the page, and the one panel slot at the inline end (460 px, resizable, ACA-2434).
 */
export default function ConsoleShellV2({ children }: { children: ReactNode }) {
  return (
    <ShellV2Provider value>
      <PanelSlotProvider>
        <PageOutletProvider>
          <WorkSurfaceProvider>
            <Frame>{children}</Frame>
          </WorkSurfaceProvider>
        </PageOutletProvider>
      </PanelSlotProvider>
    </ShellV2Provider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const slot = usePanelSlot();
  const phone = useMediaQuery(PHONE_QUERY);
  const t = useT();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const layout = useShellLayoutState();
  const inSettings = pathname === "/settings" || pathname.startsWith("/settings/");
  const canvas = layout.chrome === "canvas" && !inSettings;
  // A work surface (W1 to W3): desktop only; the rail folds, the page header goes.
  const workSurface = useWorkSurfaceRegistration();
  const onSurface = Boolean(workSurface) && !phone;
  const rail = useWorkSurfaceRail(onSurface);
  // Support chat (Chatwoot, by `support.chat.provider`): the one mount point (C11).
  const chat = useSupportChat();

  useEffect(() => rememberRoute(pathname, search), [pathname, search]);
  const userId = useConsoleSession().me?.user.id ?? null;
  // The panel slot's width on desktop, remembered per person on this device (ACA-2434).
  const panelWidth = usePanelWidth(userId);
  const navId = currentNavItem(pathname)?.id;
  useEffect(() => {
    if (navId) rememberRecent(userId, navId);
  }, [userId, navId]);

  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    const open = () => setPaletteOpen(true);
    window.addEventListener(OPEN_PALETTE_EVENT, open);
    return () => window.removeEventListener(OPEN_PALETTE_EVENT, open);
  }, []);

  const assistant = useAssistant();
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

  useShortcuts([
    { id: "palette", shortcut: SHORTCUTS.palette, run: () => setPaletteOpen((o) => !o) },
    { id: "assistant", shortcut: SHORTCUTS.assistant, run: assistant.toggle },
    { id: "assistantAlt", shortcut: SHORTCUTS.assistantAlt, run: assistant.toggle },
  ]);

  return (
    <TenantLabels>
      <AvatarDefs>
        <StoryProvider>
          <ShellLayoutProvider value={layout}>
            <ActivityRegistrar />
            {/* The Assistant renders in the panel slot (R1-09); its body loads on first open. */}
            <AssistantRegistrar />
            <AppLayout
              // The panel slot opens 460 px wide (AppLayout's aside defaults to 320) and the person
              // resizes it by its inner edge; it pushes the page, never covers it (ACA-2434). No
              // width transition while the edge is dragged. On a phone the panels are a sheet
              // (below), not AppLayout's side sheet.
              aside={phone ? undefined : <PanelSlot resize={panelWidth} />}
              asideMobile="sheet"
              asideOpen={slot.openId !== null}
              className={`[&_[data-slot=app-layout-aside]]:[--app-layout-aside-width:var(--panel-slot-width)] ${panelWidth.isDragging ? "[&_[data-slot=app-layout-aside]]:[--app-layout-aside-duration:0s] select-none" : ""} ${rail.overlayClass}`}
              style={{ "--panel-slot-width": `${panelWidth.width}px` } as CSSProperties}
              navbar={
                <div>
                  <StripHost />
                  <TopBar chat={chat} />
                </div>
              }
              sidebarOpen={rail.open}
              onSidebarOpenChange={rail.onOpenChange}
              onAsideOpenChange={(open) => {
                if (!open) slot.close();
              }}
              navigate={(href: string) => void navigate(href)}
              scrollMode={canvas ? "content" : "page"}
              // AppLayout renders `sidebar` as given, inside its SidebarProvider: the rail's parts need
              // the Sidebar root (the 240 px column, header over content over footer). Without it the
              // provider's flex row laid them out side by side across the page.
              sidebar={
                <>
                  <Sidebar
                    aria-label={t("console.shell.consoleNavigation")}
                    onPointerEnter={rail.onPointerEnter}
                    onPointerLeave={rail.onPointerLeave}
                  >
                    <ShellRail />
                  </Sidebar>
                  {/* ACA-2374: under 768 px the Sidebar hides the rail and its menu toggle opens the
                      mobile sheet, which only exists when rendered. A phone (under 640 px) has its
                      own bottom bar and sheet instead; from 640 to 767 px this sheet is the rail. */}
                  {phone ? null : (
                    <Sidebar.Mobile data-testid="rail-sheet">
                      {/* Sidebar.Mobile puts its props on a div inside the sheet's dialog, so the
                          name goes on the dialog through a visually hidden title (React Aria wires
                          it as the dialog's label), and the rail sits in a named navigation. */}
                      <Sheet.Heading className="sr-only">
                        {t("console.shell.consoleNavigation")}
                      </Sheet.Heading>
                      <nav aria-label={t("console.shell.consoleNavigation")} className="contents">
                        <ShellRail />
                      </nav>
                    </Sidebar.Mobile>
                  )}
                </>
              }
              toggleShortcut={false}
            >
              <div
                className={`flex flex-col max-sm:pb-[calc(3.5rem+env(safe-area-inset-bottom))] ${canvas ? "h-full min-h-0" : "min-h-full"}`}
              >
                <NotifyNavigateBridge />
                <DesktopMenuSync actions={{ assistant: assistant.toggle }} />
                {inSettings ? (
                  <SuspendedGate>
                    <FactorGate>
                      <PageOutletHide>
                        <RouteBoundary>{children}</RouteBoundary>
                      </PageOutletHide>
                      <PageOutletSlot className="flex min-h-0 flex-1 flex-col" />
                    </FactorGate>
                  </SuspendedGate>
                ) : (
                  <div
                    className={
                      canvas
                        ? `flex min-h-0 w-full flex-1 flex-col overflow-hidden${onSurface && workSurface?.hideHeader ? " [&_[data-slot=canvas-header]]:hidden" : ""}`
                        : `mx-auto w-full ${layout.chrome === "list" ? "max-w-[1600px]" : "max-w-7xl"} px-[var(--frame-x)] [--frame-x:1rem] sm:[--frame-x:2rem] lg:[--frame-x:3rem] py-5 pb-6 sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:py-6`
                    }
                    data-shell-chrome={layout.chrome}
                    data-work-surface={onSurface || undefined}
                  >
                    <SuspendedGate>
                      <FactorGate>
                        <PageOutletHide>
                          <RouteBoundary>{children}</RouteBoundary>
                        </PageOutletHide>
                        <PageOutletSlot className="flex min-h-0 flex-1 flex-col" />
                      </FactorGate>
                    </SuspendedGate>
                  </div>
                )}
              </div>
              {/* The tour, with its one set of controls (Back, Skip, Next), from the first visit. */}
              <WelcomeTour />
              {/* Phone: the bottom bar, and the panels (Activity, Assistant, Help) as a sheet. */}
              <BottomBar />
              {phone ? (
                <PhoneSheet
                  bare
                  ariaLabel={t("console.shell.panelRegion")}
                  initial={1}
                  isOpen={slot.openId !== null}
                  testId="panel-sheet"
                  onOpenChange={(open) => {
                    if (!open) slot.close();
                  }}
                >
                  <PanelSlot />
                </PhoneSheet>
              ) : null}
              <CommandCenter isOpen={paletteOpen} onOpenChange={setPaletteOpen} />
            </AppLayout>
          </ShellLayoutProvider>
        </StoryProvider>
      </AvatarDefs>
    </TenantLabels>
  );
}
