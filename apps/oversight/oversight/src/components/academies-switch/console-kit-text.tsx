/*
 * The words of the shared console parts (`@academorix/console-kit`: the back arrow, the record
 * pager, inline help) from Oversight's catalogue (`oversight.kit.*`), in the active language with
 * the authority's terms. Mounted once in the app's `Host`, inside `OversightI18n` (ACA-1292).
 */
import { ConsoleKitProvider, type ConsoleKitText } from "@academorix/console-kit";
import { useMemo, type ReactNode } from "react";

import { useI18n } from "@/components/i18n/i18n";

/**
 * Hands the kit's parts Oversight's words.
 *
 * @param props.children - the app
 */
export function OversightConsoleKit({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const text = useMemo<ConsoleKitText>(
    () => ({
      back: t("oversight.kit.back"),
      pagerLabel: t("oversight.kit.pager.label"),
      pagerPrevious: t("oversight.kit.pager.previous"),
      pagerNext: t("oversight.kit.pager.next"),
      pagerPosition: (index, total) => t("oversight.kit.pager.position", { index, total }),
      helpAbout: (label) => t("oversight.kit.help.about", { label }),
      helpChanges: t("oversight.kit.help.changes"),
      helpExample: t("oversight.kit.help.example"),
      helpLearnMore: t("oversight.kit.help.learnMore"),
      lockedWhy: (label) => t("oversight.kit.help.lockedWhy", { label }),
    }),
    [t],
  );
  return <ConsoleKitProvider text={text}>{children}</ConsoleKitProvider>;
}
