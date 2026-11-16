import { ACADEMY_PLANS, ADD_ONS, MOST_POPULAR_PLAN, type AddOnId } from "@academorix/domain";
import type { CSSProperties } from "react";

import { copyLocale, type Locale } from "@/lib/i18n/locale";
import { fill } from "@/lib/marketing/copy";

import { Words } from "./text";
import { OG_COLORS, OG_PAPER } from "./tokens";
import { OG_FRAME_WORDS, type Tone } from "./words";

/** The product frames a share picture may carry: a part of the product, never a person. */
export type OgFrameKind = "schedule" | "today" | "times" | "price" | "addon" | "trust";

/** "AED 249.00": the currency code and both decimals, from integer minor units (PAGE-TYPES 16). */
export function aed(minor: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "AED",
    currencyDisplay: "code",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .format(minor / 100)
    .replace(/ /g, " ");
}

export interface OgFrameInput {
  kind: OgFrameKind;
  locale: Locale;
  /** The add-on's id for the `addon` frame (from the page's path), else none. */
  addOn?: AddOnId;
  /** The add-on's name for the frame's label. */
  name?: string;
}

const TONES: Record<Tone, { bg: string; fg: string }> = {
  ok: { bg: OG_PAPER.limeSoft, fg: OG_PAPER.limeInk },
  warm: { bg: OG_PAPER.warmSoft, fg: OG_PAPER.warmInk },
  muted: { bg: OG_PAPER.greySoft, fg: OG_PAPER.muted },
};

/** The card is 400 px wide with 24 px of padding: Satori measures a percentage badly with a fallback font. */
const INNER = 352;

const flex = (extra: CSSProperties = {}): CSSProperties => ({ display: "flex", ...extra });

/** The price of the add-on on the first plan that sells it, and how it is billed. */
function addOnPrice(
  id: AddOnId | undefined,
): { minor: number; per: "month" | "year" | "once" } | null {
  const def = id ? ADD_ONS[id] : undefined;
  if (!def) return null;
  for (const plan of Object.values(def.perPlan)) {
    if (plan.kind === "price" && plan.amount.AED > 0)
      return {
        minor: plan.amount.AED,
        per: def.billing === "year" ? "year" : def.billing === "one_off" ? "once" : "month",
      };
  }
  return null;
}

/**
 * The Paper card on the share picture's inline end, cut by the picture's bottom edge (PAGE-TYPES
 * 7: a part, never the whole; light on dark). Draws the frame's rows from `words.ts` and its
 * amounts from the price book. Satori lays out physically: direction is chosen per locale.
 */
