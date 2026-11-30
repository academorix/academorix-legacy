import type { RequestRow, RequestStatus } from "@academorix/oversight-api";
import { Check, CircleMinus, Clock, Eye, EyeSlash, Xmark } from "@gravity-ui/icons";
import type { ComponentType, SVGProps } from "react";

import { StatusChip } from "@/components/kit-console/status-chip";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * What the requests list, a request's page, its drawer and the shared view have in common
 * (design canvas, boards CcRequests, CcRequestNew, CcRequestView): the status chip (an icon and
 * a word), and the words of a record's kind, scope and reason. A request never holds a child's
 * name, so nothing here can print one.
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
type Tone = "success" | "warning" | "danger" | "accent" | "default";

const STATUS: Record<RequestStatus, { tone: Tone; icon: Icon }> = {
  awaiting_approval: { tone: "warning", icon: Clock },
  awaiting_academy: { tone: "accent", icon: Clock },
  shared: { tone: "success", icon: Eye },
  refused: { tone: "danger", icon: Xmark },
  declined: { tone: "danger", icon: CircleMinus },
  ended: { tone: "default", icon: EyeSlash },
  closed: { tone: "default", icon: Check },
};

export function RequestStatusChip({ status, size }: { status: RequestStatus; size?: "sm" | "lg" }) {
  const { t } = useI18n();
  return (
    <StatusChip
      icon={STATUS[status].icon}
      label={t(`oversight.requests.status.${status}`)}
      size={size}
      tone={STATUS[status].tone}
    />
  );
}

type Wording = Pick<
  RequestRow,
  "recordKind" | "scope" | "reasonText" | "reason" | "includeIdentity"
>;

export function useRequestWords() {
  const { t } = useI18n();
  const { date, time } = useFmt();
  const sentence = useTextRef();
  return {
    kind: (kind: RequestRow["recordKind"]) => t(`oversight.requests.kind.${kind}`),
    /** "One record · incident of 6 Nov 2026": the scope's kind, then what it names. */
    scope: (r: Wording) =>
      [
        t(`oversight.requests.scope.${r.scope.kind}`),
        r.scope.text
          ? sentence("oversight.requestScope.", r.scope.text, { time: "" }).trim()
          : (r.scope.recordRef ?? ""),
        r.scope.kind === "date" && r.scope.date ? date(r.scope.date) : "",
      ]
        .filter(Boolean)
        .join(" · "),
    /** The reason as the academy reads it: the sample world's sentence or the official's words. */
    reason: (r: Wording) =>
      r.reasonText ? sentence("oversight.requestReason.", r.reasonText) : (r.reason ?? ""),
    when: (iso: string) => t("oversight.requests.when", { date: date(iso), time: time(iso) }),
  };
}
