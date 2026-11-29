import type { MatchEventInput, MatchLiveView } from "@academorix/api";
import { useMatchEventLog, useSyncMatchEvents } from "@academorix/api/react";

import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { isStaffView } from "./match-panel-model";

/**
 * What the signed-in person may do on this match and how a tap is sent. `canRecord` is the
 * server's answer from the match log (never recomputed here); the log is only asked for by staff.
 */
export function useMatchRecorder(m: MatchLiveView) {
  const t = useT();
  const staff = isStaffView(m.role);
  const log = useMatchEventLog(m.fixtureId, staff);
  const sync = useSyncMatchEvents();
  const canRecord = staff && log.data?.canRecord === true;

  const send = async (event: Omit<MatchEventInput, "clientEventId">) => {
    try {
      await sync.mutateAsync({
        fixtureId: m.fixtureId,
        events: [{ ...event, clientEventId: crypto.randomUUID() }],
        idempotencyKey: crypto.randomUUID(),
      });
      notify.success(t("console.match.panel.recorded"));
    } catch (e) {
      notify.danger(t("console.match.panel.failed"), { description: errorSentence(e) });
    }
  };

  return {
    canRecord,
    canConfirm: log.data?.canConfirm === true,
    version: log.data?.version,
    send,
    busy: sync.isPending,
  };
}
