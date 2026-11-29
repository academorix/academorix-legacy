import { promises as dns } from "node:dns";
import { isIP } from "node:net";

/** TXT records of a name ([] when it has none or the lookup fails: never verified by a failure). */
export async function systemResolverTxt(name: string): Promise<string[]> {
  try {
    return (await dns.resolveTxt(name)).map((parts) => parts.join(""));
  } catch {
    return [];
  }
}

const PRIVATE_V4 = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^192\.0\.0\./,
  /^198\.1[89]\./,
  /^2(2[4-9]|[3-5]\d)\./,
];

/** Whether an address is private, loopback, link-local, shared or multicast (never fetched). */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) return PRIVATE_V4.some((r) => r.test(ip));
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7));
  return (
    v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith("ff")
  );
}

/**
 * Refuse a provider address an administrator typed when it is not a public host: an IP literal,
 * a local name, or a name that resolves to a private address (no request to our own network).
 */
export async function assertPublicHost(hostname: string, lookup = dns.lookup): Promise<void> {
  const h = hostname.toLowerCase();
  if (
    isIP(h) ||
    h === "localhost" ||
    /\.(local|localhost|internal|lan|home|corp|intranet)$/.test(h)
  )
    throw new Error("not_public_host");
  const addrs = await lookup(h, { all: true }).catch(() => []);
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address)))
    throw new Error("not_public_host");
}
