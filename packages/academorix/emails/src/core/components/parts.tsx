import { defaultCastId } from "@academorix/ui/person";
import { Button, Heading, Img, Link, Section, Text } from "../react/react-email";
import type { ReactNode } from "react";

import { frameCopy, isRtl, type EmailLocale } from "../i18n";
import { color, font } from "../tokens";
import { useBrand, useRtl } from "./brand";
import { DARK_HOOK } from "./dark-mode";
import { FRAME, TITLE_SIZE } from "./frame";

/*
 * Body parts of the one email design (apps/academorix/docs/src/internal/standards/EMAILS.md "The design"): a bold italic heading, short
 * 16px copy, one full-width button with small print under it, a who row, numbered steps, a
 * summary block for facts and a quiet note. Every template is built from these; no template
 * sets its own type sizes or colours for body copy. The who row, the steps and the summary are
 * slots: a template uses one only where it has the content.
 */

/** Corner radius of the boxes inside the card (note, who row, summary) and of the button. */
const BOX_RADIUS = 12;

/**
 * The heading: the product's bold italic display style; upright in Arabic, which has no italic.
 * 24 px on a phone (the inline default), 28 px from the desktop card's width (`frame.ts`).
 */
export function Title({ children }: { children: ReactNode }) {
  const rtl = useRtl();
  return (
    <Heading
      as="h1"
      className={`${DARK_HOOK.text} ${FRAME.title}`}
      style={{
        margin: "0 0 12px",
        // The heading font where the reader has it; otherwise the system's bold italic.
        fontFamily: rtl ? font.arabic : font.display,
        fontWeight: 800,
        fontStyle: rtl ? "normal" : "italic",
        fontSize: TITLE_SIZE.phone.size,
        lineHeight: `${TITLE_SIZE.phone.line}px`,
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
        margin: "0 0 16px",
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
      style={{ margin: "10px 0 0", fontSize: 13, lineHeight: "20px", color: color.muted }}
    >
      {children}
    </Text>
  );
}

/**
 * The one call to action: full width, in the sender's colour. One look for every mail: a failed
 * payment is urgent in its words and its eyebrow chip, not in a red key (red is for an action that
 * destroys, inside a confirm step, and a mail has none).
 */
export function Cta({ href, children }: { href: string; children: ReactNode }) {
  const brand = useBrand();
  return (
    <Section style={{ margin: "20px 0 0" }}>
      <Button
        className={DARK_HOOK.cta}
        href={href}
        style={{
          display: "block",
          textAlign: "center",
          // A plain fill (no gradient), so a recolouring client rewrites fill and label together.
          // The label is picked from the fill by contrast (`brandOf`); volt without an academy.
          backgroundColor: brand.accent,
          color: brand.accentForeground,
          border: `2px solid ${brand.accentBorder}`,
          borderRadius: BOX_RADIUS,
          padding: "14px 18px",
          fontWeight: 700,
          fontSize: 16,
          lineHeight: "16px",
          textDecoration: "none",
        }}
      >
        {/* The label carries its own colour and hook (ACA-2432): a client that styles the text
            inside a link (its link colour, a data detector) still writes the brand's dark label
            on the fill, and the dark scheme restyles it with the fill. */}
        <span
          className={DARK_HOOK.cta}
          style={{ color: brand.accentForeground, backgroundColor: brand.accent }}
        >
          {children}
        </span>
      </Button>
    </Section>
  );
}

/** A path segment shown as words: lower-case letters and hyphens, never a token or an id. */
const WORD_SEGMENT = /^[a-z][a-z-]{0,23}$/;

/**
 * Pure: the address as a reader can check it, host and leading path
 * ("ops.academorix.com/sign-in/link"). The query and the fragment are never shown (they carry the
 * token), and the path stops at the first segment that is not a plain word
 * ("academorix.com/join/…"). Null when it is not an http(s) address.
 */
export function shortLink(href: string): string | null {
  try {
    const u = new URL(href);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    const segments = u.pathname.split("/").filter(Boolean);
    const words: string[] = [];
    for (const s of segments) {
      if (!WORD_SEGMENT.test(s) || words.length === 4) break;
      words.push(s);
    }
    const shown = [u.hostname.replace(/^www\./, ""), ...words].join("/");
    return words.length < segments.length ? `${shown}/…` : shown;
  } catch {
    return null;
  }
}

/**
 * The fallback under a button, for clients that strip buttons: one small line, "Button not
 * working? Open" and the address's host and path as the link (apps/academorix/docs/src/internal/standards/ui.md 5g.12
 * "Email"). It never repeats the button's words and never shows the token (#14); the plain-text
 * part still carries the whole address. Token links get no UTM or click tracking.
 */
export function LinkFallback({ href, locale }: { href: string; locale?: EmailLocale }) {
  const t = frameCopy(locale);
  const brand = useBrand();
  const short = shortLink(href);
  return (
    <Text
      className={DARK_HOOK.muted}
      style={{ margin: "10px 0 16px", fontSize: 13, lineHeight: "20px", color: color.muted }}
    >
      {t.buttonFallback}{" "}
      <Link
        className={DARK_HOOK.link}
        href={href}
        // An address reads left to right inside Arabic mail.
        dir={short ? "ltr" : undefined}
        // It moves to its own line when it does not fit, and breaks only when it is longer than one.
        style={{ color: brand.link, textDecoration: "underline", overflowWrap: "anywhere" }}
      >
        {short ?? t.linkWord}
      </Link>
    </Text>
  );
}

/**
 * Where the email-safe cast heads are served: PNG copies of the cast (`apps/academorix/landing/public/cast/email`,
 * made from the shipped webp heads), since some mail clients draw no WebP.
 */
export const EMAIL_CAST_BASE = "https://academorix.com/cast/email";

/** A person's default cast head for email, picked by their public id (never a name). */
export function emailCastUrl(publicId: string): string {
  return `${EMAIL_CAST_BASE}/${defaultCastId(publicId)}.png`;
}

/**
 * PersonAvatar for email (CTO, 27 Nov: a person never gets initials; ui.md "J PersonAvatar"): the
 * person's default cast head, the same one the apps show for that public id, round, a static PNG.
 * Never a photo (a photo is never sent) and never letters. The image's alt is the person's name.
 */
export function PersonAvatar({
  name,
  publicId,
  size = 40,
}: {
  name: string;
  publicId: string;
  size?: number;
}) {
  return (
    <Img
      src={emailCastUrl(publicId)}
      alt={name}
      width={size}
      height={size}
      style={{ display: "block", width: size, height: size, borderRadius: "50%" }}
    />
  );
}

/**
 * Who this is from, as a person: their cast head, name and a line under it ("Invited you"). Only
 * where the template knows a real name; the head only where it also knows their public id (never
 * initials in its place, and never a photo).
 */
export function Who({
  name,
  line,
  publicId,
}: {
  name: string;
  line?: string | null;
  /** The person's public id (`usr_…`): picks their cast head. */
  publicId?: string | null;
}) {
  const rtl = useRtl();
  return (
    <Section
      className={DARK_HOOK.note}
      bgcolor={color.surfaceSecondary}
      style={{
        backgroundColor: color.surfaceSecondary,
        borderRadius: BOX_RADIUS,
        padding: 12,
        margin: "0 0 4px",
      }}
    >
      <table role="presentation" cellPadding={0} cellSpacing={0} border={0}>
        <tbody>
          <tr>
            {publicId ? (
              <td style={{ width: 40, verticalAlign: "middle" }}>
                <PersonAvatar name={name} publicId={publicId} />
              </td>
            ) : null}
            <td
              style={{
                verticalAlign: "middle",
                // rtl-physical: Outlook/Gmail have no logical padding; the gap after the avatar
                ...(publicId ? (rtl ? { paddingRight: 12 } : { paddingLeft: 12 }) : {}),
              }}
            >
              <Text
                className={DARK_HOOK.text}
                style={{
                  margin: 0,
                  fontSize: 14,
                  lineHeight: "20px",
                  fontWeight: 600,
                  color: color.graphite,
                }}
              >
                {name}
              </Text>
              {line ? (
                <Text
                  className={DARK_HOOK.muted}
                  style={{ margin: 0, fontSize: 13, lineHeight: "18px", color: color.muted }}
                >
                  {line}
                </Text>
              ) : null}
            </td>
          </tr>
        </tbody>
      </table>
    </Section>
  );
}

/** What happens next, as numbered steps. Only steps the template can truthfully promise. */
export function Steps({ items }: { items: readonly string[] }) {
  const brand = useBrand();
  const rtl = useRtl();
  return (
    <table
      role="presentation"
      width="100%"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      style={{ margin: "20px 0 0" }}
    >
      <tbody>
        {items.map((item, i) => (
          <tr key={i}>
            <td style={{ width: 22, verticalAlign: "top", paddingBottom: 10 }}>
              <div
                className={DARK_HOOK.soft}
                style={{
                  width: 22,
                  height: 22,
                  lineHeight: "22px",
                  borderRadius: "50%",
                  textAlign: "center",
                  fontSize: 12,
                  fontWeight: 700,
                  backgroundColor: brand.soft,
                  color: brand.softForeground,
                }}
              >
                {i + 1}
              </div>
            </td>
            <td
              className={DARK_HOOK.text}
              align={rtl ? "right" : "left"}
              style={{
                verticalAlign: "top",
                paddingBottom: 10,
                // rtl-physical: Outlook/Gmail have no logical padding; the gap after the number
                ...(rtl ? { paddingRight: 10 } : { paddingLeft: 10 }),
                fontSize: 14,
                lineHeight: "22px",
                color: color.graphite,
              }}
            >
              {item}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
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
        borderRadius: BOX_RADIUS,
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

/**
 * A summary block: label and value rows in one quiet box (invoice, session, sign-in details),
 * value at the end edge.
 */
export function Facts({
  rows,
  locale,
}: {
  rows: readonly (readonly [string, ReactNode])[];
  /** Aligns values to the reading edge (right-to-left for Arabic). */
  locale?: EmailLocale;
}) {
  const rtl = isRtl(locale);
  const cell = (last: boolean) =>
    ({
      padding: "10px 0",
      borderBottom: last ? 0 : `1px solid ${color.border}`,
      fontSize: 15,
      lineHeight: "21px",
    }) as const;
  return (
    <Section
      className={DARK_HOOK.note}
      bgcolor={color.surfaceSecondary}
      style={{
        backgroundColor: color.surfaceSecondary,
        borderRadius: BOX_RADIUS,
        padding: "4px 16px",
        margin: "0 0 18px",
      }}
    >
      <table
        role="presentation"
        width="100%"
        cellPadding={0}
        cellSpacing={0}
        border={0}
        style={{ borderCollapse: "collapse" }}
      >
        <tbody>
          {rows.map(([label, value], i) => {
            const last = i === rows.length - 1;
            return (
              <tr key={label}>
                <td
                  align={rtl ? "right" : "left"}
                  className={`${DARK_HOOK.rule} ${DARK_HOOK.muted}`}
                  style={{ ...cell(last), color: color.muted }}
                >
                  {label}
                </td>
                <td
                  // `align` for Outlook (the end edge per direction); `text-align: end` elsewhere.
                  align={rtl ? "left" : "right"}
                  className={`${DARK_HOOK.rule} ${DARK_HOOK.text}`}
                  style={{
                    ...cell(last),
                    color: color.graphite,
                    fontWeight: 600,
                    textAlign: "end",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {/* Amounts, IDs and dates keep their own direction inside Arabic mail. */}
                  <span dir="auto">{value}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Section>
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
