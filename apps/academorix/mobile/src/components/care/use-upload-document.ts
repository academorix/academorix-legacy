import type { QueueDocument } from "@academorix/api";
import { useAttachDocumentFile } from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";

import { toastFailure } from "@/src/components/commerce/feedback";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

import { pickFile } from "./pick-file";

/** Pick a file and attach it as the new copy of `doc` — one tap from a document row. */
export function useUploadDocumentCopy(doc: QueueDocument) {
  const { t } = useI18n();
  const attach = useAttachDocumentFile();
  const { toast } = useToast();
  const upload = async () => {
    try {
      const file = await pickFile();
      if (!file) return;
      await attach.mutateAsync({ documentId: doc.id, file });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        label: t("mobile.documents.sent"),
        description: t("mobile.documents.sentDesc"),
      });
    } catch (e) {
      toastFailure(toast, t("mobile.documents.notUploaded"), e, {
        fallback: t("mobile.labels.error.generic"),
      });
    }
  };
  return { upload, isPending: attach.isPending };
}
