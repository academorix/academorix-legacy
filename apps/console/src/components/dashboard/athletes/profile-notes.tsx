import { PageState } from "@/components/platform/page-states";
import { notify } from "@/components/platform";
import { EmptyState } from "@/components/platform/empty-state";
import type { AdminAthleteDetail, CoachNote } from "@academorix/api";
import { useAthleteNotes, useSetCoachNoteVisibility } from "@academorix/api/react";
import { Eye, EyeSlash } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { useT } from "@/lib/i18n";

import { formatDate } from "../datetime";
import { describeError } from "../refine/http-error";
import { ToneChip } from "../tone-chip";
import { TabHeader } from "./profile-kit";

/*
 * Athlete drawer → Notes (§14.1): the coaches' notes on this athlete, newest first, with who
 * can read each one. Coaches write them in the app; here staff read them and share a note with
 * the family or take it back. The list and `canShare` are the server's answer (a family caller
 * never receives a coach-only note).
 */
export function NotesTab({ detail: d }: { detail: AdminAthleteDetail }) {
  const t = useT();
  const q = useAthleteNotes(d.athlete.id);
  const notes = q.data?.items;

  return (
    <div className="space-y-6">
      <TabHeader title={t("console.coachNotes.tab")}>{t("console.coachNotes.tabHint")}</TabHeader>
      <PageState
        error={q.error}
        isPending={!notes}
        label={t("console.coachNotes.loading")}
        onRetry={() => void q.refetch()}
        rows={3}
      >
        {notes ? (
          notes.length === 0 ? (
            <EmptyState
              title={t("console.coachNotes.empty")}
              why={t("console.coachNotes.emptyHint")}
            />
          ) : (
            <ul className="divide-y divide-separator rounded-surface border border-separator">
              {notes.map((n) => (
                <NoteRow key={n.id} note={n} />
              ))}
            </ul>
          )
        ) : null}
      </PageState>
    </div>
  );
}

function NoteRow({ note: n }: { note: CoachNote }) {
  const t = useT();
  const m = useSetCoachNoteVisibility();
  const shared = n.visibility === "family";
  const toggle = () =>
    m.mutate(
      { noteId: n.id, visibility: shared ? "coach_only" : "family" },
      {
        onSuccess: () =>
          notify.success(t(shared ? "console.coachNotes.unshared" : "console.coachNotes.shared")),
        onError: (e) => notify.danger(describeError(e)),
      },
    );

  return (
    <li className="space-y-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="type-small text-muted">
          {[n.authorName, n.teamName, n.period, formatDate(n.createdAt)]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <ToneChip
          icon={shared ? Eye : EyeSlash}
          label={t(
            shared
              ? "console.coachNotes.visibility.family"
              : "console.coachNotes.visibility.coachOnly",
          )}
          tone={shared ? "accent" : "default"}
        />
      </div>
      <p className="whitespace-pre-line">{n.body}</p>
      {n.canShare ? (
        <Button isPending={m.isPending} size="sm" variant="secondary" onPress={toggle}>
          {t(shared ? "console.coachNotes.unshare" : "console.coachNotes.share")}
        </Button>
      ) : null}
    </li>
  );
}
