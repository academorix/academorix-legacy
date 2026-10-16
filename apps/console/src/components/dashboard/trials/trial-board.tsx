import { notify } from "@/components/platform/notify";
import {
  trialStage,
  type TrialBoard,
  type TrialCandidateView,
  type TrialStage,
} from "@academorix/api";
import {
  trialKeys,
  useConvertTrialCandidate,
  useDecideTrialCandidate,
  useRecordTrialAttendance,
} from "@academorix/api/react";
import { ageGroupFor } from "@academorix/domain";
import { Calendar, Lock, Person } from "@gravity-ui/icons";
import { Kanban, useKanbanCardPlaceholder } from "@heroui-pro/react/kanban";
import { AlertDialog, Button, Label, TextArea, TextField } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { isTextDropItem, useDragAndDrop, type DropItem } from "react-aria-components";

import { useI18n } from "@/lib/i18n";

import { errorMessage } from "../crud";
import { formatShortDate, formatTimeRange } from "../format";
import { ToneChip, type ChipTone } from "../tone-chip";
import { useTrialLabels } from "./labels";
import { applyTrialMove, planTrialMove, type TrialMove } from "./move-rules";

/*
 * The Trials board on HeroUI Pro Kanban. Cards drag between Invited → Attended → Offer /
 * Waitlist / Declined; each drop runs `planTrialMove` (the fixture's rules through the
 * candidate's `can` flags), then the existing write — attendance or the outcome — with an
 * optimistic board update rolled back on error. Declining asks for the family's reason first
 * (cancel puts the card back). Moves the viewer can't make dim the column while dragging and,
 * if dropped anyway, snap back with a toast saying why. Keyboard: focus a card, Tab to its
 * drag handle, Enter, then pick the column and Enter again (react-aria drag and drop).
 *
 * The Kanban hooks (`useKanban` / `useKanbanColumn`) keep their own list and move the card
 * unconditionally, so the columns use react-aria's `useDragAndDrop` directly — the same hooks
 * Kanban.CardList is built for — with the query cache as the single source of truth.
 */

export const TRIAL_STAGES: readonly TrialStage[] = [
  "invited",
  "attended",
  "offer",
  "waitlist",
  "decline",
];
const STAGE_TONE: Record<TrialStage, string> = {
  invited: "bg-default-500",
  attended: "bg-warning",
  offer: "bg-success",
  waitlist: "bg-accent",
  decline: "bg-danger",
};
const DRAG_TYPE = "application/x-academorix-trialist";

const when = (s: { startsAt: string; endsAt?: string }) =>
  `${formatShortDate(s.startsAt)}${s.endsAt ? ` · ${formatTimeRange(s.startsAt, s.endsAt)}` : ""}`;

type Outcome =
  | "registrationSent"
  | "noShow"
  | "offered"
  | "waitlisted"
  | "declined"
  | "awaiting"
  | "invited";

function outcome(c: TrialCandidateView): { id: Outcome; tone: ChipTone } {
  if (c.registrationId) return { id: "registrationSent", tone: "success" };
  if (c.status === "no_show") return { id: "noShow", tone: "danger" };
  switch (c.decision) {
    case "offer":
      return { id: "offered", tone: "success" };
    case "waitlist":
      return { id: "waitlisted", tone: "accent" };
    case "decline":
      return { id: "declined", tone: "danger" };
    default:
      return c.status === "attended"
        ? { id: "awaiting", tone: "warning" }
        : { id: "invited", tone: "default" };
  }
}

type Patch = (c: TrialCandidateView) => TrialCandidateView;

