import type { ReadinessStep } from "@academorix/api";

import { useT } from "@/components/i18n/i18n";

/*
 * Words for a server-computed readiness step. The server sends the id, state and count; the
 * wording lives in the catalogs: `console.setup.step.<id>` (title), `console.setup.hint.<id>`
 * (what to do) and an optional `console.setup.hint.<id>.<state>` that wins for that state
 * (e.g. "1 invite pending"). The server's English `reason` is only the last fallback.
 */
export function useStepCopy() {
  const t = useT();
  return (s: ReadinessStep) => {
    const values = { count: s.count ?? 0 };
    const generic = t.dynamic(`console.setup.hint.${s.id}`, s.reason ?? "", values);
    return {
      title: t.dynamic(`console.setup.step.${s.id}`, s.id),
      hint:
        s.state === "done"
          ? generic
          : t.dynamic(`console.setup.hint.${s.id}.${s.state}`, generic, values),
      state: t.dynamic(`console.setup.state.${s.state}`, s.state),
    };
  };
}
