import { useCan } from "@academorix/tenancy";
import { StatePage } from "@academorix/web-ui/states";

import { useT } from "@/components/i18n/venue-i18n";

/*
 * The canvas of `/venue`: empty until the views arrive (R3). It is a work surface (ui.md W1 to W3): the whole area
 * under the top bar belongs to the page, no page header. Whether the person may open it is the server's answer
 * (`facilities.view`, mirrored by `useCan`); the API refuses on its own too, so hiding here is only the courtesy.
 */
export function CanvasScreen() {
  const t = useT();
  const allowed = useCan("facilities.view");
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
  return (
    <section
      aria-label={t("help.page.venue.title")}
      className="flex min-h-0 flex-1 flex-col"
      data-testid="venue-canvas"
    />
  );
}
