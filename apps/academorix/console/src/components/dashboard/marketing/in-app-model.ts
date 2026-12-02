import type { CampaignDetail, CampaignInput } from "@academorix/api";
import {
  emptyAudience,
  IN_APP_LIMITS,
  isSafeCtaUrl,
  MARKETING_LOCALES,
  personalise,
  placeholdersIn,
  unknownFields,
  validateContent,
  validateInApp,
  withoutPlaceholders,
  type CampaignSchedule,
  type Id,
  type InAppFormat,
  type InAppSpec,
  type MarketingContent,
  type MarketingCopy,
  type MarketingLocale,
} from "@academorix/domain";

/*
 * In-app messages (row R1-100, ACA-899) — the pure part of the console's compose screen: the
 * draft a person edits, what it becomes on the wire (a bulk campaign on the in-app channel
 * only, with an `inApp` spec), the field problems it shows (the same rules the server applies
 * through `validateInApp`), the schedule it is sent with, and the preview text. The preview
 * fills a field with a neutral sample label, never a person's name — and the website bar fills
 * none at all, it is public.
 */

export interface InAppCopyDraft {
  title: string;
  body: string;
}

export interface InAppDraft {
  name: string;
  format: InAppFormat;
  /** A saved audience; null = everyone who can receive it (a website bar has no audience). */
  audienceId: string | null;
  copy: Record<MarketingLocale, InAppCopyDraft>;
  ctaLabel: Record<MarketingLocale, string>;
  /** Empty = no button. */
  ctaUrl: string;
  /** ISO instants; null start = from the send time. */
  startsAt: string | null;
  endsAt: string | null;
  dismissible: boolean;
}

/** The fields the compose screen marks; each maps to one translated line. */
export type InAppField =
  | "name"
  | "body"
  | "bodyLength"
  | "title"
  | "titleLength"
  | "popupTitle"
  | "fields"
  | "publicFields"
  | "ends"
  | "endsBeforeStart"
  | "tooLong"
  | "ctaUrl"
  | "ctaLabel"
  | "ctaLabelLength";

const DAY = 86_400_000;

const perLocale = <T>(make: () => T) =>
  Object.fromEntries(MARKETING_LOCALES.map((l) => [l, make()])) as Record<MarketingLocale, T>;

/** A new draft: a banner showing for a week from when it is sent. */
export function emptyInAppDraft(now: Date, name: string): InAppDraft {
  return {
    name,
    format: "banner",
    audienceId: null,
    copy: perLocale(() => ({ title: "", body: "" })),
    ctaLabel: perLocale(() => ""),
    ctaUrl: "",
    startsAt: null,
    endsAt: new Date(now.getTime() + 7 * DAY).toISOString(),
    dismissible: true,
  };
}

/** A saved in-app campaign back into the draft (its in-app copy, else the default copy). */
export function inAppDraftFrom(c: CampaignDetail): InAppDraft {
  const spec = c.inApp;
  const own = c.content.in_app;
  const copy = perLocale(() => ({ title: "", body: "" }));
  for (const l of MARKETING_LOCALES) {
    const from = own?.[l] ?? c.content.default[l];
    if (from) copy[l] = { title: from.title ?? "", body: from.body ?? "" };
  }
  const ctaLabel = perLocale(() => "");
  for (const l of MARKETING_LOCALES) ctaLabel[l] = spec?.cta?.label[l] ?? "";
  return {
    name: c.name,
    format: spec?.format ?? "banner",
    audienceId: c.audienceId,
    copy,
    ctaLabel,
    ctaUrl: spec?.cta?.url ?? "",
    startsAt: spec?.startsAt ?? null,
    endsAt: spec?.endsAt ?? null,
    dismissible: spec ? spec.dismissible : true,
  };
}

/** The languages with a message written (English first). */
export const writtenLocales = (d: InAppDraft): MarketingLocale[] =>
  MARKETING_LOCALES.filter((l) => d.copy[l].body.trim() || d.copy[l].title.trim());

/** The in-app copy as campaign content: languages with words only, plain text, no blocks. */
export function inAppContent(d: InAppDraft): MarketingContent {
  const langs: Partial<Record<MarketingLocale, MarketingCopy>> = {};
  for (const l of writtenLocales(d)) {
    const title = d.copy[l].title.trim();
    langs[l] = { ...(title ? { title } : {}), body: d.copy[l].body.trim() };
  }
  return { default: langs };
}

/** The format, window, button and close rule. A pop-up and the website bar always close. */
export function inAppSpecOf(d: InAppDraft): InAppSpec {
  const url = d.ctaUrl.trim();
  const label: Partial<Record<MarketingLocale, string>> = {};
  for (const l of MARKETING_LOCALES) {
    const v = d.ctaLabel[l].trim();
    if (v) label[l] = v;
  }
  return {
    format: d.format,
    startsAt: d.startsAt,
    endsAt: d.endsAt,
    cta: url ? { label, url } : null,
    dismissible: d.format === "popup" || d.format === "website_bar" ? true : d.dismissible,
  };
}

