import { configureNotifyLabels } from "@academorix/ui/web";
import { useEffect } from "react";

import { useT } from "@/lib/i18n";

import { setNotifyTranslator } from "./notify";

/**
 * Gives `notify` the current language's catalog, and the shared toast's close control its words
 * ("Dismiss", the "Esc" keycap; ACA-2470). Mounted once in app/providers.tsx.
 */
export function NotifyBridge() {
  const t = useT();
  useEffect(() => {
    setNotifyTranslator((key, fallback, values) => t.dynamic(key, fallback, values));
    configureNotifyLabels({ dismiss: t("common.toast.dismiss"), escKey: t("common.toast.escKey") });
  }, [t]);
  return null;
}
