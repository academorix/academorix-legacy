import { useMySecurity } from "@academorix/api/react";
import { router, usePathname } from "expo-router";
import { ShieldCheck } from "lucide-react-native";
import { useEffect, useState } from "react";

import { BannerBar } from "@/src/components/ui/banner-bar";
import { useI18n } from "@/src/components/i18n/i18n";
import { passkeysSupported } from "@/src/functions/passkey.function";
import { PERSONAS } from "@/src/functions/persona.function";
import { useSession } from "@/src/components/session/session";

/*
 * The academy's second-factor rule, inside its grace period (BL 3.1, `GET /identity/me/security`
 * → requirement "required", not enrolled, `graceEndsAt` ahead): a banner over the persona's home
 * with "Set up now" (a passkey where the phone can hold one, else two-step). Nothing is blocked
 * yet; after the grace period `src/app/security/required.tsx` takes over. "Later" hides it for this
 * run of the app. Only on the home tabs, so it never sits over a sheet or a flow.
 */
export function FactorGraceBanner() {
  const { t, locale } = useI18n();
  const { persona } = useSession();
  const pathname = usePathname();
  const [hidden, setHidden] = useState(false);
  const s = useMySecurity(!!persona).data;
  const home = persona ? PERSONAS[persona].root : null;
  const atHome = !!home && pathname.startsWith(home);
  const overdue = !!s?.enrolmentDue && s.passkeys === 0 && !s.totp;
  // The grace period ended while the app was open: no academy data until enrolment.
  useEffect(() => {
    if (atHome && overdue) router.replace("/security/required");
  }, [atHome, overdue]);
  if (hidden || !atHome) return null;
  if (!s || s.requirement !== "required" || s.enrolmentDue || !s.graceEndsAt) return null;
  if (s.passkeys > 0 || s.totp) return null;

  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
    new Date(s.graceEndsAt),
  );
  const target =
    s.accepted.includes("passkey") && passkeysSupported()
      ? "/security/passkeys"
      : "/security/two-factor";
  return (
    <BannerBar
      tone="warning"
      icon={ShieldCheck}
      testID="factorGrace.banner"
      actionLabel={t("mobile.security.grace.setUp")}
      actionTestID="factorGrace.setUp"
      onAction={() => router.push(target)}
      dismissLabel={t("mobile.passkeyNudge.later")}
      dismissTestID="factorGrace.later"
      onDismiss={() => setHidden(true)}
    >
      {t("auth.security.requiredBy", { date })}
    </BannerBar>
  );
}
