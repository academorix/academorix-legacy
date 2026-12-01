/**
 * The store's Install (ACA-2606, board AppsStore F4): a plain link to the console's app drawer,
 * `<console>/apps/<appId>`. The console signs the person in first when needed, takes the academy
 * from the session and asks the server for the price, the plan and what the person may do, so the
 * link carries the app's id and nothing else: no tenant, price, plan or permission, and no query
 * string or fragment at all. The store never writes anything.
 *
 * An Install shows only on a Live or Beta add-on with a price on the chosen plan
 * (`storeShowsInstall` in `@academorix/domain`); a Coming app has neither an Install nor a price.
 */
import { STORE_APP_ID_PATTERN } from "@academorix/domain";

import { CONSOLE_ORIGIN } from "../marketing/site.function";

/**
 * The console address an Install opens, or null when this build does not know the console (no
 * `NEXT_PUBLIC_CONSOLE_URL`: the store then shows no Install rather than a dead link) or the id is
 * not a store app id.
 */
export function storeInstallHref(
  appId: string,
  consoleOrigin: string | undefined = CONSOLE_ORIGIN,
): string | null {
  if (!consoleOrigin || appId.length > 48 || !STORE_APP_ID_PATTERN.test(appId)) return null;
  let origin: URL;
  try {
    origin = new URL(consoleOrigin);
  } catch {
    return null;
  }
  if (origin.protocol !== "https:" && origin.hostname !== "localhost") return null;
  return `${origin.origin}/apps/${appId}`;
}