export function TrialStageBoard({
  board,
  candidates,
  teamScoped,
  onOpen,
}: {
  board: TrialBoard;
  candidates: readonly TrialCandidateView[];
  teamScoped: boolean;
  onOpen: (c: TrialCandidateView) => void;
}) {
  const { t } = useI18n();
  const labels = useTrialLabels();
  const qc = useQueryClient();
  const attend = useRecordTrialAttendance();
  const decide = useDecideTrialCandidate();
  const convert = useConvertTrialCandidate();
  const [dragging, setDragging] = useState<TrialCandidateView | null>(null);
  const [declining, setDeclining] = useState<{
    c: TrialCandidateView;
    rollback: () => void;
  } | null>(null);
  const [converting, setConverting] = useState<string | null>(null);

  const started = (c: TrialCandidateView) =>
    board.slots.find((s) => s.id === c.slotId)?.past ?? false;
  const plan = (c: TrialCandidateView, to: TrialStage) =>
    planTrialMove(c, to, { started: started(c), teamScoped });

  /** Patch one candidate in the cached board; returns the rollback. */
  const optimistic = (id: string, patch: Patch) => {
    const prev = qc.getQueryData<TrialBoard>(trialKeys.board);
    const before = prev?.candidates.find((x) => x.id === id);
    void qc.cancelQueries({ queryKey: trialKeys.board });
    qc.setQueryData<TrialBoard>(trialKeys.board, (b) =>
      b ? { ...b, candidates: b.candidates.map((x) => (x.id === id ? patch(x) : x)) } : b,
    );
    return () => {
      if (!before) return;
      qc.setQueryData<TrialBoard>(trialKeys.board, (b) =>
        b ? { ...b, candidates: b.candidates.map((x) => (x.id === id ? before : x)) } : b,
      );
    };
  };

  const commit = async (
    c: TrialCandidateView,
    move: TrialMove,
    rollback: () => void,
    note?: string,
  ) => {
    try {
      if (move.kind === "attend") {
        await attend.mutateAsync({ candidateId: c.id, attended: true });
        notify.success(t("console.enrollment.trials.markedAttended"), {
          description: `${c.child.firstName} · ${c.teamName}`,
        });
      } else if (move.kind === "decide") {
        await decide.mutateAsync({
          candidateId: c.id,
          decision: move.decision,
          note: note?.trim() || null,
        });
        notify.success(
          t("console.enrollment.trials.outcomeSaved", { stage: labels.stage(move.decision) }),
          {
            description: `${c.child.firstName} ${c.child.lastName}`,
          },
        );
      }
    } catch (e) {
      rollback();
      notify.danger(t("console.enrollment.trials.couldntMove"), { description: errorMessage(e) });
    }
  };

  const drop = async (items: readonly DropItem[], to: TrialStage) => {
    const ids = await Promise.all(items.filter(isTextDropItem).map((i) => i.getText(DRAG_TYPE)));
    for (const id of ids) {
      const c = candidates.find((x) => x.id === id);
      if (!c) continue;
      const move = plan(c, to);
      if (move.kind === "none") continue;
      if (move.kind === "blocked") {
        notify.warning(
          t("console.enrollment.trials.cantMove", {
            name: c.child.firstName,
            stage: labels.stage(to),
          }),
          { description: labels.why(move) },
        );
        continue;
      }
      const rollback = optimistic(c.id, (x) => applyTrialMove(x, move));
      if (move.kind === "decide" && move.decision === "decline") setDeclining({ c, rollback });
      else void commit(c, move, rollback);
    }
  };

  const onConvert = async (c: TrialCandidateView) => {
    setConverting(c.id);
    try {
      await convert.mutateAsync({ candidateId: c.id });
      notify.success(t("console.enrollment.trials.registrationFiled"), {
        description: `${c.child.firstName} ${c.child.lastName} · ${c.teamName}`,
      });
    } catch (e) {
      notify.danger(t("console.enrollment.trials.couldntConvert"), {
        description: errorMessage(e),
      });
    } finally {
      setConverting(null);
    }
  };

  return (
    <>
      <Kanban
        aria-label={t("console.enrollment.trials.board")}
        className="h-full min-h-0 items-stretch pb-2 max-sm:[--kanban-column-min-width:min(85%,300px)]"
        size="sm"
      >
        {TRIAL_STAGES.map((stage) => (
          <StageColumn
            key={stage}
            blockedWhy={
              dragging && trialStage(dragging) !== stage
                ? (() => {
                    const m = plan(dragging, stage);
                    return m.kind === "blocked" ? labels.why(m) : null;
                  })()
                : null
            }
            converting={converting}
            dragging={dragging}
            items={candidates.filter((c) => trialStage(c) === stage)}
            stage={stage}
            onConvert={(c) => void onConvert(c)}
            onDragEnd={() => setDragging(null)}
            onDragStart={(id) => setDragging(candidates.find((c) => c.id === id) ?? null)}
            onDrop={(items) => void drop(items, stage)}
            onOpen={onOpen}
          />
        ))}
      </Kanban>
      <DeclineDialog
        pending={declining?.c ?? null}
        onCancel={() => {
          declining?.rollback();
          setDeclining(null);
        }}
        onConfirm={(reason) => {
          if (!declining) return;
          const { c, rollback } = declining;
          setDeclining(null);
          void commit(c, { kind: "decide", decision: "decline" }, rollback, reason);
        }}
      />
    </>
  );
}

