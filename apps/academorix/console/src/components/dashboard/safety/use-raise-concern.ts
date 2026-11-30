import { useCan } from "@academorix/tenancy";

import { moduleOn } from "@/functions/config.function";

import { showRaiseConcern } from "./raise-concern-access";

/*
 * "Raise a concern" is shown to the caller the server would let raise one (ACA-2205). The one place the rule is asked:
 * the dashboards' button and the no-access page both use this hook.
 */
export function useShowRaiseConcern(): boolean {
  const mayRaise = useCan("safeguarding.concern.raise", null);
  return showRaiseConcern({ moduleOn: moduleOn("raiseConcern"), mayRaise });
}
