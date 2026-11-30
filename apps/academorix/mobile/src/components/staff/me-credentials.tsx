import type { StaffExpiry, StaffExpiryStatus } from "@academorix/api";
import { BadgeCheck, ShieldCheck } from "lucide-react-native";
import { View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

const STATUS_LABEL: Record<StaffExpiryStatus, AcademorixMessageKey> = {
  valid: "console.staff.file.expiry.valid",
  expiring: "console.staff.file.expiry.expiring",
  expired: "console.staff.file.expiry.expired",
  none: "console.staff.file.expiry.none",
};
const STATUS_TONE: Record<StaffExpiryStatus, Tone> = {
  valid: "success",
  expiring: "warning",
  expired: "danger",
  none: "neutral",
};

/**
 * "Your credentials" (board MobileStaffMe frame 7): the licences, checks and papers with an
 * expiry date, soonest first, each with its date in words and a status chip (an icon and a word,
 * never colour alone). Names and dates only: no document number, no scan.
 *
 * Props-driven and not mounted anywhere yet: the server's staff file (the `expiries` list) is
 * behind `payroll.view`, and the front desk's credential list is for access bands, so the member
 * has no read of their own. See the item's serverGaps.
 */
export function MeCredentials({
  expiries,
  index = 0,
}: {
  expiries: readonly StaffExpiry[];
  /** Position in the screen's arrival order. */
  index?: number;
}) {
  const { t } = useI18n();
  const sorted = [...expiries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return (
    <Rise index={index}>
      <Section title={t("mobile.staff.me.credentials.title")}>
        {sorted.length === 0 ? (
          <Empty
            testID="staffMe.credentials.empty"
            compact
            icon={ShieldCheck}
            title={t("console.staff.overview.noExpiries")}
          />
        ) : (
          <View className="gap-3" testID="staffMe.credentials">
            {sorted.map((c) => (
              <StripeRow
                key={`${c.source}:${c.id}`}
                testID={`staffMe.credentials.row.${c.id}`}
                stripe={false}
                title={c.label}
                subtitle={t("mobile.staff.me.credentials.expiresOn", { date: shortDate(c.date) })}
                accessibilityLabel={t("mobile.staff.me.credentials.rowLabel", {
                  label: c.label,
                  status: t(STATUS_LABEL[c.status]),
                  date: shortDate(c.date),
                })}
                leading={
                  <View className="size-9 items-center justify-center rounded-full bg-surface-secondary">
                    <Icon as={BadgeCheck} size={18} color="muted" />
                  </View>
                }
                trailing={<Pill label={t(STATUS_LABEL[c.status])} tone={STATUS_TONE[c.status]} />}
              />
            ))}
          </View>
        )}
      </Section>
    </Rise>
  );
}
