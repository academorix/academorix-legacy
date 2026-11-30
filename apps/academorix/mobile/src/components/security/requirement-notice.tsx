import { useMySecurity } from "@academorix/api/react";
import { ShieldCheck } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * The active academy's second-factor rule for this member (spec 044, 7.3), from
 * `GET /identity/me/security`: by when to enrol, that it's overdue, or that they're covered.
 * Nothing renders when the academy asks for nothing.
 */
export function RequirementNotice() {
  const { t, locale } = useI18n();
  const s = useMySecurity().data;
  if (!s || s.requirement !== "required") return null;
  const enrolled = s.passkeys > 0 || s.totp;
  const date = s.graceEndsAt
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(s.graceEndsAt))
    : "";
  const text = enrolled
    ? t("auth.security.requiredMet")
    : s.enrolmentDue
      ? t("auth.security.requiredNow")
      : t("auth.security.requiredBy", { date });
  return (
    <View
      accessibilityLiveRegion="polite"
      className={`flex-row gap-3 rounded-md p-4 ${enrolled ? "bg-surface-secondary" : "bg-warning-soft"}`}
    >
      <Icon
        as={ShieldCheck}
        size={20}
        color={enrolled ? "success-soft-foreground" : "warning-soft-foreground"}
      />
      <Text className="flex-1 font-body text-sm leading-5 text-foreground">{text}</Text>
    </View>
  );
}
