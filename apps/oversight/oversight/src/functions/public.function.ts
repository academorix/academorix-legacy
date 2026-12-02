import type { RegisterContext } from "@academorix/oversight-api";
import { useMemo } from "react";
import { useOutletContext } from "react-router";

import { useI18n } from "../components/i18n/i18n";

/*
 * The public pages (the register and the academy portal) have no session. What they know about
 * the authority is the public answer of `getRegisterContext`, handed down by the public layout.
 */

/** The authority, its contact and its emergency numbers, as the public layout received them. */
export function usePublicContext(): RegisterContext {
  return useOutletContext<RegisterContext>();
}

/** The few words every public page builds from the context: who to call, when, and ranges. */
export function usePublicWords(context: RegisterContext) {
  const { t, td, format } = useI18n();
  return useMemo(() => {
    const { hours } = context.contact;
    return {
      /** The value every public message names the authority by. */
      authority: context.authority.shortName,
      /** "Monday to Friday, 07:30 to 15:30" */
      hours: t("oversight.public.hours", {
        fromDay: td(`oversight.weekday.${hours.fromWeekday}`, String(hours.fromWeekday)),
        toDay: td(`oversight.weekday.${hours.toWeekday}`, String(hours.toWeekday)),
        from: hours.from,
        to: hours.to,
      }),
      /** "July to September 2026" */
      period: (period: { from: string; to: string }) =>
        t("oversight.public.range", {
          from: format.date(period.from, { month: "long" }),
          to: format.date(period.to, { month: "long", year: "numeric" }),
        }),
    };
  }, [context, t, td, format]);
}
