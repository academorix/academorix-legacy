import {
  Body,
  Container,
  Font,
  Head,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Column,
  Section,
  Text,
} from "@react-email/components";
import type { ReactNode } from "react";

import { color, font, radius } from "../tokens";

export interface Academy {
  name: string;
  /** Tenant crest (absolute URL); falls back to the name. */
  logoUrl?: string | null;
}

export interface LayoutProps {
  academy: Academy;
  preview: string;
  locale?: "en" | "ar";
  /** Where "Manage notifications" goes (the app's preferences screen / web link). */
  preferencesUrl: string;
  /** Mandatory notices say why they can't be turned off instead of offering to. */
  mandatoryReason?: string | null;
  /** A small coloured label above the heading ("Safeguarding", "Payment failed"). */
  eyebrow?: { label: string; tone: "neutral" | "success" | "warning" | "danger" };
  children: ReactNode;
}

const tones = {
  neutral: { bg: color.volt100, fg: color.volt900 },
  success: { bg: color.successSoft, fg: color.successSoftForeground },
  warning: { bg: color.warningSoft, fg: color.warningSoftForeground },
  danger: { bg: color.dangerSoft, fg: color.dangerSoftForeground },
} as const;

/**
 * Hosted brand images for email (clients need absolute URLs; no web fonts, no SVG). The PNGs
 * are the brand kit's outlined wordmarks, served by the marketing site from
 * `apps/web/public/brand/email/`.
 */
export const BRAND_EMAIL_ASSETS = "https://academorix.com/brand/email";

const POWERED_BY = {
  en: { label: "Powered by", wordmark: "wordmark-en-light@2x.png", alt: "Academorix", width: 132 },
  // Arabic label and name spelling are the brand kit's working draft (ARABIC-REVIEW.md).
  ar: { label: "بتشغيل", wordmark: "wordmark-ar-light@2x.png", alt: "أكاديموريكس", width: 124 },
} as const;

/**
 * The brand kit's family-email frame (email/<lang>/{fee-invoice,receipt,schedule-change,
 * attendance}): paper page, a night header band with a volt rule carrying the academy's crest
 * and name, a white sheet with a keyline, and the footer on the paper ground with
 * "Powered by" + the Academorix wordmark (the wordmark never sits on white). No crest →
 * the band carries the academy name alone; the kit's labelled crest *slot* is a design
 * placeholder and is never sent.
 */
export function Layout({
  academy,
  preview,
  locale = "en",
  preferencesUrl,
  mandatoryReason,
  eyebrow,
  children,
}: LayoutProps) {
  const rtl = locale === "ar";
  const bodyFont = rtl ? font.arabic : font.body;
  const start = rtl ? "right" : "left";
  const powered = POWERED_BY[locale];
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
          {/* Header band: night, volt rule, the academy's crest and name. */}
          <Section
            style={{
              backgroundColor: color.night,
              borderRadius: "8px 8px 0 0",
              borderBottom: `4px solid ${color.volt}`,
              padding: "20px 32px",
            }}
          >
            <Row>
              {academy.logoUrl ? (
                <Column style={{ width: 64, verticalAlign: "middle" }}>
                  <Img
                    src={academy.logoUrl}
                    alt=""
                    height={48}
                    style={{ display: "block", border: 0, height: 48, width: "auto" }}
                  />
                </Column>
              ) : null}
              <Column style={{ verticalAlign: "middle", textAlign: start }}>
                <Text
                  style={{
                    margin: 0,
                    fontFamily: bodyFont,
                    fontSize: 20,
                    lineHeight: "26px",
                    fontWeight: 700,
                    color: color.chalk,
                  }}
                >
                  {academy.name}
                </Text>
              </Column>
            </Row>
          </Section>
          {/* The sheet: white, keyline, no top border (the band closes it). */}
          <Section
            style={{
              backgroundColor: color.surface,
              border: `1px solid ${color.border}`,
              borderTop: 0,
              borderRadius: "0 0 8px 8px",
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
                  letterSpacing: "0.04em",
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
            <Text
              style={{ margin: "0 0 10px", fontSize: 13, lineHeight: "21px", color: color.muted }}
            >
              {mandatoryReason ?? "You're getting this because of your notification settings."}{" "}
              {mandatoryReason ? null : (
                <Link
                  href={preferencesUrl}
                  style={{ color: color.volt700, textDecoration: "underline" }}
                >
                  Manage notifications
                </Link>
              )}
            </Text>
            <Text
              style={{ margin: "0 0 10px", fontSize: 13, lineHeight: "21px", color: color.muted }}
            >
              Sent by Academorix on behalf of {academy.name}.
            </Text>
            <Hr style={{ borderColor: color.border, margin: "12px 0" }} />
            <Text
              style={{ margin: "0 0 8px", fontSize: 13, lineHeight: "21px", color: color.muted }}
            >
              {powered.label}
            </Text>
            <Img
              src={`${BRAND_EMAIL_ASSETS}/${powered.wordmark}`}
              alt={powered.alt}
              width={powered.width}
              style={{
                display: "block",
                border: 0,
                height: "auto",
                // Email clients ignore margin-inline-*; this runs only in RTL (wordmark to the end).
                // rtl-physical: Outlook/Gmail have no logical margins
                ...(rtl ? { marginLeft: "auto" } : {}),
              }}
            />
          </Section>
        </Container>
      </Body>
    </Html>
  );
}
