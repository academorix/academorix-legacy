import type { AdminAthleteDetail, AdminTeamRow, TransferView } from "@academorix/api";
import {
  useAdminEligibilityPreview,
  useAdminTeams,
  useCompleteTransfer,
  useDecideTransfer,
  useEndEnrollment,
  useEnrollAthlete,
} from "@academorix/api/react";
import {
  ENROLLMENT_END_REASONS,
  OPEN_TRANSFER_STATUSES,
  SQUAD_ROLES,
  type EnrollmentEndReason,
  type Id,
  type IsoDate,
  type SquadRole,
} from "@academorix/domain";
import { ArrowRight, Plus } from "@gravity-ui/icons";
import { Button, Description, Label, Switch } from "@heroui/react";
import { errorSentence, notify } from "@/components/platform/notify";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";

import type { FieldValue } from "../crud/types";
import { useStackedOverlay } from "../drawer";
import { CreateFlow } from "../flows/create-flow";
import { defineCreateFlow, type StepRenderProps } from "../flows/types";
import { formatDate } from "../format";
import { SportTag } from "../programme";
import { CheckLine, TransferStatusChip } from "./chips";
import { NoteDialog, type NoteDialogSpec } from "./note-dialog";
import { TabHeader } from "./profile-kit";
import { StepNote, today } from "./register-flow";

/*
 * Profile tab: Enrollments & transfers. Active placements first; "Request transfer"
 * opens the stepped transfer flow (/athletes/:id/transfer); approvers approve / reject
 * (note required) and complete once the effective date arrives; the requester or an
 * approver can cancel. Enroll in another team (multi-sport) and end an enrollment are
 * stacked drawers. The server's `can` / `canDecide` / `completeBlockedReason` decide.
 */

const SQUAD_LABEL: Readonly<Record<SquadRole, string>> = {
  player: "Player",
  captain: "Captain",
  trialist: "Trialist",
};

// --- enroll (stacked drawer) -------------------------------------------------------------

interface EnrollValues {
  [k: string]: FieldValue;
  teamId: string | null;
  squadRole: string | null;
  jerseyNumber: number | null;
  startedOn: string | null;
  ageOverride: boolean;
  blocked: string | null;
  canOverride: boolean;
}
interface EnrollData {
  athleteId: Id<"athlete">;
  teams: readonly AdminTeamRow[];
  current: ReadonlySet<string>;
}

function EnrollEligibility({ values, data, set }: StepRenderProps<EnrollValues, EnrollData>) {
  const preview = useAdminEligibilityPreview(
    values.teamId ? { teamId: values.teamId as Id<"team">, athleteId: data.athleteId } : null,
  );
  const p = values.teamId ? preview.data : undefined;
  const blocked = p?.enrollmentBlockedReason ?? null;
  const canOverride = p?.canOverrideAge ?? false;
  useEffect(() => {
    if (values.blocked !== blocked) set("blocked", blocked);
    if (values.canOverride !== canOverride) set("canOverride", canOverride);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, canOverride]);
  if (!values.teamId) return null;
  if (preview.isError) return <StepNote tone="danger">{errorSentence(preview.error)}</StepNote>;
  if (!p)
    return (
      <p aria-busy="true" className="type-small text-muted" role="status">
        Checking eligibility…
      </p>
    );
  return (
    <section aria-label="Eligibility" className="space-y-2 rounded-lg border border-separator p-4">
      <p className="type-small text-muted">
        {p.team.seasonName} · {p.team.enrolled} of {p.team.capacity} places taken · born into{" "}
        {p.ageGroupForDob}
      </p>
      <ul className="divide-y divide-separator">
        {p.result.checks.map((c) => (
          <CheckLine key={c.key} detail={c.detail} label={c.label} state={c.state} />
        ))}
      </ul>
      {blocked ? <StepNote tone={canOverride ? "warning" : "danger"}>{blocked}</StepNote> : null}
      {canOverride ? (
        <Switch isSelected={values.ageOverride} onChange={(on) => set("ageOverride", on)}>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Switch.Content>
            <Label>Enroll outside the age group (playing up)</Label>
            <Description>Owners and admins only.</Description>
          </Switch.Content>
        </Switch>
      ) : null}
    </section>
  );
}

