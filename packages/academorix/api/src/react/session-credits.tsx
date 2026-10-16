import { useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/* Session credits (Finance › Session credits). Grants and voids also refresh the family views. */

export const sessionCreditKeys = { board: ["sessionCredits", "board"] as const };

export const useSessionCredits = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: sessionCreditKeys.board,
    queryFn: () => api.sessionCredits(),
    enabled,
  });
};
export const useGrantSessionCredits = () =>
  usePageWrite("grantSessionCredits", ["sessionCredits", "commerce"]);
export const useVoidSessionCredits = () =>
  usePageWrite("voidSessionCredits", ["sessionCredits", "commerce"]);
