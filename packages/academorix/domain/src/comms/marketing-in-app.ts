/**
 * In-app messages (row R1-100, ACA-899): the four formats a marketing campaign can take inside
 * the academy's own surfaces, and the pure rules the marketing service and the console share.
 *
 *   inbox_card   a card in the member's notification inbox (handed to notifications)
 *   banner       a strip the family app draws at the top of Home
 *   popup        a dialog the family app shows once, dismissible
 *   website_bar  a strip on the academy's public website, for signed-out visitors
 *
 * The first three reach a signed-in guardian or adult athlete only, with an in-app opt-in in
 * both consent layers, never a minor. The website bar is public: it carries the academy's own
 * words only, with no personalisation field and no targeting by person.
 */
import type { Iso } from "../core/ids";
import {
  copyFor,
  MARKETING_LOCALES,
  placeholdersIn,
  type MarketingContent,
  type MarketingCopy,
  type MarketingLocale,
} from "./marketing";

/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type InAppFormat = "inbox_card" | "banner" | "popup" | "website_bar";

export const IN_APP_FORMATS = [
  "inbox_card",
  "banner",
  "popup",
  "website_bar",
] as const satisfies readonly InAppFormat[];

export const isInAppFormat = (f: unknown): f is InAppFormat =>
  typeof f === "string" && (IN_APP_FORMATS as readonly string[]).includes(f);

/** Formats a signed-in member sees (an in-app opt-in in both layers). */
export const IN_APP_MEMBER_FORMATS = [
  "inbox_card",
  "banner",
  "popup",
] as const satisfies readonly InAppFormat[];

/** Formats the family app draws itself (not an inbox notification). */
export const inAppDrawnByApp = (f: InAppFormat): f is "banner" | "popup" =>
  f === "banner" || f === "popup";

/** A call to action: a label per language and where it goes (an https address or an app path). */
export interface InAppCta {
  label: Partial<Record<MarketingLocale, string>>;
  url: string;
}

/** How and when an in-app campaign shows. Times are ISO instants. */
export interface InAppSpec {
  format: InAppFormat;
  /** When it starts showing (null = from its send time). */
  startsAt: Iso | null;
  /** When it stops showing. Required except for an inbox card (which stays in the inbox). */
  endsAt: Iso | null;
  cta: InAppCta | null;
  /** A pop-up and the website bar are always dismissible. */
  dismissible: boolean;
}

export const IN_APP_LIMITS = {
  /** Body length per format (an inbox card keeps the campaign limit). */
  body: { inbox_card: 4000, banner: 140, popup: 600, website_bar: 140 },
  title: 60,
  ctaLabel: 24,
  ctaUrl: 500,
  /** The longest a message may show. */
  maxDays: 90,
} as const;

