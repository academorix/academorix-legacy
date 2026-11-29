import { PageState } from "@/components/platform/page-states";
import { useDevelopmentOverview } from "@academorix/api/react";
import { Link } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { formatDate } from "../format";
import { sportLabel } from "../sports-labels";
import { Panel } from "../ui";

const SHOWN = 5;

/**
 * Assessments page → the latest assessments (newest first, no notes), each a link into that
 * athlete's history. From the overview's `recent` list; with none, nothing shows (the table
 * below carries the empty state).
 */
export function AssessmentRecent() {
  const t = useT();
  const q = useDevelopmentOverview();
  const rows = q.data?.recent.slice(0, SHOWN) ?? [];
  const title = t("console.development.overview.recent");
  return (
    <PageState
      error={q.error}
      isPending={!q.data}
      label={title}
      rows={3}
      onRetry={() => void q.refetch()}
    >
      {rows.length > 0 ? (
        <Panel title={title}>
          <ul className="divide-y divide-separator">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2">
                <Link
                  className="font-semibold underline-offset-4 hover:underline"
                  to={`/development/assessments/${r.athleteId}`}
                >
                  {r.athleteName}
                </Link>
                <span className="type-small text-muted">
                  {`${formatDate(r.assessedAt.slice(0, 10))} · ${sportLabel(t, r.sportKey)} · `}
                  {t("console.development.skills.assessedBy", { name: r.assessedByName })}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </PageState>
  );
}
