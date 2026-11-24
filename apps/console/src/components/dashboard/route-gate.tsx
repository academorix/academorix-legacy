import { useLabel, useT } from "@/lib/i18n";
import { MODULE_FLAGS } from "@academorix/api";
import { useCan } from "@academorix/tenancy";
import { CircleInfo, ShieldExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";

import { areaKey, areaWhat, useRoleCanOpen } from "@/lib/access";
import { moduleOn } from "@/lib/config";
import { isKioskPath } from "@/lib/desktop-env";
import { canonicalPath } from "@/lib/legacy-routes";
import { moduleForPath, pathEnabled } from "@/lib/modules";

import { StationRefusal } from "./front-desk/kiosk/station-refusal";
import { currentNavItem } from "./nav";
import { RaiseConcernDrawer } from "./safety/raise-concern-drawer";
import { showRaiseConcern } from "./safety/raise-concern-access";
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
const isSupportPath = (p: string) => SUPPORT_PATHS.some((s) => p === s || p.startsWith(`${s}/`));

export function RouteGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const canOpen = useRoleCanOpen();
  // A pre-§88 URL only redirects; its canonical URL is gated on arrival.
  if (isSupportPath(pathname) || canonicalPath(pathname) !== null) return <>{children}</>;
  // The check-in station refuses with its own page: one way out (sign out), no link into the console.
  const onStation = isKioskPath(pathname);
  // A module switched off for this academy is off for everyone, whatever the role.
  if (!pathEnabled(pathname))
    return onStation ? <StationRefusal moduleOff /> : <ModuleOffPage pathname={pathname} />;
  if (canOpen(pathname)) return <>{children}</>;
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
      <div className="space-y-3 rounded-lg border border-separator px-4 py-4">
        <p className="flex items-start gap-2 type-small">
          <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
          <span>{t("console.routeGate.moduleOff", { name })}</span>
        </p>
        <Link
          className="inline-flex min-h-11 items-center px-1 type-small font-semibold underline-offset-4 hover:underline sm:min-h-9"
          to="/"
        >
          {t("console.routeGate.back")}
        </Link>
      </div>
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
  const mayRaise = useCan("safeguarding.concern.raise", null);
  const canRaise =
    safeguarding && showRaiseConcern({ moduleOn: moduleOn("raiseConcern"), mayRaise });
  return (
    <div className="mx-auto max-w-2xl space-y-6" data-testid="no-access">
      <title>{t("console.routeTitle.withApp", { page: title })}</title>
      <PageHeader title={title} />
      <div className="space-y-3 rounded-lg border border-separator px-4 py-4">
        <p className="flex items-start gap-2 type-small">
          <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
          <span>
            {t("console.routeGate.cantSee", { what })}{" "}
            <span className="text-muted">
              {safeguarding
                ? t("console.routeGate.safeguardingLead")
                : t("console.routeGate.askAdmin")}
            </span>
          </span>
        </p>
        <div className="flex flex-wrap gap-2">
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
        </div>
      </div>
      {canRaise ? <RaiseConcernDrawer isOpen={raising} onOpenChange={setRaising} /> : null}
    </div>
  );
}
