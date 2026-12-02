import { Chip } from "@heroui/react";
import { useMemo } from "react";
import { useAdminTeams } from "@academorix/api/react";
import {
  gradeLadder,
  sport,
  type GradingOutcome,
  type GradingSessionStatus,
} from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import { useT } from "@/components/i18n/i18n";

export const STATUS_LABEL: Record<GradingSessionStatus, AcademorixMessageKey> = {
  planned: "console.gradings.status.planned",
  completed: "console.gradings.status.completed",
  cancelled: "console.gradings.status.cancelled",
};

const OUTCOME_LABEL: Record<GradingOutcome, AcademorixMessageKey> = {
  pending: "console.gradings.outcome.pending",
  passed: "console.gradings.outcome.passed",
  failed: "console.gradings.outcome.failed",
  absent: "console.gradings.outcome.absent",
};

const OUTCOME_TONE: Record<GradingOutcome, "default" | "success" | "warning" | "danger"> = {
  pending: "default",
  passed: "success",
  failed: "warning",
  absent: "default",
};

export function GradingStatusChip({ status }: { status: GradingSessionStatus }) {
  const t = useT();
  return (
    <Chip
      color={status === "completed" ? "success" : status === "cancelled" ? "default" : "accent"}
      size="sm"
      variant="soft"
    >
      <Chip.Label>{t(STATUS_LABEL[status])}</Chip.Label>
    </Chip>
  );
}

export function GradingOutcomeChip({ outcome }: { outcome: GradingOutcome }) {
  const t = useT();
  return (
    <Chip color={OUTCOME_TONE[outcome]} size="sm" variant="soft">
      <Chip.Label>{t(OUTCOME_LABEL[outcome])}</Chip.Label>
    </Chip>
  );
}

/** Teams whose sport has grades to test. */
export function useGradedTeams() {
  const teams = useAdminTeams();
  const graded = useMemo(
    () =>
      (teams.data ?? [])
        .filter((r) => gradeLadder(r.team.sportKey) !== null)
        .map((r) => ({
          id: r.team.id as string,
          label: r.team.name,
          description: `${sport(r.team.sportKey).name} · ${r.branchName}`,
        })),
    [teams.data],
  );
  return { teams, graded };
}
