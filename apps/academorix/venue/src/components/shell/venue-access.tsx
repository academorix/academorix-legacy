import { useCan } from "@academorix/tenancy";
import { StatePage } from "@academorix/web-ui/states";
import type { ReactNode } from "react";

import { useT } from "@/components/i18n/venue-i18n";

/*
 * Whether the person may open a Venue page is the server's answer (`facilities.view`, `facilities.manage`, mirrored by
 * `useCan`); the API refuses on its own too, so hiding here is only the courtesy. A person without it meets the shared
 * no-access state, never an empty canvas.
 */
export function VenueAccess({ can, children }: { can: string; children: ReactNode }) {
  const t = useT();
  const allowed = useCan(can);
  if (!allowed)
    return (
      <StatePage
        body={t("pageState.noAccess.body")}
        illustration="error"
        role="alert"
        testId="venue-no-access"
        title={t("pageState.noAccess.title")}
      />
    );
  return children;
}
