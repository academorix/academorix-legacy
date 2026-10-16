import { ACADEMORIX_EVENTS, sanitizeProps, scrubUtm } from "@academorix/analytics";
import { fromPublicId, withTenant } from "@academorix/db";
import { TRIAL_ACTIVATION, TRIAL_DAYS } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { info, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { athleteRegistered, type AthleteRegisteredV1 } from "../../academy/people/events";
import { sessionChanged, type SessionChangedV1 } from "../../academy/scheduling/events";
import { invoiceChanged, type InvoiceChangedV1 } from "../../money/commerce/events";
import { envConfig } from "../../lib/env-config";
import { trialActivated, type TrialActivatedV1 } from "./events";
import { getOrm } from "./orm";
import { ga4MeasurementApiSecret } from "./secrets";

/*
 * Trial activation — the launch campaign's `trial_activated` (docs/runbooks/marketing-analytics.md).
 *
 *   POST /signup/academy   saveTrialAttribution: one `trial_activations` row per self-serve
 *                          academy (window start, the founder's analytics consent, and — only with
 *                          consent — GA4 client id + first-touch utm codes, scrubbed).
 *   people.athlete-registered / scheduling.session-changed (created) / commerce.invoice-changed
 *   (issued)               recordSignal: during the trial, keep the distinct athlete / session /
 *                          invoice id (the trial nurture skip rules count them, trial-nurture.ts);
 *                          inside the 72 h window, once >= 10 athletes and >= 1 session (counted
 *                          on the window's signals only), set activated_at +
 *                          hours_to_activate (once: the row is locked, `activated_at IS NULL`) and
 *                          publish `trial-activated` v1 in the same transaction (a failed publish
 *                          rolls the claim back and the source message is redelivered).
 *   tenancy.trial-activated
 *                          sendTrialActivatedToGa4: GA4 Measurement Protocol, only with the
 *                          founder's analytics consent, once (`analytics_sent_at`). Measurement id
 *                          or `GA4MeasurementApiSecret` unset → a warning, nothing sent, no failure.
 *
 * Academies without a row (sales / demo / seed) never activate. No name, email or phone is stored
 * or sent; props pass through the analytics catalog's sanitizer.
 */

const WINDOW_MS = TRIAL_ACTIVATION.windowHours * 3_600_000;
const TRIAL_MS = TRIAL_DAYS * 86_400_000;
const PLANS = ["starter", "pro", "business"] as const;
const GA_CLIENT_ID = /^\d{1,20}\.\d{1,20}$/;
const MP_URL = "https://www.google-analytics.com/mp/collect";

/** What the console sends with `POST /signup/academy` (all optional but the consent flag). */
export interface SignupAttributionWire {
  /** The founder granted analytics consent in the console before creating the academy. */
  analyticsConsent: boolean;
  /** GA4 client id from the `_ga` cookie (`<random>.<seconds>`). */
  gaClientId?: string | null;
  /** The pricing card's `?plan=`. */
  plan?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
}

interface ActivationRow {
  /** timestamptz columns arrive as strings from a raw query. */
  trial_started_at: string;
  analytics_consent: boolean;
  ga_client_id: string | null;
  requested_plan: TrialActivatedV1["plan"];
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  activated_at: string | null;
  analytics_sent_at: string | null;
}

/** Inside the new academy's `withTenant`: its activation row. Idempotent (a replay keeps the first). */
export async function saveTrialAttribution(
  em: EntityManager,
  tenantId: string,
  startedAt: Date,
  a: SignupAttributionWire | undefined,
): Promise<void> {
  const consent = a?.analyticsConsent === true;
  const utm = (v: string | null | undefined) => (consent && v ? scrubUtm(v) : null);
  const clientId =
    consent && a?.gaClientId && GA_CLIENT_ID.test(a.gaClientId) ? a.gaClientId : null;
  await em.execute(
    `INSERT INTO trial_activations
       (tenant_id, trial_started_at, analytics_consent, ga_client_id, requested_plan,
        utm_source, utm_medium, utm_campaign, utm_content, utm_term)
     VALUES (?::uuid, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id) DO NOTHING`,
    [
      fromPublicId("tenant", tenantId),
      startedAt,
      consent,
      clientId,
      PLANS.find((p) => p === a?.plan) ?? "none",
      utm(a?.utmSource),
      utm(a?.utmMedium),
      utm(a?.utmCampaign),
      utm(a?.utmContent),
      utm(a?.utmTerm),
    ],
  );
}

/**
 * Keep one athlete / session / invoice seen during the academy's trial; activates (and publishes)
 * when the threshold is met inside the window. Returns the event when this call activated it.
 */
export async function recordSignal(
  tenantId: string,
  kind: "athlete" | "session" | "invoice",
  refId: string,
  occurredAt: Date,
): Promise<TrialActivatedV1 | null> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const [row] = await em.execute<ActivationRow[]>(
      `SELECT trial_started_at, requested_plan, activated_at FROM trial_activations FOR UPDATE`,
    );
    if (!row) return null; // not a self-serve trial
    const startedAt = new Date(row.trial_started_at);
    const elapsed = occurredAt.getTime() - startedAt.getTime();
    if (elapsed < 0 || elapsed > TRIAL_MS) return null;

    await em.execute(
      `INSERT INTO trial_activation_signals (tenant_id, kind, ref_id, occurred_at)
       VALUES (?::uuid, ?, ?, ?) ON CONFLICT DO NOTHING`,
      [fromPublicId("tenant", tenantId), kind, refId, occurredAt],
    );
    if (row.activated_at || kind === "invoice" || elapsed > WINDOW_MS) return null;
    const [n] = await em.execute<{ athletes: number; sessions: number }[]>(
      `SELECT count(*) FILTER (WHERE kind = 'athlete')::int AS athletes,
              count(*) FILTER (WHERE kind = 'session')::int AS sessions
         FROM trial_activation_signals WHERE occurred_at <= ?`,
      [new Date(startedAt.getTime() + WINDOW_MS)],
    );
    if (!n || n.athletes < TRIAL_ACTIVATION.athletes || n.sessions < TRIAL_ACTIVATION.sessions)
      return null;

    const hoursToActivate = Math.round(elapsed / 360_000) / 10;
    await em.execute(
      `UPDATE trial_activations SET activated_at = ?, hours_to_activate = ? WHERE activated_at IS NULL`,
      [occurredAt, hoursToActivate],
    );
    const msg: TrialActivatedV1 = {
      version: 1,
      dedupeKey: `trial-activated:${tenantId}`,
      tenantId,
      plan: row.requested_plan,
      trialStartedAt: new Date(row.trial_started_at).toISOString(),
      activatedAt: occurredAt.toISOString(),
      hoursToActivate,
      occurredAt: new Date().toISOString(),
    };
    await trialActivated.publish(msg);
    return msg;
  });
}

