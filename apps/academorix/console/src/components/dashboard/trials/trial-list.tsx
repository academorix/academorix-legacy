import { notify } from "@/components/platform/notify";
import { useActionRunner, type ActionDef } from "@/components/platform/actions";
import {
  trialStage,
  type TrialBoard,
  type TrialCandidateView,
  type TrialStage,
} from "@academorix/api";
import {
  useConvertTrialCandidate,
  useDecideTrialCandidate,
  useRecordTrialAttendance,
} from "@academorix/api/react";
import { Ban, Calendar, CircleCheck, CircleXmark, Clock, Envelope, Flag } from "@gravity-ui/icons";
import { useMemo, useState } from "react";

import { useI18n } from "@/components/i18n/i18n";

import { NotePrompt } from "../commerce/kit";
import { errorMessage, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { formatShortDate, formatTimeRange } from "../format";
import { ToneChip, type ChipTone } from "../tone-chip";
import { useTrialLabels } from "./labels";
import { runnableMoves } from "./trial-list-model";

/*
 * /teams/trials?view=list — the same trialists as the board, as a list. Moving a trialist through
 * its stages is the action system: Mark attended, then Offer, Waitlist or Decline. The rules are
 * the board's (`planTrialMove`, from the candidate's `can` flags), so a move the server would
 * refuse is not offered. An outcome that tells the family (offer, decline) asks in place; a
 * decline also collects the reason the family will see.
 */

type ChipStyle = { tone: ChipTone; icon: typeof Envelope };
export const STAGE_STYLE: Record<TrialStage, ChipStyle> = {
  invited: { tone: "default", icon: Envelope },
  attended: { tone: "default", icon: Flag },
  offer: { tone: "success", icon: CircleCheck },
  waitlist: { tone: "default", icon: Clock },
  decline: { tone: "danger", icon: CircleXmark },
};

const when = (s: { startsAt: string; endsAt?: string }) =>
  `${formatShortDate(s.startsAt)}${s.endsAt ? ` · ${formatTimeRange(s.startsAt, s.endsAt)}` : ""}`;

export function TrialList({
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
  const attend = useRecordTrialAttendance();
  const decide = useDecideTrialCandidate();
  const convert = useConvertTrialCandidate();
  const runner = useActionRunner();
  const [declining, setDeclining] = useState<TrialCandidateView | null>(null);

  const ctxOf = (c: TrialCandidateView) => ({
    started: board.slots.find((s) => s.id === c.slotId)?.past ?? false,
    teamScoped,
  });
  const can = (c: TrialCandidateView, to: TrialStage) =>
    runnableMoves(c, ctxOf(c)).some((o) => o.to === to);
  const fail = (title: string, e: unknown) =>
    notify.danger(title, { description: errorMessage(e) });

  const decideTo = async (
    c: TrialCandidateView,
    decision: "offer" | "waitlist" | "decline",
    note?: string,
  ) => {
    try {
      await decide.mutateAsync({ candidateId: c.id, decision, note: note?.trim() || null });
      notify.success(
        t("console.enrollment.trials.outcomeSaved", { stage: labels.stage(decision) }),
        {
          description: `${c.child.firstName} ${c.child.lastName}`,
        },
      );
    } catch (e) {
      fail(t("console.enrollment.trials.couldntMove"), e);
    }
  };

  const defs: ActionDef<TrialCandidateView>[] = [
    {
      id: "attend",
      label: t("console.enrollment.trials.list.markAttended"),
      needs: "one",
      cost: "reversible",
      appliesTo: (c) => can(c, "attended"),
      run: async ([c]) => {
        try {
          await attend.mutateAsync({ candidateId: c!.id, attended: true });
          notify.success(t("console.enrollment.trials.markedAttended"), {
            description: `${c!.child.firstName} · ${c!.teamName}`,
          });
        } catch (e) {
          fail(t("console.enrollment.trials.couldntMove"), e);
        }
      },
    },
    {
      id: "offer",
      label: t("console.enrollment.trials.list.moveTo", { stage: labels.stage("offer") }),
      needs: "one",
      // An offer tells the family: asked in place first.
      cost: "people",
      appliesTo: (c) => can(c, "offer"),
      run: ([c]) => decideTo(c!, "offer"),
    },
    {
      id: "waitlist",
      label: t("console.enrollment.trials.list.moveTo", { stage: labels.stage("waitlist") }),
      needs: "one",
      cost: "reversible",
      appliesTo: (c) => can(c, "waitlist"),
      run: ([c]) => decideTo(c!, "waitlist"),
    },
    {
      id: "decline",
      label: t("console.enrollment.trials.list.moveTo", { stage: labels.stage("decline") }),
      needs: "one",
      // The family sees the reason: its dialog collects it.
      cost: "people",
      collects: true,
      tone: "danger",
      appliesTo: (c) => can(c, "decline"),
      run: ([c]) => setDeclining(c!),
    },
    {
      id: "convert",
      label: t("console.enrollment.trials.convert"),
      needs: "one",
      cost: "people",
      appliesTo: (c) => c.can.convert && !c.registrationId,
      run: async ([c]) => {
        try {
          await convert.mutateAsync({ candidateId: c!.id });
          notify.success(t("console.enrollment.trials.registrationFiled"), {
            description: `${c!.child.firstName} ${c!.child.lastName} · ${c!.teamName}`,
          });
        } catch (e) {
          fail(t("console.enrollment.trials.couldntConvert"), e);
        }
      },
    },
  ];

  const columns: readonly ResourceColumn<TrialCandidateView>[] = useMemo(
    () => [
      {
        id: "child",
        header: t("console.enrollment.trials.list.child"),
        isPrimary: true,
        sortable: true,
        value: (c) => `${c.child.firstName} ${c.child.lastName}`,
        cell: (c) => (
          <span>
            <span className="font-medium">
              {c.child.firstName} {c.child.lastName}
            </span>
            <span className="type-small block text-muted">
              {c.guardian?.name ?? t("console.enrollment.trials.list.contactAtDesk")}
            </span>
          </span>
        ),
      },
      {
        id: "team",
        header: t("console.enrollment.trials.team"),
        sortable: true,
        card: "subtitle",
        value: (c) => c.teamName,
      },
      {
        id: "session",
        header: t("console.enrollment.trials.list.session"),
        sortable: true,
        card: "field",
        value: (c) => c.startsAt,
        cell: (c) => <span className="type-data whitespace-nowrap">{when(c)}</span>,
      },
      {
        id: "stage",
        header: t("console.enrollment.trials.list.stage"),
        sortable: true,
        card: "status",
        value: (c) => labels.stage(trialStage(c)),
        cell: (c) => {
          const stage = trialStage(c);
          return (
            <span className="inline-flex flex-wrap items-center gap-1">
              <ToneChip {...STAGE_STYLE[stage]} label={labels.stage(stage)} />
              {c.status === "no_show" ? (
                <ToneChip
                  icon={Ban}
                  label={t("console.enrollment.trials.list.noShow")}
                  tone="warning"
                />
              ) : null}
              {c.registrationId ? (
                <ToneChip
                  icon={Calendar}
                  label={t("console.enrollment.trials.list.registrationFiled")}
                  tone="success"
                />
              ) : null}
            </span>
          );
        },
      },
      {
        id: "source",
        header: t("console.enrollment.trials.source"),
        defaultHidden: true,
        value: (c) => c.source ?? "",
      },
    ],
    [t, labels],
  );

  const resource = useResource<TrialCandidateView>({
    noun: "trialist",
    plural: "trialists",
    module: "M4",
    list: {
      data: candidates as TrialCandidateView[],
      isPending: false,
      isError: false,
      error: null,
      refetch: () => undefined,
    },
  });

  return (
    <>
      <ResourceTable<TrialCandidateView>
        actions={{ defs, runner }}
        ariaLabel={t("console.enrollment.trials.list.title")}
        columns={columns}
        csvFilename="trials"
        empty={{ title: t("console.enrollment.trials.empty"), pictogram: "next" }}
        getRowId={(c) => c.id}
        initialSort={{ column: "session", direction: "descending" }}
        resource={resource}
        search={false}
        onView={onOpen}
      />
      <NotePrompt
        required
        confirmLabel={t("console.enrollment.trials.list.moveTo", {
          stage: labels.stage("decline"),
        })}
        description={t("console.enrollment.trials.list.declineHint")}
        isOpen={declining !== null}
        label={t("console.enrollment.trials.list.declineReason")}
        title={t("console.enrollment.trials.list.declineTitle", {
          name: declining?.child.firstName ?? "",
        })}
        tone="danger"
        onOpenChange={(v) => !v && setDeclining(null)}
        onSubmit={async (reason) => {
          const c = declining;
          setDeclining(null);
          if (c) await decideTo(c, "decline", reason);
        }}
      />
    </>
  );
}
