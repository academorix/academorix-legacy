import { useAssistantWorkflows, useFlag, useMyAssistantJobs } from "@academorix/api/react";
import { Link } from "react-router";

import { AiDraftLabel, LifecycleChip } from "@/components/platform";
import { AiMark } from "@/components/platform/ai-mark";
import { useT } from "@/lib/i18n";

import { formatDate } from "../format";
import { Panel } from "../ui";
import { termDraftRuns, termDraftStatus } from "./term-review-drafts-model";

/*
 * Term report drafts on the term review (spec: `ai.workflows.termReports`). The server writes one
 * AI draft per consented athlete for each of their coaches; a draft belongs to its coach alone and
 * never reaches a family until the coach shares it. This panel shows only the CALLER's own runs
 * (`myAssistantJobs`) and where to open them (the inbox link the server gives). It renders nothing
 * while the flag is off or the server says the workflow is not available to this person.
 *
 * OWED (no hook or endpoint yet): reading a draft's text per athlete, editing, keeping or
 * discarding it, and sharing it with the family. Until the server lists the coach's `ai_drafts`
 * the text opens from the inbox link, never here.
 */
type Workflow = NonNullable<ReturnType<typeof useAssistantWorkflows>["data"]>["workflows"][number];

export function TermReviewDrafts() {
  const on = useFlag("ai.workflows.termReports");
  const workflows = useAssistantWorkflows(on);
  const available = (workflows.data?.workflows ?? []).find(
    (w) => w.kind === "term_report" && w.available,
  );
  if (!on || !available) return null;
  // The coach's runs are asked for only once the flag and the server both say yes (review of
  // R1-106): with the flag off, opening a term review sends no jobs request.
  return <TermReviewDraftsBody available={available} />;
}

function TermReviewDraftsBody({ available }: { available: Workflow }) {
  const t = useT();
  const jobs = useMyAssistantJobs();
  const runs = termDraftRuns(jobs.data?.jobs ?? []);
  const label: Record<string, string> = {
    pending: t("console.ops.reports.termReview.drafts.status.pending"),
    sent: t("console.ops.reports.termReview.drafts.status.sent"),
    skipped: t("console.ops.reports.termReview.drafts.status.skipped"),
    failed: t("console.ops.reports.termReview.drafts.status.failed"),
  };
  return (
    <div className="print:hidden">
      <Panel
        description={t("console.ops.reports.termReview.drafts.description")}
        title={t("console.ops.reports.termReview.drafts.title")}
      >
        <div className="space-y-3">
          <p className="type-small inline-flex items-center gap-2 text-muted">
            <AiMark size={14} />
            {available.optedIn
              ? t("console.ops.reports.termReview.drafts.optedIn")
              : t("console.ops.reports.termReview.drafts.optedOut")}
          </p>
          {runs.length === 0 ? (
            <p className="type-small text-muted">
              {t("console.ops.reports.termReview.drafts.none")}
            </p>
          ) : (
            <ul className="space-y-2">
              {runs.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3">
                  <LifecycleChip
                    label={label[r.status] ?? r.status}
                    status={termDraftStatus(r.status)}
                  />
                  <span className="type-small text-muted">{formatDate(r.startedAt)}</span>
                  {r.link ? (
                    <Link
                      className="type-small text-link underline-offset-4 hover:underline"
                      to={r.link}
                    >
                      {t("console.ops.reports.termReview.drafts.open")}
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <AiDraftLabel />
          <p className="type-small text-muted">
            {t("console.ops.reports.termReview.drafts.private")}
          </p>
        </div>
      </Panel>
    </div>
  );
}
