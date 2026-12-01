import {
  useAssistantTermDrafts,
  useAssistantWorkflows,
  useEditAssistantTermDraft,
  useFlag,
  useMyAssistantJobs,
  useSetAssistantTermDraftStatus,
  useShareAssistantTermDraft,
} from "@academorix/api/react";
import { Button, TextArea, TextField } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { AiDraftLabel, AiThinking, LifecycleChip, notify } from "@/components/platform";
import { AiMark } from "@/components/platform/ai-mark";
import { useT } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud";
import { formatDate } from "../format";
import { describeError } from "../refine";
import { Panel } from "../ui";
import {
  TERM_DRAFT_MAX,
  termDraftActions,
  termDraftChip,
  termDraftTextProblem,
} from "./term-draft-editor-model";
import { termDraftRuns, termDraftStatus } from "./term-review-drafts-model";

/*
 * Term report drafts on the term review (spec: `ai.workflows.termReports`). The server writes one
 * AI draft per consented athlete for each of their coaches; a draft belongs to its coach alone and
 * never reaches a family until the coach shares it. This panel shows only the CALLER's own runs
 * (`myAssistantJobs`) and where to open them (the inbox link the server gives). It renders nothing
 * while the flag is off or the server says the workflow is not available to this person.
 *
 * Below the runs, the coach's own drafts (`useAssistantTermDrafts`, the coach only; anyone else's
 * is not_found on the server, and a child whose AI consent is withdrawn is never listed): each
 * with its text in an editor, Save, Keep / Discard / Restore and "Share with the family" behind a
 * confirmation that says who will see it. What can be pressed follows the draft's state
 * (term-draft-editor-model.ts); the server refuses the rest.
 */
type Workflow = NonNullable<ReturnType<typeof useAssistantWorkflows>["data"]>["workflows"][number];

export function TermReviewDrafts({ athleteId }: { athleteId?: string | null } = {}) {
  const on = useFlag("ai.workflows.termReports");
  const workflows = useAssistantWorkflows(on);
  const available = (workflows.data?.workflows ?? []).find(
    (w) => w.kind === "term_report" && w.available,
  );
  if (!on || !available) return null;
  // The coach's runs are asked for only once the flag and the server both say yes (review of
  // R1-106): with the flag off, opening a term review sends no jobs request.
  return <TermReviewDraftsBody athleteId={athleteId ?? null} available={available} />;
}

function TermReviewDraftsBody({
  available,
  athleteId,
}: {
  available: Workflow;
  athleteId: string | null;
}) {
  const t = useT();
  const jobs = useMyAssistantJobs();
  const drafts = useAssistantTermDrafts(athleteId ? { athleteId } : {});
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
          {(drafts.data?.drafts ?? []).length > 0 ? (
            <section
              aria-label={t("console.ops.reports.termReview.drafts.list")}
              className="space-y-4"
            >
              {(drafts.data?.drafts ?? []).map((d) => (
                <DraftEditor key={d.id} draft={d} />
              ))}
            </section>
          ) : null}
          <AiDraftLabel />
          <p className="type-small text-muted">
            {t("console.ops.reports.termReview.drafts.private")}
          </p>
        </div>
      </Panel>
    </div>
  );
}

type TermDraft = NonNullable<ReturnType<typeof useAssistantTermDrafts>["data"]>["drafts"][number];

const P = "console.ops.reports.termReview.drafts.";

