import { ACADEMY_PLANS } from "../billing/academy-plans";
import {
  ATHLETE_BANDS,
  ONBOARDING_PAYMENT_METHODS,
  SAMPLE_SIZES,
  STAFF_BANDS,
  VAT_STATUSES,
  type AcademyStepId,
} from "./onboarding";
import { SIGNUP_COUNTRIES } from "../platform/signup";
import { REGISTRY_SPORTS } from "../sports/sports";
import { BUSINESS_TYPES } from "../platform/structure";

/*
 * AI-guided onboarding (row 20.20, owner asks 2026-10-17 §5): an optional chat beside the
 * academy journey's form. The model PROPOSES answers for the current step; the founder confirms
 * each one before it touches the form, and the step's own Continue still does every write.
 *
 * This file is the one allow-list both sides read: the assistant service tells the model which
 * fields exist and keeps only proposals that fit them; the console decodes the accepted ones
 * into the step's answers. Steps that hold credentials or people's contact details (security,
 * staff e-mails) and the branding step (colour picker + logo upload) are not offered.
 */

export type GuideField =
  | { kind: "text"; max: number }
  | { kind: "enum"; values: readonly string[] }
  /** `values` absent = free text items (≤ 60 chars each). */
  | { kind: "list"; values?: readonly string[]; maxItems: number };

export const ONBOARDING_GUIDE_FIELDS: Readonly<
  Partial<Record<AcademyStepId, Readonly<Record<string, GuideField>>>>
> = {
  plan: { plan: { kind: "enum", values: Object.keys(ACADEMY_PLANS) } },
  profile: {
    name: { kind: "text", max: 80 },
    businessType: { kind: "enum", values: Object.keys(BUSINESS_TYPES) },
    country: { kind: "enum", values: SIGNUP_COUNTRIES },
    athletes: { kind: "enum", values: ATHLETE_BANDS },
    staff: { kind: "enum", values: STAFF_BANDS },
  },
  sports: { sports: { kind: "list", values: REGISTRY_SPORTS, maxItems: REGISTRY_SPORTS.length } },
  structure: {
    branches: { kind: "list", maxItems: 20 },
    seasonName: { kind: "text", max: 60 },
  },
  fees: {
    methods: { kind: "list", values: ONBOARDING_PAYMENT_METHODS, maxItems: 4 },
    vatStatus: { kind: "enum", values: VAT_STATUSES },
  },
  sample: { size: { kind: "enum", values: SAMPLE_SIZES } },
};

export const isGuideStep = (step: string): step is AcademyStepId =>
  Object.prototype.hasOwnProperty.call(ONBOARDING_GUIDE_FIELDS, step);

export type GuideValue = string | string[];

export interface GuideProposal {
  key: string;
  value: GuideValue;
}

const ITEM_MAX = 60;

/** The value if it fits the field, else undefined — a proposal is never trusted as written. */
export function fitGuideValue(field: GuideField, v: unknown): GuideValue | undefined {
  if (field.kind === "text") {
    const s = typeof v === "string" ? v.trim() : "";
    return s && s.length <= field.max ? s : undefined;
  }
  if (field.kind === "enum")
    return typeof v === "string" && field.values.includes(v) ? v : undefined;
  if (!Array.isArray(v)) return undefined;
  const items = [
    ...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.trim())),
  ].filter((x) => x && x.length <= ITEM_MAX && (!field.values || field.values.includes(x)));
  return items.length && items.length <= field.maxItems ? items : undefined;
}

/**
 * The model's answer → its reply and the proposals that fit the step's allow-list (first one
 * per key wins). Unparseable output is a plain reply with no proposals.
 */
export function parseGuideAnswer(
  text: string,
  step: string,
): { reply: string; proposals: GuideProposal[] } {
  const fields = isGuideStep(step) ? (ONBOARDING_GUIDE_FIELDS[step] ?? {}) : {};
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  type Raw = { reply?: unknown; proposals?: unknown };
  let raw: Raw | null;
  try {
    raw = json ? (JSON.parse(json) as Raw) : null;
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== "object") return { reply: text.trim().slice(0, 600), proposals: [] };
  const proposals: GuideProposal[] = [];
  for (const p of Array.isArray(raw.proposals) ? raw.proposals : []) {
    const r = p as { field?: unknown; value?: unknown };
    const key = typeof r.field === "string" ? r.field : "";
    const field = Object.prototype.hasOwnProperty.call(fields, key) ? fields[key] : undefined;
    const value = field ? fitGuideValue(field, r.value) : undefined;
    if (value !== undefined && !proposals.some((x) => x.key === key))
      proposals.push({ key, value });
  }
  return {
    reply: typeof raw.reply === "string" ? raw.reply.slice(0, 600) : "",
    proposals,
  };
}

/** Lists travel as a JSON string (the assistant's suggestion value is a scalar). */
export const encodeGuideValue = (v: GuideValue): string =>
  Array.isArray(v) ? JSON.stringify(v) : v;

/** A suggestion from the wire, re-checked against the allow-list before it reaches the form. */
export function decodeGuideValue(
  step: string,
  key: string,
  value: unknown,
): GuideValue | undefined {
  const fields = isGuideStep(step) ? ONBOARDING_GUIDE_FIELDS[step] : undefined;
  const field =
    fields && Object.prototype.hasOwnProperty.call(fields, key) ? fields[key] : undefined;
  if (!field) return undefined;
  if (field.kind !== "list") return fitGuideValue(field, value);
  try {
    return fitGuideValue(field, typeof value === "string" ? JSON.parse(value) : value);
  } catch {
    return undefined;
  }
}
