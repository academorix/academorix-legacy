import { hostOfUrl, type HostMap } from "@academorix/domain";

import { envConfig } from "./env-config";

/*
 * The environment's host map (ADR 0014 §1) for sign-in by realm: the apex `<slug>.` hosts live
 * under (the session cookie's domain; "" where slug hosts are not offered), the platform hosts
 * (`console.`, `auth.`, the retired `app.`) and the Ops host. tenancy's realm registry and identity's
 * redirect allow-list read the same one.
 */
export function hostMap(): HostMap {
  const c = envConfig();
  const platform = [hostOfUrl(c.consoleUrl), hostOfUrl(c.authUrl)].filter((h): h is string => !!h);
  // Owner 25 Nov (amends ADR 0014 §1): `console.<apex>` is the console and the retired
  // `app.<apex>` only 301s to it (console worker/hosts.ts `appHostRedirect`). Both are platform
  // hosts, never a realm, whichever of them env-config names.
  if (c.sessionCookieDomain) {
    platform.push(`console.${c.sessionCookieDomain}`, `app.${c.sessionCookieDomain}`);
  }
  return {
    apex: c.sessionCookieDomain,
    platformHosts: [...new Set(platform)],
    opsHost: hostOfUrl(c.opsUrl) ?? "",
  };
}
