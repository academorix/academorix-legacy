import { useEffect } from "react";

import { useT } from "@/lib/i18n";

import { setNotifyTranslator } from "./notify";

/** Gives `notify` the current language's catalog (mounted once in app/providers.tsx). */
export function NotifyBridge() {
  const t = useT();
  useEffect(
    () => setNotifyTranslator((key, fallback, values) => t.dynamic(key, fallback, values)),
    [t],
  );
  return null;
}