export function OgFrame({
  input,
  body,
  display,
}: {
  input: OgFrameInput;
  body: string;
  display: string;
}) {
  const { kind, locale } = input;
  const rtl = locale === "ar";
  const w = OG_FRAME_WORDS[copyLocale(locale)];
  const row = rtl ? "row-reverse" : "row";
  const text = (t: string, style: CSSProperties) => <Words rtl={rtl} style={style} text={t} />;
  const label = (t: string) =>
    text(t, { fontFamily: body, fontSize: 20, fontWeight: 500, color: OG_PAPER.muted });
  const big = (t: string, size: number) => (
    <div
      style={flex({
        justifyContent: rtl ? "flex-end" : "flex-start",
        fontFamily: display,
        fontWeight: 800,
        fontStyle: rtl ? "normal" : "italic",
        fontSize: size,
        lineHeight: 1,
        color: OG_PAPER.ink,
        letterSpacing: rtl ? 0 : -1,
      })}
    >
      {t}
    </div>
  );
  const chip = (t: string, tone: Tone) => (
    <div
      style={flex({
        background: TONES[tone].bg,
        color: TONES[tone].fg,
        padding: "5px 12px",
        borderRadius: 8,
        alignItems: "center",
      })}
    >
      {text(t, { fontFamily: body, fontSize: 18, fontWeight: 700 })}
    </div>
  );
  const line = (t: string) => (
    <div
      style={flex({
        flexDirection: row,
        alignItems: "center",
        gap: 12,
        background: OG_PAPER.greySoft,
        borderRadius: 10,
        padding: "12px 14px",
      })}
    >
      <div
        style={flex({
          width: 10,
          height: 20,
          background: OG_COLORS.volt,
          transform: "skewX(-12deg)",
        })}
      />
      {text(t, { fontFamily: body, fontSize: 20, fontWeight: 700, color: OG_PAPER.ink })}
    </div>
  );

  const col: CSSProperties = {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    gap: 12,
    width: INNER,
  };
  let content;
  if (kind === "schedule") {
    const s = w.schedule;
    content = (
      <div style={col}>
        {label(s.title)}
        <div style={flex({ flexDirection: row, gap: 8, width: INNER })}>
          {s.days.map((d) => (
            <div
              key={d}
              style={flex({ width: 110, justifyContent: rtl ? "flex-end" : "flex-start" })}
            >
              {text(d, { fontFamily: body, fontSize: 20, fontWeight: 700, color: OG_PAPER.ink })}
            </div>
          ))}
        </div>
        {[0, 1].map((r) => (
          <div key={r} style={flex({ flexDirection: row, gap: 8, width: INNER })}>
            {s.cells.slice(r * 3, r * 3 + 3).map((c, i) => (
              <div
                key={i}
                style={flex({
                  width: 110,
                  minHeight: 76,
                  flexDirection: "column",
                  alignItems: rtl ? "flex-end" : "flex-start",
                  gap: 2,
                  padding: "10px 10px",
                  borderRadius: 8,
                  background: TONES[c.tone].bg,
                  color: TONES[c.tone].fg,
                })}
              >
                {text(c.group, { fontFamily: body, fontSize: 18, fontWeight: 700 })}
                {text(c.venue, { fontFamily: body, fontSize: 16, fontWeight: 500 })}
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  } else if (kind === "today") {
    const t = w.today;
    content = (
      <div style={col}>
        {label(t.title)}
        {t.rows.map((r, i) => (
          <div
            key={i}
            style={flex({
              flexDirection: "column",
              alignItems: rtl ? "flex-end" : "flex-start",
              gap: 8,
              padding: "12px 14px",
              borderRadius: 10,
              background: OG_PAPER.greySoft,
            })}
          >
            <div style={flex({ flexDirection: row, alignItems: "center", gap: 12 })}>
              <div
                style={flex({
                  fontFamily: body,
                  fontSize: 22,
                  fontWeight: 700,
                  color: OG_PAPER.ink,
                })}
              >
                {r.time}
              </div>
              {text(r.group, {
                fontFamily: body,
                fontSize: 20,
                fontWeight: 700,
                color: OG_PAPER.ink,
              })}
            </div>
            <div style={flex({ flexDirection: row, alignItems: "center", gap: 10 })}>
              {chip(r.chip, r.tone)}
              {text(r.venue, {
                fontFamily: body,
                fontSize: 18,
                fontWeight: 500,
                color: OG_PAPER.muted,
              })}
            </div>
          </div>
        ))}
      </div>
    );
  } else if (kind === "times") {
    const t = w.times;
    content = (
      <div style={col}>
        {label(t.title)}
        {t.rows.map((r) => (
          <div
            key={r.label}
            style={flex({
              flexDirection: row,
              alignItems: "center",
              justifyContent: "space-between",
              padding: "12px 14px",
              borderRadius: 10,
              background: OG_PAPER.greySoft,
            })}
          >
            {text(r.label, {
              fontFamily: body,
              fontSize: 20,
              fontWeight: 700,
              color: OG_PAPER.ink,
            })}
            {big(r.value, 44)}
          </div>
        ))}
        <div
          style={flex({
            flexDirection: row,
            alignItems: "center",
            justifyContent: "space-between",
            padding: "12px 14px",
            borderRadius: 10,
            background: OG_PAPER.greySoft,
          })}
        >
          {text(t.level, { fontFamily: body, fontSize: 20, fontWeight: 700, color: OG_PAPER.ink })}
          {chip(t.state, "ok")}
        </div>
      </div>
    );
  } else if (kind === "price") {
    const plan = ACADEMY_PLANS[MOST_POPULAR_PLAN];
    content = (
      <div style={col}>
        <div style={flex({ fontFamily: body, fontSize: 22, fontWeight: 700, color: OG_PAPER.ink })}>
          {plan.name}
        </div>
        {big(aed(plan.monthlyPriceMinor), 60)}
        {text(w.per.month, {
          fontFamily: body,
          fontSize: 20,
          fontWeight: 500,
          color: OG_PAPER.muted,
        })}
        {w.price.lines.map((l) => (
          <div key={l} style={flex({ flexDirection: "column", width: INNER })}>
            {line(l)}
          </div>
        ))}
      </div>
    );
  } else if (kind === "addon") {
    const price = addOnPrice(input.addOn);
    content = (
      <div style={col}>
        {label(fill(w.addon.label, { name: input.name ?? "" }))}
        {input.addOn === "own_domain" ? (
          <div
            style={flex({
              alignSelf: rtl ? "flex-end" : "flex-start",
              padding: "6px 14px",
              borderRadius: 999,
              border: `1px solid ${OG_PAPER.line}`,
              fontFamily: body,
              fontSize: 20,
              fontWeight: 500,
              color: OG_PAPER.ink,
            })}
          >
            {w.addon.host}
          </div>
        ) : null}
        {price ? big(aed(price.minor), 56) : null}
        {price
          ? text(w.per[price.per], {
              fontFamily: body,
              fontSize: 20,
              fontWeight: 500,
              color: OG_PAPER.muted,
            })
          : null}
        {w.addon.lines.map((l) => (
          <div key={l} style={flex({ flexDirection: "column", width: INNER })}>
            {line(l)}
          </div>
        ))}
      </div>
    );
  } else {
    content = (
      <div style={col}>
        {label(w.trust.title)}
        {w.trust.lines.map((l) => (
          <div key={l} style={flex({ flexDirection: "column", width: INNER })}>
            {line(l)}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      style={{
        position: "absolute",
        top: 132,
        [rtl ? "left" : "right"]: 56,
        width: 400,
        height: 560,
        display: "flex",
        flexDirection: "column",
        alignItems: rtl ? "flex-end" : "flex-start",
        gap: 12,
        padding: 24,
        background: OG_PAPER.paper,
        borderRadius: "18px 18px 0 0",
        boxShadow: "0 0 0 1px rgba(255,255,255,0.10), 0 30px 80px rgba(0,0,0,0.55)",
      }}
    >
      {content}
    </div>
  );
}
