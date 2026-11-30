import type { EvidenceRow, EvidenceStatus, EvidenceValue } from "@academorix/oversight-api";
import {
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  CircleXmark,
  Clock,
  PersonWorker,
  ShieldCheck,
} from "@gravity-ui/icons";
import type { ComponentType, SVGProps } from "react";

import { Ltr } from "@/components/case-kit/case-kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * Words and marks the evidence screens share (design canvas, boards CcEvidenceQueue and
 * CcEvidenceReview): an item's status, how long it has waited, and a value the academy entered
 * as the server sent it (a reference is only ever its last four characters).
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const STATUS: Record<
  EvidenceStatus,
  { tone: "success" | "warning" | "danger" | "accent" | "default"; icon: Icon }
> = {
  waiting: { tone: "default", icon: Clock },
  escalated: { tone: "accent", icon: PersonWorker },
  approved: { tone: "success", icon: CircleCheck },
  asked_again: { tone: "warning", icon: CircleInfo },
  rejected: { tone: "danger", icon: CircleXmark },
  returned_unread: { tone: "danger", icon: CircleExclamation },
};

export function EvidenceStatusChip({
  row,
  targetDays,
}: {
  row: Pick<EvidenceRow, "status" | "overTarget">;
  /** The target for a decision: an item over it says so in place of "Waiting". */
  targetDays?: number;
}) {
  const { t } = useI18n();
  if (row.status === "waiting" && row.overTarget && targetDays !== undefined)
    return (
      <StatusChip
        icon={CircleExclamation}
        label={t("oversight.evidence.overTarget", { days: targetDays })}
        tone="warning"
      />
    );
  return (
    <StatusChip
      icon={STATUS[row.status].icon}
      label={t(`oversight.evidence.status.${row.status}`)}
      tone={STATUS[row.status].tone}
    />
  );
}

/** A safety standard: it goes first among items that wait the same time. */
export function SafetyChip() {
  const { t } = useI18n();
  return <StatusChip icon={ShieldCheck} label={t("oversight.evidence.safety")} tone="warning" />;
}

/** "4 days", "2 days 6 h", "6 h": how long an item has waited, by the server's clock. */
export function useWaitWords() {
  const { t } = useI18n();
  return (minutes: number) => {
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    if (days >= 1 && hours === 0) return t("oversight.evidence.wait.days", { days });
    if (days >= 1) return t("oversight.evidence.wait.daysHours", { days, hours });
    if (hours >= 1) return t("oversight.evidence.wait.hours", { hours });
    return t("oversight.evidence.wait.minutes", { minutes: Math.max(0, minutes) });
  };
}

export function EvidenceValueText({ value }: { value: EvidenceValue }) {
  const { t, text, format } = useI18n();
  const { date, time } = useFmt();
  const sentence = useTextRef();
  switch (value.kind) {
    case "text":
      return <>{sentence("oversight.evidence.", value.text)}</>;
    case "name":
      return <>{text(value.name)}</>;
    case "masked":
      return (
        <>
          {t("oversight.evidence.ending")} <Ltr>{value.last4}</Ltr>
        </>
      );
    case "reference":
      return <Ltr>{value.ref}</Ltr>;
    case "date":
      return <>{date(value.date)}</>;
    case "instant":
      return (
        <>
          {date(value.at.slice(0, 10))} <span dir="ltr">{time(value.at)}</span>
        </>
      );
    case "period":
      return <>{t("oversight.evidence.period", { from: date(value.from), to: date(value.to) })}</>;
    case "money":
      return <Ltr>{format.money({ amountMinor: value.minor, currency: value.currency })}</Ltr>;
  }
}
