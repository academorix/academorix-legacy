import { AppLayout } from "@heroui-pro/react/app-layout";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

import { AcademyNotice } from "@/components/help/academy-notice";
import { SampleBanner } from "@/components/onboarding/sample-banner";
import { AvatarDefs } from "@/components/dashboard/role-avatar";
import { useAssistant } from "@/components/dashboard/assistant";
import { DesktopMenuSync } from "@/components/dashboard/desktop-menu-lazy";
import { AppBanner } from "@/components/dashboard/apps/get-apps";
import { OpenInApp } from "@/components/dashboard/apps/open-in-app";
import {
  ShellLayoutProvider,
  useShellLayoutState,
} from "@/components/dashboard/layout/shell-layout";
import { currentNavItem } from "@/components/dashboard/nav";
import { SuspendedGate } from "@/components/dashboard/plan/academy-suspended";
import { SandboxBanner } from "@/components/dashboard/sandbox/sandbox-banner";
import { FactorGate } from "@/components/dashboard/security/factor-gate";
import { SetupBanner } from "@/components/dashboard/setup/setup-banner";
import { rememberRoute } from "@/components/dashboard/settings/last-route";
import { useConsoleSession } from "@/lib/console-session";
import { TenantLabels } from "@/lib/i18n";
import { useSupportChat } from "@/lib/support-chat";

import { CommandCenter, rememberRecent } from "@/components/platform";
import { OPEN_PALETTE_EVENT } from "../events";
import { NotifyNavigateBridge } from "../notify-navigate-bridge";
import { RouteBoundary } from "../route-boundary";
import { StoryProvider } from "../story-host";
import { SHORTCUTS } from "../command-center/shortcuts";
import { useShortcuts } from "../command-center/use-shortcuts";

import { ActivityRegistrar } from "../activity";
import { PanelSlot, PanelSlotProvider, usePanelSlot } from "./panel-slot";
import { ShellRail } from "./rail";
import { StripHost } from "./strip-host";
import { TopBar } from "./top-bar";

// The assistant's own panel loads on first open (bundle budget), as in the old shell, until it
// renders inside the panel slot (`registerPanel("assistant", …)`).
const AssistantPanel = lazy(() =>
  import("@/components/dashboard/assistant/assistant-panel").then((m) => ({
    default: m.AssistantPanel,
  })),
);
const VatBanner = lazy(() =>
  import("@/components/dashboard/settings/vat-status").then((m) => ({ default: m.VatBanner })),
);

/**
 * The new console frame (R1-04, R1-05), chosen in app/root.tsx by the `console.shell.v2` flag and
 * loaded as its own chunk: HeroUI Pro AppLayout with the rail, the sticky glass top bar (strips
 * above it), the page, and the one 400 px panel slot on the right.
 */
export default function ConsoleShellV2({ children }: { children: ReactNode }) {
  return (
    <PanelSlotProvider>
      <Frame>{children}</Frame>
    </PanelSlotProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const slot = usePanelSlot();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const layout = useShellLayoutState();
  const inSettings = pathname === "/settings" || pathname.startsWith("/settings/");
  const canvas = layout.chrome === "canvas" && !inSettings;
  // Support chat (Chatwoot or Intercom by `support.chat.provider`): the one mount point.
  const chat = useSupportChat();

  useEffect(() => rememberRoute(pathname, search), [pathname, search]);
  const userId = useConsoleSession().me?.user.id ?? null;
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
            <AppLayout
              // The panel slot is 400 px (AppLayout's aside defaults to 320).
              aside={<PanelSlot />}
              asideMobile="sheet"
              asideOpen={slot.openId !== null}
              className="[&_[data-slot=app-layout-aside]]:[--app-layout-aside-width:400px]"
              navbar={
                <div>
                  <StripHost />
                  <TopBar chat={chat} />
                </div>
              }
              onAsideOpenChange={(open) => {
                if (!open) slot.close();
              }}
              navigate={(href: string) => void navigate(href)}
              scrollMode={canvas ? "content" : "page"}
              sidebar={<ShellRail />}
              toggleShortcut={false}
            >
              <div className={`flex flex-col ${canvas ? "h-full min-h-0" : "min-h-full"}`}>
                <SandboxBanner />
                <NotifyNavigateBridge />
                <Suspense fallback={null}>
                  <VatBanner />
                </Suspense>
                <SetupBanner />
                <SampleBanner />
                <AcademyNotice />
                <AppBanner />
                <OpenInApp />
                <DesktopMenuSync actions={{ assistant: assistant.toggle }} />
                {inSettings ? (
                  <SuspendedGate>
                    <FactorGate>
                      <RouteBoundary>{children}</RouteBoundary>
                    </FactorGate>
                  </SuspendedGate>
                ) : (
                  <div
                    className={
                      canvas
                        ? "flex min-h-0 w-full flex-1 flex-col overflow-hidden"
                        : `mx-auto w-full ${layout.chrome === "list" ? "max-w-[1600px]" : "max-w-7xl"} px-4 py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-8 sm:py-6 lg:px-12`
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
              <CommandCenter isOpen={paletteOpen} onOpenChange={setPaletteOpen} />
              {assistantMounted ? (
                <Suspense fallback={null}>
                  <AssistantPanel />
                </Suspense>
              ) : null}
            </AppLayout>
          </ShellLayoutProvider>
        </StoryProvider>
      </AvatarDefs>
    </TenantLabels>
  );
}
