import { useI18n } from "@/lib/i18n";
import { pickedPhoto, useVisitWrites } from "@/lib/inspector-outbox";
import { notify } from "@/lib/notify";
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
  return (item: ChecklistPackItem, file: File, onDone: () => void) => {
    if (!writes) return onDone();
    void pickedPhoto(file)
      .then((photo) => writes.evidence(checklist, item, { photo, key: intent.key }))
      .then(
        () => {
          intent.renew();
          notify.success(t("oversight.field.photo.queued"));
          onDone();
        },
        () => notify.error(t("oversight.field.answer.failed")),
      );
  };
}
