import type { AdminAthleteDetail, AdminTeamRow } from "@academorix/api";
import {
  useAdminAthlete,
  useAdminTeams,
  useAdminTransferPreview,
  useDecideTransfer,
  useRequestTransfer,
} from "@academorix/api/react";
import { fullName, type Id, type IsoDate } from "@academorix/domain";
import { Description, Label, Switch } from "@heroui/react";
import { errorSentence, notify } from "@/components/platform/notify";
import { useEffect, useMemo } from "react";
import { useParams, useSearchParams } from "react-router";

import { CreateFlow } from "../flows/create-flow";
import { defineCreateFlow, type StepRenderProps } from "../flows/types";
import { formatDate } from "../format";
import { CheckLine } from "./chips";
import { StepNote, today } from "./register-flow";
import { FromTo } from "../from-to";

/*
 * M2 "Transfer" — focus tier, nested over the profile (/athletes/:id/transfer?enrollment=…):
 *   From → To (team or branch, effective date) → What carries over → Approval → Review
 * `adminTransferPreview` gives the kind, the carry-over defaults (branch moves leave
 * per-branch skill data behind, D1), eligibility at the target and any blocker. Every
 * transfer needs approval; an approver can approve it in the same step.
 */

interface TransferValues {
  [k: string]: unknown;
  idempotencyKey: string;
  enrollmentId: string | null;
  toTeamId: string | null;
  effectiveOn: string | null;
  reason: string;
  attributes: boolean;
  squadRole: boolean;
  jerseyNumber: boolean;
  /** Carry-over switches the user changed (the preview's defaults don't overwrite them). */
  touched: boolean;
  approveNow: boolean;
  blocked: string | null;
  kind: "team" | "branch" | null;
}

interface TransferData {
  detail: AdminAthleteDetail;
  teams: readonly AdminTeamRow[];
  preselect: string | null;
}

const ROLE_LABEL: Record<string, string> = {
  owner: "owner",
  admin: "admin",
  branch_manager: "branch manager",
  front_desk: "front desk",
  finance: "finance",
};

function Toggle({
  label,
  help,
  isSelected,
  onChange,
}: {
  label: string;
  help: string;
  isSelected: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div className="rounded-lg border border-separator p-4">
      <Switch isSelected={isSelected} onChange={onChange}>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        <Switch.Content>
          <Label>{label}</Label>
          <Description>{help}</Description>
        </Switch.Content>
      </Switch>
    </div>
  );
}

function usePreview(v: TransferValues) {
  return useAdminTransferPreview(
    v.enrollmentId && v.toTeamId && v.effectiveOn
      ? {
          enrollmentId: v.enrollmentId as Id<"enrollment">,
          toTeamId: v.toTeamId as Id<"team">,
          effectiveOn: v.effectiveOn as IsoDate,
        }
      : null,
  );
}

