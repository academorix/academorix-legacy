import { useMySecurity } from "@academorix/api/react";
import { router, usePathname } from "expo-router";
import { ShieldCheck, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/ui/icon";
import { useI18n } from "@/lib/i18n";
import { passkeysSupported } from "@/lib/passkey";
import { PERSONAS } from "@/lib/persona";
import { useSession } from "@/lib/session";

/*
 * The academy's second-factor rule, inside its grace period (BL 3.1, `GET /identity/me/security`
 * → requirement "required", not enrolled, `graceEndsAt` ahead): a banner over the persona's home
 * with "Set up now" (a passkey where the phone can hold one, else two-step). Nothing is blocked
 * yet; after the grace period `app/security/required.tsx` takes over. "Later" hides it for this
 * run of the app. Only on the home tabs, so it never sits over a sheet or a flow.
 */
export function FactorGraceBanner() {
  const { t, locale } = useI18n();
  const insets = useSafeAreaInsets();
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
    <View
      testID="factorGrace.banner"
      accessibilityRole="summary"
      className="flex-row items-center gap-3 bg-warning-soft px-4 pb-3"
      style={{ paddingTop: insets.top + 8 }}
    >
      <Icon as={ShieldCheck} size={20} color="warning-soft-foreground" />
      <Text className="flex-1 font-body text-sm leading-5 text-warning-soft-foreground">
        {t("auth.security.requiredBy", { date })}
      </Text>
      <Pressable
        testID="factorGrace.setUp"
        accessibilityRole="button"
        accessibilityLabel={t("mobile.security.grace.setUp")}
        className="min-h-11 justify-center rounded-md px-2"
        hitSlop={6}
        onPress={() => router.push(target)}
      >
        <Text className="font-body-semibold text-sm text-warning-soft-foreground underline">
          {t("mobile.security.grace.setUp")}
        </Text>
      </Pressable>
      <Pressable
        testID="factorGrace.later"
        accessibilityRole="button"
        accessibilityLabel={t("mobile.passkeyNudge.later")}
        className="size-11 items-center justify-center"
        onPress={() => setHidden(true)}
      >
        <Icon as={X} size={18} color="warning-soft-foreground" />
      </Pressable>
    </View>
  );
}
