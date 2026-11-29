import { isPublicHostname } from "../../../../../../lib/ai/web-domains";

/*
 * Brand import, the pure part (docs/plans/ai-assistant-phases-2026-11-11.md item 12). An owner
 * types the academy's public website; the server asks the brand provider (context.dev, formerly
 * Brand.dev) for that site's public brand and answers a PROPOSAL — name, logo, colours, fonts —
 * that nothing saves. Everything the provider returns is untrusted: each field is re-checked here
 * and anything that is not a plain value of the expected shape is dropped.
 *
 * - The website must be a public hostname (no IP, localhost, private suffix, port or credentials);
 *   only the bare domain is sent to the provider (never a path or query).
 * - Logos: https URLs only, at most one for light backgrounds and one for dark.
 * - Colours: `#rrggbb` only, at most six, roles in order primary / secondary / accent / other.
 * - Fonts: the heading (h1) and body (p) family names, letters / digits / spaces / dashes only.
 */

export interface BrandImportProposal {
  /** The domain the proposal came from (what the provider was asked about). */
  domain: string;
  /** The site's brand name, or null. */
  name: string | null;
  /** A logo for light backgrounds (or with its own background), https, or null. */
  logoUrl: string | null;
  /** A logo for dark backgrounds, https, or null. */
  logoDarkUrl: string | null;
  colors: { hex: string; role: "primary" | "secondary" | "accent" | "other" }[];
  fonts: { family: string; role: "heading" | "body" }[];
}

export const BRAND_COLORS_MAX = 6;

/**
 * The bare domain of what the person typed ("https://www.Academy.com/about" → "academy.com"),
 * or null when it is not a public website address.
 */
export function brandDomain(input: string): string | null {
  const raw = (input ?? "").trim();
  if (!raw || raw.length > 300) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^www\./, "");
  return isPublicHostname(host) ? host : null;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

const HEX = /^#[0-9a-f]{6}$/i;
const ROLES = ["primary", "secondary", "accent"] as const;
const FAMILY = /^[\p{L}\p{N} '-]{1,60}$/u;

function httpsUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 2_000) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

function plainName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  // One line, no markup or control characters, at most 80 characters.
  const s = v
    .replace(/[\p{Cc}\p{Cf}<>]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s ? s.slice(0, 80) : null;
}

function family(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/["`]/g, "").trim();
  return FAMILY.test(s) ? s : null;
}

/**
 * The proposal from the provider's two answers: brand retrieve (`{ brand: { title, logos,
 * colors } }`) and the styleguide (`{ styleguide: { typography: { headings: { h1 }, p } } }`,
 * optional). Unknown or malformed fields are dropped, never passed on.
 */
export function brandProposal(
  domain: string,
  retrieve: unknown,
  styleguide: unknown,
): BrandImportProposal {
  const brand = isObj(retrieve) && isObj(retrieve.brand) ? retrieve.brand : {};
  const logos = Array.isArray(brand.logos) ? brand.logos.filter(isObj) : [];
  const pick = (modes: string[]) =>
    // A full logo before an icon; the first usable URL in the provider's order.
    [...logos.filter((l) => l.type === "logo"), ...logos.filter((l) => l.type !== "logo")]
      .filter((l) => typeof l.mode === "string" && modes.includes(l.mode))
      .map((l) => httpsUrl(l.url))
      .find((u): u is string => !!u) ?? null;
  const hexes: string[] = [];
  for (const c of Array.isArray(brand.colors) ? brand.colors : []) {
    const hex = isObj(c) && typeof c.hex === "string" ? c.hex.trim().toLowerCase() : "";
    if (HEX.test(hex) && !hexes.includes(hex)) hexes.push(hex);
    if (hexes.length >= BRAND_COLORS_MAX) break;
  }
  const typo =
    isObj(styleguide) && isObj(styleguide.styleguide) && isObj(styleguide.styleguide.typography)
      ? styleguide.styleguide.typography
      : {};
  const heading = family(
    isObj(typo.headings) && isObj(typo.headings.h1) ? typo.headings.h1.fontFamily : null,
  );
  const body = family(isObj(typo.p) ? typo.p.fontFamily : null);
  return {
    domain,
    name: plainName(brand.title),
    logoUrl: pick(["light", "has_opaque_background"]),
    logoDarkUrl: pick(["dark"]),
    colors: hexes.map((hex, i) => ({ hex, role: ROLES[i] ?? "other" })),
    fonts: [
      ...(heading ? [{ family: heading, role: "heading" as const }] : []),
      ...(body && body !== heading ? [{ family: body, role: "body" as const }] : []),
    ],
  };
}
