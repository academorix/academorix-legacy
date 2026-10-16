import { createHash } from "node:crypto";

import { assertFakesAllowed, onRestore } from "../../../lib/fakes";
import type { SendOutcome } from "../channels";
import { recordOutboxQuietly } from "../test-outbox";

/*
 * The email (Resend) and push (Expo) transports behind `sendEmail` / `sendPush`
 * (docs/plans/provider-fakes.md): an override seam for `encore test` (`fakeEmail()` /
 * `fakePush()`), and the `fake` transports of a PR preview, which reach no provider and write
 * what they "send" to the recorded inbox (test-outbox.ts). The overrides refuse outside
 * `encore test` and previews.
 */

export interface EmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
  /** Display name shown before the address (marketing: the academy's from-name). */
  fromName?: string | null;
  replyTo?: string | null;
  /** Extra headers, e.g. `List-Unsubscribe` on marketing mail (spec 048). */
  headers?: Record<string, string>;
  /**
   * Resend tags, echoed back on its webhooks (`email-webhooks.ts`): `tenant` + `delivery` let a
   * delivered / opened / bounced event find its delivery row. Values: [A-Za-z0-9_-] only.
   */
  tags?: Record<string, string>;
}

export interface PushInput {
  tokens: string[];
  title: string;
  body: string;
  data: Record<string, string | number | boolean | null>;
}

export type PushOutcome = SendOutcome & { deadTokens: string[] };

export interface EmailTransport {
  send(input: EmailInput): Promise<SendOutcome>;
}
export interface PushTransport {
  send(input: PushInput): Promise<PushOutcome>;
}

let emailOverride: EmailTransport | null = null;
let pushOverride: PushTransport | null = null;

export function overrideEmailTransport(t: EmailTransport) {
  assertFakesAllowed("overrideEmailTransport");
  emailOverride = t;
  onRestore(restoreTransports);
}

export function overridePushTransport(t: PushTransport) {
  assertFakesAllowed("overridePushTransport");
  pushOverride = t;
  onRestore(restoreTransports);
}

export function restoreTransports() {
  emailOverride = null;
  pushOverride = null;
}

export const currentEmailOverride = () => emailOverride;
export const currentPushOverride = () => pushOverride;

const short = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);

/** A public tenant id out of Resend tags / WhatsApp callback data, else null (no academy yet). */
export const tenantOf = (v: string | null | undefined): string | null => {
  const head = v?.split(":")[0];
  return head?.startsWith("ten_") ? head : null;
};

/** The preview's `fake` email provider: records to the inbox, answers `sent`. */
export const previewEmail: EmailTransport = {
  async send(i) {
    const providerRef = `preview_email_${short(i.idempotencyKey)}`;
    await recordOutboxQuietly({
      tenantId: tenantOf(i.tags?.tenant),
      channel: "email",
      provider: "resend",
      to: i.to,
      subject: i.subject,
      body: i.text,
      metadata: { providerRef, idempotencyKey: i.idempotencyKey, replyTo: i.replyTo ?? null },
    });
    return { status: "sent", providerRef };
  },
};

/** The preview's `fake` push provider: records to the inbox, answers `sent`. */
export const previewPush: PushTransport = {
  async send(i) {
    await recordOutboxQuietly({
      tenantId: null,
      channel: "push",
      provider: "expo",
      to: `${i.tokens.length} device${i.tokens.length === 1 ? "" : "s"}`,
      subject: i.title,
      body: i.body,
      metadata: { devices: i.tokens.length },
    });
    return {
      status: "sent",
      providerRef: `preview_push_${short(i.tokens.join())}`,
      deadTokens: [],
    };
  },
};
