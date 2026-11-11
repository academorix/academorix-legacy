/**
 * True when `host` is a slug host under an apex the academy sites used to live under
 * (`envConfig().sites.formerApexes`, ADR-0021 §4). Such a host still finds its academy, and the
 * site answers a permanent redirect to its primary host. Pure.
 */
export function isFormerSiteHost(host: string, formerApexes: readonly string[]): boolean {
  const h = host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  return formerApexes.some((apex) => !!apex && h.endsWith(`.${apex}`));
}
