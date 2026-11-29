import { Notice } from "@/components/notice/notice";
import { useI18n } from "@/components/i18n/i18n";

/** A signature (family `signature`) is the academy's own, on its own screen: the inspector never sends one. */
export function SignatureAnswer() {
  const { t } = useI18n();
  return <Notice kind="info" role="note" title={t("oversight.checklist.signature.academy")} />;
}
