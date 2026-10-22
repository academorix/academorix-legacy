import { useCoachNotes } from "@academorix/api/react";
import { View } from "react-native";

import { NoteCard } from "@/components/coach-notes/coach-notes";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";

/** Coach Notes — the notes on this coach's teams, newest first; add one from a player's profile. */
export default function CoachNotes() {
  const { t } = useI18n();
  const q = useCoachNotes();
  return (
    <QueryState query={q}>
      {(d) =>
        d.items.length ? (
          <Screen onRefresh={q.refetch}>
            <View className="gap-3">
              {d.items.map((n) => (
                <NoteCard key={n.id} note={n} showAthlete />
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
