import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

/*
 * ACA-2952: the links the PHONE APP opens (the app's magic link `https://<site>/auth/magic`) carry their
 * token in the fragment only while the platform flag `identity.appLinksInFragment` is on: an app build from
 * before ACA-2952 reads only the query. On in development and staging; OFF in production until the app
 * release that reads the fragment is live. Console and website links are not behind it.
 */
export const APP_LINKS_IN_FRAGMENT_FLAG = "identity.appLinksInFragment";

/** The flag, read per call (a switch applies at once). Unreadable reads off (the query form keeps working). */
export async function readAppLinksInFragment(): Promise<boolean> {
  try {
    return (await config.platformCapabilityFlag({ key: APP_LINKS_IN_FRAGMENT_FLAG })).on;
  } catch (e) {
    warn("app links: the fragment flag is unreadable; it reads off", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return false;
  }
}
