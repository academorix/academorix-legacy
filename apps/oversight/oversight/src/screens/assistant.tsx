import type { OversightSession } from "@academorix/oversight-api";
import { Navigate } from "react-router";

import { ASSISTANT_PARAM } from "@/components/assistant/assistant";
import { homeFor } from "@/functions/nav.function";

/*
 * The Assistant is a panel docked beside the page (board CcAiAssist), not a page. This address is
 * kept for old links: it lands on the official's home with the panel open.
 */
export function AssistantScreen({ session }: { session: OversightSession }) {
  return <Navigate replace to={`${homeFor(session.can.sections)}?${ASSISTANT_PARAM}=1`} />;
}
