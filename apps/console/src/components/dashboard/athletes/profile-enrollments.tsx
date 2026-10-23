import { EmptyState } from "@/components/platform/empty-state";
import { errorSentence, notify } from "@/components/platform/notify";
import type { AdminAthleteDetail, AdminTeamRow, CustomAttributeField } from "@academorix/api";
import {
  useAdminEligibilityPreview,
  useAdminTeams,
  useCustomAttributes,
  useEndEnrollment,
  useEnrollAthlete,
  useSetEnrollmentCustomAttributes,
} from "@academorix/api/react";
import {
  customAttributesFor,
  ENROLLMENT_END_REASONS,
  OPEN_TRANSFER_STATUSES,
  SQUAD_ROLES,
  type EnrollmentEndReason,
  type Id,
  type IsoDate,
  type SportKey,
  type SquadRole,
} from "@academorix/domain";
import { Plus } from "@gravity-ui/icons";
import { Button, Description, Label, Switch } from "@heroui/react";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useI18n, useT } from "@/lib/i18n";

import type { FieldValue } from "../crud/types";
import { useStackedOverlay } from "../drawer";
import { CreateFlow } from "../flows/create-flow";
import { defineCreateFlow, type StepRenderProps } from "../flows/types";
import { formatDate } from "../format";
import { SportTag } from "../programme";
import { CheckLine } from "./chips";
import {
  customFormFields,
  customValueLines,
  customValuesFrom,
  initialCustomValues,
} from "./enrollment-fields";
import { TabHeader, useOpenFromUrl } from "./profile-kit";
import { StepNote, today } from "./register-flow";

/*
 * Profile tab: Enrollments. Active placements first; "Request transfer" opens the stepped
 * transfer flow (/people/athletes/:id/transfer) — deciding and completing it is the Transfers
 * tab (profile-transfers.tsx). Enroll in another team (multi-sport) and end an enrollment are
 * stacked drawers. The server's `can` decides. The academy's custom fields (row 2.52b) are asked
 * when enrolling and edited per active enrollment; structure owns their definitions.
 */

type T = Translate<AcademorixMessageKey>;

const SQUAD_LABEL: Readonly<Record<SquadRole, AcademorixMessageKey>> = {
  player: "console.athletes.squad.player",
  captain: "console.athletes.squad.captain",
  trialist: "console.athletes.squad.trialist",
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
  /** Live custom fields, every sport. */
  fields: readonly CustomAttributeField[];
}

/** The live custom fields for the chosen team's sport. */
const fieldsForTeam = (
  teams: readonly AdminTeamRow[],
  fields: readonly CustomAttributeField[],
  teamId: string | null,
) => {
  const sportKey = teams.find((r) => r.team.id === teamId)?.team.sportKey;
  return sportKey ? customAttributesFor(fields, "enrollment", sportKey as SportKey) : [];
};

function EnrollEligibility({ values, data, set }: StepRenderProps<EnrollValues, EnrollData>) {
  const t = useT();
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
        {t("console.athletes.register.checkingEligibility")}
      </p>
    );
  return (
    <section
      aria-label={t("console.athletes.field.eligibility")}
      className="space-y-2 rounded-lg border border-separator p-4"
    >
      <p className="type-small text-muted">
        {p.team.seasonName} ·{" "}
        {t("console.athletes.register.placesTaken", {
          enrolled: p.team.enrolled,
          capacity: p.team.capacity,
        })}{" "}
        · {t("console.athletes.enrollments.bornInto", { ageGroup: p.ageGroupForDob })}
      </p>
      <ul className="divide-y divide-separator">
        {p.result.checks.map((c) => (
          <CheckLine key={c.key} detail={c.detail} label={c.label} state={c.state} />
        ))}
      </ul>
      {blocked ? <StepNote tone={canOverride ? "warning" : "danger"}>{blocked}</StepNote> : null}
      {canOverride ? (
        <Switch isSelected={values.ageOverride} onChange={(on) => set("ageOverride", on)}>
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label>{t("console.athletes.register.ageOverride")}</Label>
            <Description>{t("console.athletes.enrollments.ownersAdminsOnly")}</Description>
          </Switch.Content>
        </Switch>
      ) : null}
    </section>
  );
}