export async function onAthleteRegistered(msg: AthleteRegisteredV1): Promise<void> {
  if (msg.version !== 1) return warn("athlete-registered: unknown version, skipped");
  await recordSignal(msg.tenantId, "athlete", msg.athleteId, new Date(msg.occurredAt));
}

export async function onSessionChanged(msg: SessionChangedV1): Promise<void> {
  if (msg.version !== 1) return warn("session-changed: unknown version, skipped");
  if (msg.kind !== "created" || msg.status === "cancelled") return;
  await recordSignal(msg.tenantId, "session", msg.eventId, new Date(msg.occurredAt));
}

export async function onInvoiceChanged(msg: InvoiceChangedV1): Promise<void> {
  if (msg.version !== 1) return warn("invoice-changed: unknown version, skipped");
  if (msg.kind !== "issued") return;
  await recordSignal(msg.tenantId, "invoice", msg.invoiceId, new Date(msg.occurredAt));
}

export const _activationAthletes = new Subscription(
  athleteRegistered,
  "tenancy-trial-activation-athletes",
  {
    handler: onAthleteRegistered,
  },
);

export const _activationSessions = new Subscription(
  sessionChanged,
  "tenancy-trial-activation-sessions",
  {
    handler: onSessionChanged,
  },
);

export const _activationInvoices = new Subscription(
  invoiceChanged,
  "tenancy-trial-activation-invoices",
  {
    handler: onInvoiceChanged,
  },
);

