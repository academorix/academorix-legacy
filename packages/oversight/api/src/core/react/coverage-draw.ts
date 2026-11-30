import { useMutation } from "@tanstack/react-query";

import type { DrawnAreaQuery } from "../../contracts/coverage-draw";
import { useOversightApi } from "./context";

/**
 * "Draw an area" on the coverage layer: which places a drawn line holds. It is a question put
 * once, when the line is finished, and answered at once, so it is a call made on demand (like a
 * write, but it changes nothing and needs no idempotency key) and its answer is not kept.
 */
export function useDrawnArea() {
  const api = useOversightApi();
  return useMutation({ mutationFn: (query: DrawnAreaQuery) => api.getDrawnArea(query) });
}
