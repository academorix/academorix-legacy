import { isApiError, type SuggestionView } from "@academorix/api";
import { useAttributeSuggestions, useDecideSuggestion } from "@academorix/api/react";
import { ArrowRight, Check, CircleInfo } from "@gravity-ui/icons";
import { Button, Label, TextArea, TextField } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { formatDate } from "../format";
import { notify } from "@/components/platform/notify";
import { EmptyNote, ErrorNote, PageHeader, Panel, RowsSkeleton } from "../ui";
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

const APPROVED_COPY =
  "Approved — pre-filled in the coach's assessment; saving it updates the PlayerCard";

export function SuggestionsView() {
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
        description="Rating changes suggested by Footbar measurements. Measured data never changes a rating on its own: a coach approves, and the change lands only when they save the assessment."
        title="Footbar suggestions"
      />
      {q.isError ? (
        <Panel title="Suggestions">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Panel>
      ) : q.isPending ? (
        <Panel title="Pending">
          <RowsSkeleton label="Loading suggestions" rows={4} />
        </Panel>
      ) : (
        <>
          <Panel
            bodyClassName="px-0 pb-0"
            description={
              <span className="tabular-nums">{pending.length} waiting for coach review</span>
            }
            title="Pending"
          >
            {pending.length === 0 ? (
              <EmptyNote title="Nothing to review">
                New suggestions appear after a player has enough tracked sessions.
              </EmptyNote>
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
            description="Approved and rejected suggestions."
            title="History"
          >
            {history.length === 0 ? (
              <EmptyNote title="No decisions yet" />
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
        notify.success(APPROVED_COPY);
        onApproved?.();
      } else {
        notify.success(`Suggestion for ${s.athleteName} rejected`);
      }
      setRejecting(false);
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : "Couldn't record the decision");
    }
  };

  return (
    <li className="border-t border-separator px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="font-medium">
            <Link className="underline-offset-4 hover:underline" to={`/athletes/${s.athleteId}`}>
              {s.athleteName}
            </Link>
            <span className="type-small ms-2 font-normal text-muted">{s.teamName}</span>
          </p>
          <p className="flex items-center gap-2 text-sm tabular-nums">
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
              {s.attributeLabel} from {s.from} to {s.to}
            </span>
            <span className="type-small text-muted">
              ({up ? "+" : "−"}
              {Math.abs(s.to - s.from)})
            </span>
          </p>
          <ul className="type-small list-disc space-y-0.5 ps-5 text-muted">
            {s.evidence.map((e) => (
              <li key={e.metric}>
                {e.basis} <span className="tabular-nums">· {e.sessions} sessions</span>
              </li>
            ))}
          </ul>
          <p className="type-small text-muted tabular-nums">
            Suggested {formatDate(s.createdAt)}
            {s.decidedAt ? ` · decided ${formatDate(s.decidedAt)}` : ""}
          </p>
          {s.status === "rejected" && s.note ? (
            <p className="type-small">
              <span className="text-muted">Coach note:</span> {s.note}
            </p>
          ) : null}
          {s.status === "approved" ? (
            <p className="type-small flex items-start gap-1.5">
              <CircleInfo aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted" />
              <span>
                {highlight ? "Approved — " : ""}Pre-filled in the coach&apos;s assessment; saving it
                updates the PlayerCard.{" "}
                <Link
                  className="text-link underline-offset-4 hover:underline"
                  to={`/athletes/${s.athleteId}`}
                >
                  Open assessment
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
                  Reject
                </Button>
                <Button
                  isPending={decide.isPending}
                  size="sm"
                  variant="secondary"
                  onPress={() => void run("approve")}
                >
                  <Check aria-hidden className="size-4" />
                  Approve
                </Button>
              </div>
            ) : null
          ) : (
            <p className="type-small text-muted">Coach review required</p>
          )}
        </div>
      </div>

      {rejecting ? (
        <div className="mt-3 space-y-2 rounded-md bg-surface-secondary p-3">
          <TextField className="w-full" name="note" value={note} onChange={setNote}>
            <Label>Note for the record (optional)</Label>
            <TextArea
              className="w-full"
              placeholder="Why this doesn't reflect the player yet"
              rows={2}
            />
          </TextField>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="tertiary" onPress={() => setRejecting(false)}>
              Cancel
            </Button>
            <Button
              isPending={decide.isPending}
              size="sm"
              variant="danger-soft"
              onPress={() => void run("reject")}
            >
              Reject suggestion
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}