const enrollFlow = defineCreateFlow<EnrollValues, EnrollData>({
  id: "m2.enroll",
  resource: "athletes",
  tier: "drawer",
  module: "M2",
  title: "Enroll in a team",
  description: "Athletes can play more than one sport; one active place per team.",
  submitLabel: "Enroll",
  review: false,
  draft: false,
  action: "edit",
  initialValues: () => ({
    teamId: null,
    squadRole: "player",
    jerseyNumber: null,
    startedOn: today(),
    ageOverride: false,
    blocked: null,
    canOverride: false,
  }),
  steps: [
    {
      id: "enroll",
      title: "Team",
      fields: (d) => [
        {
          name: "teamId",
          label: "Team",
          kind: "select",
          required: true,
          wide: true,
          options: d.teams
            .filter((t) => t.team.status !== "archived" && !d.current.has(t.team.id))
            .map((t) => ({ id: t.team.id as string, label: `${t.team.name} · ${t.branchName}` }))
            .sort((a, b) => a.label.localeCompare(b.label)),
        },
        {
          name: "squadRole",
          label: "Squad role",
          kind: "select",
          options: SQUAD_ROLES.map((r) => ({ id: r, label: SQUAD_LABEL[r] })),
        },
        { name: "jerseyNumber", label: "Jersey number", kind: "number", min: 0, max: 99 },
        { name: "startedOn", label: "Starts", kind: "date", required: true },
      ],
      render: (p) => <EnrollEligibility {...p} />,
      validate: (v): Record<string, string> =>
        v.teamId && v.blocked && !(v.canOverride && v.ageOverride) ? { teamId: v.blocked } : {},
    },
  ],
});

// --- end enrollment (stacked drawer) -------------------------------------------------------

interface EndValues {
  [k: string]: FieldValue;
  reason: string | null;
  endedOn: string | null;
}

const endFlow = defineCreateFlow<EndValues, { teamName: string }>({
  id: "m2.end-enrollment",
  resource: "athletes",
  tier: "drawer",
  module: "M2",
  title: "End enrollment",
  submitLabel: "End enrollment",
  review: false,
  draft: false,
  action: "edit",
  initialValues: () => ({ reason: null, endedOn: today() }),
  steps: [
    {
      id: "end",
      title: "Why and when",
      description: "The enrollment stays on the athlete's history. To move teams, use a transfer.",
      fields: () => [
        {
          name: "reason",
          label: "Reason",
          kind: "select",
          required: true,
          options: (Object.keys(ENROLLMENT_END_REASONS) as EnrollmentEndReason[])
            .filter((r) => r !== "transfer" && r !== "archived")
            .map((r) => ({ id: r, label: ENROLLMENT_END_REASONS[r] })),
        },
        { name: "endedOn", label: "Last day", kind: "date", required: true },
      ],
    },
  ],
});

// --- the tab ---------------------------------------------------------------------------------