/** The create / update payload: a bulk send on the in-app channel only, never an A/B test. */
export function toInAppInput(d: InAppDraft): Omit<CampaignInput, "idempotencyKey"> {
  const publicBar = d.format === "website_bar";
  return {
    name: d.name.trim(),
    kind: "bulk",
    channels: ["in_app"],
    templateId: null,
    content: inAppContent(d),
    abTest: null,
    inApp: inAppSpecOf(d),
    ...(publicBar || !d.audienceId
      ? { audienceId: null, audience: emptyAudience() }
      : { audienceId: d.audienceId as Id<"audience">, audience: null }),
  };
}

/**
 * What the compose screen marks, field by field (the server's `validateInApp` and
 * `validateContent` stay the final word: `inAppReady` checks both).
 */
export function inAppFieldErrors(d: InAppDraft, now: Date): Set<InAppField> {
  const e = new Set<InAppField>();
  if (!d.name.trim()) e.add("name");
  const langs = writtenLocales(d);
  if (langs.length === 0) e.add("body");
  const max = IN_APP_LIMITS.body[d.format];
  for (const l of langs) {
    const { title, body } = d.copy[l];
    if (!body.trim()) e.add("body");
    if (body.length > max) e.add("bodyLength");
    if (title.length > IN_APP_LIMITS.title) e.add("titleLength");
    if (d.format === "popup" && !title.trim()) e.add("popupTitle");
    const text = `${title} ${body}`;
    if (unknownFields(text).length) e.add("fields");
    if (d.format === "website_bar" && placeholdersIn(text).length) e.add("publicFields");
  }
  const starts = d.startsAt ? Date.parse(d.startsAt) : Number.NaN;
  const ends = d.endsAt ? Date.parse(d.endsAt) : Number.NaN;
  if (d.format !== "inbox_card" && Number.isNaN(ends)) e.add("ends");
  if (!Number.isNaN(ends)) {
    if (!Number.isNaN(starts) && ends <= starts) e.add("endsBeforeStart");
    else if (Number.isNaN(starts) && ends <= now.getTime()) e.add("endsBeforeStart");
    const from = Number.isNaN(starts) ? now.getTime() : starts;
    if (ends - from > IN_APP_LIMITS.maxDays * DAY) e.add("tooLong");
  }
  const url = d.ctaUrl.trim();
  if (url) {
    if (!isSafeCtaUrl(url)) e.add("ctaUrl");
    const labels = MARKETING_LOCALES.map((l) => d.ctaLabel[l].trim());
    if (!labels.some(Boolean)) e.add("ctaLabel");
    for (const label of labels) {
      if (label.length > IN_APP_LIMITS.ctaLabel) e.add("ctaLabelLength");
      if (placeholdersIn(label).length) e.add("fields");
    }
  }
  return e;
}

/** Ready to save: no field problem and the server's own checks pass. */
export function inAppReady(d: InAppDraft, now: Date): boolean {
  if (inAppFieldErrors(d, now).size) return false;
  const input = toInAppInput(d);
  return (
    validateContent(input.content).length === 0 &&
    validateInApp(input.inApp!, input.content).length === 0
  );
}

/** Sent once: at its start when that is still ahead, else now. */
export function inAppSchedule(d: InAppDraft, now: Date): CampaignSchedule {
  const starts = d.startsAt ? Date.parse(d.startsAt) : Number.NaN;
  return !Number.isNaN(starts) && starts > now.getTime() + 60_000
    ? { kind: "at", at: new Date(starts).toISOString() }
    : { kind: "now" };
}

/**
 * The preview's text for a language (falls back to English). Fields take neutral sample labels
 * the screen passes (for example "First name"), never a real person's name; the website bar
 * drops every field, as the public read does.
 */
export function inAppPreview(
  d: InAppDraft,
  locale: MarketingLocale,
  sample: { first_name: string; academy_name: string; team_name: string },
): InAppCopyDraft {
  const has = (l: MarketingLocale) => d.copy[l].body.trim() || d.copy[l].title.trim();
  const copy = has(locale)
    ? d.copy[locale]
    : has("en")
      ? d.copy.en
      : d.copy[writtenLocales(d)[0] ?? "en"];
  const fill = (text: string) =>
    d.format === "website_bar" ? withoutPlaceholders(text) : personalise(text, sample).trim();
  return { title: fill(copy.title), body: fill(copy.body) };
}

/** Members' share of a count (0–100, one decimal); 0 when nobody was reached. */
export const percentOf = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;
