import type { TextRef } from "@academorix/oversight-api";
import { useCallback } from "react";

import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { useTextRef } from "@/functions/text-ref.function";

import { useRoleName } from "./parts";

/*
 * A sentence of the audit log or of the settings (`TextRef`): the server sends a key and its
 * values, and the values that are keys themselves (a role, a kind of connection, an office, an
 * area) are put into the reader's words here.
 */
export function useAdminText(prefix: "oversight.audit.text." | "oversight.settings.text.") {
  const textRef = useTextRef();
  const roleName = useRoleName();
  const names = useNames();
  const { td } = useI18n();
  return useCallback(
    (ref: TextRef) => {
      const extra: Record<string, string | number> = {};
      const p = ref.params ?? {};
      if (typeof p.role === "string") extra.role = roleName(p.role);
      if (typeof p.kind === "string")
        extra.kind = td(`oversight.settings.connections.kind.${p.kind}`, p.kind);
      if (typeof p.report === "string")
        extra.report = td(`oversight.report.${p.report}.title`, p.report);
      if (typeof p.officeId === "string") extra.office = names.office(p.officeId);
      if (typeof p.areaId === "string") extra.area = names.area(p.areaId);
      return textRef(prefix, ref, extra);
    },
    [textRef, roleName, names, td, prefix],
  );
}
