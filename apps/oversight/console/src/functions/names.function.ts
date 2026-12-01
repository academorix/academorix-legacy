import type { AlertSummary } from "@academorix/oversight-api";
import { useMemo } from "react";

import { useFmt } from "./format.function";
import { useI18n, useProfile } from "../components/i18n/i18n";

/** The authority's own names for its areas and offices, by id (from the profile, never a literal). */
export function useNames() {
  const profile = useProfile();
  const { text } = useI18n();
  return useMemo(() => {
    const areas = new Map(profile?.areas?.map((a) => [a.id, a]));
    const offices = new Map(profile?.organisation?.offices.map((o) => [o.id, o]));
    return {
      area: (id: string) => {
        const a = areas.get(id);
        return a ? text(a.name) : "";
      },
      office: (id: string) => {
        const o = offices.get(id);
        return o ? text(o.name) : "";
      },
      /** An office id or an area id, whichever it is. */
      scope: (id: string) => {
        const hit = offices.get(id) ?? areas.get(id);
        return hit ? text(hit.name) : "";
      },
    };
  }, [profile, text]);
}

/** An alert as words: who or what it is about, and the detail line. */
export function useAlertText() {
  const { t, td, text } = useI18n();
  const { day, date } = useFmt();
  const names = useNames();
  return (alert: AlertSummary) => {
    const values: Record<string, string | number> = { ...alert.params };
    for (const [key, value] of Object.entries(alert.params)) {
      if (typeof value !== "string") continue;
      if (key === "date") values[key] = day(value);
      else if (key === "from") values[key] = date(value);
      else if (key === "areaId") values.area = names.area(value);
      else if (key === "officeId") values.office = names.office(value);
    }
    return {
      title: alert.academy
        ? text(alert.academy.name)
        : td(`oversight.alert.${alert.signal}.title`, t("oversight.alert.generic.title"), values),
      detail: td(`oversight.alert.${alert.signal}.detail`, "", values),
    };
  };
}
