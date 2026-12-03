import { createHash } from "node:crypto";

import { ACTIVE_REGION_UNKNOWN } from "@academorix/domain";

import { appMeta } from "encore.dev";
import { readAppSecret } from "#lib/secrets";
import { error, info } from "encore.dev/log";

import { envConfig, type EnvConfig } from "#lib/env-config";
import { assertFakesAllowed, fakeProviders } from "#lib/provider-mode";
import {
  fromWithName,
  type EmailInput,
  type SendOutcome,
} from "../../providers/functions/email.function";
import { resendEmail } from "../../providers/functions/resend.function";
import { sesEmail } from "../../providers/services/ses.service";
import { pushRecipient } from "../../providers/functions/preview.function";
import {
  expoOutcome,
  expoRequestOutcomes,
  packExpoRequests,
  type ExpoTicket,
  type PushOutcome,
} from "../actions/push-batch";
import { outboxTenant, recordOutbox } from "./test-outbox.service";
import { isWebPushToken, parseWebPushToken, sendWebPush } from "../functions/web-push.function";
import { isDemoWorldAddress } from "#lib/seed/demo-accounts";
import { demoAddressesSuppressed } from "#lib/seed/policy";
import {
  expoAccessToken,
  resendApiKey,
  sesAccessKeyId,
  sesSecretAccessKey,
  webPushVapidPrivateKey,
} from "../../../infra/secrets";

/*
 * Channel adapters. Each returns sent / failed / bounced / skipped — never throws for a provider
 * error, never logs an address, a token or a key (errors are redacted to a code).
 *
 * Email goes through the email port (`providers/email.ts`): Resend or Amazon SES, chosen by
 * `envConfig().email.provider` (default `resend`; apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md,
 * "Amazon SES"). Never a silent fallback from one to the other.
 *
 * Secrets (names only — a human sets each value per environment):
 *   SesAccessKeyId, SesSecretAccessKey  email via Amazon SES when `email.provider` is `ses`. Empty
 *                    = SES off: the same missing-credentials outcome as a missing Resend key.
 *   ResendApiKey     email via Resend. Missing ⇒ local dev hands it to Mailpit (localhost:8025)
 *                    and `encore test` marks it `skipped`; in any cloud environment a missing key
 *                    is an outage: `log.error` (the alert) and the delivery `failed: not configured`
 *                    (retried on the normal policy, so it goes out once a human sets the key).
 *   ExpoAccessToken  optional: Expo push with "enhanced security"; push works without it.
 *   WebPushVapidPrivateKey  browser push to the console PWA (web-push.ts). Missing ⇒ web devices
 *                    are `skipped: web push not configured`; Expo devices are unaffected.
 * In `encore test` push is simulated (no network); email is skipped (no key).
 */

const isTest = () => appMeta().environment.type === "test";

export type { EmailInput, SendOutcome } from "../../providers/functions/email.function";
export { fromWithName };

const redact = (s: string) => `…${createHash("sha256").update(s).digest("hex").slice(0, 8)}`;

type EmailSender = (input: EmailInput) => Promise<SendOutcome>;
let emailOverride: EmailSender | null = null;

/**
 * The test seam (provider-fakes brief): `fakeEmail()` records instead of calling Resend. Refuses
 * outside `encore test` and previews.
 */
export function overrideEmailSender(impl: EmailSender | null) {
  if (impl) assertFakesAllowed("overrideEmailSender");
  emailOverride = impl;
}

/**
 * A preview's fake Resend (services/platform/service-kit/provider-mode.ts): the email is stored in the recorded
 * inbox under its academy (the `tenant` tag every pipeline email carries; none for account
 * emails) and its inbox id is the provider ref, so a replayed Resend event finds the delivery.
 */
async function recordEmail(input: EmailInput): Promise<SendOutcome> {
  try {
    const id = await recordOutbox(outboxTenant(input.tags?.tenant), {
      provider: envConfig().email.provider,
      channel: "email",
      recipient: input.to,
      body: input.text,
      metadata: {
        subject: input.subject,
        fromName: input.fromName ?? null,
        sender: input.sender ?? null,
        idempotencyKey: input.idempotencyKey,
        attachments: input.attachments?.length ?? 0,
      },
    });
    return { status: "sent", providerRef: id };
  } catch {
    // Like a provider outage: retried on the normal policy, never thrown at the caller.
    return { status: "failed", error: "outbox:unavailable" };
  }
}

/** The secrets an email provider needs, as read (undefined = unset). */
export interface EmailSecrets {
  resendApiKey?: string;
  sesAccessKeyId?: string;
  sesSecretAccessKey?: string;
}

/**
 * Which provider sends, from configuration alone (`email.provider`), and with what. `missing`
 * names the unset secret(s) when that provider is off. No provider is ever chosen for another.
 */
