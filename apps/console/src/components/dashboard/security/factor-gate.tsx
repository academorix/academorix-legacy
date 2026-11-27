import { useMySecurity } from "@academorix/api/react";
import { ShieldCheck } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import type { ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";

import { Notice } from "@/components/platform/notice";
import type { StripRead } from "@/components/platform/shell/strip-model";
import { useI18n } from "@/lib/i18n";

/*
 * The academy's second-factor policy in the console (BL 3.1). The server decides
 * (`GET /identity/me/security`); nothing is recomputed here:
 *   - required, not enrolled, inside the grace period → a banner with "Set up now";
 *   - required, not enrolled, grace over (`enrolmentDue`) → every page sends the person to
 *     Sign-in & security (/me/security, spec 044's enrolment flows) until they enrol. The
 *     server has already removed their academy access (identity/factor-enforcement.ts).
 */

export const SECURITY_PATH = "/me/security";

const enrolled = (s: { passkeys: number; totp: boolean }) => s.passkeys > 0 || s.totp;

/** Redirects to /me/security while enrolment is due; renders `children` otherwise. */
export function FactorGate({ children }: { children: ReactNode }) {
  const s = useMySecurity().data;
  const { pathname } = useLocation();
  if (s?.enrolmentDue && !enrolled(s) && pathname !== SECURITY_PATH)
    return <Navigate replace to={SECURITY_PATH} />;
  return children;
}

type MySecurity = NonNullable<ReturnType<typeof useMySecurity>["data"]>;

/** The grace-period nudge is due: required, not enrolled, grace still running; not on the page itself. */
export function factorBannerDue(s: MySecurity, pathname: string): boolean {
  if (s.requirement !== "required" || enrolled(s) || s.enrolmentDue || !s.graceEndsAt) return false;
  return pathname !== SECURITY_PATH; // the page shows its own notice
}

/** The app strip's read (`platform/shell/strip-model.ts`). */
export function useFactorStripRead(): StripRead {
  const q = useMySecurity();
  const { pathname } = useLocation();
  return {
    settled: q.status !== "pending",
    show: q.data ? factorBannerDue(q.data, pathname) : false,
  };
}

/** The grace-period nudge in the app strip. */
export function FactorBanner() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const s = useMySecurity().data;
  if (!s?.graceEndsAt || !factorBannerDue(s, pathname)) return null;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
    new Date(s.graceEndsAt),
  );
  return (
    <Notice
      actions={
        <Button size="sm" variant="primary" onPress={() => void navigate(SECURITY_PATH)}>
          {t("auth.security.setUpNow")}
        </Button>
      }
      data-testid="factor-grace-banner"
      icon={ShieldCheck}
      kind="warning"
      layout="banner"
    >
      {t("auth.security.requiredBy", { date })}
    </Notice>
  );
}