/** GA4 Measurement Protocol target; `fetch` is injectable for tests. */
export interface Ga4Target {
  measurementId: string;
  apiSecret: string;
  fetch?: typeof fetch;
}

/** The MP request body for one activation (props sanitized by the analytics catalog). */
export function ga4Body(msg: TrialActivatedV1, row: ActivationRow): Record<string, unknown> {
  const { props } = sanitizeProps(ACADEMORIX_EVENTS.trial_activated, {
    plan: msg.plan,
    hours_to_activate: msg.hoursToActivate,
    utm_source: row.utm_source ?? undefined,
    utm_medium: row.utm_medium ?? undefined,
    utm_campaign: row.utm_campaign ?? undefined,
    utm_content: row.utm_content ?? undefined,
    utm_term: row.utm_term ?? undefined,
  });
  return {
    // shortcut: no stored GA client id (cookie missing) → a fresh one; the event still carries utm_*.
    client_id:
      row.ga_client_id ?? `${Math.floor(Math.random() * 2 ** 31)}.${Math.floor(Date.now() / 1000)}`,
    timestamp_micros: new Date(msg.activatedAt).getTime() * 1000,
    non_personalized_ads: true,
    // The console grants analytics_storage only; ad signals stay denied (runbook, Consent Mode).
    consent: { ad_user_data: "DENIED", ad_personalization: "DENIED" },
    events: [{ name: "trial_activated", params: props }],
  };
}

/**
 * `tenancy.trial-activated` → GA4, once, only with the founder's analytics consent. `target`
 * defaults to this environment's measurement id + `GA4MeasurementApiSecret`; either unset →
 * a warning and nothing is sent (no failure, nothing claimed, so a later redelivery can send).
 */
export async function sendTrialActivatedToGa4(
  msg: TrialActivatedV1,
  target: Ga4Target | null = configuredTarget(),
): Promise<"sent" | "no_consent" | "not_configured" | "already_sent"> {
  const orm = await getOrm();
  const row = await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
    const [r] = await em.execute<ActivationRow[]>(`SELECT * FROM trial_activations`);
    return r ?? null;
  });
  if (!row?.analytics_consent) return "no_consent";
  if (row.analytics_sent_at) return "already_sent";
  if (!target) {
    warn("trial_activated: GA4 measurement id or GA4MeasurementApiSecret unset, not sent", {
      tenantId: msg.tenantId,
    });
    return "not_configured";
  }
  const claimed = await withTenant(orm, { tenantID: msg.tenantId }, (em) =>
    em.execute<{ n: number }[]>(
      `UPDATE trial_activations SET analytics_sent_at = now()
        WHERE analytics_sent_at IS NULL RETURNING 1 AS n`,
    ),
  );
  if (!claimed.length) return "already_sent";
  try {
    const url = `${MP_URL}?measurement_id=${encodeURIComponent(target.measurementId)}&api_secret=${encodeURIComponent(target.apiSecret)}`;
    const res = await (target.fetch ?? fetch)(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(ga4Body(msg, row)),
    });
    if (!res.ok) throw new Error(`GA4 Measurement Protocol answered ${res.status}`);
  } catch (e) {
    // Release the claim so the redelivery retries.
    await withTenant(orm, { tenantID: msg.tenantId }, (em) =>
      em.execute(`UPDATE trial_activations SET analytics_sent_at = NULL`),
    );
    throw e;
  }
  info("trial_activated sent to GA4", { tenantId: msg.tenantId });
  return "sent";
}

function configuredTarget(): Ga4Target | null {
  const measurementId = envConfig().ga4MeasurementId;
  const apiSecret = ga4MeasurementApiSecret();
  return measurementId && apiSecret ? { measurementId, apiSecret } : null;
}

export const _trialActivatedGa4 = new Subscription(trialActivated, "tenancy-trial-activated-ga4", {
  handler: async (msg) => {
    await sendTrialActivatedToGa4(msg);
  },
});
