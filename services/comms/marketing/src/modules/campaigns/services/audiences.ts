import { coded } from "../../../../../../lib/errors";
import {
  audienceBucket,
  MAX_SINGLE_SEND_RECIPIENTS,
  MARKETING_LOCALES,
  MARKETING_PERSONAS,
  isMarketingChannel,
  needsApproval,
  sport,
  type AudienceFilters,
  type EffectiveConsentValue,
  type MarketingChannel,
  type MarketingLocale,
  type MarketingPersona,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";

import { people } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { effectiveFor } from "../../consent/services/consent";

/*
 * Audiences (3.1, 3.2) and Evaluation: filters → recipients (people resolves guardians and
 * athletes ≥ 18 only; a minor is never returned whatever the filters) → minus CRM opt-outs →
 * per channel, minus anyone without an effective opt-in (6.1, 6.9) or without an address.
 */

export interface Recipient {
  userId: string;
  persona: MarketingPersona;
  firstName: string;
  locale: MarketingLocale;
  teamName: string | null;
  blocker: string | null;
  hasPhone: boolean;
}

export interface Pair {
  recipient: Recipient;
  channel: MarketingChannel;
}

export interface Evaluation {
  recipients: Recipient[];
  pairs: Pair[];
  reachable: Partial<Record<MarketingChannel, number>>;
  excludedNoConsent: Partial<Record<MarketingChannel, number>>;
  excludedNoAddress: Partial<Record<MarketingChannel, number>>;
  excludedBlocked: number;
  byPersona: { guardian: number; adult_athlete: number };
}

/** Normalise and check client filters (ids are checked again by people). */
export function cleanFilters(f: AudienceFilters | null | undefined): AudienceFilters {
  if (!f) throw coded.invalidArgument("marketing_choose_audience", "Choose an audience");
  const arr = (v: unknown): string[] =>
    Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))] : [];
  const out: AudienceFilters = {
    scopeIds: arr(f.scopeIds).slice(0, 50),
    teamIds: arr(f.teamIds).slice(0, 200),
    sportKeys: arr(f.sportKeys).slice(0, 20),
    personas: arr(f.personas).filter((p): p is MarketingPersona =>
      (MARKETING_PERSONAS as readonly string[]).includes(p),
    ),
    languages: arr(f.languages).filter((l): l is MarketingLocale =>
      (MARKETING_LOCALES as readonly string[]).includes(l),
    ),
    consentChannels: arr(f.consentChannels).filter(isMarketingChannel),
  };
  if (f.userIds && f.userIds.length) {
    const ids = arr(f.userIds);
    if (ids.length > MAX_SINGLE_SEND_RECIPIENTS)
      throw coded.invalidArgument(
        "marketing_single_send_reaches_at_most",
        `A single send reaches at most ${MAX_SINGLE_SEND_RECIPIENTS} people`,
      );
    for (const id of ids)
      if (!id.startsWith("usr_"))
        throw coded.invalidArgument("marketing_expected_user_ids", "Expected user ids");
    out.userIds = ids;
  }
  return out;
}

/** Recipients matching the filters (guardians + adult athletes only). */
export async function resolveRecipients(
  filters: AudienceFilters,
  authData: AuthData,
): Promise<Recipient[]> {
  const r = await people.marketingRecipients(
    {
      scopeIds: filters.scopeIds,
      teamIds: filters.teamIds,
      sportKeys: filters.sportKeys,
      personas: filters.personas,
      userIds: filters.userIds ?? [],
    },
    { authData },
  );
  return r.recipients
    .map((x) => ({
      userId: x.userId,
      persona: x.persona === "adult_athlete" ? ("adult_athlete" as const) : ("guardian" as const),
      firstName: x.firstName,
      locale: (x.language === "ar" || x.language === "ru" ? x.language : "en") as MarketingLocale,
      teamName: x.teamName,
      blocker: x.marketingBlocker,
      hasPhone: x.hasPhone,
    }))
    .filter((x) => filters.languages.length === 0 || filters.languages.includes(x.locale));
}

