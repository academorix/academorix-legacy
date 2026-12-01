import type { McpCardCell, McpCardFigure, McpCardFormat } from "@academorix/domain/ai-mcp-cards";
import { createI18n, type I18n } from "@academorix/i18n";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";

/*
 * The card's words and formats (ACA-2727). Pure: the catalogue slice is handed in (the build puts
 * only the `ai.mcpCard.*` keys of each language in the bundle, `scripts/mcp-apps.mjs`).
 *
 * The language is the host's locale matched to ours (exact, then the same language, then English);
 * a key a language lacks shows the English words. Figures the tool preformatted (money, names)
 * are shown as they came; numbers, percents and dates are written with the i18n formatters in that
 * language. A date-only value is a calendar day, so it is written in UTC (never a day early).
 */

export type CardCatalogues = Readonly<Record<string, Readonly<Record<string, string>>>>;

export type CardI18n = I18n;

export function cardI18n(
  locale: string | null,
  timeZone: string | null,
  catalogues: CardCatalogues,
): CardI18n {
  return createI18n({
    locales: ACADEMORIX_LOCALES,
    catalogs: catalogues,
    locale: ACADEMORIX_LOCALES.resolve(locale),
    timeZone,
    gregorianOnly: true,
  });
}

const PERCENT: Intl.NumberFormatOptions = {
  style: "unit",
  unit: "percent",
  maximumFractionDigits: 0,
};

/** One value as the card writes it. */
export function formatCell(i18n: CardI18n, v: McpCardCell, format: McpCardFormat): string {
  if (v === null) return "";
  if (typeof v === "number")
    return format === "percent" ? i18n.format.number(v, PERCENT) : i18n.format.number(v);
  switch (format) {
    case "date":
      return i18n.format.date(v, { dateStyle: "medium", timeZone: "UTC" });
    case "datetime":
      return i18n.format.dateTime(v);
    case "reasons":
      return i18n.format.list(v.split(",").map((r) => i18n.t(`ai.mcpCard.reason.${r}`)));
    default:
      return v;
  }
}

/** A figure's change against the period before, in words ("Up 3 points"), or null. */
export function changeText(i18n: CardI18n, f: McpCardFigure): string | null {
  const c = f.changePoints;
  if (typeof c !== "number") return null;
  if (c === 0) return i18n.t("ai.mcpCard.changeFlat");
  return i18n.t(c > 0 ? "ai.mcpCard.changeUp" : "ai.mcpCard.changeDown", {
    count: Math.abs(c),
  });
}

/** The figure's value as the card writes it. */
export const figureText = (i18n: CardI18n, f: McpCardFigure): string =>
  formatCell(i18n, f.value, f.format);

/** The label of a figure or a column. */
export const labelText = (i18n: CardI18n, label: string): string =>
  i18n.t(`ai.mcpCard.label.${label}`);
