import { EmptyState } from "@/components/platform/empty-state";
import { isApiError, type SuggestionView } from "@academorix/api";
import { useAttributeSuggestions, useDecideSuggestion } from "@academorix/api/react";
import { ArrowRight, Check, CircleInfo } from "@gravity-ui/icons";
import { Button, Label, TextArea, TextField } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { useT } from "@/lib/i18n";

import { formatDate } from "../format";
import { notify } from "@/components/platform/notify";
import { ErrorNote, PageHeader, Panel, RowsSkeleton } from "../ui";
import { SuggestionChip } from "./chips";

/*
 * /development/suggestions — rating changes suggested by Footbar data. Pending first,
 * history below. Approve / reject only where the server says `canDecide` (the athlete's
 * coach); everyone else sees "Coach review required". Approving never writes a rating:
 * it pre-fills the coach's assessment, and saving that assessment updates the PlayerCard.
 *
 * Buttons in the rows are secondary on purpose — a list of decisions has no single
 * primary, and the brand allows one volt action per view.
 */

export function SuggestionsView() {
  const t = useT();
  const q = useAttributeSuggestions();
  const [justApproved, setJustApproved] = useState<ReadonlySet<string>>(new Set());

  const { pending, history } = useMemo(() => {
    const all = q.data ?? [];
    return {
      pending: all
        .filter((s) => s.status === "pending")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      history: all
        .filter((s) => s.status !== "pending")
        .sort((a, b) => (b.decidedAt ?? b.createdAt).localeCompare(a.decidedAt ?? a.createdAt)),
    };
  }, [q.data]);

  return (
    <div className="space-y-6">
      <PageHeader
        description={t("console.development.footbar.suggestions.description")}
        title={t("console.development.footbar.suggestions.title")}
      />
      {q.isError ? (
        <Panel title={t("console.development.footbar.suggestions.suggestions")}>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Panel>
      ) : q.isPending ? (
        <Panel title={t("console.development.footbar.suggestions.pending")}>
          <RowsSkeleton label={t("console.development.footbar.suggestions.loading")} rows={4} />
        </Panel>
      ) : (
        <>
          <Panel
            bodyClassName="px-0 pb-0"
            description={
              <span className="tabular-nums">
                {t("console.development.footbar.suggestions.waiting", { count: pending.length })}
              </span>
            }
            title={t("console.development.footbar.suggestions.pending")}
          >
            {pending.length === 0 ? (
              <EmptyState
                title={t("console.development.footbar.suggestions.nothingTitle")}
                why={t("console.development.footbar.suggestions.nothingBody")}
              />
            ) : (
              <ul>
                {pending.map((s) => (
                  <SuggestionRow
                    key={s.id}
                    suggestion={s}
                    onApproved={() => setJustApproved((prev) => new Set(prev).add(s.id))}
                  />
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            bodyClassName="px-0 pb-0"
            description={t("console.development.footbar.suggestions.historyHelper")}
            title={t("console.development.footbar.suggestions.history")}
          >
            {history.length === 0 ? (
              <EmptyState title={t("console.development.footbar.suggestions.noDecisions")} />
            ) : (
              <ul>
                {history.map((s) => (
                  <SuggestionRow key={s.id} highlight={justApproved.has(s.id)} suggestion={s} />
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}

function SuggestionRow({
  suggestion: s,
  onApproved,
  highlight,
}: {
  suggestion: SuggestionView;
  onApproved?: () => void;
  highlight?: boolean;
}) {
  const t = useT();
  const decide = useDecideSuggestion();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const up = s.to > s.from;

  const run = async (decision: "approve" | "reject") => {
    try {
      await decide.mutateAsync({
        suggestionId: s.id,
        decision,
        note: decision === "reject" ? note.trim() || undefined : undefined,
      });
      if (decision === "approve") {
        notify.success(t("console.development.footbar.suggestions.approvedToast"));
        onApproved?.();
      } else {
        notify.success(
          t("console.development.footbar.suggestions.rejectedToast", { name: s.athleteName }),
        );
      }
      setRejecting(false);
    } catch (e) {
      notify.danger(
        isApiError(e) ? e.message : t("console.development.footbar.suggestions.decideFailed"),
      );
    }
  };

  return (
    <li className="border-t border-separator px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="font-medium">
            <Link
              className="underline-offset-4 hover:underline"
              to={`/people/athletes/${s.athleteId}`}
            >
              {s.athleteName}
            </Link>
            <span className="type-small ms-2 font-normal text-muted">{s.teamName}</span>
          </p>
          <p className="flex items-center gap-2 type-small tabular-nums">
            <span aria-hidden className="font-semibold">
              {s.attributeLabel}
            </span>
            <span aria-hidden className="text-muted">
              {s.from}
            </span>
            <ArrowRight aria-hidden className="size-3.5 text-muted rtl:-scale-x-100" />
            <span aria-hidden className="font-semibold">
              {s.to}
            </span>
            <span className="sr-only">
              {t("console.development.footbar.suggestions.srChange", {
                attribute: s.attributeLabel,
                from: s.from,
                to: s.to,
              })}
            </span>
            <span className="type-small text-muted">
              ({up ? "+" : "−"}
              {Math.abs(s.to - s.from)})
            </span>
          </p>
          <ul className="type-small list-disc space-y-0.5 ps-5 text-muted">
            {s.evidence.map((e) => (
              <li key={e.metric}>
                {e.basis}{" "}
                <span className="tabular-nums">
                  · {t("console.development.footbar.suggestions.sessions", { count: e.sessions })}
                </span>
              </li>
            ))}
          </ul>
          <p className="type-small text-muted tabular-nums">
            {t("console.development.footbar.suggestions.suggested", {
              date: formatDate(s.createdAt),
            })}
            {s.decidedAt
              ? t("console.development.footbar.suggestions.decided", {
                  date: formatDate(s.decidedAt),
                })
              : ""}
          </p>
          {s.status === "rejected" && s.note ? (
            <p className="type-small">
              <span className="text-muted">
                {t("console.development.footbar.suggestions.coachNote")}
              </span>{" "}
              {s.note}
            </p>
          ) : null}
          {s.status === "approved" ? (
            <p className="type-small flex items-start gap-1.5">
              <CircleInfo aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted" />
              <span>
                {highlight ? t("console.development.footbar.suggestions.approvedPrefix") : ""}
                {t("console.development.footbar.suggestions.prefilled")}{" "}
                <Link
                  className="text-link underline-offset-4 hover:underline"
                  to={`/people/athletes/${s.athleteId}`}
                >
                  {t("console.development.footbar.suggestions.openAssessment")}
                </Link>
              </span>
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-col items-end gap-2">
          {s.status !== "pending" ? (
            <SuggestionChip status={s.status} />
          ) : s.canDecide ? (
            !rejecting ? (
              <div className="flex gap-2">
                <Button size="sm" variant="tertiary" onPress={() => setRejecting(true)}>
                  {t("console.development.footbar.suggestions.reject")}
                </Button>
                <Button
                  isPending={decide.isPending}
                  size="sm"
                  variant="secondary"
                  onPress={() => void run("approve")}
                >
                  <Check aria-hidden className="size-4" />
                  {t("console.development.footbar.suggestions.approve")}
                </Button>
              </div>
            ) : null
          ) : (
            <p className="type-small text-muted">
              {t("console.development.footbar.suggestions.reviewRequired")}
            </p>
          )}
        </div>
      </div>

      {rejecting ? (
        <div className="mt-3 space-y-2 rounded-surface bg-surface-secondary p-3">
          <TextField className="w-full" name="note" value={note} onChange={setNote}>
            <Label>{t("console.development.footbar.suggestions.noteLabel")}</Label>
            <TextArea
              className="w-full"
              placeholder={t("console.development.footbar.suggestions.notePlaceholder")}
              rows={2}
            />
          </TextField>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="tertiary" onPress={() => setRejecting(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              isPending={decide.isPending}
              size="sm"
              variant="danger-soft"
              onPress={() => void run("reject")}
            >
              {t("console.development.footbar.suggestions.rejectSuggestion")}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}