export function EnrollmentsTab({ detail }: { detail: AdminAthleteDetail }) {
  const navigate = useNavigate();
  const stack = useStackedOverlay();
  const teams = useAdminTeams();
  const enroll = useEnrollAthlete();
  const end = useEndEnrollment();
  const decide = useDecideTransfer();
  const complete = useCompleteTransfer();
  const [session, setSession] = useState(0);
  const [ending, setEnding] = useState<{ id: Id<"enrollment">; teamName: string } | null>(null);
  const [confirm, setConfirm] = useState<NoteDialogSpec | null>(null);
  const [completing, setCompleting] = useState<string | null>(null);

  const active = detail.enrollments.filter((e) => e.endedOn === null);
  const past = detail.enrollments.filter((e) => e.endedOn !== null);
  const openTransferFor = (enrollmentId: string) =>
    detail.transfers.find(
      (t) => t.fromEnrollmentId === enrollmentId && OPEN_TRANSFER_STATUSES.includes(t.status),
    );
  const archived = detail.athlete.status === "archived";

  const decideSpec = (
    t: TransferView,
    decision: "approve" | "reject" | "cancel",
  ): NoteDialogSpec => ({
    title:
      decision === "approve"
        ? `Approve transfer to ${t.toTeam.name}?`
        : decision === "reject"
          ? `Reject transfer to ${t.toTeam.name}?`
          : "Cancel this transfer?",
    body:
      decision === "approve"
        ? `It completes on ${formatDate(t.effectiveOn)} — the old enrollment closes and the new one opens.`
        : decision === "reject"
          ? "The requester sees your note. The athlete stays where they are."
          : "The request is withdrawn. The athlete stays where they are.",
    confirmLabel:
      decision === "approve" ? "Approve" : decision === "reject" ? "Reject" : "Cancel transfer",
    tone: decision === "approve" ? "default" : "danger",
    note:
      decision === "approve"
        ? undefined
        : {
            label: decision === "reject" ? "Note to the requester" : "Note (optional)",
            required: decision === "reject",
          },
    run: async (note) => {
      await decide.mutateAsync({ transferId: t.id, decision, note: note || undefined });
      notify.success(
        decision === "approve"
          ? "Transfer approved"
          : decision === "reject"
            ? "Transfer rejected"
            : "Transfer cancelled",
      );
    },
  });

  return (
    <div className="space-y-5">
      <TabHeader
        action={
          detail.can.enroll && !archived ? (
            <Button
              variant="primary"
              onPress={() => {
                setSession((s) => s + 1);
                stack.setIsOpen("profile-enroll", true);
              }}
            >
              <Plus aria-hidden className="size-4" />
              Enroll in a team
            </Button>
          ) : null
        }
        title="Current enrollments"
      >
        One active place per team; athletes can play more than one sport.
      </TabHeader>
      {active.length === 0 ? (
        <p className="type-small rounded-md bg-surface-secondary px-3 py-3 text-muted">
          Not placed in a team.
        </p>
      ) : (
        <ul className="space-y-2">
          {active.map((e) => {
            const open = openTransferFor(e.id);
            return (
              <li key={e.id} className="rounded-lg border border-separator px-4 py-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      <SportTag sportKey={e.team.sportKey} />
                      {e.team.name}
                    </p>
                    <p className="type-small text-muted">
                      {e.branchName} · {e.seasonName} · {SQUAD_LABEL[e.squadRole]}
                      {e.jerseyNumber !== null ? ` · #${e.jerseyNumber}` : ""} · since{" "}
                      {formatDate(e.startedOn)}
                    </p>
                    {open ? (
                      <p className="type-small mt-1 text-muted">
                        Transfer to {open.toTeam.name} —{" "}
                        {open.status === "requested" ? "awaiting approval" : "approved"}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1">
                    {detail.can.requestTransfer && !open ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => void navigate(`transfer?enrollment=${e.id}`)}
                      >
                        Request transfer
                      </Button>
                    ) : null}
                    {detail.can.enroll && !open ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onPress={() => {
                          setEnding({ id: e.id, teamName: e.team.name });
                          setSession((s) => s + 1);
                          stack.setIsOpen("profile-end-enrollment", true);
                        }}
                      >
                        End
                      </Button>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <TabHeader title="Transfers">
        Team and branch moves need approval by an owner, admin or branch manager.
      </TabHeader>
      {detail.transfers.length === 0 ? (
        <p className="type-small text-muted">No transfers.</p>
      ) : (
        <ul className="space-y-2">
          {detail.transfers.map((t) => {
            const isOpen = OPEN_TRANSFER_STATUSES.includes(t.status);
            return (
              <li key={t.id} className="rounded-lg border border-separator px-4 py-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="flex flex-wrap items-center gap-1.5 font-medium">
                      {t.fromTeam.name}
                      <ArrowRight
                        aria-label="to"
                        className="size-3.5 text-muted rtl:-scale-x-100"
                      />
                      {t.toTeam.name}
                    </p>
                    <p className="type-small text-muted">
                      {t.kind === "branch"
                        ? `Branch move · ${t.fromBranchName} → ${t.toBranchName}`
                        : `Team move · ${t.toBranchName}`}{" "}
                      · effective {formatDate(t.effectiveOn)} · {t.toSeasonName}
                    </p>
                    <p className="type-small">
                      “{t.reason}” — {t.requestedByName}
                    </p>
                    {t.decidedByName ? (
                      <p className="type-small text-muted">
                        {t.status === "rejected"
                          ? "Rejected"
                          : t.status === "cancelled"
                            ? "Cancelled"
                            : "Approved"}{" "}
                        by {t.decidedByName}
                        {t.decisionNote ? ` — “${t.decisionNote}”` : ""}
                      </p>
                    ) : null}
                    {isOpen && t.completeBlockedReason ? (
                      <p className="type-small text-muted">{t.completeBlockedReason}</p>
                    ) : null}
                  </div>
                  <TransferStatusChip status={t.status} />
                </div>
                {isOpen && (t.canDecide || t.canComplete || detail.can.requestTransfer) ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {t.canDecide ? (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          onPress={() => setConfirm(decideSpec(t, "approve"))}
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="danger-soft"
                          onPress={() => setConfirm(decideSpec(t, "reject"))}
                        >
                          Reject
                        </Button>
                      </>
                    ) : null}
                    {t.canComplete ? (
                      <Button
                        isPending={completing === t.id}
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          setCompleting(t.id);
                          complete
                            .mutateAsync({ transferId: t.id })
                            .then(() => notify.success(`Moved to ${t.toTeam.name}`))
                            .catch((e: unknown) => notify.danger(errorSentence(e)))
                            .finally(() => setCompleting(null));
                        }}
                      >
                        Complete transfer
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => setConfirm(decideSpec(t, "cancel"))}
                    >
                      Cancel transfer
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <TabHeader title="Past enrollments" />
      {past.length === 0 ? (
        <p className="type-small text-muted">None yet.</p>
      ) : (
        <ul className="divide-y divide-separator rounded-lg border border-separator">
          {past.map((e) => (
            <li key={e.id} className="px-4 py-3">
              <p className="font-medium">{e.team.name}</p>
              <p className="type-small text-muted">
                {e.branchName} · {e.seasonName} · {formatDate(e.startedOn)} –{" "}
                {formatDate(e.endedOn!)}
                {e.endReason ? ` · ${ENROLLMENT_END_REASONS[e.endReason]}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}

      {detail.can.enroll ? (
        <>
          <CreateFlow
            key={`enroll-${session}`}
            data={
              teams.data
                ? {
                    athleteId: detail.athlete.id,
                    teams: teams.data,
                    current: new Set(active.map((e) => e.teamId as string)),
                  }
                : undefined
            }
            flow={enrollFlow}
            mode={{ kind: "stacked", id: "profile-enroll" }}
            onSubmit={async (v) => {
              await enroll.mutateAsync({
                athleteId: detail.athlete.id,
                teamId: v.teamId as Id<"team">,
                squadRole: (v.squadRole ?? "player") as SquadRole,
                jerseyNumber: v.jerseyNumber,
                startedOn: (v.startedOn ?? today()) as IsoDate,
                ageOverride: v.ageOverride || undefined,
              });
              notify.success("Enrolled");
            }}
          />
          <CreateFlow
            key={`end-${session}`}
            data={{ teamName: ending?.teamName ?? "" }}
            flow={{
              ...endFlow,
              title: ending ? `End enrollment · ${ending.teamName}` : endFlow.title,
            }}
            mode={{ kind: "stacked", id: "profile-end-enrollment" }}
            size="sm"
            onSubmit={async (v) => {
              if (!ending) return;
              await end.mutateAsync({
                enrollmentId: ending.id,
                reason: v.reason as Exclude<EnrollmentEndReason, "transfer">,
                endedOn: (v.endedOn ?? today()) as IsoDate,
              });
              notify.success("Enrollment ended");
            }}
          />
        </>
      ) : null}
      <NoteDialog spec={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