const makeEnrollFlow = (t: T, locale: string) =>
  defineCreateFlow<EnrollValues, EnrollData>({
    id: "m2.enroll",
    resource: "athletes",
    tier: "drawer",
    module: "M2",
    title: t("console.athletes.enrollments.enroll"),
    description: t("console.athletes.enrollments.enrollHint"),
    submitLabel: t("console.athletes.enrollments.enrollSubmit"),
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
        title: t("console.athletes.register.team"),
        fields: (d, v) => [
          {
            name: "teamId",
            label: t("console.athletes.register.team"),
            kind: "select",
            required: true,
            wide: true,
            options: d.teams
              .filter((r) => r.team.status !== "archived" && !d.current.has(r.team.id))
              .map((r) => ({ id: r.team.id as string, label: `${r.team.name} · ${r.branchName}` }))
              .sort((a, b) => a.label.localeCompare(b.label)),
          },
          {
            name: "squadRole",
            label: t("console.athletes.register.squadRole"),
            kind: "select",
            options: SQUAD_ROLES.map((r) => ({ id: r, label: t(SQUAD_LABEL[r]) })),
          },
          {
            name: "jerseyNumber",
            label: t("console.athletes.register.jerseyNumber"),
            kind: "number",
            min: 0,
            max: 99,
          },
          {
            name: "startedOn",
            label: t("console.athletes.enrollments.starts"),
            kind: "date",
            required: true,
          },
          ...customFormFields(
            fieldsForTeam(d.teams, d.fields, v.teamId),
            locale,
            t,
            t("console.athletes.enrollments.fields"),
          ),
        ],
        render: (p) => <EnrollEligibility {...p} />,
        validate: (v): Record<string, string> =>
          v.teamId && v.blocked && !(v.canOverride && v.ageOverride) ? { teamId: v.blocked } : {},
      },
    ],
  });

// --- custom fields on an active enrollment (stacked drawer) ------------------------------------

interface FieldsData {
  fields: readonly CustomAttributeField[];
  stored: AdminAthleteDetail["enrollments"][number]["attributes"];
}

const makeFieldsFlow = (t: T, locale: string) =>
  defineCreateFlow<Record<string, FieldValue>, FieldsData>({
    id: "m2.enrollment-fields",
    resource: "athletes",
    tier: "drawer",
    module: "M2",
    title: t("console.athletes.enrollments.fields"),
    description: t("console.athletes.enrollments.fieldsHint"),
    submitLabel: t("console.athletes.enrollments.editFields"),
    review: false,
    draft: false,
    action: "edit",
    initialValues: (d) => initialCustomValues(d.fields, d.stored),
    steps: [
      {
        id: "fields",
        title: t("console.athletes.enrollments.fields"),
        fields: (d) => customFormFields(d.fields, locale, t),
      },
    ],
  });

// --- end enrollment (stacked drawer) -------------------------------------------------------

interface EndValues {
  [k: string]: FieldValue;
  reason: string | null;
  endedOn: string | null;
}

const makeEndFlow = (t: T) =>
  defineCreateFlow<EndValues, { teamName: string }>({
    id: "m2.end-enrollment",
    resource: "athletes",
    tier: "drawer",
    module: "M2",
    title: t("console.athletes.enrollments.end"),
    submitLabel: t("console.athletes.enrollments.end"),
    review: false,
    draft: false,
    action: "edit",
    initialValues: () => ({ reason: null, endedOn: today() }),
    steps: [
      {
        id: "end",
        title: t("console.athletes.enrollments.whyWhen"),
        description: t("console.athletes.enrollments.endHint"),
        fields: () => [
          {
            name: "reason",
            label: t("console.athletes.statusAction.reason"),
            kind: "select",
            required: true,
            options: (Object.keys(ENROLLMENT_END_REASONS) as EnrollmentEndReason[])
              .filter((r) => r !== "transfer" && r !== "archived")
              .map((r) => ({ id: r, label: ENROLLMENT_END_REASONS[r] })),
          },
          {
            name: "endedOn",
            label: t("console.athletes.enrollments.lastDay"),
            kind: "date",
            required: true,
          },
        ],
      },
    ],
  });

// --- the tab ---------------------------------------------------------------------------------

