import {
  Body,
  Column,
  Container,
  Font,
  Head,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from "@react-email/components";
import type { ReactNode } from "react";

import type { EmailPalette } from "@academorix/theming/email";

import { frameCopy, hasItalic, isRtl, type EmailLocale } from "../i18n";
import { color, font } from "../tokens";
import { ACADEMORIX_BRAND, BrandProvider, brandOf } from "./brand";
import { barStyle, CHIP, DARK_HOOK, darkModeCss, lockedGround, type ChipTone } from "./dark-mode";
import { jsonLd } from "./markup";

export interface Academy {
  name: string;
  /**
   * A short second line under the name in the band (a city or a branch). Optional: shown only
   * when the caller has one; never made up.
   */
  subtitle?: string | null;
  /** Tenant crest (absolute URL); falls back to the name. */
  logoUrl?: string | null;
  /**
   * #16: the background `logoUrl` was made for. A logo for light backgrounds (the default) sits
   * on a white tile, one for dark backgrounds on a night tile; the tile never changes colour.
   */
  logoOn?: "light" | "dark" | null;
  /**
   * The academy's email palette (spec 043: `toEmailPalette` from @academorix/theming/email —
   * the band, keyline, button and link colours; `brandOf` picks the text on them). Omitted / null:
   * the Academorix night band and volt button. The footer's signature never changes.
   */
  palette?: EmailPalette | null;
  /**
   * #65 / #16: the academy's logo made for dark backgrounds (absolute URL). When there is one it
   * is the logo shown, on a night tile, whatever `logoUrl` holds.
   */
  logoDarkUrl?: string | null;
  /** #65: the academy's public contact details and social links for the footer. */
  contact?: AcademyContact | null;
}

/** Public contact details an academy chose to show in its email footer (settings `branding.email.*`). */
export interface AcademyContact {
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  /** https only; anything else is dropped. */
  website?: string | null;
  /** https profile links (Instagram, Facebook, …); anything else is dropped. */
  socials?: readonly string[] | null;
}

const SOCIAL_NAMES: Record<string, string> = {
  "instagram.com": "Instagram",
  "facebook.com": "Facebook",
  "x.com": "X",
  "twitter.com": "X",
  "tiktok.com": "TikTok",
  "youtube.com": "YouTube",
  "linkedin.com": "LinkedIn",
  "snapchat.com": "Snapchat",
  "wa.me": "WhatsApp",
  "threads.net": "Threads",
};

/** Pure: an https URL and its label (known network name, else the host), or null. */
export function safeLink(raw: string | null | undefined): { href: string; label: string } | null {
  try {
    const u = new URL(String(raw ?? "").trim());
    if (u.protocol !== "https:") return null;
    const host = u.hostname.replace(/^www\./, "");
    return { href: u.toString(), label: SOCIAL_NAMES[host] ?? host };
  } catch {
    return null;
  }
}

export type Tone = "neutral" | "success" | "warning" | "danger";

export interface LayoutProps {
  /**
   * Who the email is from. An academy (academy → family / staff mail) puts its crest and name in
   * the header band and signs off "Sent for <academy> by ACADEMORIX"; `null` is Academorix (account
   * and security mail), which carries the Academorix wordmark instead.
   */
  academy: Academy | null;
  /** Inbox preheader: the one line shown after the subject. */
  preview: string;
  locale?: EmailLocale;
  /** Where "Manage notifications" goes. Omit for mail that has no preferences (account mail). */
  preferencesUrl?: string | null;
  /** Why this email can't be turned off — shown instead of the preferences link. */
  mandatoryReason?: string | null;
  /** The pill kicker above the heading ("Staff invite", "Payment failed"). */
  eyebrow?: { label: string; tone: Tone };
  /** schema.org email markup (`emailMarkup()`), rendered as JSON-LD in the head. */
  markup?: object | null;
  children: ReactNode;
}

/**
 * Hosted brand images for email (clients need absolute URLs; no web fonts required, no SVG). The
 * PNGs are the brand kit's outlined wordmarks, served by the marketing site from
 * `apps/web/public/brand/email/`.
 */
export const BRAND_EMAIL_ASSETS = "https://academorix.com/brand/email";

/** The first letter of the Academorix mark in the signature (the brand green that reads on white). */
const MARK_COLOR = ACADEMORIX_BRAND.link;

/** The volt + chalk wordmark for the night header band (`wordmark.dark.svg`, outlined). */
const HEADER_WORDMARK = { src: "wordmark-en-dark-2x.png", alt: "Academorix", width: 158 };

const small = { margin: "0 0 10px", fontSize: 13, lineHeight: "21px", color: color.muted } as const;

/**
 * The chip for a tone. In an academy's email the neutral and success chips wear the academy's own
 * soft colour: the lime and the green are Academorix's colours, not the academy's. Warning and
 * danger keep theirs (amber and red mean the same thing under any brand), and the label always
 * says it in words.
 */
export function chipTone(tone: Tone, academyMail: boolean): ChipTone {
  return academyMail && (tone === "neutral" || tone === "success") ? "plain" : tone;
}

/** Frame measures (px). The card is inset from the sheet and rises into the band by `OVERLAP`. */
const SHEET_RADIUS = 20;
const CARD_RADIUS = 16;
const CARD_INSET = 20;
const OVERLAP = 28;
/** The slanted bars: how far each one drops from the top of the band, start to end. */
const BAR_DROPS = [14, 0, 20, 6] as const;
const BAR = { width: 12, height: 44 } as const;

/** A table cell attribute React's types do not know (`bgcolor`: the ground old clients read). */
const ground = (hex: string) => ({ bgcolor: hex }) as object;

/**
 * The one frame every Academorix email uses (docs/EMAILS.md "The design"):
 *
 *   - a hero band in the sender's colour, with the brand's slanted bars as texture at its end
 *     edge: the academy's crest on a tile with its name (and a second line, where it has one),
 *     or the Academorix wordmark;
 *   - a card that rises into the band's lower edge and holds the message: a pill kicker, the
 *     heading, the copy and the parts (`parts.tsx`);
 *   - a footer on the same sheet: why the email was sent (or how to turn it off), the academy's
 *     contact line, and the signature "Sent for <academy> by ACADEMORIX". Academorix's own mail
 *     ends with its legal line instead.
 *
 * The overlap needs no negative margin (Outlook and Gmail drop those): the band simply continues
 * down both sides of the card's top strip, so every client draws the same thing.
 *
 * Light and dark: the inline styles are the light scheme, `dark-mode.ts` is the dark one and the
 * rules that keep the light one legible where a client recolours it (text on plain grounds,
 * images on locked tiles, every text colour on a brand ground picked by contrast).
 */
export function Layout({
  academy,
  preview,
  locale = "en",
  preferencesUrl,
  mandatoryReason,
  eyebrow,
  markup,
  children,
}: LayoutProps) {
  const rtl = isRtl(locale);
  const bodyFont = rtl ? font.arabic : font.body;
  const start = rtl ? "right" : "left";
  const end = rtl ? "left" : "right";
  const t = frameCopy(locale);
  const brand = brandOf(academy?.palette);
  // A logo is an image, so it always sits on a tile no client can recolour: white under a logo
  // made for light grounds, night under one made for dark grounds. The band may change under it.
  const logo = academy?.logoDarkUrl
    ? { src: academy.logoDarkUrl, onDark: true }
    : academy?.logoUrl
      ? { src: academy.logoUrl, onDark: academy.logoOn === "dark" }
      : null;
  const subtitle = academy?.subtitle?.trim() || null;
  const contact = academy?.contact ?? null;
  const website = safeLink(contact?.website);
  const socials = (contact?.socials ?? [])
    .map(safeLink)
    .filter((l) => l !== null)
    .slice(0, 6);
  const contactLine = [contact?.phone?.trim(), contact?.email?.trim()].filter(Boolean);
  const tone = eyebrow ? chipTone(eyebrow.tone, academy !== null) : null;
  const chip =
    tone === null
      ? null
      : tone === "plain"
        ? { hook: DARK_HOOK.soft, bg: brand.soft, fg: brand.softForeground }
        : CHIP[tone];
  const footerLink = { color: brand.link, textDecoration: "underline" } as const;
  // Under the academy name (text) the band is a plain ground, so a client recolours both or
  // neither; under the Academorix wordmark (an image) it is locked.
  const bandHook = academy ? DARK_HOOK.header : DARK_HOOK.headerLocked;
  const bandGround = academy ? { backgroundColor: brand.band } : lockedGround(brand.band);
  // The bars take the colour of what is written on the band (volt on Academorix's night), faint.
  const barTint = !academy
    ? "rgba(181, 255, 86, 0.32)"
    : brand.bandForeground === "#ffffff"
      ? "rgba(255, 255, 255, 0.2)"
      : "rgba(0, 0, 0, 0.14)";
  const edge = { ...bandGround, width: CARD_INSET, fontSize: 0, lineHeight: 0 } as const;
  return (
    <BrandProvider value={brand} rtl={rtl} upright={!hasItalic(locale)}>
      <Html lang={locale} dir={rtl ? "rtl" : "ltr"}>
        <Head>
          <Font
            fontFamily="Barlow"
            fallbackFontFamily="Helvetica"
            webFont={{
              url: "https://fonts.gstatic.com/s/barlow/v12/7cHpv4kjgoGqM7EPC8E46HsxnA.woff2",
              format: "woff2",
            }}
          />
          <meta name="color-scheme" content="light dark" />
          <meta name="supported-color-schemes" content="light dark" />
          {/* Static CSS from tokens and the hex-only brand (no user input): the dark scheme. */}
          <style dangerouslySetInnerHTML={{ __html: darkModeCss(brand) }} />
          {markup ? (
            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{ __html: jsonLd(markup) }}
            />
          ) : null}
        </Head>
        <Preview>{preview}</Preview>
        {/* The page ground sits on our own hooked table: `Body` copies its style to a cell we cannot hook. */}
        <Body className={DARK_HOOK.page} style={{ margin: 0, padding: 0 }}>
          <Section
            bgcolor={color.paper}
            className={DARK_HOOK.page}
            style={{
              backgroundColor: color.paper,
              padding: "32px 0",
              fontFamily: bodyFont,
              color: color.graphite,
            }}
          >
            <Container style={{ maxWidth: 600, margin: "0 auto", padding: "0 16px" }}>
              {/* The hero band: the sender's lockup at the start edge, the bars at the end edge. */}
              <Section
                bgcolor={brand.band}
                className={bandHook}
                style={{
                  ...bandGround,
                  borderRadius: `${SHEET_RADIUS}px ${SHEET_RADIUS}px 0 0`,
                  padding: "26px 28px 22px",
                }}
              >
                <Row>
                  {academy && logo ? (
                    <Column style={{ width: 60, verticalAlign: "middle" }}>
                      <Img
                        src={logo.src}
                        className={DARK_HOOK.tile}
                        alt=""
                        height={40}
                        style={{
                          display: "block",
                          border: 0,
                          height: 40,
                          width: "auto",
                          ...lockedGround(logo.onDark ? color.night : "#ffffff"),
                          padding: 4,
                          borderRadius: 12,
                        }}
                      />
                    </Column>
                  ) : null}
                  <Column style={{ verticalAlign: "middle", textAlign: start }}>
                    {academy ? (
                      <>
                        <Text
                          className={DARK_HOOK.headerText}
                          style={{
                            margin: 0,
                            fontFamily: bodyFont,
                            fontSize: 18,
                            lineHeight: "24px",
                            fontWeight: 700,
                            // Black or white, picked from the band by contrast (`brandOf`).
                            color: brand.bandForeground,
                          }}
                        >
                          {academy.name}
                        </Text>
                        {subtitle ? (
                          <Text
                            className={DARK_HOOK.headerText}
                            style={{
                              margin: 0,
                              fontFamily: bodyFont,
                              fontSize: 12,
                              lineHeight: "18px",
                              color: brand.bandForeground,
                            }}
                          >
                            {subtitle}
                          </Text>
                        ) : null}
                      </>
                    ) : (
                      <Img
                        src={`${BRAND_EMAIL_ASSETS}/${HEADER_WORDMARK.src}`}
                        alt={HEADER_WORDMARK.alt}
                        className={DARK_HOOK.headerText}
                        width={HEADER_WORDMARK.width}
                        style={{
                          display: "block",
                          border: 0,
                          height: "auto",
                          color: color.chalk,
                          fontSize: 20,
                          fontWeight: 700,
                          // rtl-physical: Outlook/Gmail have no logical margins; wordmark to the start edge
                          ...(rtl ? { marginLeft: "auto" } : {}),
                        }}
                      />
                    )}
                  </Column>
                  {/* The brand's slanted bars, drawn in CSS: decoration only, mirrored for Arabic. */}
                  <Column style={{ width: 96, verticalAlign: "top" }} align={end}>
                    <table
                      role="presentation"
                      cellPadding={0}
                      cellSpacing={0}
                      border={0}
                      align={end}
                    >
                      <tbody>
                        <tr>
                          {BAR_DROPS.map((drop, i) => (
                            <td key={i} style={{ verticalAlign: "top", paddingTop: drop }}>
                              <div
                                className={DARK_HOOK.bars}
                                style={barStyle(BAR.width, BAR.height, barTint, rtl)}
                              >
                                &nbsp;
                              </div>
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </Column>
                </Row>
              </Section>
              {/* The overlap: the band runs on down both sides of the card's top strip. */}
              <table
                role="presentation"
                width="100%"
                cellPadding={0}
                cellSpacing={0}
                border={0}
                style={{ borderCollapse: "separate" }}
              >
                <tbody>
                  <tr>
                    <td {...ground(brand.band)} className={bandHook} style={edge}>
                      &nbsp;
                    </td>
                    <td {...ground(brand.band)} className={bandHook} style={bandGround}>
                      <div
                        className={DARK_HOOK.card}
                        style={{
                          backgroundColor: color.surface,
                          border: `1px solid ${color.border}`,
                          borderBottom: 0,
                          borderRadius: `${CARD_RADIUS}px ${CARD_RADIUS}px 0 0`,
                          height: OVERLAP,
                          lineHeight: `${OVERLAP}px`,
                          fontSize: 0,
                        }}
                      >
                        &nbsp;
                      </div>
                    </td>
                    <td {...ground(brand.band)} className={bandHook} style={edge}>
                      &nbsp;
                    </td>
                  </tr>
                </tbody>
              </table>
              {/* The sheet under the band: the rest of the card, then the footer. */}
              <Section
                bgcolor={color.surface}
                className={DARK_HOOK.sheet}
                style={{
                  backgroundColor: color.surface,
                  border: `1px solid ${color.border}`,
                  borderTop: 0,
                  borderRadius: `0 0 ${SHEET_RADIUS}px ${SHEET_RADIUS}px`,
                  // One less than the inset: the sheet's own hairline makes up the pixel.
                  padding: `0 ${CARD_INSET - 1}px`,
                  textAlign: start,
                }}
              >
                <Section
                  bgcolor={color.surface}
                  className={DARK_HOOK.card}
                  style={{
                    backgroundColor: color.surface,
                    border: `1px solid ${color.border}`,
                    borderTop: 0,
                    borderRadius: `0 0 ${CARD_RADIUS}px ${CARD_RADIUS}px`,
                    padding: "0 24px 26px",
                    textAlign: start,
                  }}
                >
                  {eyebrow && chip ? (
                    <Text
                      className={chip.hook}
                      style={{
                        display: "inline-block",
                        margin: "0 0 12px",
                        padding: "2px 10px",
                        borderRadius: 999,
                        fontSize: 12,
                        lineHeight: "20px",
                        fontWeight: 600,
                        letterSpacing: rtl ? 0 : "0.04em",
                        backgroundColor: chip.bg,
                        color: chip.fg,
                      }}
                    >
                      {eyebrow.label}
                    </Text>
                  ) : null}
                  {children}
                </Section>
                {/* Footer, on the sheet. */}
                <Section style={{ padding: "20px 8px 24px", textAlign: start }}>
                  {mandatoryReason ? (
                    <Text className={DARK_HOOK.muted} style={small}>
                      {mandatoryReason}
                    </Text>
                  ) : preferencesUrl ? (
                    <Text className={DARK_HOOK.muted} style={small}>
                      {t.settingsReason}{" "}
                      <Link className={DARK_HOOK.link} href={preferencesUrl} style={footerLink}>
                        {t.manage}
                      </Link>
                    </Text>
                  ) : null}
                  {academy ? (
                    <>
                      {contact?.address?.trim() || contactLine.length || website ? (
                        <Text className={DARK_HOOK.muted} style={small}>
                          <strong className={DARK_HOOK.text} style={{ color: color.graphite }}>
                            {academy.name}
                          </strong>
                          {contact?.address?.trim() ? (
                            <>
                              <br />
                              {contact.address.trim()}
                            </>
                          ) : null}
                          {contactLine.length || website ? <br /> : null}
                          {contactLine.map((v, i) => (
                            <span key={v}>
                              {i ? " · " : null}
                              <span dir="ltr">{v}</span>
                            </span>
                          ))}
                          {website ? (
                            <>
                              {contactLine.length ? " · " : null}
                              <Link
                                className={DARK_HOOK.link}
                                href={website.href}
                                style={footerLink}
                              >
                                {website.label}
                              </Link>
                            </>
                          ) : null}
                        </Text>
                      ) : null}
                      {socials.length ? (
                        <Text className={DARK_HOOK.muted} style={small}>
                          {socials.map((l, i) => (
                            <span key={l.href}>
                              {i ? " · " : null}
                              <Link className={DARK_HOOK.link} href={l.href} style={footerLink}>
                                {l.label}
                              </Link>
                            </span>
                          ))}
                        </Text>
                      ) : null}
                      {/*
                        The signature: one line, the academy first and Academorix as its mark.
                        The mark is live text, so it reads in either scheme with no image and no
                        tile; Arabic writes the name in Arabic and reads right to left.
                      */}
                      <Text className={DARK_HOOK.muted} style={{ ...small, margin: 0 }}>
                        {t.sentFor(academy.name)}{" "}
                        <strong
                          className={DARK_HOOK.text}
                          style={{
                            color: color.graphite,
                            fontFamily: rtl ? font.arabic : font.display,
                            fontWeight: 800,
                            fontStyle: rtl ? "normal" : "italic",
                            letterSpacing: rtl ? 0 : "0.02em",
                          }}
                        >
                          {rtl ? (
                            t.mark
                          ) : (
                            <>
                              <span className={DARK_HOOK.mark} style={{ color: MARK_COLOR }}>
                                {t.mark.slice(0, 1)}
                              </span>
                              {t.mark.slice(1)}
                            </>
                          )}
                        </strong>
                      </Text>
                    </>
                  ) : (
                    <>
                      <Hr
                        className={DARK_HOOK.rule}
                        style={{ borderColor: color.border, margin: "12px 0" }}
                      />
                      <Text className={DARK_HOOK.muted} style={{ ...small, margin: 0 }}>
                        {t.platformLine}{" "}
                        <Link className={DARK_HOOK.link} href={t.privacyUrl} style={footerLink}>
                          {t.privacy}
                        </Link>
                      </Text>
                    </>
                  )}
                </Section>
              </Section>
            </Container>
          </Section>
        </Body>
      </Html>
    </BrandProvider>
  );
}
