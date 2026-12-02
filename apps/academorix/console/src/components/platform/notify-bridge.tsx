import { configureNotifyLabels } from "@academorix/ui/web";
import { useEffect } from "react";

import { useT } from "@/components/i18n/i18n";

import { setNotifyTranslator } from "./notify";

/**
 * Gives `notify` the current language's catalog, and the shared toast its words: the close control's
 * ("Dismiss", the "Esc" keycap) and the Undo button's face ("Undo"; ACA-2470). Each Undo's accessible
 * name is its caller's. Mounted once in app/providers.tsx.
 */
export function NotifyBridge() {
  const t = useT();
  useEffect(() => {
    setNotifyTranslator((key, fallback, values) => t.dynamic(key, fallback, values));
    configureNotifyLabels({
      dismiss: t("common.toast.dismiss"),
      escKey: t("common.toast.escKey"),
      undo: t("common.toast.undo"),
    });
  }, [t]);
  return null;
}
