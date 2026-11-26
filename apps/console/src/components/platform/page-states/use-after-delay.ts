import { useEffect, useState } from "react";

import { PAGE_LOADING_DELAY_MS } from "./page-states-model";

/** True once `active` has stayed true for `ms`; false again the moment it ends. */
export function useAfterDelay(active: boolean, ms = PAGE_LOADING_DELAY_MS): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!active) return;
    const id = window.setTimeout(() => setLate(true), ms);
    return () => {
      window.clearTimeout(id);
      setLate(false);
    };
  }, [active, ms]);
  return active && late;
}
