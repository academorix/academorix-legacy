import {
  Body,
  Column,
  Container,
  Font,
  Head,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from "../react/react-email";
import type { ReactNode } from "react";

import type { EmailPalette } from "@academorix/theming/email";

import { frameCopy, isRtl, type EmailLocale } from "../i18n";
import { color, font } from "../tokens";
import { ACADEMORIX_BRAND, BrandProvider, brandOf } from "./brand";
import { barStyle, CHIP, DARK_HOOK, darkModeCss, lockedGround, type ChipTone } from "./dark-mode";
import { FRAME, FRAME_BREAKPOINT, FRAME_PAD } from "./frame";
import { jsonLd, markupBlocks, type EmailMarkup } from "./markup";

export interface Academy {
  name: string;
  /**
   * A short second line under the name in the header (a city or a branch). Optional: shown only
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
   * the band, keyline, button and link colours; `brandOf` picks the text on them; the frame draws the
   * button, links, soft tints and header bars from it). Omitted / null: the Academorix ink button
   * and volt bars. The footer's signature never changes.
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
   * the header and signs off "Sent for <academy> by ACADEMORIX"; `null` is Academorix (account
   * and security mail), which carries the Academorix app icon and name instead.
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
  /**
   * schema.org email markup (`emailMarkup()`, `invoiceMarkup()` …), rendered as JSON-LD in the head
   * (HTML part only): one `<script>` per object, so an email can carry several (a ViewAction and an
   * Invoice).
   */
  markup?: EmailMarkup | null;
  children: ReactNode;
}

/**
 * The Academorix mark for the header: the app icon (ink symbol on a volt square), served by the
 * landing. It is an opaque raster, so no client can recolour its ground: a client that recolours
 * mail in dark mode (Zoho, the Gmail apps) leaves it as it is, where a dark band under the
 * wordmark became a light-grey slab (owner, 26 Nov). 180 px square, shown at 40.
 */
export const ACADEMORIX_ICON = "https://academorix.com/apple-touch-icon.png";

/** The first letter of the Academorix mark in the signature (the brand green that reads on white). */
const MARK_COLOR = ACADEMORIX_BRAND.link;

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

/** The sender's mark in the header (px): the crest tile or the app icon. */
const MARK_SIZE = 40;
/** The slanted bars: how far each one drops from the top of the header, start to end. */
const BAR_DROPS = [6, 0, 10, 3] as const;
const BAR = { width: 9, height: 28 } as const;

/**
 * The one frame every Academorix email uses (apps/academorix/docs/src/internal/standards/emails.md "The design", apps/academorix/docs/src/internal/standards/ui.md
 * 5g.12 "Email"): one surface that holds, top to bottom,
 *
 *   - a compact header: the sender's mark and name in one row (the academy's crest on its tile and
 *     its name, or the Academorix app icon and name), the brand's slanted bars at the end edge;
 *   - the message: a pill kicker, the heading, the copy and the parts (`parts.tsx`);
 *   - a footer under a hairline: why the email was sent (or how to turn it off), the academy's
 *     contact line, and the signature "Sent for <academy> by ACADEMORIX". Academorix's own mail
 *     ends with its legal line instead.
 *
 * On a phone (the default, inline) the surface runs edge to edge; from 600 px it is one centred
 * card on the page ground (`frame.ts`). There is no band, no card on a band and no inset box.
 *
 * Light and dark: the inline styles are the light scheme, `dark-mode.ts` is the dark one and the
 * rules that keep the light one legible where a client recolours it (text on plain grounds, no
 * dark block in the light scheme, images on grounds no client can recolour, every text colour on
 * a brand ground picked by contrast).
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
  // made for light grounds, night under one made for dark grounds. The surface may change under it.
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
  // The bars are the sender's colour on the surface: volt in Academorix's colours, else the
  // academy's link shade (it reads on white by construction). They are texture, never text.
  const barTint = brand === ACADEMORIX_BRAND ? color.volt : brand.link;
  const pad = (top: number, bottom: number) => `${top}px ${FRAME_PAD.phone}px ${bottom}px`;
  return (
    <BrandProvider value={brand} rtl={rtl}>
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
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="color-scheme" content="light dark" />
          <meta name="supported-color-schemes" content="light dark" />
          {/* Static CSS from tokens and the hex-only brand (no user input): the desktop card, the dark scheme. */}
          <style dangerouslySetInnerHTML={{ __html: darkModeCss(brand) }} />
          {markupBlocks(markup).map((block, n) => (
            <script
              key={n}
              type="application/ld+json"
              dangerouslySetInnerHTML={{ __html: jsonLd(block) }}
            />
          ))}
        </Head>
        <Preview>{preview}</Preview>
        {/* The page ground sits on our own hooked table: `Body` copies its style to a cell we cannot hook. */}
        <Body className={DARK_HOOK.page} style={{ margin: 0, padding: 0 }}>
          {/* On a phone the page ground is the surface itself; on a desktop, paper around the card. */}
          <Section
            bgcolor={color.surface}
            className={`${DARK_HOOK.page} ${FRAME.page}`}
            style={{
              backgroundColor: color.surface,
              padding: 0,
              fontFamily: bodyFont,
              color: color.graphite,
            }}
          >
            {/* The one surface: header, message, footer. */}
            <Container
              bgcolor={color.surface}
              className={`${DARK_HOOK.sheet} ${FRAME.sheet}`}
              style={{
                maxWidth: FRAME_BREAKPOINT,
                margin: "0 auto",
                backgroundColor: color.surface,
                textAlign: start,
              }}
            >
              {/* The header: the sender's mark and name at the start edge, the bars at the end edge. */}
              <Section className={`${FRAME.head} ${FRAME.pad}`} style={{ padding: pad(16, 0) }}>
                <Row>
                  {logo || !academy ? (
                    <Column style={{ width: MARK_SIZE + 12, verticalAlign: "middle" }}>
                      {logo ? (
                        <Img
                          src={logo.src}
                          className={DARK_HOOK.tile}
                          alt=""
                          height={MARK_SIZE - 8}
                          style={{
                            display: "block",
                            border: 0,
                            height: MARK_SIZE - 8,
                            width: "auto",
                            ...lockedGround(logo.onDark ? color.night : "#ffffff"),
                            padding: 4,
                            borderRadius: 10,
                          }}
                        />
                      ) : (
                        <Img
                          src={ACADEMORIX_ICON}
                          alt=""
                          width={MARK_SIZE}
                          height={MARK_SIZE}
                          style={{ display: "block", border: 0, borderRadius: 10 }}
                        />
                      )}
                    </Column>
                  ) : null}
                  <Column style={{ verticalAlign: "middle", textAlign: start }}>
                    <Text
                      className={DARK_HOOK.text}
                      style={{
                        margin: 0,
                        fontFamily: bodyFont,
                        fontSize: 17,
                        lineHeight: "22px",
                        fontWeight: 700,
                        color: color.graphite,
                      }}
                    >
                      {academy ? academy.name : t.name}
                    </Text>
                    {subtitle ? (
                      <Text
                        className={DARK_HOOK.muted}
                        style={{
                          margin: 0,
                          fontFamily: bodyFont,
                          fontSize: 12,
                          lineHeight: "18px",
                          color: color.muted,
                        }}
                      >
                        {subtitle}
                      </Text>
                    ) : null}
                  </Column>
                  {/* The brand's slanted bars, drawn in CSS: decoration only, mirrored for Arabic. */}
                  <Column style={{ width: 64, verticalAlign: "middle" }} align={end}>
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
              {/* The message, on the same surface. */}
              <Section className={FRAME.pad} style={{ padding: pad(20, 24), textAlign: start }}>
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
              {/* The footer, under a hairline on the same surface. */}
              <Section
                className={`${DARK_HOOK.rule} ${FRAME.pad}`}
                style={{
                  borderTop: `1px solid ${color.border}`,
                  padding: pad(16, 24),
                  textAlign: start,
                }}
              >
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
                  <Text className={DARK_HOOK.muted} style={{ ...small, margin: 0 }}>
                    {t.platformLine}{" "}
                    <Link className={DARK_HOOK.link} href={t.privacyUrl} style={footerLink}>
                      {t.privacy}
                    </Link>
                  </Text>
                )}
              </Section>
            </Container>
          </Section>
        </Body>
      </Html>
    </BrandProvider>
  );
}
