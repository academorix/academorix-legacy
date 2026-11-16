import { hostOfUrl, type HostMap } from "@academorix/domain";

import { envConfig } from "./env-config";

/*
 * The environment's host map (ADR 0014 §1) for sign-in by realm: the apex `<slug>.` hosts live
 * under (the session cookie's domain; "" where slug hosts are not offered), the platform hosts
 * (`app.`, `auth.`, `console.`) and the Ops host. tenancy's realm registry and identity's
 * redirect allow-list read the same one.
 */
export function hostMap(): HostMap {
  const c = envConfig();
  const platform = [hostOfUrl(c.consoleUrl), hostOfUrl(c.authUrl)].filter((h): h is string => !!h);
  // console.<apex> 301-redirects to app.<apex> (ADR 0014 §1): it is a platform host too.
  if (c.sessionCookieDomain) platform.push(`console.${c.sessionCookieDomain}`);
  return {
    apex: c.sessionCookieDomain,
    platformHosts: [...new Set(platform)],
    opsHost: hostOfUrl(c.opsUrl) ?? "",
  };
}
