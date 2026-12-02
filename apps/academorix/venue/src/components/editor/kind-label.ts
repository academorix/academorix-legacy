import { useCallback } from "react";

import { useT } from "@/components/i18n/venue-i18n";

import { kindName } from "./kind-name";

/*
 * The name of a space kind in the person's language (`kindName`: the venue catalogue part's line, the library's own
 * English label when the catalogue has none).
 */
export function useKindLabel(): (kindKey: string) => string {
  const t = useT();
  return useCallback((kindKey: string) => kindName(t, kindKey), [t]);
}

/** "Padel court" for a label like "Padel court (20 x 10 m)": the bracket explains, it is not part of a name. */
export const plainName = (label: string) => label.replace(/\s*\(.*\)\s*$/, "").trim();
