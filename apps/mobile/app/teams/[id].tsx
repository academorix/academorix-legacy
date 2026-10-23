import { useTeam } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";

import { TeamDetailList } from "@/components/coach/team-detail";
import { QueryState } from "@/components/ui/screen";

/** C4 — team page. The body lives in components/coach/team-detail (shared with the tablet pane). */
export default function TeamDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useTeam(id as Id<"team">);
  return (
    <QueryState query={q}>
      {(d) => (
        <>
          <Stack.Screen options={{ title: d.team.name }} />
          <TeamDetailList d={d} onRefresh={q.refetch} />
        </>
      )}
    </QueryState>
  );
}
