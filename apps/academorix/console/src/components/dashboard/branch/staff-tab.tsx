import { useT } from "@/components/i18n/i18n";
import type { Id } from "@academorix/domain";
import { useBranchStaff } from "@academorix/api/react";
import { Link } from "react-router";
import { roleLabel } from "@/components/dashboard/audit/kit";
import { ProgrammeTab } from "@/components/dashboard/programme";
import { PageState } from "@/components/platform/page-states";

/*
 * Staff tab: people granted at the branch path (X.35).
 */

export function StaffTab({ branchScopeId }: { branchScopeId: Id<"scope"> }) {
  const t = useT();
  const staffQuery = useBranchStaff(branchScopeId);

  return (
    <PageState
      error={staffQuery.error}
      isPending={!staffQuery.data}
      label={t("console.branch.staff.loading")}
      onRetry={() => void staffQuery.refetch()}
    >
      {staffQuery.data ? <StaffList staff={staffQuery.data.staff} /> : null}
    </PageState>
  );
}

function StaffList({
  staff,
}: {
  staff: NonNullable<ReturnType<typeof useBranchStaff>["data"]>["staff"];
}) {
  const t = useT();

  if (staff.length === 0)
    return (
      <div className="py-8 text-center">
        <p className="type-small text-muted">{t("console.branch.staff.empty")}</p>
      </div>
    );

  return (
    <div className="space-y-2">
      {staff.map((member) => (
        <div key={member.staffId} className="rounded-surface border border-separator p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <Link
                className="font-semibold underline-offset-4 hover:underline"
                to={`/people/staff/${member.staffId}`}
              >
                <bdi dir="auto">{member.name}</bdi>
              </Link>
              <p className="type-small text-muted">{roleLabel(t, member.role)}</p>
              {member.teams.length > 0 ? (
                <div className="mt-1 flex flex-wrap gap-1">
                  {member.teams.map((team) => (
                    <span
                      key={team.id}
                      className="inline-flex items-center gap-1.5 rounded-control bg-surface-secondary px-2 py-0.5 type-small"
                    >
                      <ProgrammeTab sportKey={team.sportKey} className="h-3" />
                      <span>{team.name}</span>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="text-end type-small">
              <a
                className="text-link underline-offset-4 hover:underline"
                href={`mailto:${member.email}`}
              >
                {member.email}
              </a>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
