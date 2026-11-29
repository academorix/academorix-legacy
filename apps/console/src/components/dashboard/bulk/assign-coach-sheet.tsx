import type { AdminStaffRow, AdminTeamRow } from "@academorix/api";
import { useAdminStaff, useAdminTeams, useBulkEditTeams, useSaveTeam } from "@academorix/api/react";
import type { CoachRole, Id } from "@academorix/domain";
import { useState, type ReactNode } from "react";

import { ErrorState } from "@/components/platform/error-state";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { errorMessage } from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { EntityCombobox, EnumCombobox, TeamCombobox } from "../pickers";
import { failureLines, summariseTeamEdit } from "./bulk-outcome";
import { coachesOf, teamDraft, withCoach } from "./coach-assignment";

/*
 * Bulk coach assignment (S.6 / S.7), both directions:
 *   - Teams → "Assign coach": one staff member onto every selected team. As head coach it is ONE
 *     `useBulkEditTeams` call (one audit entry, an answer per team); as assistant, one `saveTeam`
 *     per team (the bulk edit has no assistant field).
 *   - Staff → "Assign team": every selected staff member onto one team, through `saveTeam`.
 * Each `saveTeam` keeps the team's other coaches (`coachesOf`); a new head coach moves the previous
 * head to assistant. The server checks the grant on each team.
 */

/** The teams not changed as a list: a toast shows it as a list, not one run of lines. */
function FailureList({ lines }: { lines: readonly string[] }): ReactNode {
  return (
    <ul className="list-disc space-y-0.5 ps-4">
      {lines.map((line, i) => (
        <li key={i}>{line}</li>
      ))}
    </ul>
  );
}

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
  const bulkEdit = useBulkEditTeams();
  const [pick, setPick] = useState<string | null>(null);
  const [role, setRole] = useState<CoachRole>("assistant");
  const [busy, setBusy] = useState(false);
  const many = target.kind === "staff" && target.staff.length > 1;
  const headClash = many && role === "head_coach";

  // Head coach on many teams: one call, an answer per team (changed, already head, not changed).
  const runBulkHead = async (selected: readonly AdminTeamRow[], staffId: Id<"staff">) => {
    setBusy(true);
    try {
      const r = await bulkEdit.mutateAsync({
        teamIds: selected.map((row) => row.team.id as Id<"team">),
        field: "headCoach",
        headCoachStaffId: staffId,
      });
      const names = new Map(selected.map((row) => [row.team.id as string, row.team.name]));
      const sum = summariseTeamEdit(r.results, (id) => names.get(id));
      if (sum.updated) notify.success(t("console.bulk.assign.done", { count: sum.updated }));
      if (sum.unchanged)
        notify.info(t("console.bulk.assign.bulkOutcome.unchanged", { count: sum.unchanged }));
      if (sum.failed.length) {
        notify.danger(t("console.bulk.assign.failed", { count: sum.failed.length }), {
          description: (
            <FailureList
              lines={failureLines(sum.failed, {
                notFound: t("console.bulk.assign.bulkOutcome.notFound"),
                refused: t("console.bulk.assign.bulkOutcome.refused"),
                unknownTeam: t("console.bulk.assign.bulkOutcome.aTeam"),
                line: (team, reason) => t("console.bulk.assign.bulkOutcome.line", { team, reason }),
              })}
            />
          ),
        });
        return;
      }
      layer.forceClose();
    } catch (e) {
      notify.apiError(e);
    } finally {
      setBusy(false);
    }
  };

  const run = async () => {
    if (!pick || !staff.data || !teams.data) return;
    if (target.kind === "teams" && role === "head_coach")
      return runBulkHead(target.teams, pick as Id<"staff">);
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
        failed.push(
          t("console.bulk.assign.bulkOutcome.line", {
            team: w.row.team.name,
            reason: errorMessage(e),
          }),
        );
      }
    }
    setBusy(false);
    const ok = writes.length - failed.length;
    if (ok) notify.success(t("console.bulk.assign.done", { count: ok }));
    if (failed.length) {
      notify.danger(t("console.bulk.assign.failed", { count: failed.length }), {
        description: <FailureList lines={failed} />,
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
