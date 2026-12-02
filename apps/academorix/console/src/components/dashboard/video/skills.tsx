import {
  SKILL_CHALLENGES,
  skillLabelKey,
  skillValueDisplay,
  type Id,
  type SkillChallengeKind,
} from "@academorix/domain";
import {
  anySampleResult,
  processedAbroadOf,
  isApiError,
  type SkillAttemptView,
  type SkillBoardRow,
  type SkillChallengeView,
} from "@academorix/api";
import {
  useCloseSkillChallenge,
  useCreateSkillChallenge,
  useDeleteSkillAttempt,
  useFlag,
  useReviewSkillAttempt,
  useSkillChallenge,
  useSkillTeams,
  useTeamSkillChallenges,
} from "@academorix/api/react";
import { CircleCheck, CircleExclamation, Clock, Lock, ShieldCheck } from "@gravity-ui/icons";
import { Button, Chip, Label, TextField, Input } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import { AiMark } from "@/components/platform/ai-mark";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { SummaryTable } from "@/components/platform/summary-table";
import { useT, useTn } from "@/components/i18n/i18n";

import { ConfirmDialog, type ConfirmSpec } from "../crud";
import { formatDate, formatNumber } from "../format";
import { EnumCombobox, TeamCombobox } from "../pickers";
import { DetailSkeleton, ErrorNote, PageHeader, Panel } from "../ui";
import { ProcessedInNotice } from "./processed-in-notice";
import { SampleResultNotice } from "./sample-result-notice";

/*
 * Skills challenges (AI scope wave 2; behind `video.skillsChallenges`).
 *
 * /development/skills — the coach picks a team, sets a challenge from the sport's catalogue
 * (`skillChallengesFor` through `sport()`, answered by the server as `catalogue`) and sees the
 * team's challenges. /development/skills/:challengeId — the leaderboard (the whole team for its
 * coach), attempts the worker was unsure about (accept or reject), every attempt, and closing.
 * Families record from the app; the console is the coach's view. The server decides who sees
 * what; this screen only shows the answer.
 *
 * One Volt action per view: "Set challenge" on the list, none on the detail (accept / reject are
 * per row).
 */

type T = ReturnType<typeof useT>;

export const skillKindLabel = (t: T, sportKey: string, kind: string) =>
  t.dynamic(`console.skills.kind.${skillLabelKey(sportKey, kind as SkillChallengeKind)}`, kind);

export function skillValueText(t: T, unit: "count" | "s", value: number | null) {
  if (value === null) return "—";
  const d = skillValueDisplay(unit, value);
  const n = formatNumber(d.value, { maximumFractionDigits: d.decimals });
  return unit === "s" ? t("console.skills.seconds", { value: n }) : n;
}

const STATUS_TONE: Record<string, "success" | "warning" | "danger" | "default"> = {
  scored: "success",
  needs_review: "warning",
  rejected: "danger",
  failed: "danger",
  processing: "default",
  awaiting_upload: "default",
};
const STATUS_ICON = {
  scored: CircleCheck,
  needs_review: CircleExclamation,
  rejected: CircleExclamation,
  failed: CircleExclamation,
  processing: Clock,
  awaiting_upload: Clock,
} as const;

function AttemptStatus({ status }: { status: string }) {
  const t = useT();
  const Icon = STATUS_ICON[status as keyof typeof STATUS_ICON] ?? Clock;
  return (
    <Chip color={STATUS_TONE[status] ?? "default"} size="sm" variant="soft">
      <Icon aria-hidden className="size-3.5" />
      <Chip.Label>{t.dynamic(`console.skills.status.${status}`, status)}</Chip.Label>
    </Chip>
  );
}

function HowNote() {
  const t = useT();
  return (
    <p className="type-small flex items-start gap-1.5 text-muted">
      <AiMark size={12} />
      <span>{t("console.skills.howNote")}</span>
    </p>
  );
}

// --- the list -----------------------------------------------------------------------------------

