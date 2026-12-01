/**
 * Link previews (2.70, spec 054 OD-3). Pure rules only; the fetch lives in
 * `services/academorix/comms/messaging/src/modules/messaging/listeners/unfurl.listener.ts`.
 *
 * - only `https://` links on the default port, with a public-looking host name, are previewed;
 * - the first `MAX_LINKS_PER_MESSAGE` distinct links of a message;
 * - the page is fetched by the server and nothing but the URL reaches the third party: no
 *   cookie, no referrer, no member, academy or thread identifier;
 * - the preview is the page's own Open Graph / `<title>` text, trimmed, plus an optional image
 *   the server copies into the academy's private files (clients never load a third-party URL).
 */

export const MAX_LINKS_PER_MESSAGE = 3;
export const MAX_LINK_LENGTH = 2000;
export const LINK_TITLE_MAX = 140;
export const LINK_DESCRIPTION_MAX = 240;
export const LINK_SITE_MAX = 60;

/** What a message shows under a link. `imageFileId` is a file in the academy's private bucket. */
export interface LinkPreview {
  url: string;
  host: string;
  title: string;
  description: string | null;
  siteName: string | null;
  imageFileId: string | null;
}

const URL_RE = /https:\/\/[^\s<>"'`]+/gi;

/** An IPv4 literal in a private, loopback, link-local, CGNAT, multicast or reserved range. */
function isPrivateV4(ip: string): boolean {
  const p = ip.split(".").map((x) => Number(x));
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/**
 * True for an address the unfurler must never connect to: private, loopback, link-local,
 * unique-local, multicast, unspecified, or an IPv4-mapped / NAT64 form of one. Anything that
 * doesn't parse is refused.
 */
export function isPrivateAddress(address: string): boolean {
  const ip = address
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return isPrivateV4(ip);
  if (!ip.includes(":")) return true;
  const mapped = /^(?:::ffff:|64:ff9b::)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (mapped) return isPrivateV4(mapped[1]!);
  if (ip === "::" || ip === "::1") return true;
  // IPv4-mapped in hex (::ffff:7f00:1), unique-local fc00::/7, link-local fe80::/10,
  // multicast ff00::/8, documentation 2001:db8::/32, 6to4 / Teredo (they embed an IPv4).
  if (ip.startsWith("::ffff:")) return true;
  const first = parseInt(ip.split(":")[0] || "0", 16);
  if (Number.isNaN(first)) return true;
  if ((first & 0xfe00) === 0xfc00) return true;
  if ((first & 0xffc0) === 0xfe80) return true;
  if ((first & 0xff00) === 0xff00) return true;
  if (ip.startsWith("2001:db8:") || ip.startsWith("2002:") || ip.startsWith("2001:0:")) return true;
  if (ip.startsWith("64:ff9b:")) return true;
  return false;
}

/** A host name the unfurler refuses before any DNS lookup. */
export function isBlockedHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!h || h.length > 253) return true;
  // Any IP literal: previews are for named public sites only.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(":") || h.startsWith("[")) return true;
  // Decimal / hex / octal integer forms of an address (http://2130706433/).
  if (/^(0x[0-9a-f]+|\d+)$/.test(h)) return true;
  if (!h.includes(".")) return true;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h)) return true;
  const tld = h.slice(h.lastIndexOf(".") + 1);
  if (/^\d+$/.test(tld)) return true;
  return (
    h === "localhost" ||
    [
      "localhost",
      "local",
      "internal",
      "intranet",
      "lan",
      "home",
      "corp",
      "test",
      "invalid",
      "example",
      "onion",
    ].includes(tld) ||
    h.endsWith(".home.arpa") ||
    h.endsWith(".in-addr.arpa") ||
    h.endsWith(".ip6.arpa")
  );
}

/** The canonical form of a link the unfurler may fetch, or null. */
export function previewableUrl(raw: string): string | null {
  if (raw.length > MAX_LINK_LENGTH) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "443") return null;
  if (isBlockedHost(u.hostname)) return null;
  u.hash = "";
  return u.toString();
}

/** The first distinct previewable `https://` links in a message body, in order. */
export function extractLinks(body: string): string[] {
  const out: string[] = [];
  for (const m of body.match(URL_RE) ?? []) {
    // Trailing punctuation belongs to the sentence, not the link.
    const url = previewableUrl(m.replace(/[),.;:!?\]}>]+$/, ""));
    if (url && !out.includes(url)) out.push(url);
    if (out.length >= MAX_LINKS_PER_MESSAGE) break;
  }
  return out;
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n =
        code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      // Control characters and anything outside Unicode become nothing.
      return Number.isInteger(n) && n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** Plain, single-line text: tags and control characters removed, whitespace collapsed, trimmed. */
function clean(s: string, max: number): string {
  const text = decodeEntities(s.replace(/<[^>]*>/g, " "))
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function metaContent(html: string, names: readonly string[]): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = /\b(?:property|name)\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1]?.toLowerCase();
    if (!key || !names.includes(key)) continue;
    const content =
      /\bcontent\s*=\s*"([^"]*)"/i.exec(tag)?.[1] ?? /\bcontent\s*=\s*'([^']*)'/i.exec(tag)?.[1];
    if (content?.trim()) return content;
  }
  return null;
}

/**
 * The preview text of a fetched page (its `<head>`), or null when it has no usable title.
 * `image` is the page's Open Graph image as an absolute previewable URL, when it has one.
 */
export function parseLinkPreview(
  html: string,
  pageUrl: string,
): (Omit<LinkPreview, "imageFileId"> & { image: string | null }) | null {
  const url = previewableUrl(pageUrl);
  if (!url) return null;
  const host = new URL(url).hostname.replace(/^www\./, "");
  const head = html.slice(0, 200_000);
  const rawTitle =
    metaContent(head, ["og:title", "twitter:title"]) ??
    /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ??
    null;
  const title = rawTitle ? clean(rawTitle, LINK_TITLE_MAX) : "";
  if (!title) return null;
  const rawDescription = metaContent(head, [
    "og:description",
    "twitter:description",
    "description",
  ]);
  const rawSite = metaContent(head, ["og:site_name"]);
  const rawImage = metaContent(head, ["og:image:secure_url", "og:image", "twitter:image"]);
  let image: string | null = null;
  if (rawImage) {
    try {
      image = previewableUrl(new URL(decodeEntities(rawImage.trim()), url).toString());
    } catch {
      image = null;
    }
  }
  return {
    url,
    host,
    title,
    description: rawDescription ? clean(rawDescription, LINK_DESCRIPTION_MAX) || null : null,
    siteName: rawSite ? clean(rawSite, LINK_SITE_MAX) || null : null,
    image,
  };
}
