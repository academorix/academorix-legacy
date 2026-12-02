import * as Haptics from "@/src/functions/haptics.function";
import { useCallback } from "react";
import { Alert } from "react-native";

import { useT } from "../components/i18n/i18n";
import { confirmLeaveWithQueue, type GuardChoice } from "./queue-guard.function";
import { useQueue } from "../components/queue-runtime/queue-runtime";
import { useToast } from "./toast.function";

/**
 * Before sign-out or an academy switch: warn while the offline queue holds unsent entries
 * (spec 054 11.6). Resolves `true` when the caller may go on; with an empty queue it resolves
 * `true` straight away, so callers keep their own confirmation for that case.
 */
export function useLeaveGuard(): { unsent: number; confirmLeave: () => Promise<boolean> } {
  const { entries, flush, discard } = useQueue();
  const { toast } = useToast();
  const t = useT();

  const confirmLeave = useCallback(
    () =>
      confirmLeaveWithQueue({
        unsent: entries,
        flush,
        discard,
        ask: (count) =>
          new Promise<GuardChoice>((resolve) => {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            Alert.alert(
              t("mobile.queueGuard.title"),
              t("mobile.queueGuard.body", { count }),
              [
                { text: t("common.cancel"), style: "cancel", onPress: () => resolve("cancel") },
                { text: t("mobile.queueGuard.sendNow"), onPress: () => resolve("send") },
                {
                  text: t("mobile.queueGuard.discard"),
                  style: "destructive",
                  onPress: () => resolve("discard"),
                },
              ],
              { cancelable: true, onDismiss: () => resolve("cancel") },
            );
          }),
        onStillUnsent: (count) =>
          toast.show({ variant: "danger", label: t("mobile.queueGuard.stillUnsent", { count }) }),
      }),
    [entries, flush, discard, toast, t],
  );

  return { unsent: entries.length, confirmLeave };
}
