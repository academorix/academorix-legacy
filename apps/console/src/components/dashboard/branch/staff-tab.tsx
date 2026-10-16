import { useT } from "@/lib/i18n";
import type { Id } from "@academorix/domain";
import { useBranchStaff } from "@academorix/api/react";
import { Link } from "react-router";
import { SportTag, ProgrammeTab } from "@/components/dashboard/programme";
import { roleLabel } from "@/components/dashboard/audit/kit";
import { ErrorNote, RowsSkeleton } from "@/components/dashboard/ui";

/*
 * Staff tab: people granted at the branch path (X.35).
 */

export function StaffTab({ branchScopeId }: { branchScopeId: Id<"scope"> }) {
  const t = useT();
  const staffQuery = useBranchStaff(branchScopeId);

  if (staffQuery.isError)
    return <ErrorNote error={staffQuery.error} onRetry={() => void staffQuery.refetch()} />;

  if (!staffQuery.data) return <RowsSkeleton label={t("console.branch.staff.loading")} rows={4} />;

  const { staff } = staffQuery.data;

  if (staff.length === 0)
    return (
      <div className="py-8 text-center">
        <p className="type-small text-muted">{t("console.branch.staff.empty")}</p>
      </div>
    );

  return (
    <div className="space-y-2">
      {staff.map((member) => (
        <div
          key={member.staffId}
          className="rounded-lg border border-separator p-3 hover:bg-surface-secondary"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                <Link className="hover:underline" to={`/people/staff/${member.staffId}`}>
                  <bdi dir="auto">{member.name}</bdi>
                </Link>
              </p>
              <p className="type-small text-muted">{roleLabel(t, member.role)}</p>
              {member.teams.length > 0 ? (
                <div className="mt-1 flex flex-wrap gap-1">
                  {member.teams.map((team) => (
                    <span
                      key={team.id}
                      className="inline-flex items-center gap-1.5 rounded-full bg-surface-secondary px-2 py-0.5 type-small"
                    >
                      <ProgrammeTab sportKey={team.sportKey} className="h-3" />
                      <span>{team.name}</span>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
            {member.email ? (
              <div className="text-end type-small">
                <a
                  className="text-link underline-offset-4 hover:underline"
                  href={`mailto:${member.email}`}
                >
                  {member.email}
                </a>
              </div>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}
