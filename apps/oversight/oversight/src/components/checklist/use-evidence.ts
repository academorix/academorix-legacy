import { useProofStep } from "@/components/presence/use-presence";
import { useI18n } from "@/components/i18n/i18n";
import { pickedPhoto, useVisitWrites } from "@/components/inspector-outbox/inspector-outbox";
import { notify } from "@/components/notify/notify";
import { useIntentKey } from "@academorix/oversight-api/react";
import type { ChecklistPackItem, VisitChecklist } from "@academorix/oversight-api";

/**
 * Puts a picture on an item as evidence: written on the device, the photo first and then the call that puts it on
 * the item (`attachEvidence`), in order with everything else of the visit. One intent key per picture.
 */
export function useAddEvidence(checklist: VisitChecklist) {
  const { t } = useI18n();
  const writes = useVisitWrites();
  const intent = useIntentKey();
  const proof = useProofStep(checklist, "evidence");
  return (item: ChecklistPackItem, file: File, onDone: () => void) => {
    if (!writes) return onDone();
    void (async () => {
      try {
        const photo = await pickedPhoto(file);
        // The stamp of the moment goes with the picture when the lock is on; it never stops the picture.
        const step = await proof();
        await writes.evidence(checklist, item, {
          photo,
          key: intent.key,
          ...(step.link ? { stamp: step.link } : {}),
        });
        intent.renew();
        notify.success(t("oversight.field.photo.queued"));
        if (step.skipped && step.skipped !== "lock_off")
          notify.info(t(`oversight.presence.proof.skipped.${step.skipped}`));
        onDone();
      } catch {
        notify.error(t("oversight.field.answer.failed"));
      }
    })();
  };
}
