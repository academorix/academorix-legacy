import { useCoachNotes, useMyTeams } from "@academorix/api/react";
import { View } from "react-native";

import { NoteCard, NotesOfflineLine } from "@/src/components/coach-notes/coach-notes";
import { NotesHeader } from "@/src/components/coach-notes/notes-header";
import { Empty } from "@/src/components/ui/empty";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * Coach Notes — the notes on this coach's teams, newest first, under a quiet tone pool and a
 * two-number head. Each note sits on its team's programme stripe (the sport comes from the
 * coach's own teams) with the athlete's face; add one from a player's profile.
 */
export default function CoachNotes() {
  const { t } = useI18n();
  const q = useCoachNotes();
  // Only to colour each note by its team's programme; the notes show without it while it loads.
  const teams = useMyTeams();
  const sportOf = new Map((teams.data ?? []).map((s) => [s.team.id, s.team.sportKey]));
  return (
    <QueryState query={q} title={t("mobile.queryState.title.notes")}>
      {(d) =>
        d.items.length ? (
          <Screen onRefresh={q.refetch}>
            <ToneGlow testID="notes.glow" />
            <Rise index={0}>
              <NotesHeader notes={d.items} />
            </Rise>
            <NotesOfflineLine notes={d.items} />
            <View className="gap-3">
              {d.items.map((n, i) => (
                <Rise key={n.id} index={i + 1}>
                  <NoteCard note={n} showAthlete sportKey={sportOf.get(n.teamId) ?? null} />
                </Rise>
              ))}
            </View>
          </Screen>
        ) : (
          <Empty
            illustration="team-pennant"
            title={t("mobile.coach.notes.emptyTitle")}
            description={t("mobile.coach.notes.emptyBody")}
          />
        )
      }
    </QueryState>
  );
}
