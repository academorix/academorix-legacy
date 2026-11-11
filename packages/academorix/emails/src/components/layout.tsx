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
import type { CSSProperties, ReactNode } from "react";

import type { EmailPalette } from "@academorix/theming/email";

import { frameCopy, type EmailLocale } from "../i18n";
import { color, font, radius } from "../tokens";
import { BrandProvider, brandOf } from "./brand";
import { CHIP, DARK_HOOK, darkModeCss, lockedGround, type ChipTone } from "./dark-mode";
import { jsonLd } from "./markup";

export interface Academy {
  name: string;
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
   * the Academorix night band and volt rule. The footer's "Powered by" never changes.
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
   * the header band and ends with "Powered by Academorix"; `null` is Academorix itself (account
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
  /** A small coloured label above the heading ("Safeguarding", "Payment failed"). */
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

const POWERED_BY = {
  en: {
    wordmark: "wordmark-en-light-2x.png",
    darkWordmark: "wordmark-en-dark-2x.png",
    alt: "Academorix",
    width: 132,
    darkWidth: 158,
  },
  // Arabic name spelling is the brand kit's working draft (ARABIC-REVIEW.md).
  ar: {
    wordmark: "wordmark-ar-light-2x.png",
    darkWordmark: "wordmark-ar-dark-2x.png",
    alt: "أكاديموريكس",
    width: 124,
    darkWidth: 124,
  },
  ru: {
    wordmark: "wordmark-en-light-2x.png",
    darkWordmark: "wordmark-en-dark-2x.png",
    alt: "Academorix",
    width: 132,
    darkWidth: 158,
  },
} as const;

/** The volt + chalk wordmark for the night header band (`wordmark.dark.svg`, outlined). */
const HEADER_WORDMARK = { src: "wordmark-en-dark-2x.png", alt: "Academorix", width: 158 };

const small = { margin: "0 0 10px", fontSize: 13, lineHeight: "21px", color: color.muted } as const;

/**
 * The chip for a tone. In an academy's email the neutral and success chips are plain: the lime
 * and the green are Academorix's colours, not the academy's. Warning and danger keep theirs
 * (amber and red mean the same thing under any brand), and the label always says it in words.
 */
export function chipTone(tone: Tone, academyMail: boolean): ChipTone {
  return academyMail && (tone === "neutral" || tone === "success") ? "plain" : tone;
}

/** A dark-scheme image: hidden until the dark sheet shows it (Outlook for Windows never does). */
const DARK_ONLY_IMAGE = {
  display: "none",
  maxHeight: 0,
  overflow: "hidden",
  msoHide: "all",
} as CSSProperties;

/**
 * The one frame every Academorix email uses (brand kit, family-email frame): paper page, a night
 * header band with a volt rule, a white sheet with a keyline, and the footer on the paper ground.
 *
 * - Academy mail: crest + name in the band; footer = preferences (or why it's mandatory),
 *   "Sent by Academorix on behalf of …", then "Powered by" + the Academorix wordmark (the
 *   wordmark never sits on white). No crest → the name alone; the kit's crest slot is never sent.
 * - Academorix mail (`academy: null`): the wordmark in the band; footer = why it was sent and the
 *   legal line.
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
  const rtl = locale === "ar";
  const bodyFont = rtl ? font.arabic : font.body;
  const start = rtl ? "right" : "left";
  const t = frameCopy(locale);
  const powered = POWERED_BY[locale];
  const brand = brandOf(academy?.palette);
  // A logo is an image, so it always sits on a tile no client can recolour: white under a logo
  // made for light grounds, night under one made for dark grounds. The band may change under it.
  const logo = academy?.logoDarkUrl
    ? { src: academy.logoDarkUrl, onDark: true }
    : academy?.logoUrl
      ? { src: academy.logoUrl, onDark: academy.logoOn === "dark" }
      : null;
  const contact = academy?.contact ?? null;
  const website = safeLink(contact?.website);
  const socials = (contact?.socials ?? [])
    .map(safeLink)
    .filter((l) => l !== null)
    .slice(0, 6);
  const contactLine = [contact?.phone?.trim(), contact?.email?.trim()].filter(Boolean);
  const chip = eyebrow ? CHIP[chipTone(eyebrow.tone, academy !== null)] : null;
  const footerLink = { color: brand.link, textDecoration: "underline" } as const;
  return (
    <BrandProvider value={brand}>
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
              {/* Header band and its rule: the academy crest + name, or the Academorix wordmark. */}
              <Section
                bgcolor={brand.band}
                // Under the academy name (text) the ground is plain, so a client recolours both or
                // neither; under the wordmark (an image) it is locked.
                className={academy ? DARK_HOOK.header : DARK_HOOK.headerLocked}
                style={{
                  ...(academy ? { backgroundColor: brand.band } : lockedGround(brand.band)),
                  borderRadius: `${radius * 2}px ${radius * 2}px 0 0`,
                  borderBottom: `4px solid ${brand.keyline}`,
                  padding: "20px 32px",
                }}
              >
                {academy ? (
                  <Row>
                    {logo ? (
                      <Column style={{ width: 64, verticalAlign: "middle" }}>
                        <Img
                          src={logo.src}
                          className={DARK_HOOK.tile}
                          alt=""
                          height={48}
                          style={{
                            display: "block",
                            border: 0,
                            height: 48,
                            width: "auto",
                            ...lockedGround(logo.onDark ? color.night : "#ffffff"),
                            padding: 4,
                            borderRadius: radius,
                          }}
                        />
                      </Column>
                    ) : null}
                    <Column style={{ verticalAlign: "middle", textAlign: start }}>
                      <Text
                        className={DARK_HOOK.headerText}
                        style={{
                          margin: 0,
                          fontFamily: bodyFont,
                          fontSize: 20,
                          lineHeight: "26px",
                          fontWeight: 700,
                          // Black or white, picked from the band by contrast (`brandOf`).
                          color: brand.bandForeground,
                        }}
                      >
                        {academy.name}
                      </Text>
                    </Column>
                  </Row>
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
              </Section>
              {/* The sheet: white, keyline, no top border (the band closes it). */}
              <Section
                bgcolor={color.surface}
                className={DARK_HOOK.sheet}
                style={{
                  backgroundColor: color.surface,
                  border: `1px solid ${color.border}`,
                  borderTop: 0,
                  borderRadius: `0 0 ${radius * 2}px ${radius * 2}px`,
                  padding: "36px 32px",
                  textAlign: start,
                }}
              >
                {eyebrow && chip ? (
                  <Text
                    className={chip.hook}
                    style={{
                      display: "inline-block",
                      margin: "0 0 14px",
                      padding: "2px 8px",
                      borderRadius: radius,
                      fontSize: 12,
                      fontWeight: 600,
                      letterSpacing: rtl ? 0 : "0.04em",
                      textTransform: "uppercase",
                      backgroundColor: chip.bg,
                      color: chip.fg,
                    }}
                  >
                    {eyebrow.label}
                  </Text>
                ) : null}
                {children}
              </Section>
              {/* Footer on the paper ground. */}
              <Section style={{ padding: "24px 8px 0", textAlign: start }}>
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
                            <Link className={DARK_HOOK.link} href={website.href} style={footerLink}>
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
                    <Text className={DARK_HOOK.muted} style={small}>
                      {t.onBehalf(academy.name)}
                    </Text>
                    <Hr
                      className={DARK_HOOK.rule}
                      style={{ borderColor: color.border, margin: "12px 0" }}
                    />
                    <Text
                      className={DARK_HOOK.muted}
                      style={{ ...small, margin: "0 0 6px", fontSize: 11, lineHeight: "16px" }}
                    >
                      {t.poweredBy}
                    </Text>
                    {/*
                    The wordmark is an image, in two versions. Light scheme: the dark-ink one on a
                    locked paper tile (invisible on the paper footer, and still legible where a
                    client darkens the footer without telling us). Dark scheme: the tile goes and
                    the volt and chalk one shows instead.
                  */}
                    <table
                      role="presentation"
                      cellPadding={0}
                      cellSpacing={0}
                      // rtl-physical: Outlook/Gmail have no logical margins; wordmark to the end
                      style={rtl ? { marginLeft: "auto" } : undefined}
                    >
                      <tbody>
                        <tr>
                          <td
                            // `bgcolor` (not in React's td types): the ground old clients read.
                            {...({ bgcolor: color.paper } as object)}
                            className={`${DARK_HOOK.tile} ${DARK_HOOK.poweredTile}`}
                            style={{
                              ...lockedGround(color.paper),
                              padding: "6px 8px",
                              borderRadius: radius,
                            }}
                          >
                            <Img
                              className={DARK_HOOK.lightOnly}
                              src={`${BRAND_EMAIL_ASSETS}/${powered.wordmark}`}
                              alt={powered.alt}
                              // #65: small — the academy leads, Academorix is a footnote.
                              width={Math.round(powered.width * 0.75)}
                              style={{ display: "block", border: 0, height: "auto" }}
                            />
                            <Img
                              className={DARK_HOOK.darkOnly}
                              src={`${BRAND_EMAIL_ASSETS}/${powered.darkWordmark}`}
                              alt={powered.alt}
                              width={Math.round(powered.darkWidth * 0.75)}
                              style={{ ...DARK_ONLY_IMAGE, border: 0, height: "auto" }}
                            />
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </>
                ) : (
                  <>
                    <Hr
                      className={DARK_HOOK.rule}
                      style={{ borderColor: color.border, margin: "12px 0" }}
                    />
                    <Text className={DARK_HOOK.muted} style={small}>
                      {t.platformLine}{" "}
                      <Link className={DARK_HOOK.link} href={t.privacyUrl} style={footerLink}>
                        {t.privacy}
                      </Link>
                    </Text>
                  </>
                )}
              </Section>
            </Container>
          </Section>
        </Body>
      </Html>
    </BrandProvider>
  );
}
