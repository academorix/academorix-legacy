import { useMemo } from "react";

import { useT } from "../i18n";
import type { ConfirmSpec } from "./confirm-spec";

/** The "Discard unsaved changes?" prompt copy, in the active language. */
export function useDiscardSpec(): ConfirmSpec {
  const t = useT();
  return useMemo(
    () => ({
      title: t("console.drawer.discard.title"),
      body: t("console.drawer.discard.body"),
      confirmLabel: t("console.drawer.discard.confirm"),
      tone: "danger" as const,
    }),
    [t],
  );
}