function StageColumn({
  stage,
  items,
  dragging,
  blockedWhy,
  converting,
  onDragStart,
  onDragEnd,
  onDrop,
  onOpen,
  onConvert,
}: {
  stage: TrialStage;
  items: readonly TrialCandidateView[];
  dragging: TrialCandidateView | null;
  blockedWhy: string | null;
  converting: string | null;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
  onDrop: (items: readonly DropItem[]) => void;
  onOpen: (c: TrialCandidateView) => void;
  onConvert: (c: TrialCandidateView) => void;
}) {
  const { t } = useI18n();
  const label = useTrialLabels().stage(stage);
  // The drag source's own column is never a target (no reordering inside a stage).
  // (useDragAndDrop rebuilds its hooks from these options on every render.)
  const own = dragging !== null && trialStage(dragging) === stage;
  const { renderDropIndicator } = useKanbanCardPlaceholder({
    renderIndicator: (target) => <Kanban.DropIndicator target={target} />,
  });
  const { dragAndDropHooks } = useDragAndDrop<TrialCandidateView>({
    acceptedDragTypes: [DRAG_TYPE],
    getItems: (keys) => [...keys].map((k) => ({ [DRAG_TYPE]: String(k), "text/plain": String(k) })),
    getAllowedDropOperations: () => ["move"],
    getDropOperation: () => (own ? "cancel" : "move"),
    onDragStart: (e) => {
      const first = [...e.keys][0];
      if (first !== undefined) onDragStart(String(first));
    },
    onDragEnd,
    onInsert: (e) => onDrop(e.items),
    onRootDrop: (e) => onDrop(e.items),
    renderDropIndicator,
  });

  return (
    <Kanban.Column
      className="min-h-0 transition-opacity data-[blocked=true]:opacity-50"
      data-blocked={blockedWhy ? "true" : undefined}
      title={blockedWhy ?? undefined}
    >
      <Kanban.ColumnHeader>
        <Kanban.ColumnIndicator className={STAGE_TONE[stage]} />
        <Kanban.ColumnTitle>{label}</Kanban.ColumnTitle>
        <Kanban.ColumnCount
          aria-label={t("console.enrollment.trials.trialistCount", { count: items.length })}
        >
          {items.length}
        </Kanban.ColumnCount>
      </Kanban.ColumnHeader>
      <Kanban.ColumnBody className="min-h-0">
        <Kanban.ScrollShadow className="min-h-0">
          <Kanban.CardList
            aria-label={t("console.enrollment.trials.columnLabel", { stage: label })}
            dragAndDropHooks={dragAndDropHooks}
            items={items}
            renderEmptyState={() => (
              <span className="type-small px-3 text-muted">
                {dragging && !blockedWhy
                  ? t("console.enrollment.trials.dropHere", { stage: label })
                  : t("console.enrollment.trials.nobodyHere")}
              </span>
            )}
            onAction={(key) => {
              const c = items.find((x) => x.id === key);
              if (c) onOpen(c);
            }}
          >
            {(c) => (
              <Kanban.Card id={c.id} textValue={`${c.child.firstName} ${c.child.lastName}`}>
                <CandidateCard
                  c={c}
                  converting={converting === c.id}
                  stage={stage}
                  onConvert={() => onConvert(c)}
                />
              </Kanban.Card>
            )}
          </Kanban.CardList>
        </Kanban.ScrollShadow>
      </Kanban.ColumnBody>
    </Kanban.Column>
  );
}