export function SkillsChallengesView() {
  const t = useT();
  const on = useFlag("video.skillsChallenges") === true;
  const [params, setParams] = useSearchParams();
  const teams = useSkillTeams(on);
  const coached = useMemo(() => (teams.data ?? []).filter((x) => x.coach), [teams.data]);
  const teamId = (params.get("team") ?? coached[0]?.id ?? null) as Id<"team"> | null;
  const list = useTeamSkillChallenges(teamId ?? undefined, on && !!teamId);

  if (!on)
    return <EmptyState title={t("console.skills.off.title")} why={t("console.skills.off.body")} />;
  const title = t("console.skills.title");
  if (teams.isError)
    return (
      <div className="space-y-6">
        <PageHeader title={title} />
        <ErrorNote error={teams.error} onRetry={() => void teams.refetch()} />
      </div>
    );
  if (teams.isPending)
    return (
      <div className="space-y-6">
        <PageHeader title={title} />
        <DetailSkeleton label={t("console.skills.loading")} rows={5} />
      </div>
    );
  if (!coached.length)
    return (
      <div className="space-y-6">
        <PageHeader description={t("console.skills.description")} title={title} />
        <EmptyState
          title={t("console.skills.noTeams.title")}
          why={t("console.skills.noTeams.body")}
        />
      </div>
    );

  return (
    <div className="space-y-6">
      <PageHeader description={t("console.skills.description")} title={title} />
      <TeamCombobox
        className="w-full sm:w-60"
        clearable={false}
        label={t("console.skills.team")}
        teams={coached.map((x) => ({ id: x.id, name: x.name, sportKey: x.sportKey }))}
        value={teamId}
        onChange={(v) => v && setParams({ team: v }, { replace: true })}
      />
      {teamId && list.data ? (
        <>
          {list.data.coach ? (
            <CreatePanel
              catalogue={list.data.catalogue}
              sportKey={list.data.team.sportKey}
              teamId={teamId}
            />
          ) : null}
          <Panel title={t("console.skills.challengesTitle")}>
            {list.data.challenges.length === 0 ? (
              <p className="type-small text-muted">{t("console.skills.noChallenges")}</p>
            ) : (
              <ul className="-mx-(--density-card-p)">
                {list.data.challenges.map((c) => (
                  <ChallengeRow key={c.id} c={c} />
                ))}
              </ul>
            )}
          </Panel>
        </>
      ) : list.isError ? (
        <ErrorNote error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <DetailSkeleton label={t("console.skills.loading")} rows={4} />
      )}
      <HowNote />
    </div>
  );
}

function CreatePanel({
  teamId,
  sportKey,
  catalogue,
}: {
  teamId: Id<"team">;
  sportKey: string;
  catalogue: readonly string[];
}) {
  const t = useT();
  const create = useCreateSkillChallenge();
  const [kind, setKind] = useState<string | null>(null);
  const [note, setNote] = useState("");
  if (!catalogue.length)
    return (
      <Panel title={t("console.skills.createTitle")}>
        <p className="type-small text-muted">{t("console.skills.noCatalogue")}</p>
      </Panel>
    );
  const submit = async () => {
    if (!kind) return;
    try {
      await create.mutateAsync({ teamId, kind, note: note.trim() || null });
      notify.success(t("console.skills.created"));
      setKind(null);
      setNote("");
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.skills.createFailed"));
    }
  };
  return (
    <Panel description={t("console.skills.createHelp")} title={t("console.skills.createTitle")}>
      <div className="flex flex-wrap items-end gap-3">
        <EnumCombobox
          className="w-full sm:w-64"
          label={t("console.skills.kindLabel")}
          options={catalogue.map((k) => ({
            id: k,
            label: skillKindLabel(t, sportKey, k),
            description: t.dynamic(`console.skills.kindHelp.${k}`, ""),
          }))}
          value={kind}
          onChange={setKind}
        />
        <TextField className="w-full sm:w-80" name="note" value={note} onChange={setNote}>
          <Label>{t("console.skills.noteLabel")}</Label>
          <Input maxLength={200} placeholder={t("console.skills.notePlaceholder")} />
        </TextField>
        <Button
          isDisabled={!kind}
          isPending={create.isPending}
          variant="primary"
          onPress={() => void submit()}
        >
          {t("console.skills.create")}
        </Button>
      </div>
    </Panel>
  );
}

function ChallengeRow({ c }: { c: SkillChallengeView }) {
  const t = useT();
  const open = c.status === "open";
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-t border-separator px-4 py-3">
      <div className="min-w-0 space-y-1">
        <Link className="font-medium text-link" to={c.id}>
          {skillKindLabel(t, c.sportKey, c.kind)}
        </Link>
        <p className="type-small text-muted">
          {t("console.skills.rowMeta", {
            date: formatDate(c.createdAt),
            ranked: c.ranked,
            attempts: c.attempts,
          })}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {c.toReview > 0 ? (
          <Chip color="warning" size="sm" variant="soft">
            <CircleExclamation aria-hidden className="size-3.5" />
            <Chip.Label>{t("console.skills.toReview", { count: c.toReview })}</Chip.Label>
          </Chip>
        ) : null}
        <Chip color={open ? "success" : "default"} size="sm" variant="soft">
          {open ? (
            <CircleCheck aria-hidden className="size-3.5" />
          ) : (
            <Lock aria-hidden className="size-3.5" />
          )}
          <Chip.Label>{open ? t("console.skills.open") : t("console.skills.closed")}</Chip.Label>
        </Chip>
      </div>
    </li>
  );
}

