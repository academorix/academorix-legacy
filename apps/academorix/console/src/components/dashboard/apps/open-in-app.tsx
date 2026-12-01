import { useDismissals, useMySignInHistory } from "@academorix/api/react";
import { ArrowUpRightFromSquare, Xmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router";

import {
  OPEN_IN_APP_BAR,
  alwaysOpenInApp,
  alwaysOpenInAppToggle,
  appDeepLink,
  cameFromDesktop,
  desktopOs,
  handoffDue,
  usesDesktopApp,
  withoutFromDesktop,
} from "@/functions/app-promo.function";
import type { StripRead } from "@/components/platform/shell/strip-model";
import {
  StripHold,
  StripWords,
  useStripShape,
  type BannerRead,
} from "@/components/platform/shell/strip-pending";
import { isDesktop } from "@/functions/desktop-env.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * "Open in the app", in a computer's browser, for someone the server's sign-in history shows
 * uses the desktop app. It guides and never blocks:
 *
 *  - a slim bar at the top of the signed-in console: "Open in Academorix for Mac", with the
 *    choice to always open links in the app; dismissed, it stays away for the person;
 *  - for a page the desktop app sent the person to in the browser (a payment, a provider; the
 *    return address carries `from=desktop`): "Back to the Academorix app", whatever was chosen;
 *  - with "always" on, a link that arrives from outside (an email) lands on a small handoff page
 *    that tries the app and offers "Continue in the browser" straight away.
 *
 * The bar is the least severe banner of the app strip's one slot (`platform/shell/strip-model.ts`);
 * the handoff page covers the screen and is mounted beside the slot (`OpenInAppHandoff`).
 * It lives in the signed-in shell, so sign-in, reset, invite and onboarding never show it, and
 * people without the app see nothing new. The choices are kept with the person
 * (`ui.dismissals`), not in this browser alone.
 */

const HANDOFF_SHOWN = "academorix.console.openInApp.handoff";

const shownThisTab = (): boolean => {
  try {
    return window.sessionStorage.getItem(HANDOFF_SHOWN) === "1";
  } catch {
    return true;
  }
};
const markShown = () => {
  try {
    window.sessionStorage.setItem(HANDOFF_SHOWN, "1");
  } catch {
    /* storage blocked: the handoff page is not shown at all */
  }
};

/** The page was opened by a link from somewhere else (not a reload, not moving in the console). */
function arrivedFromOutside(): boolean {
  const nav = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  if (nav && nav.type !== "navigate") return false;
  try {
    return !document.referrer || new URL(document.referrer).origin !== window.location.origin;
  } catch {
    return true;
  }
}

/** Ask the system to open the app; the page stays where it is. */
const openApp = (path: string) => {
  window.location.href = appDeepLink(path);
};

/** The person's desktop-app facts and choices, shared by the bar, its strip read and the handoff. */
function useOpenInAppState() {
  const { pathname, search } = useLocation();
  const os = desktopOs();
  const eligible = os !== null && !isDesktop();
  const dismissals = useDismissals();
  const history = useMySignInHistory();
  const usesApp = usesDesktopApp(history.data?.pages.flatMap((p) => p.items) ?? []);
  const fromDesktop = cameFromDesktop(search);
  return {
    os,
    eligible,
    /** The person's choices and sign-in history have arrived. */
    ready: eligible && dismissals.ready && !history.isPending,
    usesApp,
    fromDesktop,
    always: alwaysOpenInApp(dismissals.isDismissed),
    /** The bar: for a return from the desktop app whatever was chosen; else for people who use the app and have not hidden it. */
    bar: fromDesktop || (usesApp && !dismissals.isDismissed(OPEN_IN_APP_BAR)),
    here: `${pathname}${withoutFromDesktop(search)}`,
    dismissals,
    setAlways: (on: boolean) => {
      const id = alwaysOpenInAppToggle(dismissals.isDismissed, on);
      if (id) void dismissals.dismiss(id);
    },
  };
}

/** The app strip's read (`platform/shell/strip-model.ts`): the bar, the least severe banner. */
export function useOpenInAppStripRead(): StripRead {
  const s = useOpenInAppState();
  if (!s.eligible) return { settled: true, show: false };
  return { settled: s.ready, show: s.ready && s.bar };
}

/**
 * The handoff page, decided once per page load when the person's choices have arrived. Mounted
 * with the strip whatever its slot shows; it covers the screen, so it never moves the page.
 */
export function OpenInAppHandoff(): ReactNode {
  const { t } = useI18n();
  const { os, ready, always, usesApp, fromDesktop, setAlways } = useOpenInAppState();
  const [handoff, setHandoff] = useState<boolean | null>(null);
  const [arrived] = useState(arrivedFromOutside);
  // The address the page loaded with: what the handoff page offers to open.
  const [landing] = useState(() => `${window.location.pathname}${window.location.search}`);

  useEffect(() => {
    if (!ready || handoff !== null) return;
    const due = handoffDue({
      always,
      usesApp,
      os,
      arrived,
      shownThisTab: shownThisTab(),
      fromDesktop,
    });
    if (due) {
      markShown();
      openApp(landing);
    }
    // oxlint-disable-next-line react/set-state-in-effect -- decided with the side effects above (the tab's mark, opening the app), which render must not do
    setHandoff(due);
  }, [ready, handoff, always, usesApp, os, arrived, fromDesktop, landing]);

  if (!handoff) return null;
  return (
    <div
      aria-labelledby="open-in-app-handoff"
      className="fixed inset-0 z-50 grid place-items-center bg-background px-4"
      data-testid="open-in-app-handoff"
      role="dialog"
    >
      <div className="max-w-sm space-y-4 text-center">
        <h1 className="type-h2" id="open-in-app-handoff">
          {t("console.apps.open.handoffTitle")}
        </h1>
        <p className="type-small text-muted">{t("console.apps.open.handoffBody")}</p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button autoFocus variant="primary" onPress={() => setHandoff(false)}>
            {t("console.apps.open.handoffContinue")}
          </Button>
          <Button variant="secondary" onPress={() => openApp(landing)}>
            {t("console.apps.open.handoffRetry")}
          </Button>
        </div>
        <Button
          size="sm"
          variant="ghost"
          onPress={() => {
            setAlways(false);
            setHandoff(false);
          }}
        >
          {t("console.apps.open.handoffStop")}
        </Button>
      </div>
    </div>
  );
}

const BAR =
  "flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-separator bg-surface py-1.5 ps-4 pe-2";

/**
 * The slim bar, in the app strip's one slot when no more severe banner is true. In the slot
 * (`slotted`) it keeps its box from the first paint (`strip-pending.tsx`).
 */
export function OpenInApp({ slotted = false }: { slotted?: boolean }): ReactNode {
  const { t } = useI18n();
  const { os, eligible, ready, bar, always, fromDesktop, here, dismissals, setAlways } =
    useOpenInAppState();
  const read: BannerRead = !eligible ? "hide" : !ready ? "pending" : bar ? "show" : "hide";
  const shape = useStripShape(slotted, read);
  if (shape === "none") return null;
  const body = fromDesktop
    ? t("console.apps.open.backBody")
    : t("console.apps.open.body", { platform: os ?? "Mac" });
  const action = fromDesktop
    ? t("console.apps.open.backAction")
    : t("console.apps.open.action", { platform: os ?? "Mac" });
  if (shape === "pending" || shape === "kept")
    return (
      <StripHold shape={shape}>
        <aside className={BAR}>
          <div className="min-w-0 flex-1 type-small">
            <StripWords>{body}</StripWords>
          </div>
          {fromDesktop ? null : (
            <Button size="sm" variant="ghost">
              {t("console.apps.open.always")}
            </Button>
          )}
          <Button size="sm" variant="primary">
            {/* rtl-mirrored: the arrow points out of the page in both directions */}
            <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
            {action}
          </Button>
          {fromDesktop ? null : (
            <Button
              isIconOnly
              aria-label={t("console.apps.open.dismiss")}
              size="sm"
              variant="ghost"
            >
              <Xmark aria-hidden />
            </Button>
          )}
        </aside>
      </StripHold>
    );
  return (
    <aside aria-label={t("console.apps.open.label")} className={BAR} data-testid="open-in-app-bar">
      <p className="min-w-0 flex-1 type-small">{body}</p>
      {fromDesktop ? null : always ? (
        <span className="type-small text-muted">{t("console.apps.open.alwaysOn")}</span>
      ) : (
        <Button size="sm" variant="ghost" onPress={() => setAlways(true)}>
          {t("console.apps.open.always")}
        </Button>
      )}
      <Button size="sm" variant="primary" onPress={() => openApp(here)}>
        {/* rtl-mirrored: the arrow points out of the page in both directions */}
        <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
        {action}
      </Button>
      {fromDesktop ? null : (
        <Button
          isIconOnly
          aria-label={t("console.apps.open.dismiss")}
          size="sm"
          variant="ghost"
          onPress={() => void dismissals.dismiss(OPEN_IN_APP_BAR)}
        >
          <Xmark aria-hidden />
        </Button>
      )}
    </aside>
  );
}
