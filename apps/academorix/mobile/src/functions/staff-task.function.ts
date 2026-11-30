import { useTrack } from "@academorix/analytics/react";
import { useCallback } from "react";

import { useIsOnline } from "./connectivity.function";
import { useSession } from "../components/session/session";
import { workspaceProfiles } from "./staff.function";
import { durationSince, staffTaskProfile, type StaffTask } from "./staff-task-model.function";

/** `done(task, startedAt)` after a task went through; silent for a member with no profile. */
export function useStaffTaskDone(): (task: StaffTask, startedAt: number) => void {
  const track = useTrack();
  const { me } = useSession();
  const online = useIsOnline();
  return useCallback(
    (task, startedAt) => {
      const profile = me ? staffTaskProfile(task, workspaceProfiles(me)) : null;
      if (!profile) return;
      track("staff_task_completed", {
        task,
        profile,
        offline: !online,
        duration_ms: durationSince(startedAt),
      });
    },
    [track, me, online],
  );
}
