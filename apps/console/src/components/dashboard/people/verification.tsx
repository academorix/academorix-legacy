import type { RequestablePurpose } from "@academorix/api";
import { useRequestVerification, useVerificationBadges } from "@academorix/api/react";
import { ShieldCheck } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";

import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { useAllowed } from "../athletes/use-allowed";

/*
 * Identity verification on a People 360 (row 17.6): the verified badge and the owner / admin's
 * "Request verification". The badge is display only — it never grants anything. The request
 * only asks: the person consents and verifies themselves; the server re-checks the caller and
 * the member's grants.
 */

/** The member's badge state, shared by the chip and the action (one cached query). */
function useVerified(userId: string) {
  const q = useVerificationBadges(userId ? [userId] : []);
  return q.data?.find((b) => b.userId === userId)?.verified ?? false;
}

export function VerifiedChip({ userId }: { userId: string }) {
  const t = useT();
  if (!useVerified(userId)) return null;
  return (
    <Chip color="success" size="sm" variant="soft">
      <ShieldCheck aria-hidden className="size-3" />
      <Chip.Label>{t("console.verification.verified")}</Chip.Label>
    </Chip>
  );
}

/** `show` is false for a verified member or a caller who can't manage access (presentation). */
export function useRequestVerificationAction(userId: string, purpose: RequestablePurpose) {
  const t = useT();
  const canManage = useAllowed("users-access", "create");
  const verified = useVerified(userId);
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
