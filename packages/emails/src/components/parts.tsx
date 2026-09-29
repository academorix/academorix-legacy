import { Button, Heading, Section, Text } from "@react-email/components";
import type { ReactNode } from "react";

import { color, radius } from "../tokens";

/*
 * Body parts in the brand kit's email style (email/<lang>/*.html): Barlow 26px/700 heading,
 * 16px/1.6 copy in graphite, a ruled facts table, and the volt action with the graphite keyline.
 */

export function Title({ children }: { children: ReactNode }) {
  return (
    <Heading
      as="h1"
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
  return (
    <Section style={{ margin: "8px 0 0" }}>
      <Button
        href={href}
        style={{
          backgroundColor: danger ? color.danger : color.volt,
          color: danger ? "#ffffff" : color.graphite,
          border: `2px solid ${danger ? color.danger : color.graphite}`,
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

/** A label/value table (session details, invoice summary): ruled rows, value at the end edge. */
export function Facts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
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
            <td style={{ ...cell, color: color.muted }}>{label}</td>
            <td
              // `align` for Outlook; `text-align: end` flips to the left edge in Arabic mail
              // wherever CSS logical values are supported (Outlook desktop keeps it right).
              align="right"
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
