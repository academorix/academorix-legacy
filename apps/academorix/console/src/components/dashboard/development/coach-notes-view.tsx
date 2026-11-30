import { notify } from "@/components/platform";
import { EmptyState } from "@/components/platform/empty-state";
import { PageState } from "@/components/platform/page-states";
import { useAdminTeams, useInfiniteCoachNotes } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Link, useSearchParams } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { CoachNoteCard } from "../athletes/coach-notes-card";
import { useNoteVisibilityDialog } from "../athletes/coach-notes-share-dialog";
import { formatDate } from "../datetime";
import { PageShell } from "../layout";
import { TeamFilterSelect } from "../pickers";
import { ALL_TEAMS, flattenNotes, groupByDay, teamIdOf } from "./coach-notes-feed-model";

/*
 * Development → Coach notes (`/development/notes`): the notes coaches wrote on athletes, across
 * the teams the caller's grants cover, newest first, a page at a time. The feed and each note's
 * `canShare` are the server's answer; the team filter only narrows what the server already
 * allows. Sharing a note with the family or taking it back goes through the same confirmation as
 * on the athlete's record. A note is added from the athlete's record (it needs an athlete and a
 * team), so there is no add button here.
 */
export function CoachNotesView() {
  const t = useT();
  const teams = useAdminTeams();
  const [params, setParams] = useSearchParams();
  const team = params.get("team") ?? ALL_TEAMS;
  const q = useInfiniteCoachNotes({ teamId: teamIdOf(team) });
  const visibility = useNoteVisibilityDialog();
  const notes = useMemo(() => flattenNotes(q.data?.pages ?? []), [q.data]);
  const days = useMemo(() => groupByDay(notes, formatDate), [notes]);
  const teamList = useMemo(() => (teams.data ?? []).map((r) => r.team), [teams.data]);

  // The toast is the one report of a failed page: the feed already loaded stays on screen.
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = q;
  const loadMore = useCallback(
    () =>
      void fetchNextPage().then((r) => {
        if (r.isError) notify.apiError(r.error);
      }),
    [fetchNextPage],
  );

  // Infinite scroll: load the next page when the end of the feed scrolls into view; the button
  // below stays as the keyboard path.
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    // After a failed page the button is the retry: scrolling alone must not loop on the error.
    if (!el || !hasNextPage || isFetchNextPageError) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !isFetchingNextPage) loadMore();
      },
      { rootMargin: "120px" },
    );
    io.observe(el);
    return () => io.disconnect();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- notes.length is the trigger: re-observe the sentinel after a page arrives
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, loadMore, notes.length]);

  return (
    <PageShell
      description={t("console.coachNotes.pageHint")}
      title={t("console.coachNotes.page")}
      variant="list"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <TeamFilterSelect
            allLabel={t("console.coachNotes.allTeams")}
            label={t("console.coachNotes.teamFilter")}
            teams={teamList}
            value={team}
            onChange={(next) =>
              setParams(
                (p) => {
                  const out = new URLSearchParams(p);
                  if (next === ALL_TEAMS) out.delete("team");
                  else out.set("team", next);
                  return out;
                },
                { replace: true },
              )
            }
          />
          {q.data ? (
            <p className="type-small text-muted" role="status">
              {t("console.coachNotes.shown", { count: notes.length })}
            </p>
          ) : null}
        </div>
        <PageState
          error={notes.length > 0 ? null : q.error}
          isPending={q.isPending && notes.length === 0}
          label={t("console.coachNotes.loading")}
          onRetry={() => void q.refetch()}
          rows={4}
        >
          {notes.length === 0 ? (
            <EmptyState
              action={
                <Link
                  className="type-small font-medium text-link underline-offset-4 hover:underline"
                  to="/people/athletes"
                >
                  {t("console.coachNotes.openAthletes")}
                </Link>
              }
              title={t("console.coachNotes.feedEmpty")}
              why={t("console.coachNotes.feedEmptyHint")}
            />
          ) : (
            <div className="space-y-5">
              {days.map((g) => (
                <section key={g.day} className="space-y-3">
                  <h2 className="type-label text-muted">{g.day}</h2>
                  <ul className="space-y-3">
                    {g.notes.map((n) => (
                      <li key={n.id}>
                        <CoachNoteCard
                          showAthlete
                          note={n}
                          onToggle={(note) =>
                            visibility.open(note, {
                              athleteName: note.athleteName,
                              guardianNames: [],
                            })
                          }
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {hasNextPage ? (
                <div ref={sentinel}>
                  <Button
                    className="min-h-11 sm:min-h-9"
                    isPending={isFetchingNextPage}
                    variant="secondary"
                    onPress={loadMore}
                  >
                    {t("console.coachNotes.loadMore")}
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </PageState>
      </div>
      {visibility.dialog}
    </PageShell>
  );
}
