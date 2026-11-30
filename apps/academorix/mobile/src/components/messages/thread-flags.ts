/*
 * Pin and archive a conversation (rows MSG-4, MSG-5). Both are the caller's own list only: nobody
 * else sees a pin or an archive, and the thread stays whole for safeguarding. The writes go through
 * `usePinThread` / `useArchiveThread` (idempotency key, refresh of the inbox); a refusal is a toast
 * with the server's words. What a thread currently is (`pinned`, `archived`) comes from the server's
 * summary; nothing here decides whether the caller may.
 */
import type { ThreadSummary } from "@academorix/api";
import { useArchiveThread, usePinThread } from "@academorix/api/react";

import { toastFailure } from "@/src/components/commerce/feedback";
import type { MessageMenuOption } from "@/src/components/messages/message-menu";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

type Flagged = Pick<ThreadSummary, "id" | "pinned" | "archived" | "oversight">;

export function useThreadFlags(): {
  /** Pin or unpin; resolves once the server answered. */
  togglePin: (t: Flagged) => Promise<void>;
  /** Archive or move back to the inbox; `true` when the thread was just archived. */
  toggleArchive: (t: Flagged) => Promise<boolean>;
  /** The two menu rows for a thread (none for a thread read through oversight). */
  options: (t: Flagged, after?: { archived?: () => void }) => MessageMenuOption[];
} {
  const { t: tr } = useI18n();
  const { toast } = useToast();
  const online = useIsOnline();
  const pin = usePinThread();
  const archive = useArchiveThread();

  const togglePin = async (t: Flagged) => {
    try {
      const r = await pin.mutateAsync({ threadId: t.id, on: !t.pinned });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        label: tr(r.on ? "mobile.messages.pinnedDone" : "mobile.messages.unpinnedDone"),
      });
    } catch (e) {
      toastFailure(toast, tr("mobile.messages.pinFailed"), e, {
        fallback: tr("mobile.labels.error.generic"),
      });
    }
  };

  const toggleArchive = async (t: Flagged) => {
    try {
      const r = await archive.mutateAsync({ threadId: t.id, on: !t.archived });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show(
        r.on
          ? {
              label: tr("mobile.messages.archivedDone"),
              description: tr("mobile.messages.archivedDoneBody"),
            }
          : { label: tr("mobile.messages.unarchivedDone") },
      );
      return r.on;
    } catch (e) {
      toastFailure(toast, tr("mobile.messages.archiveFailed"), e, {
        fallback: tr("mobile.labels.error.generic"),
      });
      return false;
    }
  };

  const options = (t: Flagged, after?: { archived?: () => void }): MessageMenuOption[] =>
    t.oversight
      ? []
      : [
          {
            key: "pin",
            label: tr(t.pinned ? "mobile.messages.unpin" : "mobile.messages.pin"),
            disabled: !online,
            run: () => void togglePin(t),
          },
          {
            key: "archive",
            label: tr(t.archived ? "mobile.messages.unarchive" : "mobile.messages.archive"),
            disabled: !online,
            run: () =>
              void toggleArchive(t).then((archived) =>
                archived ? after?.archived?.() : undefined,
              ),
          },
        ];

  return { togglePin, toggleArchive, options };
}