/** One draft: its text in an editor and the coach's actions, shown to the coach alone. */
function DraftEditor({ draft }: { draft: TermDraft }) {
  const t = useT();
  const edit = useEditAssistantTermDraft();
  const setStatus = useSetAssistantTermDraftStatus();
  const share = useShareAssistantTermDraft();
  const [text, setText] = useState(draft.text);
  const [confirm, setConfirm] = useState(false);
  const name = draft.athleteFirstName || t(`${P}fallbackName`);
  const dirty = text.trim() !== draft.text.trim();
  const can = termDraftActions(draft.status, dirty);
  const problem = termDraftTextProblem(text);
  const busy = edit.isPending || setStatus.isPending || share.isPending;
  const fail = (e: unknown) => notify.danger(describeError(e));
  const statusLabel = t(`${P}status.${draft.status}`);

  return (
    <article className="space-y-2 rounded-surface border border-divider p-3" data-draft={draft.id}>
      <header className="flex flex-wrap items-center gap-3">
        <h3 className="type-small m-0 font-semibold">
          {t(`${P}heading`, { name, term: draft.termKey })}
        </h3>
        <LifecycleChip label={statusLabel} status={termDraftChip(draft.status)} />
        {busy ? <AiThinking label={t(`${P}saving`)} /> : null}
      </header>
      <TextField isDisabled={!can.edit || busy} value={text} onChange={setText}>
        <TextArea aria-label={t(`${P}textLabel`, { name })} className="w-full" rows={6} />
      </TextField>
      <p
        className={problem ? "type-small text-danger" : "type-small text-muted"}
        role={problem ? "alert" : undefined}
      >
        {problem === "empty"
          ? t(`${P}problem.empty`)
          : problem === "tooLong"
            ? t(`${P}problem.tooLong`, { max: TERM_DRAFT_MAX })
            : t(`${P}count`, { count: text.trim().length, max: TERM_DRAFT_MAX })}
      </p>
      {dirty && can.edit ? <p className="type-small text-muted">{t(`${P}unsaved`)}</p> : null}
      {draft.status === "shared" ? (
        <p className="type-small text-muted">{t(`${P}sharedNote`)}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {can.edit ? (
          <Button
            isDisabled={busy || !dirty || problem !== null}
            size="sm"
            variant="secondary"
            onPress={() =>
              edit.mutate(
                { id: draft.id, text },
                { onSuccess: () => notify.success(t(`${P}saved`)), onError: fail },
              )
            }
          >
            {t(`${P}save`)}
          </Button>
        ) : null}
        {can.keep ? (
          <Button
            isDisabled={busy}
            size="sm"
            variant="primary"
            onPress={() =>
              setStatus.mutate(
                { id: draft.id, status: "kept" },
                { onSuccess: () => notify.success(t(`${P}kept`)), onError: fail },
              )
            }
          >
            {t(`${P}keep`)}
          </Button>
        ) : null}
        {can.share ? (
          <Button isDisabled={busy} size="sm" variant="primary" onPress={() => setConfirm(true)}>
            {t(`${P}share`)}
          </Button>
        ) : null}
        {can.restore ? (
          <Button
            isDisabled={busy}
            size="sm"
            variant="secondary"
            onPress={() => setStatus.mutate({ id: draft.id, status: "kept" }, { onError: fail })}
          >
            {t(`${P}restore`)}
          </Button>
        ) : null}
        {can.discard ? (
          <Button
            isDisabled={busy}
            size="sm"
            variant="ghost"
            onPress={() =>
              setStatus.mutate(
                { id: draft.id, status: "discarded" },
                { onSuccess: () => notify.success(t(`${P}discarded`)), onError: fail },
              )
            }
          >
            {t(`${P}discard`)}
          </Button>
        ) : null}
      </div>
      <AiDraftLabel />
      <ConfirmDialog
        isOpen={confirm}
        spec={{
          title: t(`${P}shareTitle`, { name }),
          body: t(`${P}shareBody`, { name }),
          confirmLabel: t(`${P}shareConfirm`),
          tone: "default",
        }}
        onConfirm={() =>
          share
            .mutateAsync({ id: draft.id })
            .then(() => notify.success(t(`${P}shared`)))
            .catch(fail)
            .finally(() => setConfirm(false))
        }
        onOpenChange={setConfirm}
      />
    </article>
  );
}
