import type { PortraitFailureCode, PortraitView } from "@academorix/api";

import { useT } from "@/components/i18n/i18n";
import { LifecycleChip, type Lifecycle } from "@/components/platform/status";

/*
 * Media day portraits (ACA-867): the words for a job's state and for the closed failure codes the
 * server may send. The state, the code and every permission are the server's answer
 * (AGENTS.md rule 5); this file only gives them words and a chip. Colour is never the only signal:
 * the chip always carries its word.
 */

/** The console path of the Portraits page (the module gate maps it to the `mediaday` flag). */
export const MEDIADAY_PORTRAITS_PATH = "/marketing/media-day";

const LIFECYCLE: Record<PortraitView["status"], Lifecycle> = {
  queued: "pending",
  running: "processing",
  succeeded: "active",
  failed: "failed",
  cancelled: "inactive",
};

/** What a person may do with a job: only one that still waits can be cancelled. */
export const isCancellable = (job: Pick<PortraitView, "status">): boolean =>
  job.status === "queued";

/** The sentence for a failure code, grouped by what the person can do about it. */
export function useFailureWord() {
  const t = useT();
  return (code: PortraitFailureCode | null): string | null => {
    switch (code) {
      case null:
        return null;
      case "files_missing":
        return t("console.mediaday.portraits.failure.files");
      case "credits_paused":
      case "credits_unavailable":
      case "ai_off":
        return t("console.mediaday.portraits.failure.credits");
      case "provider_failed":
      case "result_unusable":
      case "timeout":
        return t("console.mediaday.portraits.failure.provider");
    }
  };
}

export function PortraitStatusChip({ status }: { status: PortraitView["status"] }) {
  const t = useT();
  return (
    <LifecycleChip
      label={t(`console.mediaday.portraits.status.${status}`)}
      status={LIFECYCLE[status]}
    />
  );
}
