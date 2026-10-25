import { useTenant } from "@academorix/tenancy";
import { LayoutSideContentLeft } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";

import { ImpersonationBanner } from "@/components/impersonation-banner";
import {
  LanguageMenu,
  OPEN_PREFERENCES_EVENT,
  PreferencesDrawer,
  RouteBoundary,
  SHORTCUTS,
  ShortcutKbd,
  StoryProvider,
  useShortcuts,
  type ShortcutBinding,
} from "@/components/platform";
import { TenantLabels, useT } from "@/lib/i18n";

import { useDeskCan } from "../front-desk/kit";
import { ShellLayoutProvider, useShellLayoutState } from "../layout/shell-layout";
import { NotificationBell } from "../notifications/bell";
import { HeaderScopeCombobox } from "../pickers";
import { SuspendedGate } from "../plan/academy-suspended";
import { FactorGate } from "../security/factor-gate";
import { AcademyHeader, UserMenu } from "../shell";
import { DeskClock } from "./desk-clock";
import { DeskLockButton, DeskLockScreen, SetPinDialog, useDeskLock } from "./desk-lock";
import { FOCUS_DESK_SEARCH, setFullConsole, useDeskPersona } from "./desk-access";
import { DESK_HOME } from "./desk-model";

/*
 * The Desk frame (owner decision 2026-10-25): full screen, no academy sidebar. A compact top bar
 * (academy, Desk / Visitors / Approvals, scope limited to the member's grants, clock, alerts,
 * language, lock, account) over the page. "Open full console" only for someone who also holds
 * another console role. Function keys switch areas while the search bar keeps the focus.
 */

export default function DeskShell({ children }: { children: ReactNode }) {
  const t = useT();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const persona = useDeskPersona();
  const { tenant } = useTenant();
  const layout = useShellLayoutState();
  const desk = useDeskLock({ idleRelock: persona !== "none" });
  const visitors = useDeskCan("visitors.manage").can;
  const approvals = useDeskCan("approvals.view").can;
  const [prefsOpen, setPrefsOpen] = useState(false);
  useEffect(() => setFullConsole(false), []);
  useEffect(() => {
    const open = () => setPrefsOpen(true);
    window.addEventListener(OPEN_PREFERENCES_EVENT, open);
    return () => window.removeEventListener(OPEN_PREFERENCES_EVENT, open);
  }, []);

  const home = () => {
    if (pathname !== DESK_HOME) void navigate(DESK_HOME);
    // after the route renders, the search bar takes the keyboard
    window.setTimeout(() => window.dispatchEvent(new Event(FOCUS_DESK_SEARCH)), 0);
  };
  const tabs = [
    { id: "deskHome", to: DESK_HOME, label: t("console.desk.nav.desk"), show: true, go: home },
    {
      id: "deskVisitors",
      to: "/front-desk/visitors",
      label: t("console.desk.nav.visitors"),
      show: visitors,
      go: () => void navigate("/front-desk/visitors"),
    },
    {
      id: "deskApprovals",
      to: "/front-desk/approvals",
      label: t("console.desk.nav.approvals"),
      show: approvals,
      go: () => void navigate("/front-desk/approvals"),
    },
  ] as const;
  // While locked nothing under the cover answers a key.
  useShortcuts(
    desk.locked
      ? []
      : [
          ...tabs.flatMap((tab): ShortcutBinding[] =>
            tab.show ? [{ id: tab.id, shortcut: SHORTCUTS[tab.id], run: tab.go }] : [],
          ),
          { id: "deskLock", shortcut: SHORTCUTS.deskLock, run: desk.lock },
        ],
  );
  const active = (to: string) => pathname === to || pathname.startsWith(`${to}/`);

  return (
    <TenantLabels>
      <StoryProvider>
        <ShellLayoutProvider value={layout}>
          <div
            aria-hidden={desk.locked || undefined}
            className="flex min-h-dvh flex-col bg-background"
            data-testid="desk-shell"
            // The lock cover takes every click, key and focus: nothing underneath is reachable.
            inert={desk.locked}
          >
            <header className="sticky top-0 z-40 bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur">
              <ImpersonationBanner />
              <div className="flex min-h-16 items-center gap-1.5 border-b border-separator px-3 lg:gap-2 lg:px-4">
                <AcademyHeader compact />
                <nav aria-label={t("console.desk.nav.label")} className="flex items-center gap-1">
                  {tabs.map((tab) =>
                    tab.show ? (
                      <Button
                        key={tab.id}
                        aria-current={active(tab.to) ? "page" : undefined}
                        className="min-h-11 gap-2 px-3"
                        variant={active(tab.to) ? "secondary" : "ghost"}
                        onPress={tab.go}
                      >
                        {tab.label}
                        <ShortcutKbd
                          className="hidden xl:inline-flex"
                          shortcut={SHORTCUTS[tab.id]}
                        />
                      </Button>
                    ) : null,
                  )}
                </nav>
                <div className="min-w-0 flex-1" />
                <HeaderScopeCombobox
                  compact
                  className="me-1 w-44 xl:w-56"
                  label={t("console.shell.scope")}
                />
                <DeskClock className="type-h3 hidden px-2 tabular-nums sm:block" />
                <NotificationBell />
                <LanguageMenu />
                <DeskLockButton desk={desk} />
                {persona !== "desk" ? (
                  <Button
                    className="min-h-11"
                    size="sm"
                    variant="ghost"
                    onPress={() => {
                      setFullConsole(true);
                      void navigate("/");
                    }}
                  >
                    <LayoutSideContentLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                    <span className="hidden xl:inline">{t("console.desk.fullConsole")}</span>
                    <span className="sr-only xl:hidden">{t("console.desk.fullConsole")}</span>
                  </Button>
                ) : null}
                <UserMenu phone={false} />
              </div>
            </header>
            <main
              className="mx-auto w-full max-w-[1600px] flex-1 px-3 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:px-6"
              data-shell-chrome={layout.chrome}
            >
              <SuspendedGate>
                <FactorGate>
                  <RouteBoundary>{children}</RouteBoundary>
                </FactorGate>
              </SuspendedGate>
            </main>
          </div>
          <DeskLockScreen academy={tenant?.name ?? ""} desk={desk} />
          <SetPinDialog desk={desk} />
          <PreferencesDrawer isOpen={prefsOpen && !desk.locked} onOpenChange={setPrefsOpen} />
        </ShellLayoutProvider>
      </StoryProvider>
    </TenantLabels>
  );
}
