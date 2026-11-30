import type { RequestablePurpose } from "@academorix/api";
import { useRequestVerification, useVerifiedBadge } from "@academorix/api/react";

import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { useAllowed } from "../athletes/use-allowed";

/*
 * Identity verification on a People 360 (row 17.6): the owner / admin's "Request verification"
 * (the badge is `VerifiedChip`). The badge is display only — it never grants anything. The request
 * only asks: the person consents and verifies themselves; the server re-checks the caller and
 * the member's grants.
 */

/** `show` is false for a verified member or a caller who can't manage access (presentation). */
export function useRequestVerificationAction(userId: string, purpose: RequestablePurpose) {
  const t = useT();
  const canManage = useAllowed("users-access", "create");
  const verified = useVerifiedBadge(userId).data === true;
  const request = useRequestVerification();
  return {
    show: canManage && !verified,
    label: t("console.verification.request"),
    isPending: request.isPending,
    run: (name: string) =>
      void request
        .mutateAsync({ subjectUserId: userId, purpose })
        .then(() => notify.success(t("console.verification.requested", { name })))
        .catch((e: unknown) => notify.danger(errorSentence(e))),
  };
}
