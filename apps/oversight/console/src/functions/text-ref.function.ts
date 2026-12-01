import type { TextRef } from "@academorix/oversight-api";
import { useCallback } from "react";

import { useFmt } from "./format.function";
import { useI18n } from "../components/i18n/i18n";

/*
 * A sentence the server chose (`TextRef`: a catalogue key with its values). The server sends no
 * wording; the words are in the catalogue under a prefix per field (`oversight.caseText.`,
 * `oversight.risk.` and so on), and the values are formatted here: a date as a date, an instant
 * as a date and a clock time, a month as its name. A number stays a number so plurals work.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export function useTextRef() {
  const { td, format } = useI18n();
  const { date } = useFmt();
  return useCallback(
    (
      /** The catalogue prefix of the field, ending with a dot. */
      prefix: string,
      ref: { key: string; params?: TextRef["params"] },
      extra?: Readonly<Record<string, string | number>>,
    ) => {
      const values: Record<string, string | number> = {};
      for (const [name, value] of Object.entries(ref.params ?? {})) {
        if (typeof value !== "string") values[name] = value;
        else if (name === "month" && DATE.test(value))
          values[name] = format.date(value, { month: "long" });
        else if (DATE.test(value)) values[name] = date(value);
        // The authority's wall clock as the server wrote it: never moved to the device's zone.
        else if (INSTANT.test(value))
          values[name] = `${date(value.slice(0, 10))} ${value.slice(11, 16)}`;
        else values[name] = value;
      }
      return td(`${prefix}${ref.key}`, ref.key, { ...values, ...extra });
    },
    [td, format, date],
  );
}
