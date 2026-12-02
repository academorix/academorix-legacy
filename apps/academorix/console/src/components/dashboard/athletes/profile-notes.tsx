import { PageState } from "@/components/platform/page-states";
import { Notice } from "@/components/platform";
import { EmptyState } from "@/components/platform/empty-state";
import type { AdminAthleteDetail } from "@academorix/api";
import { useAthleteNotes } from "@academorix/api/react";
import { fullName } from "@academorix/domain";
import { useMemo } from "react";

import { useT } from "@/components/i18n/i18n";

import { CoachNoteCard } from "./coach-notes-card";
import { CoachNoteCompose } from "./coach-notes-compose";
import { groupByPeriod, guardianNames, hasPeriods } from "./coach-notes-model";
import { useNoteVisibilityDialog } from "./coach-notes-share-dialog";
import { TabHeader } from "./profile-kit";

/*
 * Athlete drawer → Notes (§14.1): the coaches' notes on this athlete, newest first, with who
 * can read each one. A coach adds a note here (the server's `canAdd`) and shares a note with the
 * family or takes it back, each behind a confirmation that names who is reached. Notes carrying
 * a period label are grouped under it. The list, `canAdd` and `canShare` are the server's answer
 * (a family caller never receives a coach-only note); this tab only draws them.
 */
export function NotesTab({ detail: d }: { detail: AdminAthleteDetail }) {
  const t = useT();
  const q = useAthleteNotes(d.athlete.id);
  const list = q.data;
  const visibility = useNoteVisibilityDialog();
  const names = useMemo(() => guardianNames(d.guardians), [d.guardians]);
  const athleteName = fullName(d.athlete);
  const groups = useMemo(
    () =>
      list
        ? hasPeriods(list.items)
          ? groupByPeriod(list.items)
          : [{ period: null, notes: list.items }]
        : [],
    [list],
  );
  const grouped = groups.length > 1 || groups[0]?.period != null;

  return (
    <div className="space-y-6">
      <TabHeader
        action={list?.canAdd ? <CoachNoteCompose detail={d} /> : null}
        title={t("console.coachNotes.tab")}
      >
        {t(list?.canAdd ? "console.coachNotes.tabHintAdd" : "console.coachNotes.tabHint")}
      </TabHeader>
      <PageState
        error={q.error}
        isPending={!list}
        label={t("console.coachNotes.loading")}
        onRetry={() => void q.refetch()}
        rows={3}
      >
        {list ? (
          list.items.length === 0 ? (
            <EmptyState
              title={t("console.coachNotes.empty")}
              why={t("console.coachNotes.emptyHint")}
            />
          ) : (
            <div className="space-y-5">
              {groups.map((g) => (
                <section key={g.period ?? ""} className="space-y-3">
                  {grouped ? (
                    <h4 className="type-label text-muted">
                      {g.period ?? t("console.coachNotes.noPeriod")}
                    </h4>
                  ) : null}
                  <ul className="space-y-3">
                    {g.notes.map((n) => (
                      <li key={n.id}>
                        <CoachNoteCard
                          note={n}
                          onToggle={(note) =>
                            visibility.open(note, { athleteName, guardianNames: names })
                          }
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {list.nextCursor ? (
                <Notice kind="info">
                  {t("console.coachNotes.olderHidden", { count: list.items.length })}
                </Notice>
              ) : null}
            </div>
          )
        ) : null}
      </PageState>
      {visibility.dialog}
    </div>
  );
}
