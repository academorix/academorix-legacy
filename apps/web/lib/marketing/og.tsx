import { stegaClean } from "next-sanity";
import { ImageResponse } from "next/og";

import type { AnyDoc } from "./content";
import { SITE_NAME } from "./site";

/**
 * Brand colours for OG images. Satori cannot resolve CSS variables or oklch, so these are
 * the sRGB conversions of the `@academorix/brand/tokens.css` oklch values (not new colours).
 */
export const OG_COLORS = {
  night: "#090b08", // --night oklch(0.145 0.006 125)
  surface: "#131411", // .dark --surface oklch(0.19 0.006 125)
  chalk: "#f5f5f4", // --chalk
  muted: "#abada9", // .dark --muted
  volt: "#b5ff56", // --volt oklch(0.92 0.209 130), gamut-clamped
  ink: "#080906", // --ink
  team: "#019f68",
  aquatic: "#2e97ca",
  individual: "#e6803a",
  combat: "#b6303e",
  community: "#916cb9",
  youth: "#d863a0",
  academic: "#4d57b7",
  elite: "#2d2f29",
} as const;

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";

/**
 * The shared OG card: night field, volt speed bar, eyebrow, big title, subtitle, and an
 * optional tint stripe (a sport's programme colour). Text only — no child imagery ever.
 */
export function renderOg({
  eyebrow,
  title,
  subtitle,
  badge,
  tint = OG_COLORS.volt,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  badge?: string;
  tint?: string;
}) {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: OG_COLORS.night,
        color: OG_COLORS.chalk,
        padding: "72px 80px",
        fontFamily: "sans-serif",
        position: "relative",
      }}
    >
      <div
        style={{
          position: "absolute",
          right: 0,
          top: 0,
          bottom: 0,
          width: 24,
          background: tint,
          display: "flex",
        }}
      />
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <div
          style={{
            width: 22,
            height: 44,
            background: OG_COLORS.volt,
            transform: "skewX(-12deg)",
            display: "flex",
          }}
        />
        <div
          style={{
            fontSize: 28,
            fontWeight: 700,
            letterSpacing: 4,
            textTransform: "uppercase",
            color: OG_COLORS.volt,
            display: "flex",
          }}
        >
          {eyebrow}
        </div>
        {badge ? (
          <div
            style={{
              display: "flex",
              fontSize: 22,
              fontWeight: 700,
              background: OG_COLORS.volt,
              color: OG_COLORS.ink,
              padding: "6px 16px",
              borderRadius: 999,
              textTransform: "uppercase",
              letterSpacing: 2,
            }}
          >
            {badge}
          </div>
        ) : null}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        <div
          style={{
            fontSize: 92,
            fontWeight: 900,
            fontStyle: "italic",
            lineHeight: 0.95,
            textTransform: "uppercase",
            letterSpacing: -2,
            display: "flex",
            maxWidth: 1000,
          }}
        >
          {title}
        </div>
        {subtitle ? (
          <div style={{ fontSize: 32, color: OG_COLORS.muted, maxWidth: 960, display: "flex" }}>
            {subtitle}
          </div>
        ) : null}
      </div>
      <div
        style={{
          display: "flex",
          fontSize: 30,
          fontWeight: 900,
          fontStyle: "italic",
          letterSpacing: 1,
        }}
      >
        ACADEMORIX
      </div>
    </div>,
    OG_SIZE,
  );
}

/**
 * The OG card for a content document: every word comes from the document (first section's
 * eyebrow, title and badge; the SEO description or summary as subtitle), so share cards change
 * with the Studio. Fallbacks are the document's own fields, then the site name.
 */
export function renderDocOg(
  doc: AnyDoc | null,
  opts: { eyebrow?: string; badge?: string; tint?: string } = {},
) {
  const first = doc?.sections[0] as
    | { eyebrow?: string; title?: string; badge?: unknown }
    | undefined;
  return renderOg({
    eyebrow: stegaClean(opts.eyebrow ?? first?.eyebrow ?? doc?.title ?? SITE_NAME),
    title: stegaClean(first?.title ?? doc?.title ?? SITE_NAME),
    subtitle: stegaClean(doc ? ("summary" in doc ? doc.summary : doc.seo.description) : undefined),
    badge: stegaClean(opts.badge ?? (typeof first?.badge === "string" ? first.badge : undefined)),
    tint: opts.tint,
  });
}

/** `generateImageMetadata` result for a document's OG card: the alt text is the document's SEO title. */
export function docOgMetadata(doc: AnyDoc | null) {
  return [
    {
      id: "card",
      alt: stegaClean(doc?.seo.title ?? SITE_NAME),
      size: OG_SIZE,
      contentType: OG_CONTENT_TYPE,
    },
  ];
}
