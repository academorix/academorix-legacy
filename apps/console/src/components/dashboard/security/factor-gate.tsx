import { useMySecurity } from "@academorix/api/react";
import { ShieldCheck } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import type { ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";

import { Notice } from "@/components/platform/notice";
import type { StripRead } from "@/components/platform/shell/strip-model";
import {
  StripHold,
  StripWords,
  useStripShape,
  type BannerRead,
} from "@/components/platform/shell/strip-pending";
import { useI18n } from "@/lib/i18n";

/*
 * The academy's second-factor policy in the console (BL 3.1). The server decides
 * (`GET /identity/me/security`); nothing is recomputed here:
 *   - required, not enrolled, inside the grace period → a banner with "Set up now";
 *   - required, not enrolled, grace over (`enrolmentDue`) → every page sends the person to
 *     Sign-in & security (/me/security, spec 044's enrolment flows) until they enrol. The
 *     server has already removed their academy access (identity/factor-enforcement.ts);
 *   - an owner or admin reset their second step (`resetSetupUntil`, ACA-2767) → the same: the
 *     server answers `enrolmentDue` while the reset's 7-day window is open (and removes academy
 *     access), so their next sign-in goes to set-up first in every app.
 * ACA-2764: "enrolled" means a passkey or an app AND unused backup codes (`backupCodesNeeded`
 * from the server); a factor with no codes left is sent to the page's backup-codes card.
 */

export const SECURITY_PATH = "/me/security";

const enrolled = (s: { passkeys: number; totp: boolean; backupCodesNeeded?: boolean }) =>
  (s.passkeys > 0 || s.totp) && s.backupCodesNeeded !== true;

/** Redirects to /me/security while enrolment is due; renders `children` otherwise. */
export function FactorGate({ children }: { children: ReactNode }) {
  const s = useMySecurity().data;
  const { pathname } = useLocation();
  if (s && (s.enrolmentDue || s.resetSetupUntil) && !enrolled(s) && pathname !== SECURITY_PATH)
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

/** A date of a usual length: it sizes the pending banner's line, never shown. */
const SIZER_DATE = new Date(Date.UTC(2026, 8, 28));

/**
 * The grace-period nudge in the app strip. In the slot (`slotted`) it keeps its box from the first
 * paint (`strip-pending.tsx`).
 */
export function FactorBanner({ slotted = false }: { slotted?: boolean }) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const q = useMySecurity();
  const s = q.data;
  const read: BannerRead =
    q.status === "pending" ? "pending" : s && factorBannerDue(s, pathname) ? "show" : "hide";
  const shape = useStripShape(slotted, read);
  if (shape === "none") return null;
  const date = (iso: Date) => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(iso);
  if (shape === "show" && s?.graceEndsAt)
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
        {t("auth.security.requiredBy", { date: date(new Date(s.graceEndsAt)) })}
      </Notice>
    );
  return (
    <StripHold shape={shape === "kept" ? "kept" : "pending"}>
      <Notice
        actions={
          <Button size="sm" variant="primary">
            {t("auth.security.setUpNow")}
          </Button>
        }
        icon={ShieldCheck}
        kind="warning"
        layout="banner"
      >
        <StripWords>{t("auth.security.requiredBy", { date: date(SIZER_DATE) })}</StripWords>
      </Notice>
    </StripHold>
  );
}