// --- one challenge ------------------------------------------------------------------------------

export function SkillChallengeRoute() {
  const { challengeId } = useParams();
  return <SkillChallengeDetailView id={challengeId as Id<"skillChallenge">} />;
}

export function SkillChallengeDetailView({ id }: { id: Id<"skillChallenge"> }) {
  const t = useT();
  const tn = useTn();
  const on = useFlag("video.skillsChallenges") === true;
  const q = useSkillChallenge(id, on);
  const close = useCloseSkillChallenge();
  const [confirm, setConfirm] = useState<{ spec: ConfirmSpec; run: () => Promise<unknown> } | null>(
    null,
  );

  if (!on)
    return <EmptyState title={t("console.skills.off.title")} why={t("console.skills.off.body")} />;
  if (q.isError)
    return (
      <div className="space-y-6">
        <PageHeader title={t("console.skills.title")} />
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </div>
    );
  if (q.isPending)
    return (
      <div className="space-y-6">
        <PageHeader title={t("console.skills.title")} />
        <DetailSkeleton label={t("console.skills.loading")} rows={6} />
      </div>
    );
  const d = q.data;
  const c = d.challenge;
  const def = SKILL_CHALLENGES[c.kind as SkillChallengeKind];
  const toReview = d.attempts.filter((x) => x.status === "needs_review");
  const askClose = () =>
    setConfirm({
      spec: {
        title: t("console.skills.closeTitle"),
        body: t("console.skills.closeBody"),
        confirmLabel: t("console.skills.close"),
      },
      run: async () => {
        try {
          await close.mutateAsync({ id: c.id });
          notify.success(t("console.skills.closedToast"));
        } catch (e) {
          notify.danger(isApiError(e) ? e.message : t("console.skills.closeFailed"));
        }
      },
    });

  return (
    <div className="space-y-6">
      <PageHeader
        title={skillKindLabel(t, c.sportKey, c.kind)}
        description={t("console.skills.detailSubtitle", {
          team: d.team.name,
          date: formatDate(c.createdAt),
        })}
        actions={
          d.coach && c.status === "open" ? (
            <Button variant="secondary" onPress={askClose}>
              {t("console.skills.close")}
            </Button>
          ) : null
        }
      />
      {/* A page notice: the board or an attempt holds a score the demo engine made (server's mark). */}
      <SampleResultNotice sample={d.sample || anySampleResult(d.attempts)} />
      {/* Where the board's and the attempts' scores were processed (the server's answers, folded). */}
      <ProcessedInNotice processedIn={processedAbroadOf([d, ...d.attempts])} />
      {c.note ? <p className="type-small">{c.note}</p> : null}
      {d.coach && toReview.length ? (
        <Panel description={t("console.skills.reviewHelp")} title={t("console.skills.reviewTitle")}>
          <ul className="-mx-(--density-card-p)">
            {toReview.map((x) => (
              <ReviewRow key={x.id} unit={def.unit} x={x} />
            ))}
          </ul>
        </Panel>
      ) : null}
      <Panel
        description={
          d.showNames ? t("console.skills.boardNamesOn") : t("console.skills.boardNamesOff")
        }
        title={t("console.skills.boardTitle")}
      >
        {d.leaderboard.length === 0 ? (
          <p className="type-small text-muted">{t("console.skills.boardEmpty")}</p>
        ) : (
          <SummaryTable<SkillBoardRow>
            caption={t("console.skills.boardTitle")}
            getRowId={(r, i) => `${r.rank}-${i}`}
            minWidth={420}
            rows={d.leaderboard}
            columns={[
              { id: "rank", header: t("console.skills.colRank"), cell: (r) => r.rank },
              {
                id: "name",
                header: t("console.skills.colPlayer"),
                cell: (r) => r.name ?? t("console.skills.anonymous"),
              },
              {
                id: "value",
                header: t("console.skills.colResult"),
                align: "end",
                cell: (r) => skillValueText(t, def.unit, r.value),
              },
            ]}
          />
        )}
      </Panel>
      <Panel title={t("console.skills.attemptsTitle")}>
        {d.attempts.length === 0 ? (
          <p className="type-small text-muted">{t("console.skills.attemptsEmpty")}</p>
        ) : (
          <SummaryTable<SkillAttemptView>
            caption={t("console.skills.attemptsTitle")}
            getRowId={(x) => x.id}
            minWidth={560}
            rows={d.attempts}
            columns={[
              { id: "player", header: t("console.skills.colPlayer"), cell: (x) => x.athleteName },
              {
                id: "value",
                header: t("console.skills.colResult"),
                align: "end",
                cell: (x) => skillValueText(t, def.unit, x.value),
              },
              {
                id: "status",
                header: t("console.skills.colStatus"),
                cell: (x) => attemptStatusCell(x),
              },
              {
                id: "date",
                header: t("console.skills.colDate"),
                cell: (x) => formatDate(x.createdAt),
              },
              {
                id: "actions",
                header: <span className="sr-only">{t("console.skills.colActions")}</span>,
                align: "end",
                cell: (x) => deleteAttemptCell(x, setConfirm),
              },
            ]}
          />
        )}
        <p className="type-small mt-3 flex items-center gap-1.5 text-muted">
          <ShieldCheck aria-hidden className="size-3.5" />
          {tn("console.skills.clipNote")}
        </p>
      </Panel>
      <HowNote />
      <ConfirmDialog
        isOpen={!!confirm}
        spec={confirm?.spec ?? null}
        onConfirm={() => confirm?.run()}
        onOpenChange={(o) => !o && setConfirm(null)}
      />
    </div>
  );
}

