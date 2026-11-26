import { notify } from "@academorix/ui/web";
import { toast } from "@heroui/react";
import type { NotificationProvider } from "@refinedev/core";

/*
 * Refine notifications → the shared `notify` (the app's one toast region, `NotifyRegion`, lives in
 * app/providers.tsx): the success and danger durations of ui.md "Feedback" (danger stays until
 * closed). Refine's keys map onto toast ids so `close(key)` works and a "progress" toast (undoable
 * mutations, Refine's own countdown) can be replaced by its outcome.
 */

const ids = new Map<string, string>();

export const notificationProvider: NotificationProvider = {
  open({ key, message, description, type, cancelMutation, undoableTimeout }) {
    const prior = key ? ids.get(key) : undefined;
    if (prior) toast.close(prior);
    const id =
      type === "success"
        ? notify.success(message, { description })
        : type === "error"
          ? notify.danger(message, { description })
          : toast(message, {
              description,
              isLoading: true,
              timeout: (undoableTimeout ?? 5) * 1000,
              actionProps: cancelMutation
                ? { children: "Undo", onPress: () => cancelMutation(), variant: "secondary" }
                : undefined,
            });
    if (key) ids.set(key, id);
  },
  close(key) {
    const id = ids.get(key);
    if (id) toast.close(id);
    ids.delete(key);
  },
};
