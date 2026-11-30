import { aiNotForRole } from "@academorix/api";
import { useAssistantAvailability } from "@academorix/api/react";
import { clsx } from "clsx";

import { useT } from "@/components/i18n/i18n";

import { AiMark } from "./ai-mark";

/**
 * "Academorix AI is not available for this role" (plan ai-full-scope §2: medical and safeguarding
 * staff, athletes under 18), shown where an AI entry point would be. Decided by the server's
 * availability answer (`reason` `role_excluded` / `minor_athlete`), never a client role check;
 * renders nothing otherwise.
 */
export function AiNotForRole({ className }: { className?: string }) {
  const t = useT();
  const availability = useAssistantAvailability();
  if (!aiNotForRole(availability.data)) return null;
  return (
    <p
      className={clsx("inline-flex items-center gap-1.5 type-small text-muted", className)}
      data-slot="ai-not-for-role"
    >
      <AiMark size={12} />
      <span>{t("ai.notForRole")}</span>
    </p>
  );
}