export function EnrollmentsTab({ detail }: { detail: AdminAthleteDetail }) {
  const t = useT();
  const { locale } = useI18n();
  const enrollFlow = useMemo(() => makeEnrollFlow(t, locale), [t, locale]);
  const fieldsFlow = useMemo(() => makeFieldsFlow(t, locale), [t, locale]);
  const endFlow = useMemo(() => makeEndFlow(t), [t]);
  const navigate = useNavigate();
  const stack = useStackedOverlay();
  const teams = useAdminTeams();
  const enroll = useEnrollAthlete();
  const end = useEndEnrollment();
  // Archived fields too: their stored answers keep showing; forms ask only live ones.
  const customFields = useCustomAttributes({ entityType: "enrollment", includeArchived: true });
  const allFields = customFields.data?.items ?? [];
  const liveFields = allFields.filter((f) => !f.archived);
  const setFields = useSetEnrollmentCustomAttributes();
  const [session, setSession] = useState(0);
  const [ending, setEnding] = useState<{ id: Id<"enrollment">; teamName: string } | null>(null);
  const [editing, setEditing] = useState<{
    id: Id<"enrollment">;
    teamName: string;
    fields: readonly CustomAttributeField[];
    stored: FieldsData["stored"];
  } | null>(null);

  const active = detail.enrollments.filter((e) => e.endedOn === null);
  const past = detail.enrollments.filter((e) => e.endedOn !== null);
  const openTransferFor = (enrollmentId: string) =>
    detail.transfers.find(
      (x) => x.fromEnrollmentId === enrollmentId && OPEN_TRANSFER_STATUSES.includes(x.status),
    );
  const archived = detail.athlete.status === "archived";
  useOpenFromUrl("enroll", detail.can.enroll && !archived, () => {
    setSession((s) => s + 1);
    stack.setIsOpen("profile-enroll", true);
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
              {t("console.athletes.enrollments.enroll")}
            </Button>
          ) : null
        }
        title={t("console.athletes.enrollments.current")}
      >
        {t("console.athletes.enrollments.currentHint")}
      </TabHeader>
      {active.length === 0 ? (
        <EmptyState
          className="py-6"
          pictogram="class"
          title={t("console.athletes.profile.notPlacedInTeam")}
          why={t("console.athletes.enrollments.emptyWhy")}
        />
      ) : (
        <ul className="space-y-2">
          {active.map((e) => {
            const open = openTransferFor(e.id);
            const editable = customAttributesFor(liveFields, "enrollment", e.sportKey);
            const answers = customValueLines(allFields, e.attributes, locale, t);
            return (
              <li key={e.id} className="rounded-lg border border-separator px-4 py-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      <SportTag sportKey={e.team.sportKey} />
                      {e.team.name}
                    </p>
                    <p className="type-small text-muted">
                      {e.branchName} · {e.seasonName} · {t(SQUAD_LABEL[e.squadRole])}
                      {e.jerseyNumber !== null ? ` · #${e.jerseyNumber}` : ""} ·{" "}
                      {t("console.athletes.enrollments.since", { date: formatDate(e.startedOn) })}
                    </p>
                    {answers.length > 0 ? (
                      <dl
                        aria-label={t("console.athletes.enrollments.fields")}
                        className="type-small mt-1 flex flex-wrap gap-x-4 gap-y-0.5"
                      >
                        {answers.map((a) => (
                          <div key={a.key} className="flex gap-1">
                            <dt className="text-muted">{a.label}:</dt>
                            <dd>{a.value}</dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                    {open ? (
                      <p className="type-small mt-1 text-muted">
                        {t(
                          open.status === "requested"
                            ? "console.athletes.enrollments.transferAwaiting"
                            : "console.athletes.enrollments.transferApproved",
                          { team: open.toTeam.name },
                        )}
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
                        {t("console.athletes.enrollments.requestTransfer")}
                      </Button>
                    ) : null}
                    {detail.can.enroll && editable.length > 0 ? (
                      <Button
                        aria-label={t("console.athletes.enrollments.editFieldsTeam", {
                          team: e.team.name,
                        })}
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          setEditing({
                            id: e.id,
                            teamName: e.team.name,
                            fields: editable,
                            stored: e.attributes,
                          });
                          setSession((s) => s + 1);
                          stack.setIsOpen("profile-enrollment-fields", true);
                        }}
                      >
                        {t("console.athletes.enrollments.editFields")}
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
                        {t("console.athletes.enrollments.endShort")}
                      </Button>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <TabHeader title={t("console.athletes.enrollments.past")} />
      {past.length === 0 ? (
        <EmptyState className="py-6" title={t("console.athletes.enrollments.noneYet")} />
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
              teams.data && !customFields.isPending
                ? {
                    athleteId: detail.athlete.id,
                    teams: teams.data,
                    current: new Set(active.map((e) => e.teamId as string)),
                    fields: liveFields,
                  }
                : undefined
            }
            flow={enrollFlow}
            mode={{ kind: "stacked", id: "profile-enroll" }}
            onSubmit={async (v) => {
              const asked = fieldsForTeam(teams.data ?? [], liveFields, v.teamId);
              await enroll.mutateAsync({
                athleteId: detail.athlete.id,
                teamId: v.teamId as Id<"team">,
                squadRole: (v.squadRole ?? "player") as SquadRole,
                jerseyNumber: v.jerseyNumber,
                startedOn: (v.startedOn ?? today()) as IsoDate,
                ageOverride: v.ageOverride || undefined,
                ...(asked.length > 0 ? { customAttributes: customValuesFrom(asked, v) } : {}),
              });
              notify.success(t("console.athletes.enrollments.enrolled"));
            }}
          />
          <CreateFlow
            key={`fields-${session}`}
            data={editing ? { fields: editing.fields, stored: editing.stored } : undefined}
            flow={{
              ...fieldsFlow,
              title: editing
                ? t("console.athletes.enrollments.editFieldsTeam", { team: editing.teamName })
                : fieldsFlow.title,
            }}
            mode={{ kind: "stacked", id: "profile-enrollment-fields" }}
            size="sm"
            onSubmit={async (v) => {
              if (!editing) return;
              await setFields.mutateAsync({
                enrollmentId: editing.id,
                values: customValuesFrom(editing.fields, v),
              });
              notify.success(t("console.athletes.enrollments.fieldsSaved"));
            }}
          />
          <CreateFlow
            key={`end-${session}`}
            data={{ teamName: ending?.teamName ?? "" }}
            flow={{
              ...endFlow,
              title: ending
                ? t("console.athletes.enrollments.endTeam", { team: ending.teamName })
                : endFlow.title,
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
              notify.success(t("console.athletes.enrollments.ended"));
            }}
          />
        </>
      ) : null}
    </div>
  );
}
