import type { AdminTeamRow, BulkEditTeamsResult } from "@academorix/api";
import { useAdminStaff, useBulkEditTeams } from "@academorix/api/react";
import type { Id, TeamLevel } from "@academorix/domain";
import {
  TEAM_BULK_FIELDS,
  TEAM_CHANGE_FIELD_DEFAULTS,
  teamChangeFieldForm,
  teamChangeFieldPatch,
  type TeamChangeFieldContext,
} from "@academorix/forms/schemas";
import { useMemo, useState } from "react";

import { SchemaForm, type FieldBindings } from "@/components/platform";
import { SuccessState } from "@/components/platform/success-state";
import { useT } from "@/components/i18n/i18n";

import { OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { LEVEL_KEY } from "../labels";

/*
 * Teams → bulk "Change field" (T19): one field (head coach, age group, level or capacity) set on
 * every selected team through `PUT /tenancy/teams/bulk-edit` (`useBulkEditTeams`). The server
 * checks `structure.edit` on each team and answers per team; the last step is the shared
 * SuccessState with changed · already set · not changed, and the teams not changed listed with
 * their reason. A team never changes branch here (that would move it under rosters and sessions).
 * The form is SchemaForm from `teamChangeFieldForm` (ACA-166): only the picked field shows.
 */

export function ChangeFieldSheet({
  teams,
  onClose,
}: {
  teams: readonly AdminTeamRow[] | null;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.teams.changeField.title")}
      isOpen={teams !== null}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {teams ? <Body teams={teams} /> : null}
    </OverlaySheet>
  );
}

function Body({ teams }: { teams: readonly AdminTeamRow[] }) {
  const t = useT();
  const layer = useOverlayLayer();
  const staff = useAdminStaff();
  const write = useBulkEditTeams();
  const [done, setDone] = useState<BulkEditTeamsResult | null>(null);

  const form = useMemo(
    () =>
      teamChangeFieldForm({
        field: t("console.teams.changeField.field"),
        note: t("console.teams.changeField.note"),
        headCoach: t("console.teams.form.headCoach"),
        headCoachNote: t("console.teams.changeField.headCoachNote"),
        ageGroup: t("console.teams.form.ageGroup"),
        ageGroupPlaceholder: t("console.teams.form.ageGroupPlaceholder"),
        level: t("console.teams.form.level"),
        capacity: t("console.teams.form.capacity"),
        capacityRange: t("console.teams.form.capacityRange"),
        fieldRequired: t("console.teams.changeField.fieldRequired"),
        headCoachRequired: t("console.teams.changeField.headCoachRequired"),
        ageGroupRequired: t("console.teams.form.ageGroupRequired"),
        levelRequired: t("console.teams.changeField.levelRequired"),
      }),
    [t],
  );

  const coaches = useMemo(
    () =>
      (staff.data ?? []).map((s) => ({
        id: s.staff.id,
        label: s.staff.displayName,
        description: s.email,
      })),
    [staff.data],
  );

  const ctx = useMemo<TeamChangeFieldContext>(
    () => ({
      fields: TEAM_BULK_FIELDS.map((f) => ({
        id: f,
        label: {
          headCoach: t("console.teams.form.headCoach"),
          ageGroup: t("console.teams.form.ageGroup"),
          level: t("console.teams.form.level"),
          capacity: t("console.teams.form.capacity"),
        }[f],
      })),
      coaches,
      levels: (Object.keys(LEVEL_KEY) as TeamLevel[]).map((l) => ({
        id: l,
        label: t(LEVEL_KEY[l]),
      })),
    }),
    [coaches, t],
  );

  // The head coach is a record: the console's searchable picker over the academy's staff.
  const bindings = useMemo<FieldBindings>(
    () => ({ headCoach: { as: "entity", options: coaches, isLoading: staff.isPending } }),
    [coaches, staff.isPending],
  );

  if (done) {
    const nameOf = new Map(teams.map((row) => [row.team.id as string, row.team.name]));
    const notChanged = done.results.filter(
      (r) => r.outcome === "not_found" || r.outcome === "refused",
    );
    const unchanged = done.results.filter((r) => r.outcome === "unchanged").length;
    return (
      <ResourceDrawer
        hideCancel
        primary={{ label: t("console.import.finish"), onPress: () => layer.forceClose() }}
        title={t("console.teams.changeField.title")}
      >
        <SuccessState
          countLabels={{
            skipped: t("console.teams.changeField.alreadySet"),
            failed: t("console.teams.changeField.notChanged"),
          }}
          counts={{ updated: done.updated, skipped: unchanged, failed: notChanged.length }}
          next={t("console.teams.changeField.next")}
          title={t("console.teams.changeField.done", { count: done.updated })}
          onFinish={() => layer.forceClose()}
        >
          {notChanged.length ? (
            <section aria-label={t("console.teams.changeField.failedList")} className="space-y-2">
              <h3 className="type-small font-semibold">
                {t("console.teams.changeField.failedList")}
              </h3>
              <ul className="space-y-1">
                {notChanged.map((r) => (
                  <li key={r.teamId} className="type-small text-muted">
                    <span className="text-foreground">{nameOf.get(r.teamId) ?? r.teamId}</span>
                    {" · "}
                    {r.outcome === "not_found"
                      ? t("console.teams.changeField.notFound")
                      : (r.reason ?? t("console.teams.changeField.notChanged"))}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </SuccessState>
      </ResourceDrawer>
    );
  }

  return (
    <ResourceDrawer
      hideCancel
      subtitle={t("console.teams.changeField.subtitle", { count: teams.length })}
      title={t("console.teams.changeField.title")}
    >
      <SchemaForm
        bindings={bindings}
        ctx={ctx}
        defaultValues={TEAM_CHANGE_FIELD_DEFAULTS}
        form={form}
        id="bulk-change-field"
        submitLabel={t("console.teams.changeField.save", { count: teams.length })}
        title={t("console.teams.changeField.title")}
        onCancel={() => layer.forceClose()}
        onDone={(result) => setDone(result as BulkEditTeamsResult)}
        onSubmit={async (v) => {
          // Only the picked field's value is sent; the hook adds the idempotency key. An
          // `ApiError` goes back to SchemaForm: field errors on the inputs, the rest as a toast.
          const patch = teamChangeFieldPatch(v);
          return write.mutateAsync({
            teamIds: teams.map((row) => row.team.id as Id<"team">),
            field: v.field,
            ...(patch.headCoachStaffId
              ? { headCoachStaffId: patch.headCoachStaffId as Id<"staff"> }
              : {}),
            ...(patch.ageGroup !== undefined ? { ageGroup: patch.ageGroup } : {}),
            ...(patch.level !== undefined ? { level: patch.level } : {}),
            ...(patch.capacity !== undefined ? { capacity: patch.capacity } : {}),
          });
        }}
      />
    </ResourceDrawer>
  );
}