export function emailRoute(
  cfg: EnvConfig["email"],
  secrets: EmailSecrets,
): {
  provider: "resend" | "ses";
  missing: string | null;
  send: (i: EmailInput) => Promise<SendOutcome>;
} {
  if (cfg.provider === "ses") {
    const { sesAccessKeyId: accessKeyId, sesSecretAccessKey: secretAccessKey } = secrets;
    return {
      provider: "ses",
      missing: accessKeyId && secretAccessKey ? null : "SesAccessKeyId or SesSecretAccessKey",
      send: (i) =>
        sesEmail.send(i, {
          accessKeyId: accessKeyId ?? "",
          secretAccessKey: secretAccessKey ?? "",
          region: cfg.ses.region,
          configurationSet: cfg.ses.configurationSet,
        }),
    };
  }
  return {
    provider: "resend",
    missing: secrets.resendApiKey ? null : "ResendApiKey",
    send: (i) => resendEmail.send(i, { apiKey: secrets.resendApiKey ?? "" }),
  };
}

/** The runbook seeds a not-yet-used secret with the word `off` (Encore needs a value); it means unset. */
const offIsUnset = (v: string | undefined) => (v === "off" ? undefined : v);

export async function sendEmail(input: EmailInput): Promise<SendOutcome> {
  if (emailOverride) return emailOverride(input);
  if (fakeProviders()) return recordEmail(input);
  const cfg = envConfig();
  // ACA-3982: no known region here (a self-host without its host region) = no email, never a default.
  if (cfg.activeRegion === null) return regionUnknownOutcome();
  const route = emailRoute(cfg.email, {
    resendApiKey: readAppSecret(resendApiKey),
    sesAccessKeyId: offIsUnset(readAppSecret(sesAccessKeyId)),
    sesSecretAccessKey: offIsUnset(readAppSecret(sesSecretAccessKey)),
  });
  if (route.missing) {
    // Local dev without a key: hand the email to the Mailpit container instead, so it can be
    // read at http://localhost:8025 (never in `encore test`, never in a cloud environment).
    const local = await sendToMailpit(input);
    if (local) return local;
    return missingKeyOutcome(appMeta().environment, input.subject, redact(input.to), route.missing);
  }
  // The demo world (local, development, staging — owner decision 2026-10-04) uses fictional
  // addresses: never hand those to the real provider. Production holds only the App Store
  // review academy, whose people (other than its two sign-in accounts) are at review.example.com.
  if (demoAddressesSuppressed(appMeta().environment) && isDemoWorldAddress(input.to)) {
    info("email not sent: demo-world address", {
      to: redact(input.to),
      subject: input.subject,
    });
    return { status: "skipped", error: "demo-world address" };
  }
  return route.send(input);
}

/**
 * ACA-3982, fail closed: a self-hosted cell whose host region (`ACADEMORIX_SELFHOST_REGION`) is unset
 * or not a region the model knows sends NO email, by any provider: `failed` with the coded reason
 * `region_unknown`, and one `log.error` (alerting watches error logs; no address, no subject in it).
 * Never a send from a default region. Exported for tests.
 */
export function regionUnknownOutcome(): SendOutcome {
  error(
    "email not sent: this cell's region is unknown (ACADEMORIX_SELFHOST_REGION unset or not a known region)",
    { code: ACTIVE_REGION_UNKNOWN },
  );
  return { status: "failed", error: ACTIVE_REGION_UNKNOWN };
}

/**
 * No `ResendApiKey`: on a developer's machine or in `encore test` the email is `skipped` (logged,
 * redacted); in a cloud environment it is an outage — `log.error` (alerting watches error logs)
 * and `failed`, so the delivery log shows "not configured" and the retry policy sends it once a
 * human sets the key. Exported for tests (they run without the key).
 */
export function missingKeyOutcome(
  env: { type: string; cloud: string },
  subject: string,
  to: string,
  secretName = "ResendApiKey",
): SendOutcome {
  if (env.cloud === "local" || env.type === "test") {
    info(`email not sent: ${secretName} is not set`, { to, subject });
    return { status: "skipped", error: "email provider not configured" };
  }
  error(`email not sent: ${secretName} is not set in this environment`, { to, subject });
  return { status: "failed", error: `not configured: ${secretName} is not set` };
}

/**
 * Local development only: Mailpit's HTTP send API (the `academorix-mailpit` container; override
 * the base with MAILPIT_URL). Returns null — fall through to "skipped" — when not on Encore's
 * local cloud, inside `encore test`, or when Mailpit isn't running.
 */