/** Evaluation against the consent ledger (inside `withTenant`). */
export async function evaluate(
  em: EntityManager,
  filters: AudienceFilters,
  channels: readonly MarketingChannel[],
  authData: AuthData,
): Promise<Evaluation> {
  const all = await resolveRecipients(filters, authData);
  const consent = await effectiveFor(
    em,
    all.map((r) => r.userId),
  );
  const ev: Evaluation = {
    recipients: [],
    pairs: [],
    reachable: {},
    excludedNoConsent: {},
    excludedNoAddress: {},
    excludedBlocked: 0,
    byPersona: { guardian: 0, adult_athlete: 0 },
  };
  const bump = (m: Partial<Record<MarketingChannel, number>>, c: MarketingChannel) =>
    (m[c] = (m[c] ?? 0) + 1);
  for (const r of all) {
    const c = consent.get(r.userId) as Record<MarketingChannel, EffectiveConsentValue>;
    // "Consent per channel" filter: only people opted in on every listed channel.
    if (filters.consentChannels.some((ch) => c[ch] !== "opt_in")) continue;
    ev.recipients.push(r);
    ev.byPersona[r.persona]++;
    if (r.blocker) {
      ev.excludedBlocked++;
      continue;
    }
    for (const ch of channels) {
      if (c[ch] !== "opt_in") {
        bump(ev.excludedNoConsent, ch);
        continue;
      }
      if (ch === "sms" && !r.hasPhone) {
        bump(ev.excludedNoAddress, ch);
        continue;
      }
      bump(ev.reachable, ch);
      ev.pairs.push({ recipient: r, channel: ch });
    }
  }
  return ev;
}

export interface Names {
  branches: Map<string, string>;
  teams: Map<string, string>;
}

export async function audienceNames(
  authData: AuthData,
): Promise<Names & { raw: Awaited<ReturnType<typeof people.marketingAudienceOptions>> }> {
  const raw = await people.marketingAudienceOptions({ authData });
  return {
    raw,
    branches: new Map(raw.branches.map((b) => [b.id, b.name])),
    teams: new Map(raw.teams.map((t) => [t.id, t.name])),
  };
}

/** "Guardians · U12 Lions · Arabic · email opt-in" — names and enums only. */
export function describeFilters(f: AudienceFilters, names: Names): string {
  if (f.userIds?.length) return f.userIds.length === 1 ? "One household" : "Household";
  const parts: string[] = [];
  parts.push(
    f.personas.length === 1
      ? f.personas[0] === "guardian"
        ? "Guardians"
        : "Adult athletes"
      : "Guardians and adult athletes",
  );
  const where = [
    ...f.teamIds.map((t) => names.teams.get(t) ?? "a team"),
    ...f.scopeIds.map((s) => names.branches.get(s) ?? "a branch"),
    ...f.sportKeys.map((k) => sport(k).name),
  ];
  parts.push(where.length ? where.join(", ") : "whole academy");
  if (f.languages.length === 1)
    parts.push({ ar: "Arabic", ru: "Russian", en: "English" }[f.languages[0]!] ?? "English");
  if (f.consentChannels.length) parts.push(`opted in to ${f.consentChannels.join(", ")}`);
  return parts.join(" · ");
}

export function previewOf(ev: Evaluation, description: string, threshold: number) {
  const reachableTotal = new Set(ev.pairs.map((p) => p.recipient.userId)).size;
  return {
    recipients: ev.recipients.length,
    reachable: ev.reachable,
    excludedNoConsent: ev.excludedNoConsent,
    excludedBlocked: ev.excludedBlocked,
    byPersona: ev.byPersona,
    description,
    bucket: audienceBucket(ev.recipients.length),
    approvalRequired: needsApproval(reachableTotal, threshold),
  };
}
