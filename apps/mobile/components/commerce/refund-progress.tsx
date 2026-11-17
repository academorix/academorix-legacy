import type { RefundView } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { Check, CircleDashed, Clock, X, type LucideIcon } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card } from "@/components/ui/section";
import { shortDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

import { KeyValue } from "./rows";
import { REFUND_DESTINATION_KEY, REFUND_STATUS } from "./labels";

type StepState = "done" | "current" | "upcoming" | "stopped";

interface Step {
  id: "requested" | "approved" | "sent";
  state: StepState;
  at: string | null;
  /** Words under the step when the server has something to say (a manual payout). */
  noteKey?: AcademorixMessageKey;
  /** The label when it is not the step's own word (declined, failed). */
  stoppedKey?: AcademorixMessageKey;
}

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
 * The three steps of a refund from what the family read returns: requested (always done), approved
 * (the academy's decision: `decidedAt`, or declined) and sent (`processed`; for a cash or transfer
 * refund the academy pays out by hand, so it is "sent" only once `payout.status` is `paid`).
 */
export function refundSteps(r: RefundView): Step[] {
  const declined = r.status === "rejected";
  const approved = !declined && (r.decidedAt !== null || r.status !== "pending_approval");
  const processed = r.status === "processed";
  const payoutWaiting = processed && r.payout?.status === "pending";
  return [
    { id: "requested", state: "done", at: r.requestedAt },
    declined
      ? {
          id: "approved",
          state: "stopped",
          at: r.decidedAt,
          stoppedKey: "mobile.labels.state.declined",
        }
      : { id: "approved", state: approved ? "done" : "current", at: approved ? r.decidedAt : null },
    declined
      ? { id: "sent", state: "upcoming", at: null }
      : r.status === "failed"
        ? { id: "sent", state: "stopped", at: null, stoppedKey: "mobile.labels.refund.failed" }
        : processed && !payoutWaiting
          ? { id: "sent", state: "done", at: r.payout?.paidOutAt ?? r.processedAt }
          : {
              id: "sent",
              state: payoutWaiting ? "current" : "upcoming",
              at: null,
              ...(payoutWaiting ? { noteKey: "mobile.refund.step.payout" as const } : {}),
            },
  ];
}

/**
 * One refund request with its three steps and, once the academy has issued the credit note, the
 * VAT returned. All money is integer minor units through `formatMoney`, never animated. Colour is
 * never the only signal: every step has an icon and a spoken state.
 */
export function RefundProgress({ refund: r }: { refund: RefundView }) {
  const { t } = useI18n();
  const st = REFUND_STATUS[r.status];
  const vat = r.creditNote?.tax;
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
      {vat && vat.amountMinor > 0 ? (
        <KeyValue label={t("mobile.refund.vatReturned")} value={formatMoney(vat)} />
      ) : null}
    </Card>
  );
}
