import { Button, Heading, Section, Text } from "@react-email/components";
import type { ReactNode } from "react";

import { color, font, radius } from "../tokens";

export function Title({ children }: { children: ReactNode }) {
  return (
    <Heading
      as="h1"
      style={{
        margin: "0 0 12px",
        fontFamily: font.display,
        fontWeight: 800,
        fontSize: 28,
        lineHeight: "32px",
        color: color.ink,
      }}
    >
      {children}
    </Heading>
  );
}

export function Paragraph({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return (
    <Text
      style={{
        margin: "0 0 14px",
        fontSize: 16,
        lineHeight: "24px",
        color: muted ? color.muted : color.ink,
      }}
    >
      {children}
    </Text>
  );
}

/** Primary call to action — volt on ink text, per the brand. */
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
  return (
    <Section style={{ margin: "20px 0 8px" }}>
      <Button
        href={href}
        style={{
          backgroundColor: danger ? color.danger : color.volt,
          color: danger ? "#ffffff" : color.ink,
          borderRadius: radius,
          padding: "12px 20px",
          fontWeight: 700,
          fontSize: 15,
          textDecoration: "none",
        }}
      >
        {children}
      </Button>
    </Section>
  );
}

/** A label/value list (session details, invoice summary). */
export function Facts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <Section
      style={{
        backgroundColor: color.surfaceSecondary,
        borderRadius: radius,
        padding: "12px 16px",
        margin: "8px 0 4px",
      }}
    >
      {rows.map(([label, value]) => (
        <Text
          key={label}
          style={{ margin: "4px 0", fontSize: 14, lineHeight: "20px", color: color.ink }}
        >
          <span style={{ color: color.muted }}>{label}: </span>
          <strong>{value}</strong>
        </Text>
      ))}
    </Section>
  );
}
