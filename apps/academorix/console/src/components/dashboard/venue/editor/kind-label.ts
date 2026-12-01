import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import en from "@academorix/i18n/locales/en.json";
import { kindOf } from "@academorix/venue-geometry";
import { useCallback } from "react";

import { useT } from "@/components/i18n/i18n";

/*
 * The name of a space kind in the person's language. The library's own label (English, in the package) is the
 * fallback for a kind the catalogue has no line for yet, so a new kind never shows an empty name.
 */
export function useKindLabel(): (kindKey: string) => string {
  const t = useT();
  return useCallback(
    (kindKey: string) => {
      const key = `console.venueEditor.kind.${kindKey}`;
      return key in en ? t(key as AcademorixMessageKey) : kindOf(kindKey).label;
    },
    [t],
  );
}

/** "Padel court" for a label like "Padel court (20 x 10 m)": the bracket explains, it is not part of a name. */
export const plainName = (label: string) => label.replace(/\s*\(.*\)\s*$/, "").trim();
