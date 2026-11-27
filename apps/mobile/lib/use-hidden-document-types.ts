import { useEffectiveSettings } from "@academorix/api/react";
import { hiddenDocumentTypesFrom, type DocumentType } from "@academorix/domain";

/**
 * The document types the academy hides from its "add a document" lists (`documents.hiddenTypes`,
 * HARDCODED-SCAN-PLAN move 9). The person's Effective Set carries the academy's values down the
 * chain, so this costs no extra request. While it loads, or on failure, nothing is hidden.
 */
export function useHiddenDocumentTypes(): readonly DocumentType[] {
  const set = useEffectiveSettings("user");
  return hiddenDocumentTypesFrom(
    set.data?.entries.find((e) => e.key === "documents.hiddenTypes")?.value,
  );
}