/** An https address or an app path ("/schedule"); nothing else (no javascript:, no data:). */
export function isSafeCtaUrl(url: string): boolean {
  const u = url.trim();
  if (!u || u.length > IN_APP_LIMITS.ctaUrl || /\s/.test(u)) return false;
  if (u.startsWith("/")) return !u.startsWith("//");
  return /^https:\/\/[^/?#]+\.[^/?#]+/i.test(u);
}

/** Every copy of the in-app channel (its own copy, else `default`), with its key. */
function inAppCopies(content: MarketingContent): [string, MarketingCopy][] {
  const out: [string, MarketingCopy][] = [];
  const own = content.in_app;
  for (const l of MARKETING_LOCALES) {
    const copy = own?.[l] ?? content.default?.[l];
    if (copy) out.push([l, copy]);
  }
  return out;
}

const time = (v: string | null) => (v ? Date.parse(v) : Number.NaN);

/**
 * Problems with an in-app campaign (empty = valid): the format, its window, the call to action
 * and the copy's length per format. A website bar may not use any personalisation field — it is
 * shown to visitors nobody knows.
 */
export function validateInApp(spec: InAppSpec, content: MarketingContent): string[] {
  const problems: string[] = [];
  if (!isInAppFormat(spec.format))
    return ["Pick a format: inbox card, banner, pop-up or website bar"];
  const starts = time(spec.startsAt);
  const ends = time(spec.endsAt);
  if (spec.startsAt && Number.isNaN(starts)) problems.push("The start time isn't a date");
  if (spec.endsAt && Number.isNaN(ends)) problems.push("The end time isn't a date");
  if (spec.format !== "inbox_card" && !spec.endsAt) problems.push("Set when it stops showing");
  if (!Number.isNaN(starts) && !Number.isNaN(ends) && ends <= starts)
    problems.push("It must stop showing after it starts");
  if (!Number.isNaN(ends)) {
    const from = Number.isNaN(starts) ? Date.now() : starts;
    if (ends - from > IN_APP_LIMITS.maxDays * 86_400_000)
      problems.push(`It can show for ${IN_APP_LIMITS.maxDays} days at most`);
  }
  if ((spec.format === "popup" || spec.format === "website_bar") && !spec.dismissible)
    problems.push("A pop-up or website bar must have a close button");
  if (spec.cta) {
    if (!isSafeCtaUrl(spec.cta.url))
      problems.push("The button's link must be an https address or an app page");
    const labels = Object.entries(spec.cta.label ?? {});
    if (!labels.some(([, v]) => v?.trim())) problems.push("Name the button");
    for (const [lang, label] of labels) {
      if (!(MARKETING_LOCALES as readonly string[]).includes(lang)) {
        problems.push(`button: language ${lang} is not available yet`);
        continue;
      }
      if ((label ?? "").length > IN_APP_LIMITS.ctaLabel)
        problems.push(`button.${lang}: longer than ${IN_APP_LIMITS.ctaLabel} characters`);
      if (placeholdersIn(label ?? "").length)
        problems.push(`button.${lang}: a button can't use personalisation fields`);
    }
  }
  const copies = inAppCopies(content);
  if (copies.length === 0) problems.push("Write the message");
  const max = IN_APP_LIMITS.body[spec.format];
  for (const [lang, copy] of copies) {
    if ((copy.body ?? "").length > max)
      problems.push(`${lang}: the message is longer than ${max} characters`);
    if ((copy.title ?? "").length > IN_APP_LIMITS.title)
      problems.push(`${lang}: the title is longer than ${IN_APP_LIMITS.title} characters`);
    if (spec.format === "popup" && !copy.title?.trim())
      problems.push(`${lang}: give the pop-up a title`);
    if (copy.blocks?.length) problems.push(`${lang}: in-app messages are plain text`);
    if (
      spec.format === "website_bar" &&
      placeholdersIn(`${copy.title ?? ""} ${copy.body ?? ""}`).length
    )
      problems.push(`${lang}: the website bar is public, it can't use personalisation fields`);
  }
  return problems;
}

/** Whether the message shows at `at` (its window, start inclusive, end exclusive). */
export function inAppActive(spec: Pick<InAppSpec, "startsAt" | "endsAt">, at: Date): boolean {
  const t = at.getTime();
  const starts = time(spec.startsAt);
  const ends = time(spec.endsAt);
  if (!Number.isNaN(starts) && t < starts) return false;
  if (!Number.isNaN(ends) && t >= ends) return false;
  return true;
}

/** The in-app copy for a language, falling back to English (the campaign's `copyFor` rule). */
export const inAppCopyFor = (content: MarketingContent, locale: MarketingLocale) =>
  copyFor(content, "in_app", locale);

/** The button label for a language, falling back to English, then any label. */
export function ctaLabelFor(cta: InAppCta, locale: MarketingLocale): string {
  const l = cta.label ?? {};
  return (l[locale] ?? l.en ?? Object.values(l).find((v) => v?.trim()) ?? "").trim();
}

/** Remove every `{{ … }}` (the public website bar never fills a field). */
export const withoutPlaceholders = (text: string) =>
  text
    .replace(/\{\{[^{}]*\}\}/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
