import type { MarketingAudiencePreview } from "@academorix/api";
import {
  copyFor,
  MARKETING_LOCALES,
  type MarketingChannel,
  type MarketingContent,
  type MarketingLocale,
} from "@academorix/domain";

/*
 * The campaign's Validation stage (spec 051 §53: Draft → Audience → Channel → Language → Content
 * → Validation → Schedule → Send): one list of checks shown on the confirm step before anything
 * is sent. Opt-in counts come from the server's audience preview (it applies consent, blockers
 * and minors); this file only reads them, it never recomputes who may be messaged.
 */

export type CheckLevel = "ok" | "info" | "warn" | "block";

export type CampaignCheck =
  | { id: "audience.loading"; level: "info" }
  | { id: "audience.recipients"; level: "ok" | "block"; count: number }
  | {
      id: "channel.reachable";
      level: "ok" | "block";
      channel: MarketingChannel;
      count: number;
    }
  | { id: "channel.noConsent"; level: "info"; channel: MarketingChannel; count: number }
  | { id: "audience.blocked"; level: "info"; count: number }
  | {
      id: "language.fallback" | "language.missing";
      level: "warn";
      locale: MarketingLocale;
      channels: MarketingChannel[];
    }
  | { id: "email.noSubject"; level: "warn"; locale: MarketingLocale };

export function campaignChecks({
  preview,
  channels,
  content,
}: {
  preview: MarketingAudiencePreview | undefined;
  channels: readonly MarketingChannel[];
  content: MarketingContent;
}): CampaignCheck[] {
  const out: CampaignCheck[] = [];

  if (!preview) out.push({ id: "audience.loading", level: "info" });
  else {
    out.push({
      id: "audience.recipients",
      level: preview.recipients > 0 ? "ok" : "block",
      count: preview.recipients,
    });
    for (const channel of channels) {
      const count = preview.reachable[channel] ?? 0;
      out.push({ id: "channel.reachable", level: count > 0 ? "ok" : "block", channel, count });
      const left = preview.excludedNoConsent[channel] ?? 0;
      if (left > 0) out.push({ id: "channel.noConsent", level: "info", channel, count: left });
    }
    if (preview.excludedBlocked > 0)
      out.push({ id: "audience.blocked", level: "info", count: preview.excludedBlocked });
  }

  for (const locale of MARKETING_LOCALES) {
    const fallback: MarketingChannel[] = [];
    const missing: MarketingChannel[] = [];
    for (const channel of channels) {
      if (content[channel]?.[locale] ?? content.default[locale]) continue;
      (copyFor(content, channel, locale) ? fallback : missing).push(channel);
    }
    // Fallback copy is always the English one (copyFor). A missing language is a warning, not a
    // block: an Arabic-only campaign is a valid choice.
    if (missing.length)
      out.push({ id: "language.missing", level: "warn", locale, channels: missing });
    if (fallback.length)
      out.push({ id: "language.fallback", level: "warn", locale, channels: fallback });
  }

  if (channels.includes("email")) {
    for (const locale of MARKETING_LOCALES) {
      const copy = copyFor(content, "email", locale);
      if (copy && !copy.subject?.trim()) out.push({ id: "email.noSubject", level: "warn", locale });
    }
  }

  return out;
}

/** True when nothing on the list stops the send. */
export function canSend(checks: readonly CampaignCheck[]): boolean {
  return checks.every((c) => c.level !== "block");
}
