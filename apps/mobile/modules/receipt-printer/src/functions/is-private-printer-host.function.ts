/**
 * Purpose: `isPrivatePrinterHost`, whether a network printer's host is an IP address on the desk's own network:
 *          loopback, RFC 1918 (10/8, 172.16/12, 192.168/16), IPv4 link-local (169.254/16), IPv6 loopback, link-local
 *          (fe80::/10) or unique local (fc00::/7); an IPv4-mapped IPv6 address counts as its IPv4 address.
 * Boundary: pure, no lookup and no connection (React Native has no `node:net`). A host name is never one: resolving it
 *           would let a stored name reach a DNS server, and its address could change between the check and the
 *           connection. An IPv4 part with a leading zero is refused (octal ambiguity). The same rule as the desktop's
 *           `isPrivatePrinterHost`, without `localhost` (a phone has no printer of its own).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4 (HIGH: a desk device reaches the desk's printer and nothing else).
 */

/** A dotted IPv4 address. */
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** One IPv6 group. */
const GROUP = /^[0-9A-Fa-f]{1,4}$/;

/** The four octets of a dotted IPv4 address, or null. */
function ipv4Octets(host: string): number[] | null {
  const match = IPV4.exec(host);
  if (match === null) return null;
  const octets: number[] = [];
  for (const part of match.slice(1)) {
    if (part.length > 1 && part.startsWith("0")) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    octets.push(octet);
  }
  return octets;
}

/** Whether the IPv4 octets are loopback, RFC 1918 or link-local. */
function isPrivateIpv4(octets: readonly number[]): boolean {
  const [a = -1, b = -1] = octets;
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

/** The eight groups of an IPv6 address (with `::` and a trailing dotted IPv4 part), or null. */
function ipv6Groups(host: string): number[] | null {
  let text = host;
  const tail: number[] = [];
  const lastColon = text.lastIndexOf(":");
  if (lastColon >= 0 && text.slice(lastColon + 1).includes(".")) {
    const octets = ipv4Octets(text.slice(lastColon + 1));
    if (octets === null) return null;
    const [a = 0, b = 0, c = 0, d = 0] = octets;
    tail.push((a << 8) | b, (c << 8) | d);
    text = text.slice(0, lastColon + 1);
    if (text.endsWith(":") && !text.endsWith("::")) text = text.slice(0, -1);
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string): number[] | null => {
    if (part === "") return [];
    const groups: number[] = [];
    for (const group of part.split(":")) {
      if (!GROUP.test(group)) return null;
      groups.push(Number.parseInt(group, 16));
    }
    return groups;
  };
  const head = parse(halves[0] ?? "");
  const rest = halves.length === 2 ? parse(halves[1] ?? "") : [];
  if (head === null || rest === null) return null;
  const known = head.length + rest.length + tail.length;
  if (halves.length === 2) {
    if (known > 7) return null;
    return [...head, ...Array.from({ length: 8 - known }, () => 0), ...rest, ...tail];
  }
  return known === 8 ? [...head, ...tail] : null;
}

/** Whether the IPv6 groups are loopback, link-local, unique local or an IPv4-mapped private address. */
function isPrivateIpv6(groups: readonly number[]): boolean {
  const [first = 0] = groups;
  const leadingZeros = (count: number): boolean => groups.slice(0, count).every((g) => g === 0);
  if (leadingZeros(7) && groups[7] === 1) return true;
  if ((first & 0xffc0) === 0xfe80) return true;
  if ((first & 0xfe00) === 0xfc00) return true;
  if (leadingZeros(5) && groups[5] === 0xffff) {
    const high = groups[6] ?? 0;
    const low = groups[7] ?? 0;
    return isPrivateIpv4([high >> 8, high & 0xff, low >> 8, low & 0xff]);
  }
  return false;
}

/**
 * True when `host` (an IPv6 address without brackets) is a private IP address.
 *
 * @example
 * isPrivatePrinterHost("192.168.1.20"); // true
 * isPrivatePrinterHost("fd00::21"); // true
 * isPrivatePrinterHost("8.8.8.8"); // false: on the internet
 * isPrivatePrinterHost("printer.local"); // false: a name, never resolved
 */
export function isPrivatePrinterHost(host: string): boolean {
  const octets = ipv4Octets(host);
  if (octets !== null) return isPrivateIpv4(octets);
  if (!host.includes(":")) return false;
  const groups = ipv6Groups(host);
  return groups !== null && isPrivateIpv6(groups);
}
