/*
 * Outbound only (ACA-2832, DPIA addendum T4): the recorder never accepts a connection. It calls Academorix over
 * HTTPS, the cameras over RTSP and ONVIF on the venue's network, and nothing calls it; no port is opened or
 * forwarded at the venue. This module checks the one address it is given for the cloud.
 */

/** Hosts that are never the cloud: the box's own and the venue's private ranges. */
const PRIVATE_HOST =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:)/i;

/**
 * The Academorix address the box calls, checked: https only, a public host name, no credentials and no path
 * beyond the API root. Throws with a plain message the installer can act on.
 */
export function assertOutboundOnly(cloudUrl: string): URL {
  let u: URL;
  try {
    u = new URL(cloudUrl);
  } catch {
    throw new Error("The Academorix address is not a web address");
  }
  if (u.protocol !== "https:") throw new Error("The Academorix address must use https");
  if (u.username || u.password) throw new Error("The Academorix address must not carry a login");
  if (PRIVATE_HOST.test(u.hostname))
    throw new Error("The Academorix address must be a public host, not one on this network");
  if (u.search || u.hash) throw new Error("The Academorix address must not carry a query");
  return u;
}
