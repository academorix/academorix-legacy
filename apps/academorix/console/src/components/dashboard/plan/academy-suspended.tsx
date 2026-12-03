import { useAcademyBillingPortal, useAcademySuspension } from "@academorix/api/react";
import { ArrowRight, ArrowUpRightFromSquare, Lock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";

import { Notice } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { StatePage } from "@/components/platform/state-page";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useT } from "@/components/i18n/i18n";
import { flowReturnUrl } from "@/functions/return-origin.function";

import { contactSupport } from "./suspended-actions";
import { suspendedView } from "./suspended-model";
import { SuspendedHome } from "./suspended-home";

/*
 * A suspended academy (row 2.41: a platform operator's decision; row 2.71: the Academorix renewal
 * unpaid past the suspend threshold). The server refuses every call into it (`academy_suspended`)
 * except child safety and the ways out, and says so on `GET /identity/me` (`academySuspended`).
 * Board SafetyAlwaysSuspended (care canvas, ACA-3186):
 *
 *   - every page carries the suspended banner (Contact support); a billing manager of an academy
 *     suspended for an unpaid renewal gets the way out instead (A: Pay the overdue invoice);
 *   - `/` is the suspended home: what stays open for child safety, what is paused, why;
 *   - the safety screens (registers, check-in, the desk, visitors, emergency, safeguarding,
 *     incidents, medical, consents, access log) work under the banner (D, E);
 *   - safety settings are closed; the rules already set keep working (F);
 *   - every other page is paused (B), with Go to child safety and Contact support.
 *
 * Why and whether the caller can pay come from the server (`GET /tenancy/suspension`, billing
 * facts for billing managers only); nothing here opens a call the server refuses. The header's
 * academy switcher and account menu stay available (sign out is there).
 */
export function SuspendedGate({ children }: { children: ReactNode }) {
  const { me } = useConsoleSession();
  const { pathname } = useLocation();
  if (!me?.academySuspended) return children;
  const academy = me.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant.name ?? "";
  const view = suspendedView(pathname);
  return (
    <div className="space-y-5">
      <SuspendedBanner academy={academy} />
      {view === "home" ? (
        <SuspendedHome academy={academy} />
      ) : view === "safety" ? (
        children
      ) : view === "safety-settings" ? (
        <SafetySettingsClosed />
      ) : (
        <PausedPage />
      )}
    </div>
  );
}

/**
 * The banner on every page while suspended. A billing manager of an academy suspended for an
 * unpaid renewal sees the way out (A); everyone else sees who can help.
 */
function SuspendedBanner({ academy }: { academy: string }) {
  const t = useT();
  const why = useAcademySuspension(true);
  const portal = useAcademyBillingPortal();
  const pay = async () => {
    try {
      const r = await portal.mutateAsync({ returnUrl: flowReturnUrl("/") });
      window.location.assign(r.url);
    } catch (e) {
      notify.apiError(e);
    }
  };
  if (why.data?.canPay)
    return (
      <Notice
        actions={
          <Button
            isPending={portal.isPending}
            size="sm"
            variant="primary"
            onPress={() => void pay()}
          >
            {t("console.care.suspended.action.pay")}
            <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
          </Button>
        }
        data-testid="suspended-banner"
        icon={Lock}
        kind="danger"
        role="status"
        title={t("console.care.suspended.banner.unpaidTitle", { academy })}
      >
        {t("console.care.suspended.banner.unpaidBody")}
      </Notice>
    );
  return (
    <Notice
      actions={
        <Button size="sm" variant="ghost" onPress={contactSupport}>
          {t("console.care.suspended.action.contactSupport")}
          <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
        </Button>
      }
      data-testid="suspended-banner"
      icon={Lock}
      kind="danger"
      role="status"
      title={t("console.care.suspended.banner.title", { academy })}
    >
      {t("console.care.suspended.banner.body")}
    </Notice>
  );
}

/** A page that is paused while the academy is suspended (B). */
function PausedPage() {
  const t = useT();
  const navigate = useNavigate();
  return (
    <StatePage
      actions={
        <>
          <Button variant="secondary" onPress={() => void navigate("/")}>
            {t("console.care.suspended.action.toSafety")}
          </Button>
          <Button variant="ghost" onPress={contactSupport}>
            {t("console.care.suspended.action.contactSupport")}
            <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
          </Button>
        </>
      }
      body={t("console.care.suspended.paused.pageBody")}
      illustration="primer-biometric"
      testId="suspended-paused-page"
      title={t("console.care.suspended.paused.pageTitle")}
    />
  );
}

/** Safety settings stay closed; the rules already set keep working at the gate and the desk (F). */
function SafetySettingsClosed() {
  const t = useT();
  const navigate = useNavigate();
  return (
    <section
      aria-labelledby="suspended-settings-title"
      className="max-w-xl space-y-3 rounded-surface border border-separator bg-surface p-5"
      data-testid="suspended-safety-settings"
    >
      <h2 className="type-h4 flex items-center gap-2" id="suspended-settings-title">
        <Lock aria-hidden className="size-4" />
        {t("console.care.suspended.settings.title")}
      </h2>
      <p className="type-small text-muted">{t("console.care.suspended.settings.body")}</p>
      <Button size="sm" variant="secondary" onPress={() => void navigate("/front-desk")}>
        {t("console.care.suspended.action.backToPickup")}
      </Button>
    </section>
  );
}
