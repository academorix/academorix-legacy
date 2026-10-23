import { isApiError } from "@academorix/api";
import * as Haptics from "@/lib/haptics";

import { tr } from "@/lib/format";

type Toast = {
  show: (o: { variant: "success" | "danger"; label: string; description?: string }) => void;
};

/** Error haptic + a toast carrying the server's message (ApiError) — the one failure path. */
export function toastFailure(toast: Toast, label: string, e: unknown): void {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  const aborted = isApiError(e, "aborted");
  toast.show({
    variant: "danger",
    label,
    description: aborted
      ? tr("mobile.feedback.changedMeanwhile")
      : isApiError(e) || e instanceof Error
        ? e.message
        : tr("mobile.feedback.wentWrong"),
  });
}

/** Success haptic + toast. */
export function toastSuccess(toast: Toast, label: string, description?: string): void {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  toast.show({ variant: "success", label, description });
}
