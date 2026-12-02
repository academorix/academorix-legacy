import { useEffectiveSettings } from "@academorix/api/react";
import { createContext, useContext, useMemo, type ReactNode } from "react";

import {
  DEFAULT_REASON_RULE,
  reasonRuleFrom,
  type ReasonRule,
} from "@/functions/reason-rule.function";

/*
 * The reason rule for every audited Ops write (lib/reason-rule.ts), read once from the platform
 * scope's settings inside the signed-in shell. Until they arrive, or if the read fails, the
 * built-in 10 to 500 holds, so a form never waits on it and never loosens the server's rule.
 */
const Context = createContext<ReasonRule>(DEFAULT_REASON_RULE);

export function ReasonRuleProvider({ children }: { children: ReactNode }) {
  const platform = useEffectiveSettings("platform");
  const entries = platform.data?.entries;
  const rule = useMemo(() => reasonRuleFrom(entries), [entries]);
  return <Context.Provider value={rule}>{children}</Context.Provider>;
}

/** The rule a reason field and its confirm button check against. */
export const useReasonRule = (): ReasonRule => useContext(Context);
