import type { ApprovalView } from "@academorix/api";
import { ShieldCheck } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useId } from "react";

import { formatTime } from "@/components/dashboard/datetime";
import { useI18n, useT } from "@/components/i18n/i18n";

import { toolKey } from "./tool-names";

/*
 * The approval card (apps/academorix/help/src/internal/standards/ui.md "Assistant answers"): a write the agent wants to make
 * on the person's behalf (book, cancel). Everything on it was built by the server — the title,
 * the lines, the amount (integer minor units, shown with the money formatter) — never by the
 * model, and the token it carries is checked inside the write itself (single use, bound to these
 * arguments and this turn, 15 minutes). Only the person's press on Approve sends the approval;
 * nothing else in the panel can. No haptics on the web.
 *
 * Approve / Edit / Cancel (plan ai-full-scope §4): Edit cancels the token (a deny, so it can never
 * be used) and opens the owning flow the server named (`approval.edit.console`) for the person to
 * finish and submit there themselves. No console flow = no Edit.
 */
export function ApprovalCard({
  approval,
  onPress,
  onEdit,
}: {
  approval: ApprovalView;
  onPress: (press: "approve" | "deny") => void;
  /** Deny the token, then open `approval.edit.console`. */
  onEdit?: (to: string) => void;
}) {
  const t = useT();
  const { format } = useI18n();
  const id = useId();
  const p = approval.preview;
  const sending = approval.pending;
  return (
    <section
      aria-busy={sending !== null || undefined}
      aria-describedby={`${id}-note`}
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-3 rounded-surface border border-separator bg-surface p-3"
      data-testid="assistant-approval"
    >
      <div className="flex items-start gap-2">
        <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-mark" />
        <div className="min-w-0">
          <p className="type-label m-0 text-muted">
            {t("console.assistant.approval.label")} · {t(toolKey(approval.tool))}
          </p>
          <h4 className="type-body m-0 font-semibold" id={`${id}-title`}>
            {p.title}
          </h4>
        </div>
      </div>
      {p.lines.length ? (
        <ul className="type-small m-0 flex list-disc flex-col gap-1 ps-5">
          {p.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      ) : null}
      {p.amount ? (
        <p className="m-0 flex items-baseline justify-between gap-3">
          <span className="type-small text-muted">{t("console.assistant.approval.amount")}</span>
          <span className="type-h3 tabular-nums">{format.money(p.amount)}</span>
        </p>
      ) : null}
      <p className="type-small m-0 text-muted" id={`${id}-note`}>
        {t("console.assistant.approval.note")}{" "}
        {t("console.assistant.approval.expires", { time: formatTime(approval.expiresAt) })}
      </p>
      {approval.error ? (
        <p className="type-small m-0 text-danger" role="alert">
          {approval.error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          className="min-h-11 sm:min-h-9"
          isDisabled={sending !== null}
          isPending={sending === "approve"}
          size="sm"
          onPress={() => onPress("approve")}
        >
          {t("console.assistant.approval.approve")}
        </Button>
        {approval.edit?.console && onEdit ? (
          <Button
            className="min-h-11 sm:min-h-9"
            data-testid="assistant-approval-edit"
            isDisabled={sending !== null}
            size="sm"
            variant="secondary"
            onPress={() => onEdit(approval.edit!.console!)}
          >
            {t("console.assistant.approval.edit")}
          </Button>
        ) : null}
        <Button
          className="min-h-11 sm:min-h-9"
          isDisabled={sending !== null}
          isPending={sending === "deny"}
          size="sm"
          variant="tertiary"
          onPress={() => onPress("deny")}
        >
          {t("console.assistant.approval.cancel")}
        </Button>
      </div>
    </section>
  );
}
