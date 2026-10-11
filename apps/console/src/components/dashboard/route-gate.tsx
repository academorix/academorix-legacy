import { useLabel, useT } from "@/lib/i18n";
import { MODULE_FLAGS } from "@academorix/api";
import { roleMayHave } from "@academorix/iam";
import { CircleInfo, ShieldExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";

import { areaKey, areaWhat, useRoleCanOpen } from "@/lib/access";
import { moduleOn } from "@/lib/config";
import { useConsoleSession } from "@/lib/console-session";
import { canonicalPath } from "@/lib/legacy-routes";
import { moduleForPath, pathEnabled } from "@/lib/modules";

import { ComingSoon } from "./coming-soon";
import { currentNavItem } from "./nav";
import { RaiseConcernDrawer } from "./safety/raise-concern-drawer";
import { PageHeader } from "./ui";

/*
 * The route gate: a role that may not open an area (a coach on Finance, Settings or
 * safeguarding cases) gets a calm "no access" note — never a blank page and never a
 * permission error. The nav and ⌘K already hide these areas; this covers typed and shared
 * links. The server still refuses the reads (the UI is a mirror). A module switched off for
 * this environment (`lib/modules.ts`) gets the shared "Coming soon" page instead.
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
  // A module that is off in this environment is "Coming soon" for everyone, whatever the role.
  if (!pathEnabled(pathname)) return <ComingSoonRoute pathname={pathname} />;
  if (canOpen(pathname)) return <>{children}</>;
  return <NoAccessPage pathname={pathname} />;
}

function ComingSoonRoute({ pathname }: { pathname: string }) {
  const label = useLabel();
  const nav = currentNavItem(pathname);
  const t = useT();
  return (
    <ComingSoon
      name={
        nav
          ? label("nav.item", nav.id, nav.label)
          : (MODULE_FLAGS[moduleForPath(pathname) ?? "structure"]?.label ??
            t("console.routeGate.thisPage"))
      }
    />
  );
}

function NoAccessPage({ pathname }: { pathname: string }) {
  const t = useT();
  const role = useConsoleSession().me?.consoleRole ?? null;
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
  const canRaise =
    safeguarding && moduleOn("raiseConcern") && roleMayHave(role, "safeguarding.concern.raise");
  return (
    <div className="mx-auto max-w-2xl space-y-6" data-testid="no-access">
      <title>{t("console.routeTitle.withApp", { page: title })}</title>
      <PageHeader title={title} />
      <div className="space-y-3 rounded-lg border border-separator px-4 py-4">
        <p className="flex items-start gap-2 text-sm">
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
            className="inline-flex min-h-11 items-center px-1 text-sm font-semibold underline-offset-4 hover:underline sm:min-h-9"
            to="/"
          >
            {t("console.comingSoon.back")}
          </Link>
        </div>
      </div>
      {canRaise ? <RaiseConcernDrawer isOpen={raising} onOpenChange={setRaising} /> : null}
    </div>
  );
}
