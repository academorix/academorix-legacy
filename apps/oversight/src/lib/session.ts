import type { OversightSession } from "@academorix/oversight-api";
import { useOutletContext } from "react-router";

/** The signed-in official's session, handed down by the gate in `app.tsx`. */
export function useSessionContext(): OversightSession {
  return useOutletContext<OversightSession>();
}
