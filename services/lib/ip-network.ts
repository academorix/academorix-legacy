/*
 * The network a rate limit counts a caller by. No Encore import, so plain Vitest tests it
 * (`ip-network.test.ts`) and pure rule modules can name it; `rate-limit.ts` re-exports it.
 */

/**
 * The address Cloudflare puts in `CF-Connecting-IP` for ANY Worker's subrequest (ours or a
 * stranger's): it names no visitor. A forwarded client IP is honoured behind it only with proof.
 */
export const WORKER_SUBREQUEST_IP = "2a06:98c0:3600::103";

/** An IPv6 address in one canonical form (lower case, `::` expanded, no leading zeros), else null. */
export function normaliseIpv6(raw: string): string | null {
  const a = raw.trim().toLowerCase();
  if (!a.includes(":") || !/^[0-9a-f:]+$/.test(a) || a.split("::").length > 2) return null;
  const [head = "", tail] = a.split("::");
  const h = head ? head.split(":") : [];
  const t = tail === undefined ? [] : tail ? tail.split(":") : [];
  const fill = tail === undefined ? 0 : 8 - h.length - t.length;
  if (fill < (tail === undefined ? 0 : 1)) return null;
  const groups = [...h, ...Array<string>(fill).fill("0"), ...t];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => g.replace(/^0+(?=.)/, "")).join(":");
}

/** The Workers' egress address in canonical form. */
export const EGRESS_NORMALISED = normaliseIpv6(WORKER_SUBREQUEST_IP);

/** The four octets of an IPv4 address written as two IPv6 groups (`cb00`, `7109`). */
const octetsOf = (hi: number, lo: number): string =>
  `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/**
 * The network a limit counts a caller by: an IPv4-mapped IPv6 address (`::ffff:203.0.113.9`) is the IPv4 address it
 * wraps, and any other IPv6 address is its /64 (a client holds a whole /64 and rotates inside it, so counting the
 * full address would give it a fresh allowance per request). The Workers' egress address stays whole (its own
 * allowance rule in rate-limit.ts compares it whole); an IPv4 address or anything else is returned as given.
 */
export function limitNetworkOf(ip: string): string {
  const raw = ip.trim().toLowerCase();
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(raw)?.[1];
  if (dotted) return dotted;
  const n = normaliseIpv6(raw);
  if (!n) return ip;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = n.split(":");
  if ([g0, g1, g2, g3, g4].every((x) => x === "0") && g5 === "ffff" && g6 && g7)
    return octetsOf(parseInt(g6, 16), parseInt(g7, 16));
  if (n === EGRESS_NORMALISED) return n;
  return `${[g0, g1, g2, g3].join(":")}::/64`;
}