async function sendToMailpit(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<SendOutcome | null> {
  const env = appMeta().environment;
  if (env.cloud !== "local" || env.type === "test") return null;
  const base = (process.env.MAILPIT_URL || "http://localhost:8025").replace(/\/$/, "");
  try {
    const r = await fetch(`${base}/api/v1/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(3000),
      body: JSON.stringify({
        From: { Email: envConfig().email.from.account, Name: "Academorix" },
        To: [{ Email: input.to }],
        Subject: input.subject,
        HTML: input.html,
        Text: input.text,
      }),
    });
    const body = (await r.json().catch(() => ({}))) as { ID?: string };
    if (!r.ok || !body.ID) return null;
    info("email delivered to local Mailpit (no ResendApiKey)", { subject: input.subject });
    return { status: "sent", providerRef: `mailpit:${body.ID}` };
  } catch {
    return null;
  }
}

type PushInput = {
  tokens: string[];
  title: string;
  body: string;
  data: Record<string, string | number | boolean | null>;
  /** Spec 057 V.18: the academy (short) name, only for a member of 2+ academies; null = none. */
  academyLabel?: string | null;
  /** Token → device platform ("ios" | "android" | "web"); needed only with `academyLabel`. */
  platforms?: Record<string, string>;
  /** Whose push this is: a preview files it in that academy's recorded inbox under the user. */
  inbox?: { tenantId: string; userId: string };
  /**
   * One key per recipient × channel (the delivery id; the same on the reaper's one re-send of an
   * emergency push, ACA-2242). Expo and Web Push take no idempotency key, so it travels in the
   * message data as `deliveryId` (a repeat is recognisable on the device) and in a preview's record.
   */
  idempotencyKey?: string;
};

/**
 * Spec 057 V.18: iOS shows the academy in the subtitle; Android and the browser get the title
 * prefixed "<Short name> · ". No label = the title as written.
 */
export function brandPush(
  title: string,
  label: string | null | undefined,
  platform: string | undefined,
): { title: string; subtitle?: string } {
  const name = label?.trim();
  if (!name) return { title };
  if (platform === "ios") return { title, subtitle: name };
  return { title: `${name} · ${title}` };
}
/** A push with no working device for the recipient (a skipped row's `last_error`, ACA-2251). */
export const NO_PUSH_DEVICE = "no registered device";

/** Push to every device of a recipient: Expo tokens via Expo, browser subscriptions via Web Push. */
export async function sendPush(input: PushInput): Promise<PushOutcome> {
  if (input.tokens.length === 0)
    return { status: "skipped", error: NO_PUSH_DEVICE, deadTokens: [] };
  if (fakeProviders()) {
    // A preview records the push (title + body) instead of reaching Expo or a browser.
    try {
      const id = await recordOutbox(outboxTenant(input.inbox?.tenantId), {
        provider: "expo",
        channel: "push",
        recipient: input.inbox?.userId ?? pushRecipient(input.tokens),
        body: `${input.title}\n${input.body}`,
        metadata: {
          devices: input.tokens.length,
          academyLabel: input.academyLabel ?? null,
          idempotencyKey: input.idempotencyKey ?? null,
        },
      });
      return { status: "sent", providerRef: id, deadTokens: [] };
    } catch {
      return { status: "failed", error: "outbox:unavailable", deadTokens: [] };
    }
  }
  if (isTest())
    return {
      status: "sent",
      providerRef: `expo_fake_${createHash("sha256").update(input.tokens.join()).digest("hex").slice(0, 12)}`,
      deadTokens: [],
    };
  const web = input.tokens.filter(isWebPushToken);
  const expo = input.tokens.filter((t) => !isWebPushToken(t));
  const outs = await Promise.all([
    ...(expo.length ? [sendExpoPush({ ...input, tokens: expo })] : []),
    ...(web.length ? [sendBrowserPush({ ...input, tokens: web })] : []),
  ]);
  return mergePushOutcomes(outs);
}

/** One outcome for a recipient: sent if any channel sent, bounced if every one bounced. */
export function mergePushOutcomes(outs: PushOutcome[]): PushOutcome {
  const deadTokens = outs.flatMap((o) => o.deadTokens);
  const sent = outs.find((o) => o.status === "sent");
  if (sent) return { ...sent, deadTokens };
  const first = outs.find((o) => o.status !== "bounced") ?? outs[0]!;
  return { ...first, deadTokens } as PushOutcome;
}

async function sendBrowserPush(input: PushInput): Promise<PushOutcome> {
  const key = readAppSecret(webPushVapidPrivateKey);
  if (!key) return { status: "skipped", error: "web push not configured", deadTokens: [] };
  const payload = {
    title: brandPush(input.title, input.academyLabel, "web").title,
    body: input.body,
    data: input.data,
  };
  const dead: string[] = [];
  let sent = 0;
  let lastError = "webpush:invalid_subscription";
  for (const token of input.tokens) {
    const sub = parseWebPushToken(token);
    if (!sub) {
      dead.push(token);
      continue;
    }
    try {
      const r = await sendWebPush(sub, payload, key, `mailto:${envConfig().email.from.account}`);
      if (r.result === "sent") sent += 1;
      else if (r.result === "gone") dead.push(token);
      else lastError = `webpush:http_${r.status}`;
    } catch {
      lastError = "webpush:network";
    }
  }
  if (sent > 0) return { status: "sent", providerRef: `webpush:${sent}`, deadTokens: dead };
  if (dead.length === input.tokens.length)
    return { status: "bounced", error: "webpush:gone", deadTokens: dead };
  return { status: "failed", error: lastError, deadTokens: dead };
}

/** Expo's message for one device of one push input. */
const expoMessage = (input: PushInput, to: string) => ({
  to,
  ...brandPush(input.title, input.academyLabel, input.platforms?.[to]),
  body: input.body,
  data: input.idempotencyKey ? { ...input.data, deliveryId: input.idempotencyKey } : input.data,
  sound: "default",
});

/**
 * One Expo request carrying every message of these inputs, in order; the tickets answer them one
 * by one (null: no ticket array, the request was refused or failed as a whole). Throws on a
 * network failure.
 */
async function postExpo(
  inputs: readonly PushInput[],
): Promise<{ httpStatus: number; tickets: ExpoTicket[] | null }> {
  const token = readAppSecret(expoAccessToken);
  const r = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(
      inputs.flatMap((input) => input.tokens.map((to) => expoMessage(input, to))),
    ),
  });
  const json = (await r.json().catch(() => ({}))) as { data?: ExpoTicket[] };
  return { httpStatus: r.status, tickets: Array.isArray(json.data) ? json.data : null };
}

async function sendExpoPush(input: PushInput): Promise<PushOutcome> {
  try {
    const answer = await postExpo([input]);
    return expoOutcome(input.tokens, answer.tickets ?? [], answer.httpStatus);
  } catch {
    return { status: "failed", error: "expo:network", deadTokens: [] };
  }
}

/**
 * Several recipients' Expo messages in requests of at most 100 (ACA-2249, w2), each recipient's
 * outcome mapped from its own tickets (`expoOutcome`, the same mapping as one request each). A
 * request Expo refused as a whole before sending anything (tokens of two Expo projects, say) is
 * sent again one recipient a request; a network failure fails that request's recipients, as it
 * failed one push before.
 */
async function sendExpoBatch(inputs: readonly PushInput[]): Promise<PushOutcome[]> {
  const out: PushOutcome[] = Array.from({ length: inputs.length });
  const requests = packExpoRequests(inputs.map((i) => i.tokens.length));
  await Promise.all(
    requests.map(async (indices) => {
      const part = indices.map((i) => inputs[i]!);
      let outs: PushOutcome[] | null;
      try {
        outs = expoRequestOutcomes(part, await postExpo(part));
      } catch {
        outs = part.map(() => ({ status: "failed", error: "expo:network", deadTokens: [] }));
      }
      outs ??= await Promise.all(part.map(sendExpoPush));
      indices.forEach((i, k) => (out[i] = outs[k]!));
    }),
  );
  return out;
}

/**
 * `sendPush` for several recipients at once (ACA-2249, w2: the grouped push send, core.ts
 * `sendPushGroup`): their Expo messages go in requests of up to 100, their browser subscriptions as
 * `sendPush` sends them; one outcome per input, in order, each the outcome `sendPush` gives that
 * input alone (sent only when its own message was accepted). Previews and `encore test` answer
 * each input exactly as `sendPush` does.
 */
export async function sendPushBatch(inputs: readonly PushInput[]): Promise<PushOutcome[]> {
  if (fakeProviders() || isTest()) {
    const outs: PushOutcome[] = [];
    for (const input of inputs) outs.push(await sendPush(input));
    return outs;
  }
  const expo = inputs.map((i) => ({ ...i, tokens: i.tokens.filter((t) => !isWebPushToken(t)) }));
  const web = inputs.map((i) => ({ ...i, tokens: i.tokens.filter(isWebPushToken) }));
  const withExpo = expo.flatMap((i, k) => (i.tokens.length ? [k] : []));
  const withWeb = web.flatMap((i, k) => (i.tokens.length ? [k] : []));
  const [expoOuts, webOuts] = await Promise.all([
    sendExpoBatch(withExpo.map((k) => expo[k]!)),
    Promise.all(withWeb.map((k) => sendBrowserPush(web[k]!))),
  ]);
  const parts = inputs.map((): PushOutcome[] => []);
  withExpo.forEach((k, j) => parts[k]!.push(expoOuts[j]!));
  withWeb.forEach((k, j) => parts[k]!.push(webOuts[j]!));
  return inputs.map((input, k) =>
    input.tokens.length === 0
      ? { status: "skipped", error: NO_PUSH_DEVICE, deadTokens: [] }
      : mergePushOutcomes(parts[k]!),
  );
}
