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

import { frameCopy, type EmailLocale } from "../i18n";
import { color, font, radius } from "../tokens";
import { DARK_HOOK, DARK_MODE_CSS, solidBackground } from "./dark-mode";
import { jsonLd } from "./markup";

export interface Academy {
  name: string;
  /** Tenant crest (absolute URL); falls back to the name. */
  logoUrl?: string | null;
  /**
   * #16: the background `logoUrl` was made for. The header band is always dark, so a logo for
   * light backgrounds (the default) sits on a white tile; a logo for dark backgrounds goes on
   * the band as is.
   */
  logoOn?: "light" | "dark" | null;
  /**
   * The academy's email palette (spec 043: `toEmailPalette` from @academorix/theming/email —
   * a header band dark enough for white text, and the academy's keyline). Omitted / null:
   * the Academorix night band and volt rule. The footer's "Powered by" never changes.
   */
  palette?: EmailPalette | null;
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

const tones: Record<Tone, { bg: string; fg: string }> = {
  neutral: { bg: color.volt100, fg: color.volt900 },
  success: { bg: color.successSoft, fg: color.successSoftForeground },
  warning: { bg: color.warningSoft, fg: color.warningSoftForeground },
  danger: { bg: color.dangerSoft, fg: color.dangerSoftForeground },
};

/**
 * Hosted brand images for email (clients need absolute URLs; no web fonts required, no SVG). The
 * PNGs are the brand kit's outlined wordmarks, served by the marketing site from
 * `apps/web/public/brand/email/`.
 */
export const BRAND_EMAIL_ASSETS = "https://academorix.com/brand/email";

const POWERED_BY = {
  en: { wordmark: "wordmark-en-light-2x.png", alt: "Academorix", width: 132 },
  // Arabic name spelling is the brand kit's working draft (ARABIC-REVIEW.md).
  ar: { wordmark: "wordmark-ar-light-2x.png", alt: "أكاديموريكس", width: 124 },
  ru: { wordmark: "wordmark-en-light-2x.png", alt: "Academorix", width: 132 },
} as const;

/** The volt + chalk wordmark for the night header band (`wordmark.dark.svg`, outlined). */
const HEADER_WORDMARK = { src: "wordmark-en-dark-2x.png", alt: "Academorix", width: 158 };

const small = { margin: "0 0 10px", fontSize: 13, lineHeight: "21px", color: color.muted } as const;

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
 * Light-only by design: `color-scheme: light only` (meta + `:root`), explicit `bgcolor` on every
 * ground, and `dark-mode.ts`'s Outlook overrides (`[data-ogsc]` / `[data-ogsb]`) plus a
 * same-colour gradient on the brand surfaces, so Outlook's dark mode can't turn the volt button
 * dark green or grey out the night header.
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
  const band = academy?.palette?.band ?? color.night;
  return (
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
        <meta name="color-scheme" content="light only" />
        <meta name="supported-color-schemes" content="light only" />
        {/* Static CSS from tokens (no user input): locks the scheme, undoes Outlook's recolouring. */}
        <style dangerouslySetInnerHTML={{ __html: DARK_MODE_CSS }} />
        {markup ? (
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(markup) }} />
        ) : null}
      </Head>
      <Preview>{preview}</Preview>
      <Body
        style={{
          backgroundColor: color.paper,
          margin: 0,
          padding: "32px 0",
          fontFamily: bodyFont,
          color: color.graphite,
        }}
      >
        <Container style={{ maxWidth: 600, margin: "0 auto", padding: "0 16px" }}>
          {/* Header band: night, volt rule; the academy's crest + name, or the wordmark. */}
          <Section
            bgcolor={band}
            // An academy band keeps its own colour; the hook re-asserts night in Outlook dark mode.
            className={academy?.palette ? undefined : DARK_HOOK.header}
            style={{
              ...solidBackground(band),
              borderRadius: `${radius * 2}px ${radius * 2}px 0 0`,
              borderBottom: `4px solid ${academy?.palette?.keyline ?? color.volt}`,
              padding: "20px 32px",
            }}
          >
            {academy ? (
              <Row>
                {academy.logoUrl ? (
                  <Column style={{ width: 64, verticalAlign: "middle" }}>
                    <Img
                      src={academy.logoUrl}
                      alt=""
                      height={48}
                      style={{
                        display: "block",
                        border: 0,
                        height: 48,
                        width: "auto",
                        ...(academy.logoOn === "dark"
                          ? {}
                          : { ...solidBackground("#ffffff"), padding: 4, borderRadius: radius }),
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
                      color: academy.palette?.bandForeground ?? color.chalk,
                      // #13: recolouring clients rewrite `color` but leave the fill colour.
                      WebkitTextFillColor: academy.palette?.bandForeground ?? color.chalk,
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
            style={{
              backgroundColor: color.surface,
              border: `1px solid ${color.border}`,
              borderTop: 0,
              borderRadius: `0 0 ${radius * 2}px ${radius * 2}px`,
              padding: "36px 32px",
              textAlign: start,
            }}
          >
            {eyebrow ? (
              <Text
                style={{
                  display: "inline-block",
                  margin: "0 0 14px",
                  padding: "2px 8px",
                  borderRadius: radius,
                  fontSize: 12,
                  fontWeight: 600,
                  letterSpacing: rtl ? 0 : "0.04em",
                  textTransform: "uppercase",
                  backgroundColor: tones[eyebrow.tone].bg,
                  color: tones[eyebrow.tone].fg,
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
              <Text style={small}>{mandatoryReason}</Text>
            ) : preferencesUrl ? (
              <Text style={small}>
                {t.settingsReason}{" "}
                <Link
                  href={preferencesUrl}
                  style={{ color: color.volt700, textDecoration: "underline" }}
                >
                  {t.manage}
                </Link>
              </Text>
            ) : null}
            {academy ? (
              <>
                <Text style={small}>{t.onBehalf(academy.name)}</Text>
                <Hr style={{ borderColor: color.border, margin: "12px 0" }} />
                <Text style={{ ...small, margin: "0 0 8px" }}>{t.poweredBy}</Text>
                {/* #13: the dark-ink wordmark on its own paper chip, legible when a client darkens the footer. */}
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
                        style={{
                          ...solidBackground(color.paper),
                          padding: "6px 8px",
                          borderRadius: radius,
                        }}
                      >
                        <Img
                          src={`${BRAND_EMAIL_ASSETS}/${powered.wordmark}`}
                          alt={powered.alt}
                          width={powered.width}
                          style={{ display: "block", border: 0, height: "auto" }}
                        />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </>
            ) : (
              <>
                <Hr style={{ borderColor: color.border, margin: "12px 0" }} />
                <Text style={small}>
                  {t.platformLine}{" "}
                  <Link
                    href={t.privacyUrl}
                    style={{ color: color.volt700, textDecoration: "underline" }}
                  >
                    {t.privacy}
                  </Link>
                </Text>
              </>
            )}
          </Section>
        </Container>
      </Body>
    </Html>
  );
}
