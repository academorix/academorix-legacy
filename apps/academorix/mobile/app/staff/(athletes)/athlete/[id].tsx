import { useAdminAthlete } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useLocalSearchParams } from "expo-router";
import { ScrollView } from "react-native";

import { AthleteProfile } from "@/src/components/staff/athletes-profile";
import { QueryState, usePullRefresh } from "@/src/components/ui/screen";

/**
 * Staff athlete sheet (spec 054 D3; board MobileStaffToday frame 8): who the child is, their teams
 * and guardians, and "Open in console" for anything more. No medical notes, documents or contact
 * details here: those stay behind their own audited screens.
 */
export default function StaffAthleteSheet() {
  const { id } = useLocalSearchParams<{ id: Id<"athlete"> }>();
  const q = useAdminAthlete(id ?? null);
  const refresh = usePullRefresh(() => q.refetch());
  return (
    <ScrollView {...refresh} contentContainerClassName="gap-4 p-4" testID="staffAthlete.sheet">
      <QueryState query={q}>{(d) => <AthleteProfile d={d} />}</QueryState>
    </ScrollView>
  );
}