function ReviewRow({ x, unit }: { x: SkillAttemptView; unit: "count" | "s" }) {
  const t = useT();
  const review = useReviewSkillAttempt();
  const decide = async (decision: "accept" | "reject") => {
    try {
      const done = await review.mutateAsync({ id: x.id, decision });
      // A sample score (the server's mark) counts on the board only, never on progress: say so.
      notify.success(
        decision === "reject"
          ? t("console.skills.rejected")
          : done.sample
            ? t("console.skills.acceptedSample")
            : t("console.skills.accepted"),
      );
    } catch (e) {
      notify.danger(isApiError(e) ? e.message : t("console.skills.reviewFailed"));
    }
  };
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 border-t border-separator px-4 py-3">
      <div className="min-w-0 space-y-1">
        <p className="font-medium tabular-nums">
          {x.athleteName}
          <span className="ms-2 font-normal">{skillValueText(t, unit, x.value)}</span>
        </p>
        <p className="type-small text-muted">
          {x.flags.length
            ? x.flags.map((f) => t.dynamic(`console.skills.flag.${f}`, f)).join(" · ")
            : t("console.skills.lowConfidence")}
        </p>
      </div>
      <div className="flex gap-2">
        {x.value !== null && x.value > 0 ? (
          <Button
            isPending={review.isPending}
            size="sm"
            variant="secondary"
            onPress={() => void decide("accept")}
          >
            {t("console.skills.accept")}
          </Button>
        ) : null}
        <Button
          isPending={review.isPending}
          size="sm"
          variant="danger-soft"
          onPress={() => void decide("reject")}
        >
          {t("console.skills.reject")}
        </Button>
      </div>
    </li>
  );
}

/** Cells of the attempts table: module-level, not components defined during render. */
function attemptStatusCell(x: SkillAttemptView) {
  return <AttemptStatus status={x.status} />;
}

function deleteAttemptCell(
  x: SkillAttemptView,
  onAsk: (c: { spec: ConfirmSpec; run: () => Promise<unknown> }) => void,
) {
  return x.canDelete ? <DeleteAttempt x={x} onAsk={(s) => onAsk(s)} /> : null;
}

function DeleteAttempt({
  x,
  onAsk,
}: {
  x: SkillAttemptView;
  onAsk: (c: { spec: ConfirmSpec; run: () => Promise<unknown> }) => void;
}) {
  const t = useT();
  const del = useDeleteSkillAttempt();
  return (
    <Button
      aria-label={t("console.skills.deleteA11y", { name: x.athleteName })}
      size="sm"
      variant="tertiary"
      onPress={() =>
        onAsk({
          spec: {
            title: t("console.skills.deleteTitle"),
            body: t("console.skills.deleteBody"),
            confirmLabel: t("console.skills.delete"),
          },
          run: async () => {
            try {
              await del.mutateAsync({ id: x.id });
              notify.success(t("console.skills.deleted"));
            } catch (e) {
              notify.danger(isApiError(e) ? e.message : t("console.skills.deleteFailed"));
            }
          },
        })
      }
    >
      {t("console.skills.delete")}
    </Button>
  );
}
