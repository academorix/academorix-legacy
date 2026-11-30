import type { AiFeedbackGroup, AiFeedbackSample } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useAiOperatorFeedback } from "@academorix/api/react";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { useState } from "react";

import { ListScreen } from "@/components/list-screen/list-screen";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { useI18n } from "@/components/i18n/i18n";
import { Choice, Section } from "@/components/ui";

type I18n = ReturnType<typeof useI18n>;

/** The feedback grid's columns. A module-level function, not a component's local: its cells are not components defined during render. */
function feedbackColumns({
  t,
  format,
}: Pick<I18n, "t" | "format">): DataGridColumn<AiFeedbackGroup>[] {
  const n = (v: number) => <span className="tabular-nums">{format.number(v)}</span>;

  return [
    {
      id: "capability",
      header: t("ops.ai.feedback.col.capability"),
      isRowHeader: true,
      cell: (g) => <code dir="ltr">{g.capability}</code>,
    },
    {
      id: "model",
      header: t("ops.ai.feedback.col.model"),
      cell: (g) => (
        <div className="min-w-0">
          <code className="block truncate" dir="ltr">
            {g.model}
          </code>
          <span className="text-xs text-muted" dir="ltr">
            {g.priceVersion ?? t("ops.ai.feedback.noPriceVersion")}
          </span>
        </div>
      ),
    },
    {
      id: "drafts",
      header: t("ops.ai.feedback.col.drafts"),
      align: "end",
      cell: (g) => n(g.drafts),
    },
    { id: "held", header: t("ops.ai.feedback.col.held"), align: "end", cell: (g) => n(g.held) },
    { id: "up", header: t("ops.ai.feedback.col.up"), align: "end", cell: (g) => n(g.up) },
    { id: "down", header: t("ops.ai.feedback.col.down"), align: "end", cell: (g) => n(g.down) },
    {
      id: "wrong",
      header: t("ops.ai.feedback.col.wrong"),
      align: "end",
      cell: (g) => n(g.reasons.wrong),
    },
    {
      id: "notNeeded",
      header: t("ops.ai.feedback.col.notNeeded"),
      align: "end",
      cell: (g) => n(g.reasons.notNeeded),
    },
    {
      id: "tone",
      header: t("ops.ai.feedback.col.tone"),
      align: "end",
      cell: (g) => n(g.reasons.tone),
    },
    {
      id: "share",
      header: t("ops.ai.feedback.col.downShare"),
      align: "end",
      cell: (g) =>
        g.up + g.down === 0 ? (
          "—"
        ) : (
          <span className="tabular-nums">
            {format.number(Math.round((g.down * 100) / (g.up + g.down)))}%
          </span>
        ),
    },
  ];
}

/*
 * AI feedback review (plan ai-full-scope §11; runbook apps/academorix/docs/src/internal/runbooks/ai-operator.md "Feedback
 * review"): per capability, model and price version, how many answers were rated useful and how
 * many down, by reason (wrong · not needed · tone), and how many drafts the checks held — counts
 * only, across academies. Draft text and the asker's note are never shown here: they appear only
 * inside a support session for one academy (spec 046), where each read is audited.
 */

type Days = "7" | "30" | "90";

const VERDICT: Record<string, AcademorixMessageKey> = {
  useful: "ops.ai.feedback.verdict.useful",
  wrong: "ops.ai.feedback.verdict.wrong",
  not_needed: "ops.ai.feedback.verdict.notNeeded",
  tone: "ops.ai.feedback.verdict.tone",
};

const rowId = (g: AiFeedbackGroup) => `${g.capability}|${g.model}|${g.priceVersion ?? ""}`;

export function AiFeedbackScreen() {
  const { t, format } = useI18n();
  const [days, setDays] = useState<Days>("30");
  const q = useAiOperatorFeedback(Number(days));

  const columns = feedbackColumns({ t, format });

  return (
    <ListScreen
      after={q.data && q.data.samples.length > 0 ? <Samples samples={q.data.samples} /> : null}
      description={t("ops.ai.feedback.desc")}
      emptyText={t("ops.ai.feedback.empty")}
      filters={
        <Choice<Days>
          label={t("ops.ai.feedback.days")}
          options={(["7", "30", "90"] as const).map((id) => ({
            id,
            label: t("ops.ai.feedback.daysOption", { count: Number(id) }),
          }))}
          value={days}
          onChange={setDays}
        />
      }
      isEmpty={(q.data?.groups.length ?? 0) === 0}
      notice={<p className="text-xs text-muted">{t("ops.ai.feedback.note")}</p>}
      query={q}
      title={t("ops.ai.feedback.title")}
    >
      <OpsGrid<AiFeedbackGroup>
        aria-label={t("ops.ai.feedback.title")}
        columns={columns}
        contentClassName="min-w-[960px]"
        data={[...(q.data?.groups ?? [])]}
        getRowId={rowId}
      />
    </ListScreen>
  );
}

/** Inside a support session only: the academy's rated-down drafts, newest first. */
function Samples({ samples }: { samples: readonly AiFeedbackSample[] }) {
  const { t, format } = useI18n();
  return (
    <Section title={t("ops.ai.feedback.samples")}>
      <ul className="space-y-3">
        {samples.map((s) => (
          <li
            key={`${s.draftId}:${s.createdAt}`}
            className="space-y-1 border-t border-separator pt-3"
          >
            <p className="text-xs text-muted">
              <code dir="ltr">{s.capability}</code> ·{" "}
              {VERDICT[s.verdict] ? t(VERDICT[s.verdict]!) : s.verdict} · {format.date(s.createdAt)}
            </p>
            {s.note ? <p className="text-sm">{s.note}</p> : null}
            <p className="whitespace-pre-wrap text-sm text-muted">
              {s.text || t("ops.ai.feedback.heldNoText")}
            </p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
