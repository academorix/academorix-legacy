import { isApiError } from "@academorix/api";
import { needsReload, writeFailureOf } from "@academorix/logic";
import * as Haptics from "@/lib/haptics";

import { tr } from "@/lib/format";

type Toast = {
  show: (o: { variant: "success" | "danger"; label: string; description?: string }) => void;
};

/** The service's own stable code on an API error (`details.code`), or null. */
export function serviceCode(e: unknown): string | null {
  const extra = (e as { extra?: unknown } | null)?.extra;
  const code = extra && typeof extra === "object" ? (extra as { code?: unknown }).code : null;
  return typeof code === "string" ? code : null;
}

/**
 * The family's words for a refusal with a stable code: an academy that cannot issue invoices yet is
 * never described in terms of its settings (review finding 4); a card payment the provider could
 * not confirm is not a decline. Null: use the server's own message.
 */
export function familySafeMessage(e: unknown): string | null {
  const code = serviceCode(e);
  if (code === "invoicing_entity_incomplete") return tr("mobile.money.academyNotReady");
  if (code === "payment_unconfirmed") return tr("mobile.money.paymentUnconfirmed");
  return null;
}

/**
 * Error haptic + a toast carrying the server's message (ApiError) — the one failure path. Read by
 * `writeFailureOf` (@academorix/logic): a cancelled call says nothing, `aborted` means "pull to
 * refresh" and never shows the server's text (AGENTS.md rule 4).
 */
export function toastFailure(toast: Toast, label: string, e: unknown): void {
  const failure = writeFailureOf(e);
  if (failure === null) return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  toast.show({
    variant: "danger",
    label,
    description: needsReload(failure)
      ? tr("mobile.feedback.changedMeanwhile")
      : (familySafeMessage(e) ??
        (isApiError(e) || e instanceof Error ? e.message : tr("mobile.feedback.wentWrong"))),
  });
}

/** Success haptic + toast. */
export function toastSuccess(toast: Toast, label: string, description?: string): void {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  toast.show({ variant: "success", label, description });
}
