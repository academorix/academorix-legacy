import type { MaskedBank, StaffPayslipSummary } from "@academorix/api";
import type { PayRunStatus } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import { Landmark, ReceiptText } from "lucide-react-native";
import { Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

const STATUS_LABEL: Record<PayRunStatus, AcademorixMessageKey> = {
  draft: "console.finance.ops.payRunStatus.draft",
  approved: "console.finance.ops.payRunStatus.approved",
  exported: "console.finance.ops.payRunStatus.exported",
  paid: "console.finance.ops.payRunStatus.paid",
};
const STATUS_TONE: Record<PayRunStatus, Tone> = {
  draft: "neutral",
  approved: "info",
  exported: "info",
  paid: "success",
};

/**
 * "Your payslips" (board MobileStaffMe frame 16, pay half): one row per pay run the member was in,
 * newest first, with the period, the net amount and the run's status as a word, and the bank
 * account the pay goes to, masked as the server returns it (`ibanMasked`; the full number never
 * reaches the phone). Money is integer minor units through `formatMoney` and never animates.
 *
 * Props-driven and not mounted anywhere yet: the server has no self-service payslip read (the
 * staff file is behind `payroll.view`), so nothing here has data to show. See the item's serverGaps.
 */
export function MePayslips({
  payslips,
  bank,
  index = 0,
}: {
  payslips: readonly StaffPayslipSummary[];
  bank: MaskedBank | null;
  /** Position in the screen's arrival order. */
  index?: number;
}) {
  const { t } = useI18n();
  return (
    <Rise index={index}>
      <Section title={t("mobile.staff.me.pay.title")}>
        <View className="gap-3" testID="staffMe.pay">
          {bank ? (
            <View
              testID="staffMe.pay.bank"
              accessible
              accessibilityLabel={t("mobile.staff.me.pay.bankA11y", {
                bank: bank.bankName,
                account: bank.ibanMasked,
              })}
              className="flex-row items-center gap-3 rounded-lg border border-border bg-surface p-3"
            >
              <View className="size-9 items-center justify-center rounded-full bg-surface-secondary">
                <Icon as={Landmark} size={18} color="muted" />
              </View>
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="font-body-semibold text-base text-foreground" numberOfLines={1}>
                  {bank.bankName}
                </Text>
                {/* An account number is Latin characters left to right in every language. */}
                <Text
                  className="font-body text-sm text-muted"
                  style={{
                    writingDirection: "ltr",
                    textAlign: "left",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {bank.ibanMasked}
                </Text>
                <Text className="font-body text-xs text-muted">
                  {t("mobile.staff.me.pay.bankMasked")}
                </Text>
              </View>
            </View>
          ) : null}
          {payslips.length === 0 ? (
            <Empty
              testID="staffMe.pay.empty"
              compact
              icon={ReceiptText}
              title={t("mobile.staff.me.pay.empty")}
              description={t("mobile.staff.me.pay.emptyBody")}
            />
          ) : (
            payslips.map((p) => {
              const period = t("mobile.staff.me.pay.period", {
                start: shortDate(p.period.start),
                end: shortDate(p.period.end),
              });
              return (
                <StripeRow
                  key={p.runId}
                  testID={`staffMe.pay.row.${p.runId}`}
                  stripe={false}
                  title={period}
                  subtitle={t("mobile.staff.me.pay.line", {
                    gross: formatMoney(p.gross),
                    deductions: formatMoney(p.deductions),
                  })}
                  subtitleLines={2}
                  accessibilityLabel={t("mobile.staff.me.pay.rowLabel", {
                    period,
                    net: formatMoney(p.net),
                    status: t(STATUS_LABEL[p.status]),
                  })}
                  trailing={
                    <View className="items-end gap-1">
                      <Text
                        className="font-body-semibold text-base text-foreground"
                        style={{ fontVariant: ["tabular-nums"] }}
                      >
                        {formatMoney(p.net)}
                      </Text>
                      <Pill label={t(STATUS_LABEL[p.status])} tone={STATUS_TONE[p.status]} />
                    </View>
                  }
                />
              );
            })
          )}
        </View>
      </Section>
    </Rise>
  );
}
