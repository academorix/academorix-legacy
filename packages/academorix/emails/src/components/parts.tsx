import { Button, Heading, Link, Section, Text } from "@react-email/components";
import type { ReactNode } from "react";

import { frameCopy, type EmailLocale } from "../i18n";
import { color, radius } from "../tokens";
import { useBrand } from "./brand";
import { DANGER_CTA, DARK_HOOK } from "./dark-mode";

/*
 * Body parts in the brand kit's email style (email/<lang>/*.html): 26px/700 heading, 16px/26px
 * copy in graphite, a ruled facts table, one button style (volt with the graphite keyline; the
 * danger tone only for a failed payment), a quiet note box. Every template is built from these —
 * no template sets its own type sizes or colours for body copy.
 */

export function Title({ children }: { children: ReactNode }) {
  return (
    <Heading
      as="h1"
      className={DARK_HOOK.text}
      style={{
        margin: "0 0 16px",
        fontWeight: 700,
        fontSize: 26,
        lineHeight: "34px",
        color: color.graphite,
      }}
    >
      {children}
    </Heading>
  );
}

export function Paragraph({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return (
    <Text
      className={muted ? DARK_HOOK.muted : DARK_HOOK.text}
      style={{
        margin: "0 0 18px",
        fontSize: 16,
        lineHeight: "26px",
        color: muted ? color.muted : color.graphite,
      }}
    >
      {children}
    </Text>
  );
}

/** Small print under an action ("The link works once, for 15 minutes"). */
export function Small({ children }: { children: ReactNode }) {
  return (
    <Text
      className={DARK_HOOK.muted}
      style={{ margin: "12px 0 0", fontSize: 13, lineHeight: "20px", color: color.muted }}
    >
      {children}
    </Text>
  );
}

/** Primary call to action — volt with the graphite keyline, graphite label (the kit's button). */
export function Cta({
  href,
  children,
  tone = "primary",
}: {
  href: string;
  children: ReactNode;
  tone?: "primary" | "danger";
}) {
  const danger = tone === "danger";
  const brand = useBrand();
  return (
    <Section style={{ margin: "8px 0 0" }}>
      <Button
        className={danger ? DARK_HOOK.ctaDanger : DARK_HOOK.cta}
        href={href}
        style={{
          // A plain fill (no gradient), so a recolouring client rewrites fill and label together.
          // The label is picked from the fill by contrast (`brandOf`); volt without an academy.
          backgroundColor: danger ? DANGER_CTA.fill : brand.accent,
          color: danger ? DANGER_CTA.label : brand.accentForeground,
          border: `2px solid ${danger ? DANGER_CTA.fill : brand.accentBorder}`,
          borderRadius: radius + 2,
          padding: "12px 20px",
          fontWeight: 700,
          fontSize: 16,
          lineHeight: "16px",
          textDecoration: "none",
        }}
      >
        {children}
      </Button>
    </Section>
  );
}

/**
 * A plain text link under a button, for clients that strip buttons. Used where the link is the
 * whole point of the email (account links, invites). #14: it reads as words (`label`), never the
 * long raw token URL; the plain-text part still carries the address. Token links get no UTM or
 * click tracking.
 */
export function LinkFallback({
  href,
  label,
  locale,
}: {
  href: string;
  label: string;
  locale?: EmailLocale;
}) {
  const t = frameCopy(locale);
  const brand = useBrand();
  return (
    <Text
      className={DARK_HOOK.muted}
      style={{ margin: "16px 0 0", fontSize: 13, lineHeight: "20px", color: color.muted }}
    >
      {t.buttonFallback}{" "}
      <Link
        className={DARK_HOOK.link}
        href={href}
        style={{ color: brand.link, textDecoration: "underline", fontWeight: 600 }}
      >
        {label}
      </Link>
    </Text>
  );
}

/** A quiet boxed note ("Didn't ask for this? …"). */
export function Note({ children }: { children: ReactNode }) {
  return (
    <Section
      className={DARK_HOOK.note}
      bgcolor={color.surfaceSecondary}
      style={{
        backgroundColor: color.surfaceSecondary,
        borderRadius: radius,
        padding: "12px 16px",
        margin: "20px 0 0",
      }}
    >
      <Text
        className={DARK_HOOK.text}
        style={{ margin: 0, fontSize: 14, lineHeight: "22px", color: color.graphite }}
      >
        {children}
      </Text>
    </Section>
  );
}

/** A label/value table (session details, invoice summary): ruled rows, value at the end edge. */
export function Facts({
  rows,
  locale,
}: {
  rows: readonly (readonly [string, ReactNode])[];
  /** Aligns values to the reading edge (right-to-left for Arabic). */
  locale?: EmailLocale;
}) {
  const rtl = locale === "ar";
  const cell = {
    padding: "10px 0",
    borderBottom: `1px solid ${color.border}`,
    fontSize: 15,
    lineHeight: "21px",
  } as const;
  return (
    <table
      role="presentation"
      width="100%"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      style={{ margin: "0 0 22px", borderCollapse: "collapse" }}
    >
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label}>
            <td
              align={rtl ? "right" : "left"}
              className={`${DARK_HOOK.rule} ${DARK_HOOK.muted}`}
              style={{ ...cell, color: color.muted }}
            >
              {label}
            </td>
            <td
              // `align` for Outlook (the end edge per direction); `text-align: end` elsewhere.
              align={rtl ? "left" : "right"}
              className={`${DARK_HOOK.rule} ${DARK_HOOK.text}`}
              style={{
                ...cell,
                color: color.graphite,
                textAlign: "end",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {/* Amounts, IDs and dates keep their own direction inside Arabic mail. */}
              <span dir="auto">{value}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Split plain text into paragraphs on blank lines (announcements, lead messages). */
export function Paragraphs({ text }: { text: string }) {
  const parts = text
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
  return (
    <>
      {parts.map((p, i) => (
        <Paragraph key={i}>{p}</Paragraph>
      ))}
    </>
  );
}

/** A link inside copy — the footer's link colour, underlined. */
export function InlineLink({ href, children }: { href: string; children: ReactNode }) {
  const brand = useBrand();
  return (
    <Link
      className={DARK_HOOK.link}
      href={href}
      style={{ color: brand.link, textDecoration: "underline" }}
    >
      {children}
    </Link>
  );
}
