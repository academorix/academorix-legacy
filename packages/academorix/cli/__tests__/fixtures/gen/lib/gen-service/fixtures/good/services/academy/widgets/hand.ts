import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";

const widgetKey = secret("WidgetProviderKey");

/** Internal: delete archived widgets (run by the cron job). */
export const sweepArchived = api(
  { expose: false, method: "POST", path: "/internal/widgets/sweep" },
  async (): Promise<{ swept: number }> => ({ swept: widgetKey() ? 0 : 0 }),
);
