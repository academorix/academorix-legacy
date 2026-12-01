import { useLabel, useT } from "@/components/i18n/i18n";
import { MODULE_FLAGS } from "@academorix/api";
import { ShieldExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";

import { areaKey, areaWhat, useRoleCanOpen } from "@/functions/access.function";
import { useConsoleSession } from "@/components/console-session/console-session";
import { isKioskPath } from "@/functions/desktop-env.function";
import { canonicalPath } from "@/functions/legacy-routes.function";
import { moduleForPath, pathEnabled } from "@/functions/modules.function";

import { ErrorState } from "@/components/platform/error-state";
import { StatePage } from "@/components/platform/state-page";

import { StationRefusal } from "./front-desk/kiosk/station-refusal";
import { currentNavItem } from "./nav";
import { RaiseConcernDrawer } from "./safety/raise-concern-drawer";
import { useShowRaiseConcern } from "./safety/use-raise-concern";
import { PageHeader } from "./ui";

/*
 * The route gate: a role that may not open an area (a coach on Finance, Settings or
 * safeguarding cases) gets a calm "no access" note — never a blank page and never a
 * permission error. The nav and ⌘K already hide these areas; this covers typed and shared
 * links. The server still refuses the reads (the UI is a mirror). Every module ships on; one
 * an operator or the build's env switched off for this academy (`lib/modules.ts`) says so.
 *
 * Support access (spec 046) is open to every console member, and the operator console is
 * gated by the server's Operator Flag inside its page — neither is a role area.
 */
const SUPPORT_PATHS = ["/help/support-access", "/operator"];

/**
 * ACA-2928: what the gate shows when the session read got no answer. Always the "couldn't reach the
 * server" category (`unavailable` reads as network in `classifyError`), whatever the failure looked
 * like (a 502 would otherwise read as a connected service's fault): the words and "Try again" of the
 * console's can't-reach state.
 */
const CANT_REACH = { code: "unavailable" } as const;
const isSupportPath = (p: string) => SUPPORT_PATHS.some((s) => p === s || p.startsWith(`${s}/`));

export function RouteGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const canOpen = useRoleCanOpen();
  const { unreachable, retrySession } = useConsoleSession();
  // A pre-§88 URL only redirects; its canonical URL is gated on arrival.
  if (isSupportPath(pathname) || canonicalPath(pathname) !== null) return children;
  // The check-in station refuses with its own page: one way out (sign out), no link into the console.
  const onStation = isKioskPath(pathname);
  // A module switched off for this academy is off for everyone, whatever the role.
  if (!pathEnabled(pathname))
    return onStation ? <StationRefusal moduleOff /> : <ModuleOffPage pathname={pathname} />;
  if (canOpen(pathname)) return children;
  // ACA-2928: the session could not be read (no connection, the API down or in maintenance), so no
  // role is known: say so, never "Your role can't see …". Still closed: the page does not render.
  if (unreachable)
    return (
      <div className="mx-auto max-w-2xl space-y-6" data-testid="cant-reach">
        <ErrorState error={CANT_REACH} illustration="error" onRetry={retrySession} />
      </div>
    );
  return onStation ? <StationRefusal moduleOff={false} /> : <NoAccessPage pathname={pathname} />;
}

/** A module switched off by env (`VITE_MODULES_OFF`) or the academy's config — never demo data. */
function ModuleOffPage({ pathname }: { pathname: string }) {
  const label = useLabel();
  const nav = currentNavItem(pathname);
  const t = useT();
  const key = moduleForPath(pathname);
  const name = nav
    ? label("nav.item", nav.id, nav.label)
    : key
      ? MODULE_FLAGS[key].label
      : t("console.routeGate.thisPage");
  return (
    <div className="mx-auto max-w-2xl space-y-6" data-testid="module-off">
      <title>{t("console.routeTitle.withApp", { page: name })}</title>
      <PageHeader title={name} />
      <StatePage
        actions={
          <Link
            className="inline-flex min-h-11 items-center px-1 type-small font-semibold underline-offset-4 hover:underline sm:min-h-9"
            to="/"
          >
            {t("console.routeGate.back")}
          </Link>
        }
        body={t("console.routeGate.moduleOff", { name })}
        illustration="onboarding"
        title={t("console.error.unavailable.title")}
      />
    </div>
  );
}

function NoAccessPage({ pathname }: { pathname: string }) {
  const t = useT();
  const [raising, setRaising] = useState(false);
  const nav = currentNavItem(pathname);
  const label = useLabel();
  const navLabel = nav ? label("nav.item", nav.id, nav.label) : null;
  const title =
    navLabel ??
    (pathname.startsWith("/settings")
      ? t("console.routeGate.settings")
      : t("console.routeGate.noAccess"));
  const areaId = areaKey(pathname);
  const what = navLabel
    ? navLabel.toLowerCase()
    : areaId
      ? t.dynamic(`console.area.${areaId}`, areaWhat(pathname))
      : t("console.routeGate.thisPage").toLowerCase();
  const safeguarding = pathname.startsWith("/health/safeguarding");
  // The server's answer (the caller's grants), not a role table in the console.
  const mayRaise = useShowRaiseConcern();
  const canRaise = safeguarding && mayRaise;
  return (
    <div className="mx-auto max-w-2xl space-y-6" data-testid="no-access">
      <title>{t("console.routeTitle.withApp", { page: title })}</title>
      <PageHeader title={title} />
      <StatePage
        actions={
          <>
            {canRaise ? (
              <Button className="min-h-11 sm:min-h-9" size="sm" onPress={() => setRaising(true)}>
                <ShieldExclamation aria-hidden className="size-4" />
                {t("console.care.safety.raiseConcern.title")}
              </Button>
            ) : null}
            <Link
              className="inline-flex min-h-11 items-center px-1 type-small font-semibold underline-offset-4 hover:underline sm:min-h-9"
              to="/"
            >
              {t("console.routeGate.back")}
            </Link>
          </>
        }
        body={
          safeguarding ? t("console.routeGate.safeguardingLead") : t("console.routeGate.askAdmin")
        }
        illustration="primer-biometric"
        title={t("console.routeGate.cantSee", { what })}
      />
      {canRaise ? <RaiseConcernDrawer isOpen={raising} onOpenChange={setRaising} /> : null}
    </div>
  );
}
