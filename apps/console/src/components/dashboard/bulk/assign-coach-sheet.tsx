import type { AdminStaffRow, AdminTeamRow } from "@academorix/api";
import { useAdminStaff, useAdminTeams, useSaveTeam } from "@academorix/api/react";
import type { CoachRole, Id } from "@academorix/domain";
import { useState } from "react";

import { ErrorState } from "@/components/platform/error-state";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { errorMessage } from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { EntityCombobox, EnumCombobox, TeamCombobox } from "../pickers";
import { coachesOf, teamDraft, withCoach } from "./coach-assignment";

/*
 * Bulk coach assignment (S.6 / S.7), both directions, through `saveTeam`:
 *   - Teams → "Assign coach": one staff member onto every selected team.
 *   - Staff → "Assign team": every selected staff member onto one team.
 * Each team keeps its other coaches (`coachesOf`); a new head coach moves the previous head
 * to assistant. One `saveTeam` per team; the server checks `teams.create` on each branch.
 */

export type AssignCoachTarget =
  | { kind: "teams"; teams: readonly AdminTeamRow[] }
  | { kind: "staff"; staff: readonly AdminStaffRow[] };

export function AssignCoachSheet({
  target,
  onClose,
}: {
  target: AssignCoachTarget | null;
  onClose: () => void;
}) {
  const t = useT();
  const title =
    target?.kind === "staff"
      ? t("console.bulk.assign.teamTitle")
      : t("console.bulk.assign.coachTitle");
  return (
    <OverlaySheet
      ariaLabel={title}
      isOpen={target !== null}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {target ? <Body target={target} title={title} /> : null}
    </OverlaySheet>
  );
}

function Body({ target, title }: { target: AssignCoachTarget; title: string }) {
  const t = useT();
  const layer = useOverlayLayer();
  const staff = useAdminStaff();
  const teams = useAdminTeams();
  const save = useSaveTeam();
  const [pick, setPick] = useState<string | null>(null);
  const [role, setRole] = useState<CoachRole>("assistant");
  const [busy, setBusy] = useState(false);
  const many = target.kind === "staff" && target.staff.length > 1;
  const headClash = many && role === "head_coach";

  const run = async () => {
    if (!pick || !staff.data || !teams.data) return;
    setBusy(true);
    const writes: { row: AdminTeamRow; coaches: ReturnType<typeof withCoach> }[] =
      target.kind === "teams"
        ? target.teams.map((row) => ({
            row,
            coaches: withCoach(coachesOf(row.team.id, staff.data), pick as Id<"staff">, role),
          }))
        : (() => {
            const row = teams.data.find((r) => r.team.id === pick);
            if (!row) return [];
            let coaches = coachesOf(row.team.id, staff.data);
            for (const s of target.staff) coaches = withCoach(coaches, s.staff.id, role);
            return [{ row, coaches }];
          })();
    const failed: string[] = [];
    for (const w of writes) {
      try {
        await save.mutateAsync(teamDraft(w.row, w.coaches));
      } catch (e) {
        failed.push(`${w.row.team.name}: ${errorMessage(e)}`);
      }
    }
    setBusy(false);
    const ok = writes.length - failed.length;
    if (ok) notify.success(t("console.bulk.assign.done", { count: ok }));
    if (failed.length) {
      notify.danger(t("console.bulk.assign.failed", { count: failed.length }), {
        description: failed.join("\n"),
      });
      return;
    }
    layer.forceClose();
  };

  const subject =
    target.kind === "teams"
      ? t("console.bulk.assign.toTeams", { count: target.teams.length })
      : t("console.bulk.assign.ofStaff", { count: target.staff.length });

  return (
    <ResourceDrawer
      primary={{
        label: t("console.bulk.assign.save"),
        onPress: () => void run(),
        isPending: busy,
        isDisabled: busy || !pick || headClash || !staff.data || !teams.data,
      }}
      subtitle={subject}
      title={title}
    >
      <OverlayForm
        className="space-y-4"
        id="bulk-assign-coach"
        isDirty={pick !== null}
        onSubmit={(e) => e.preventDefault()}
      >
        {/* Both lists are needed to save: a failed one says so and retries (ACA-312). */}
        {staff.isError || teams.isError ? (
          <ErrorState
            compact
            error={staff.error ?? teams.error}
            onRetry={() => {
              if (staff.isError) void staff.refetch();
              if (teams.isError) void teams.refetch();
            }}
          />
        ) : null}
        {target.kind === "teams" ? (
          <EntityCombobox
            isRequired
            isLoading={staff.isPending}
            label={t("console.bulk.assign.coach")}
            options={(staff.data ?? []).map((s) => ({
              id: s.staff.id,
              label: s.staff.displayName,
              description: s.email,
            }))}
            value={pick}
            onChange={setPick}
          />
        ) : (
          <TeamCombobox
            isRequired
            isLoading={teams.isPending}
            label={t("console.bulk.assign.team")}
            teams={(teams.data ?? [])
              .filter((r) => r.team.status === "active")
              .map((r) => ({
                id: r.team.id,
                name: r.team.name,
                sportKey: r.team.sportKey,
                ageGroup: r.team.ageGroup,
                group: r.branchName,
              }))}
            value={pick}
            onChange={setPick}
          />
        )}
        <EnumCombobox
          clearable={false}
          errorMessage={headClash ? t("console.bulk.assign.oneHead") : undefined}
          label={t("console.bulk.assign.role")}
          options={[
            { id: "assistant", label: t("console.staff.role.assistant") },
            { id: "head_coach", label: t("console.staff.role.head") },
          ]}
          value={role}
          onChange={(v) => setRole(v === "head_coach" ? "head_coach" : "assistant")}
        />
        <p className="type-small text-muted">{t("console.bulk.assign.note")}</p>
      </OverlayForm>
    </ResourceDrawer>
  );
}
