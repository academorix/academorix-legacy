import { useCallback } from "react";
import { useSearchParams } from "react-router";

/**
 * One value of a screen's view kept in the address (`?period=term`), so a reload, a new tab or
 * a colleague's link opens the same view (apps/academorix/docs/src/internal/standards/ui.md 5g.3 "Deep links"). Ids and fixed
 * words only, never a name or something typed. Setting `null` takes the value off the address;
 * the page's other values (an open drawer, the Assistant) stay as they are.
 */
export function useAddressValue(name: string): [string | null, (value: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const set = useCallback(
    (value: string | null) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value === null) next.delete(name);
          else next.set(name, value);
          return next;
        },
        { replace: true },
      ),
    [name, setParams],
  );
  return [params.get(name), set];
}
