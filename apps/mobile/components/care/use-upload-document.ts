import type { QueueDocument } from "@academorix/api";
import { useAttachDocumentFile } from "@academorix/api/react";
import * as Haptics from "@/lib/haptics";

import { errorText } from "@/components/safety/labels";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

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
      toast.show({
        variant: "danger",
        label: t("mobile.documents.notUploaded"),
        description: errorText(t, e),
      });
    }
  };
  return { upload, isPending: attach.isPending };
}
