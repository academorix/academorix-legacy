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

/** The shared shell: paper ground, white card, academy header, footer with preferences. */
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
          padding: "24px 0",
          fontFamily: bodyFont,
          color: color.ink,
        }}
      >
        <Container style={{ maxWidth: 560, margin: "0 auto", padding: "0 16px" }}>
          <Section style={{ padding: "8px 0 16px" }}>
            {academy.logoUrl ? (
              <Img src={academy.logoUrl} alt={academy.name} height={36} />
            ) : (
              <Text
                style={{
                  margin: 0,
                  fontFamily: font.display,
                  fontWeight: 800,
                  fontSize: 20,
                  letterSpacing: "0.01em",
                  textTransform: "uppercase",
                }}
              >
                {academy.name}
              </Text>
            )}
          </Section>
          <Section
            style={{
              backgroundColor: color.surface,
              border: `1px solid ${color.border}`,
              borderRadius: radius * 2,
              padding: "28px 28px 24px",
              textAlign: rtl ? "right" : "left",
            }}
          >
            {eyebrow ? (
              <Text
                style={{
                  display: "inline-block",
                  margin: "0 0 12px",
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
          <Section style={{ padding: "16px 4px", textAlign: rtl ? "right" : "left" }}>
            <Text
              style={{ margin: "0 0 6px", fontSize: 12, lineHeight: "18px", color: color.muted }}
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
            <Hr style={{ borderColor: color.border, margin: "12px 0" }} />
            <Text style={{ margin: 0, fontSize: 12, color: color.muted }}>
              Sent by Academorix on behalf of {academy.name}.
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}
