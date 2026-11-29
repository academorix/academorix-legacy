import { errorSentence, notify } from "@/components/platform/notify";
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
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useEffect, useMemo } from "react";
import { useParams, useSearchParams } from "react-router";

import { useI18n, useT } from "@/components/i18n/i18n";

import { CreateFlow } from "../flows/create-flow";
import { defineCreateFlow, type StepRenderProps } from "../flows/types";
import { formatDate } from "../format";
import { CheckLine } from "./chips";
import { StepNote, today } from "./register-flow";
import { FromTo } from "../from-to";
import { CheckingLine } from "../ui";

/*
 * M2 "Transfer" — focus tier, nested over the profile (/people/athletes/:id/transfer?enrollment=…):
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

const ROLE_LABEL: Record<string, AcademorixMessageKey> = {
  owner: "console.athletes.transfer.role.owner",
  admin: "console.athletes.transfer.role.admin",
  branch_manager: "console.athletes.transfer.role.branchManager",
  front_desk: "console.athletes.transfer.role.frontDesk",
  finance: "console.athletes.transfer.role.finance",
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
    <div className="rounded-surface border border-separator p-4">
      <Switch isSelected={isSelected} onChange={onChange}>
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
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
  const t = useT();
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
  if (!p) return <CheckingLine>{t("console.athletes.transfer.checking")}</CheckingLine>;
  return (
    <section
      aria-label={t("console.athletes.transfer.theMove")}
      className="space-y-2 rounded-surface border border-separator p-4"
    >
      <p className="font-semibold">
        {p.kind === "branch"
          ? t("console.athletes.transfer.branchMove")
          : t("console.athletes.transfer.teamMove")}
        : <FromTo from={p.from.team.name} to={p.to.team.name} />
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
  const { t, formatLocale } = useI18n();
  const preview = usePreview(values);
  const roles = preview.data?.approverRoles ?? ["owner", "admin", "branch_manager"];
  const list = roles.map((r) => (ROLE_LABEL[r] ? t(ROLE_LABEL[r]) : r));
  const who = new Intl.ListFormat(formatLocale, { type: "disjunction" }).format(list);
  return (
    <div className="space-y-3">
      <StepNote>{t("console.athletes.transfer.approvalNote", { who })}</StepNote>
      {values.approveNow ? (
        <StepNote>
          {t("console.athletes.transfer.familyTold", {
            name: fullName(data.detail.athlete),
          })}
        </StepNote>
      ) : null}
      {data.detail.can.decideTransfers ? (
        <Toggle
          help={t("console.athletes.transfer.approveNowHint")}
          isSelected={values.approveNow}
          label={t("console.athletes.transfer.approveNow")}
          onChange={(on) => set("approveNow", on)}
        />
      ) : (
        <StepNote>{t("console.athletes.transfer.queueNote")}</StepNote>
      )}
    </div>
  );
}

function buildTransferFlow(t: Translate<AcademorixMessageKey>) {
  return defineCreateFlow<TransferValues, TransferData>({
    id: "m2.transfer",
    resource: "transfers",
    tier: "drawer",
    module: "M2",
    title: t("console.athletes.transfer.title"),
    submitLabel: t("console.athletes.enrollments.requestTransfer"),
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
        title: t("console.athletes.transfer.from"),
        description: t("console.athletes.transfer.fromHint"),
        fields: (d) => [
          {
            name: "enrollmentId",
            label: t("console.athletes.transfer.currentTeam"),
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
        title: t("console.athletes.transfer.to"),
        description: t("console.athletes.transfer.toHint"),
        fields: (d, v) => {
          const from = d.detail.enrollments.find((e) => e.id === v.enrollmentId);
          return [
            {
              name: "toTeamId",
              label: t("console.athletes.transfer.newTeam"),
              kind: "select",
              required: true,
              wide: true,
              options: d.teams
                .filter(
                  (r) =>
                    r.team.status !== "archived" &&
                    r.team.id !== from?.teamId &&
                    (!from || r.team.sportKey === from.team.sportKey),
                )
                .map((r) => ({
                  id: r.team.id as string,
                  label: `${r.team.name} · ${r.branchName}`,
                }))
                .sort((a, b) => a.label.localeCompare(b.label)),
            },
            {
              name: "effectiveOn",
              label: t("console.athletes.transfer.effectiveFrom"),
              kind: "date",
              required: true,
              description: t("console.athletes.transfer.effectiveFromHint"),
            },
            {
              name: "reason",
              label: t("console.athletes.statusAction.reason"),
              kind: "textarea",
              required: true,
            },
          ];
        },
        render: (p) => <TargetPreview {...p} />,
        validate: (v): Record<string, string> => (v.blocked ? { toTeamId: v.blocked } : {}),
        summarize: (v) =>
          v.kind
            ? [
                {
                  label: t("console.athletes.transfer.kind"),
                  value:
                    v.kind === "branch"
                      ? t("console.athletes.transfer.branchMove")
                      : t("console.athletes.transfer.teamMove"),
                },
              ]
            : [],
      },
      {
        id: "carry",
        title: t("console.athletes.transfer.carry"),
        description: t("console.athletes.transfer.carryHint"),
        render: ({ values, set }) => (
          <div className="space-y-3">
            {values.kind === "branch" ? (
              <StepNote>{t("console.athletes.transfer.branchCarryNote")}</StepNote>
            ) : null}
            {(
              [
                [
                  "attributes",
                  t("console.athletes.transfer.skillRatings"),
                  t("console.athletes.transfer.skillRatingsHint"),
                ],
                [
                  "squadRole",
                  t("console.athletes.register.squadRole"),
                  t("console.athletes.transfer.squadRoleHint"),
                ],
                [
                  "jerseyNumber",
                  t("console.athletes.register.jerseyNumber"),
                  t("console.athletes.transfer.jerseyNumberHint"),
                ],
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
            label: t("console.athletes.transfer.carriesOver"),
            value:
              [
                v.attributes && t("console.athletes.transfer.skillRatings").toLowerCase(),
                v.squadRole && t("console.athletes.register.squadRole").toLowerCase(),
                v.jerseyNumber && t("console.athletes.register.jerseyNumber").toLowerCase(),
              ]
                .filter(Boolean)
                .join(", ") || t("console.athletes.transfer.nothing"),
          },
        ],
      },
      {
        id: "approval",
        title: t("console.athletes.transfer.approval"),
        render: (p) => <ApprovalStep {...p} />,
        summarize: (v) => [
          {
            label: t("console.athletes.transfer.approval"),
            value: v.approveNow
              ? t("console.athletes.transfer.approvedByYou")
              : t("console.athletes.transfer.toQueue"),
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
  const tr = useT();
  const flow = useMemo(() => buildTransferFlow(tr), [tr]);

  const data: TransferData | undefined =
    detail.data && teams.data
      ? { detail: detail.data, teams: teams.data, preselect: search.get("enrollment") }
      : undefined;

  return (
    <CreateFlow
      data={data}
      draftScope={id}
      flow={flow}
      size="md"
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
            ? tr("console.athletes.transfer.approvedEffective", { date: formatDate(t.effectiveOn) })
            : tr("console.athletes.transfer.requested"),
        );
      }}
    />
  );
}
