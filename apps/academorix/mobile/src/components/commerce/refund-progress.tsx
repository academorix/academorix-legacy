import type { RefundView } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { Check, CircleDashed, Clock, X, type LucideIcon } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Card } from "@/src/components/ui/section";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

import { KeyValue } from "./rows";
import { refundSteps, showVatReturned, type Step, type StepState } from "./refund-steps-model";
import { REFUND_DESTINATION_KEY, REFUND_STATUS } from "./labels";

const STEP_KEY: Record<Step["id"], AcademorixMessageKey> = {
  requested: "mobile.refund.step.requested",
  approved: "mobile.refund.step.approved",
  sent: "mobile.refund.step.sent",
};

const STATE_WORD: Record<StepState, AcademorixMessageKey> = {
  done: "mobile.commerce.orderTimeline.state.done",
  current: "mobile.commerce.orderTimeline.state.current",
  upcoming: "mobile.commerce.orderTimeline.state.upcoming",
  stopped: "mobile.refund.step.stopped",
};

const GLYPH: Record<
  StepState,
  {
    icon: LucideIcon;
    colour:
      | "success-soft-foreground"
      | "muted"
      | "danger-soft-foreground"
      | "warning-soft-foreground";
  }
> = {
  done: { icon: Check, colour: "success-soft-foreground" },
  current: { icon: Clock, colour: "warning-soft-foreground" },
  upcoming: { icon: CircleDashed, colour: "muted" },
  stopped: { icon: X, colour: "danger-soft-foreground" },
};

/**
 * One refund request with its three steps and, once the academy has issued the credit note, the
 * VAT returned. All money is integer minor units through `formatMoney`, never animated. Colour is
 * never the only signal: every step has an icon and a spoken state.
 */
export function RefundProgress({ refund: r }: { refund: RefundView }) {
  const { t } = useI18n();
  const st = REFUND_STATUS[r.status];
  return (
    <Card className="gap-3">
      <View className="flex-row items-start gap-3">
        <View className="flex-1 gap-0.5">
          <Text
            className="font-heading-semibold text-lg text-foreground"
            style={{ fontVariant: ["tabular-nums"] }}
          >
            {formatMoney(r.amount)}
          </Text>
          <Text className="font-body text-xs text-muted">
            {t(REFUND_DESTINATION_KEY[r.destination])}
          </Text>
        </View>
        {/* Processed but the academy still pays out by hand: not "Refunded" yet (commerce.ts). */}
        {r.status === "processed" && r.payout?.status === "pending" ? (
          <Pill label={t("mobile.refund.step.approved")} tone="warning" />
        ) : (
          <Pill label={t(st.labelKey)} tone={st.tone} />
        )}
      </View>
      <View className="gap-3">
        {refundSteps(r).map((s) => {
          const g = GLYPH[s.state];
          const label = s.stoppedKey ? t(s.stoppedKey) : t(STEP_KEY[s.id]);
          return (
            <View
              key={s.id}
              accessible
              accessibilityLabel={`${label}, ${t(STATE_WORD[s.state])}${s.at ? `, ${shortDate(s.at)}` : ""}`}
              className="flex-row items-center gap-3"
            >
              <View className="size-7 items-center justify-center rounded-full bg-surface-secondary">
                <Icon as={g.icon} size={14} color={g.colour} strokeWidth={2.5} />
              </View>
              <View className="flex-1">
                <Text
                  className={`font-body-semibold text-sm ${s.state === "upcoming" ? "text-muted" : "text-foreground"}`}
                >
                  {label}
                </Text>
                {s.noteKey ? (
                  <Text className="font-body text-xs text-muted">{t(s.noteKey)}</Text>
                ) : null}
              </View>
              {s.at ? (
                <Text
                  className="font-body text-sm text-muted"
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  {shortDate(s.at)}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>
      {showVatReturned(r) && r.creditNote ? (
        <KeyValue label={t("mobile.refund.vatReturned")} value={formatMoney(r.creditNote.tax)} />
      ) : null}
    </Card>
  );
}
