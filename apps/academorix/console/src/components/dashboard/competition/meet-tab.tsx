import type { CompetitionDetail } from "@academorix/api";
import { useFixture } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useMemo, useState, type ReactNode } from "react";

import { EmptyState } from "@/components/platform/empty-state";
import { PageState } from "@/components/platform/page-states";
import { useT } from "@/components/i18n/i18n";
import { PickSelect } from "../development/kit";
import { whenLabel } from "./fixtures-kit";
import { MeetProgramme } from "./meet-programme";
import { MeetSwimmers } from "./meet-swimmers";
import { MeetTeamPoints } from "./meet-team-points";

/** A block of the meet with its heading; one place for the spacing. */
function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="type-label text-muted">{title}</h3>
      {children}
    </section>
  );
}

/**
 * Competition → Meet (galas only): team points, the programme and our swimmers for one session of
 * the meet. A gala's sessions are its fixtures; the picker shows when there is more than one.
 * Heats, lanes and splits are left out until their routes exist (no fake table).
 */
export function MeetTab({ d }: { d: CompetitionDetail }) {
  const t = useT();
  const sessions = useMemo(() => d.rounds.flatMap((r) => r.fixtures), [d.rounds]);
  const [picked, setPicked] = useState<string | null>(null);
  const sessionId = (picked ??
    sessions.find((s) => s.status === "completed")?.id ??
    sessions[0]?.id ??
    null) as Id<"fixture"> | null;
  const q = useFixture(sessionId);
  const clubs = useMemo(() => new Map(d.entries.map((e) => [e.id as string, e.name])), [d.entries]);

  return (
    <div className="space-y-6">
      <Block title={t("console.rest.competition.meet.teamPoints")}>
        <MeetTeamPoints d={d} />
      </Block>
      {sessions.length > 1 ? (
        <PickSelect
          className="w-full sm:w-80"
          label={t("console.rest.competition.meet.session")}
          options={sessions.map((s) => ({
            id: s.id,
            label: `${s.roundLabel} · ${whenLabel(s.startsAt)}`,
          }))}
          value={sessionId}
          onChange={setPicked}
        />
      ) : null}
      {sessions.length === 0 ? (
        <EmptyState
          title={t("console.rest.competition.meet.noSessions")}
          why={t("console.rest.competition.meet.noSessionsWhy")}
        />
      ) : (
        <PageState
          error={q.error}
          isPending={!sessionId || q.isPending}
          label={t("console.rest.competition.loadingFixture")}
          onRetry={() => void q.refetch()}
          rows={5}
        >
          {q.data ? (
            <div className="space-y-6">
              <Block title={t("console.rest.competition.meet.programmeTitle")}>
                <MeetProgramme clubs={clubs} f={q.data} />
              </Block>
              <Block title={t("console.rest.competition.meet.swimmers")}>
                <MeetSwimmers f={q.data} />
              </Block>
            </div>
          ) : null}
        </PageState>
      )}
    </div>
  );
}
