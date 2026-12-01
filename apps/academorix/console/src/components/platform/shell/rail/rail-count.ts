import { useCallback } from "react";

import { useT } from "@/components/i18n/i18n";

import type { RailCount } from "./rail-model";

/**
 * A count in words for assistive technology: "Enrolment, 7 waiting". The chip itself is
 * `aria-hidden`; colour and fill are never the only signal because the number and the name carry it.
 */
export function useCountName() {
  const t = useT();
  return useCallback(
    (name: string, count: RailCount | null) =>
      count
        ? t.dynamic(`console.rail.count.${count.word}`, `${name}, ${count.value} ${count.word}`, {
            name,
            count: count.value,
          })
        : name,
    [t],
  );
}
