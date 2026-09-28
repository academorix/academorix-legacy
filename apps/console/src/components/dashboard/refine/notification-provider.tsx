import { toast } from "@heroui/react";
import type { NotificationProvider } from "@refinedev/core";

/*
 * Refine notifications → HeroUI Toast (the app's one Toast.Provider lives in
 * app/providers.tsx). Refine's keys map onto toast ids so `close(key)` works and a
 * "progress" toast (undoable mutations) can be replaced by its outcome.
 */

const ids = new Map<string, string>();

export const notificationProvider: NotificationProvider = {
  open({ key, message, description, type, cancelMutation, undoableTimeout }) {
    const prior = key ? ids.get(key) : undefined;
    if (prior) toast.close(prior);
    const id =
      type === "success"
        ? toast.success(message, { description })
        : type === "error"
          ? toast.danger(message, { description })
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