function CandidateCard({
  c,
  stage,
  converting,
  onConvert,
}: {
  c: TrialCandidateView;
  stage: TrialStage;
  converting: boolean;
  onConvert: () => void;
}) {
  const { t } = useI18n();
  const name = `${c.child.firstName} ${c.child.lastName}`;
  const badge = outcome(c);
  const outcomeLabel: Record<Outcome, string> = {
    registrationSent: t("console.enrollment.trials.outcome.registrationSent"),
    noShow: t("console.enrollment.trials.outcome.noShow"),
    offered: t("console.enrollment.trials.outcome.offered"),
    waitlisted: t("console.enrollment.trials.outcome.waitlisted"),
    declined: t("console.enrollment.trials.outcome.declined"),
    awaiting: t("console.enrollment.trials.outcome.awaiting"),
    invited: t("console.enrollment.trials.outcome.invited"),
  };
  return (
    <div className="flex min-h-11 flex-col gap-1.5">
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">
          {name}
          {c.child.dateOfBirth ? (
            <span className="text-muted">
              {" "}
              · {ageGroupFor(c.child.dateOfBirth, c.startsAt.slice(0, 10))}
            </span>
          ) : null}
        </span>
        <Kanban.DragHandle
          aria-label={t("console.enrollment.trials.moveCard", { name })}
          className="shrink-0"
        />
      </div>
      <span className="type-small text-muted">
        <Calendar aria-hidden className="me-1 inline size-3" />
        {t("console.enrollment.trials.teamTrial", { team: c.teamName })} · {when(c)}
      </span>
      <span className="type-small flex min-w-0 items-center gap-1 text-muted">
        {c.guardian ? (
          <>
            <Person aria-hidden className="size-3 shrink-0" />
            <span className="truncate">{c.guardian.name}</span>
          </>
        ) : (
          <>
            <Lock aria-hidden className="size-3 shrink-0" />
            <span>{t("console.enrollment.trials.guardianViaDesk")}</span>
          </>
        )}
      </span>
      <span className="flex flex-wrap items-center gap-1">
        <ToneChip label={outcomeLabel[badge.id]} tone={badge.tone} />
        {c.source ? <ToneChip label={c.source} tone="default" /> : null}
      </span>
      {stage === "offer" && c.can.convert ? (
        <Button
          className="mt-1 min-h-11 sm:min-h-8"
          isPending={converting}
          size="sm"
          variant="secondary"
          onPress={onConvert}
        >
          {t("console.enrollment.trials.convert")}
        </Button>
      ) : null}
    </div>
  );
}

function DeclineDialog({
  pending,
  onCancel,
  onConfirm,
}: {
  pending: TrialCandidateView | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const close = () => {
    setReason("");
    setTried(false);
    onCancel();
  };
  return (
    <AlertDialog.Backdrop isOpen={pending !== null} onOpenChange={(o) => !o && close()}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[440px]">
          {pending ? (
            <>
              <AlertDialog.Header>
                <AlertDialog.Icon status="danger" />
                <AlertDialog.Heading>
                  {t("console.enrollment.trials.declineTitle", {
                    name: `${pending.child.firstName} ${pending.child.lastName}`,
                  })}
                </AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body className="space-y-3">
                <p className="type-small text-muted">
                  {t("console.enrollment.trials.teamTrial", { team: pending.teamName })} ·{" "}
                  {when(pending)}. {t("console.enrollment.trials.familySeesReason")}
                </p>
                <TextField
                  autoFocus
                  isInvalid={tried && !reason.trim()}
                  isRequired
                  value={reason}
                  onChange={setReason}
                >
                  <Label>{t("console.enrollment.trials.reasonForFamily")}</Label>
                  <TextArea maxLength={500} rows={3} />
                </TextField>
              </AlertDialog.Body>
              <AlertDialog.Footer>
                <Button variant="tertiary" onPress={close}>
                  {t("console.enrollment.trials.keepAsIs")}
                </Button>
                <Button
                  variant="danger"
                  onPress={() => {
                    setTried(true);
                    if (!reason.trim()) return;
                    const r = reason.trim();
                    setReason("");
                    setTried(false);
                    onConfirm(r);
                  }}
                >
                  {t("console.enrollment.trials.decline")}
                </Button>
              </AlertDialog.Footer>
            </>
          ) : null}
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