function TargetPreview({ values, set }: StepRenderProps<TransferValues, TransferData>) {
  const preview = usePreview(values);
  const p = values.toTeamId ? preview.data : undefined;
  const blocked = p?.blockedReason ?? null;
  const kind = p?.kind ?? null;
  useEffect(() => {
    if (values.blocked !== blocked) set("blocked", blocked);
    if (values.kind !== kind) set("kind", kind);
    if (p && !values.touched) {
      if (values.attributes !== p.carryOver.attributes) set("attributes", p.carryOver.attributes);
      if (values.squadRole !== p.carryOver.squadRole) set("squadRole", p.carryOver.squadRole);
      if (values.jerseyNumber !== p.carryOver.jerseyNumber)
        set("jerseyNumber", p.carryOver.jerseyNumber);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, kind, p]);

  if (!values.toTeamId || !values.effectiveOn) return null;
  if (preview.isError) return <StepNote tone="danger">{errorSentence(preview.error)}</StepNote>;
  if (!p)
    return (
      <p aria-busy="true" className="type-small text-muted" role="status">
        Checking the move…
      </p>
    );
  return (
    <section aria-label="The move" className="space-y-2 rounded-lg border border-separator p-4">
      <p className="font-semibold">
        {p.kind === "branch" ? "Branch move" : "Team move"}:{" "}
        <FromTo from={p.from.team.name} to={p.to.team.name} />
      </p>
      <p className="type-small text-muted">
        <FromTo from={p.from.branchName} to={p.to.branchName} /> · <bdi>{p.to.seasonName}</bdi>
      </p>
      <ul className="divide-y divide-separator">
        {p.eligibility.checks.map((c) => (
          <CheckLine key={c.key} detail={c.detail} label={c.label} state={c.state} />
        ))}
      </ul>
      {blocked ? <StepNote tone="danger">{blocked}</StepNote> : null}
    </section>
  );
}

function ApprovalStep({ values, data, set }: StepRenderProps<TransferValues, TransferData>) {
  const preview = usePreview(values);
  const roles = preview.data?.approverRoles ?? ["owner", "admin", "branch_manager"];
  const list = roles.map((r) => ROLE_LABEL[r] ?? r);
  const who = list.length > 1 ? `${list.slice(0, -1).join(", ")} or ${list.at(-1)}` : list[0];
  return (
    <div className="space-y-3">
      <StepNote>
        Every transfer needs approval by an {who}. Once approved it completes on the effective date
        — the old enrollment closes and a new one opens.
      </StepNote>
      {data.detail.can.decideTransfers ? (
        <Toggle
          help="You're an approver — skip the approval queue."
          isSelected={values.approveNow}
          label="Approve it now"
          onChange={(on) => set("approveNow", on)}
        />
      ) : (
        <StepNote>
          It goes to the approval queue; you'll see the decision on the athlete's profile.
        </StepNote>
      )}
    </div>
  );
}

function buildTransferFlow() {
  return defineCreateFlow<TransferValues, TransferData>({
    id: "m2.transfer",
    resource: "transfers",
    tier: "focus",
    module: "M2",
    title: "Transfer athlete",
    submitLabel: "Request transfer",
    review: true,
    initialValues: (d) => {
      const active = d.detail.enrollments.filter((e) => e.endedOn === null);
      return {
        idempotencyKey: crypto.randomUUID(),
        enrollmentId: d.preselect ?? (active.length === 1 ? active[0]!.id : null),
        toTeamId: null,
        effectiveOn: today(),
        reason: "",
        attributes: true,
        squadRole: false,
        jerseyNumber: false,
        touched: false,
        approveNow: false,
        blocked: null,
        kind: null,
      };
    },
    steps: [
      {
        id: "from",
        title: "From",
        description: "The placement the athlete leaves.",
        fields: (d) => [
          {
            name: "enrollmentId",
            label: "Current team",
            kind: "select",
            required: true,
            wide: true,
            options: d.detail.enrollments
              .filter((e) => e.endedOn === null)
              .map((e) => ({
                id: e.id as string,
                label: `${e.team.name} · ${e.branchName} · ${e.seasonName}`,
              })),
          },
        ],
      },
      {
        id: "to",
        title: "To",
        description: "Same sport — another team here, or another branch.",
        fields: (d, v) => {
          const from = d.detail.enrollments.find((e) => e.id === v.enrollmentId);
          return [
            {
              name: "toTeamId",
              label: "New team",
              kind: "select",
              required: true,
              wide: true,
              options: d.teams
                .filter(
                  (t) =>
                    t.team.status !== "archived" &&
                    t.team.id !== from?.teamId &&
                    (!from || t.team.sportKey === from.team.sportKey),
                )
                .map((t) => ({
                  id: t.team.id as string,
                  label: `${t.team.name} · ${t.branchName}`,
                }))
                .sort((a, b) => a.label.localeCompare(b.label)),
            },
            {
              name: "effectiveOn",
              label: "Effective from",
              kind: "date",
              required: true,
              description: "Completes on this date once approved.",
            },
            { name: "reason", label: "Reason", kind: "textarea", required: true },
          ];
        },
        render: (p) => <TargetPreview {...p} />,
        validate: (v): Record<string, string> => (v.blocked ? { toTeamId: v.blocked } : {}),
        summarize: (v) =>
          v.kind
            ? [{ label: "Kind", value: v.kind === "branch" ? "Branch move" : "Team move" }]
            : [],
      },
      {
        id: "carry",
        title: "What carries over",
        description: "What the new enrollment inherits from the old one.",
        render: ({ values, set }) => (
          <div className="space-y-3">
            {values.kind === "branch" ? (
              <StepNote>
                Branch moves leave per-branch data (skill ratings) behind by default — each branch
                keeps its own.
              </StepNote>
            ) : null}
            {(
              [
                ["attributes", "Skill ratings", "The athlete card's attribute values."],
                ["squadRole", "Squad role", "Captain stays captain."],
                ["jerseyNumber", "Jersey number", "Only if it's free in the new team."],
              ] as const
            ).map(([key, label, help]) => (
              <Toggle
                key={key}
                help={help}
                isSelected={values[key]}
                label={label}
                onChange={(on) => {
                  set(key, on);
                  set("touched", true);
                }}
              />
            ))}
          </div>
        ),
        summarize: (v) => [
          {
            label: "Carries over",
            value:
              [
                v.attributes && "skill ratings",
                v.squadRole && "squad role",
                v.jerseyNumber && "jersey number",
              ]
                .filter(Boolean)
                .join(", ") || "Nothing",
          },
        ],
      },
      {
        id: "approval",
        title: "Approval",
        render: (p) => <ApprovalStep {...p} />,
        summarize: (v) => [
          {
            label: "Approval",
            value: v.approveNow ? "Approved by you now" : "Goes to the approval queue",
          },
        ],
      },
    ],
  });
}

export function TransferRoute() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const detail = useAdminAthlete((id ?? null) as Id<"athlete"> | null);
  const teams = useAdminTeams();
  const request = useRequestTransfer();
  const decide = useDecideTransfer();
  const flow = useMemo(buildTransferFlow, []);

  const data: TransferData | undefined =
    detail.data && teams.data
      ? { detail: detail.data, teams: teams.data, preselect: search.get("enrollment") }
      : undefined;

  return (
    <CreateFlow
      data={data}
      draftScope={id}
      flow={flow}
      subtitle={detail.data ? fullName(detail.data.athlete) : undefined}
      onSubmit={async (v) => {
        const t = await request.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          enrollmentId: v.enrollmentId as Id<"enrollment">,
          toTeamId: v.toTeamId as Id<"team">,
          effectiveOn: v.effectiveOn as IsoDate,
          reason: v.reason.trim(),
          carryOver: {
            attributes: v.attributes,
            squadRole: v.squadRole,
            jerseyNumber: v.jerseyNumber,
          },
        });
        if (v.approveNow) {
          await decide.mutateAsync({
            idempotencyKey: `${v.idempotencyKey}-approve`,
            transferId: t.id,
            decision: "approve",
          });
        }
        notify.success(
          v.approveNow
            ? `Transfer approved — effective ${formatDate(t.effectiveOn)}`
            : "Transfer requested",
        );
      }}
    />
  );
}
