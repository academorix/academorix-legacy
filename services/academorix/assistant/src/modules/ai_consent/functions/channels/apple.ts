import type { IncomingMessage } from "node:http";

import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { warn } from "encore.dev/log";

import {
  assertFakesAllowed,
  fakeProviders,
} from "../../../../../../../platform/service-kit/provider-mode";
import { presentSecret, readAppSecret } from "../../../../../../../platform/service-kit/secrets";
import { appleMessageIds } from "../../../../infra/cache";
import {
  APPLE_MAX_BODY,
  APPLE_SIGNATURE_HEADER,
  appleAdapter,
  appleMissingFrom,
  fakeAppleProvider,
  handleAppleWebhook,
  type AppleMessagesProvider,
  type AppleWebhookDeps,
} from "./apple-rule";
import { runChannelMessage } from "./brain";
import { channelLinkPorts } from "./link";

/*
 * ACA-2739 — the Apple Messages for Business channel's Encore side; the rules are
 * channels/apple-rule.ts.
 *
 *   POST /assistant/channels/apple/webhook   PUBLIC (the messaging service provider → us). Refused
 *                                            (401) unless the MSP's signature over the raw body
 *                                            verifies under the webhook secret; then one message
 *                                            through the brain (channels/brain.ts
 *                                            `runChannelMessage`) with the shared linking ports
 *                                            (channels/link.ts `channelLinkPorts`), and the replies
 *                                            back to the same conversation. Always 200 once
 *                                            authenticated, so the MSP never resends a turn.
 *
 * The MSP is not chosen yet (owner step ACA-2757, open), so there is no live provider here: the
 * channel answers only through a fake provider, in tests (`setAppleForTests`) and previews. Outside
 * those, the webhook processes nothing ("not_configured") whatever is set. The live client for the
 * chosen MSP is added with the choice, its credential a `secret()` name read only through
 * `readAppSecret()`, its value set by the owner; it is an Apple-approved MSP, never an unofficial
 * iMessage relay. The MSP is listed as a sub-processor before production
 * (apps/academorix/docs/src/internal/policies/sub-processors.md, DPIA R6).
 *
 * The webhook secret is an application secret (`AppleMessagesWebhookSecret`), read only through
 * `readAppSecret()` and set by the owner per environment once the MSP is chosen (names only, never
 * a value in the repo). Unset (empty, or the reserved "unset" while the feature is off, ACA-2736):
 * every request is refused. Under `encore test` it is never read.
 *
 * The academy's switch is `ai.channels.apple` (OFF in every environment), read by THE gate for the
 * linked person's academy; this file reads no tenant, no academy and no person: the link does.
 * Never logs Apple's opaque id, a message, an MSP id or a signature.
 */

const webhookSecret = secret("AppleMessagesWebhookSecret");

interface AppleTestSetup {
  secret: string | null;
  provider: AppleMessagesProvider | null;
}

let testSetup: AppleTestSetup | undefined;
/** Tests only: the webhook secret and a fake provider (`fakeAppleProvider`), or undefined to restore. */
export function setAppleForTests(s: AppleTestSetup | undefined): void {
  if (s !== undefined) assertFakesAllowed("setAppleForTests");
  testSetup = s;
}

/** A preview's provider sends nowhere (its webhook secret is still the environment's). */
const previewProvider = fakeAppleProvider();

function webhookSecretValue(): string | null {
  if (testSetup) return presentSecret(testSetup.secret) ?? null;
  return readAppSecret(webhookSecret) ?? null;
}

/** The provider: the test's, a preview's fake, or none until the owner chooses the MSP (ACA-2757). */
function provider(): AppleMessagesProvider | null {
  if (testSetup) return testSetup.provider;
  if (fakeProviders()) return previewProvider;
  return null;
}

/** What an operator must set (or choose) before the Apple channel works here (names only). */
export function appleMissing(): string[] {
  return appleMissingFrom({ webhookSecret: webhookSecretValue(), provider: provider() !== null });
}

/** Record a message id once (ten minutes); false when it was already seen. */
async function firstSighting(messageId: string): Promise<boolean> {
  const n = await appleMessageIds.increment({ message: messageId }, 1);
  return n === 1;
}

/** The webhook's dependencies (exported for the Encore tests). */
export const appleWebhookDeps: AppleWebhookDeps = {
  secret: webhookSecretValue,
  provider,
  firstSighting,
  now: () => Date.now(),
  run: (event) => runChannelMessage(appleAdapter, event, channelLinkPorts()),
};

/** The raw body, at most `APPLE_MAX_BODY` bytes plus one (a longer one is refused by the rules). */
async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = Buffer.isBuffer(c) ? c : Buffer.from(String(c));
    size += b.length;
    chunks.push(b);
    if (size > APPLE_MAX_BODY) break;
  }
  return Buffer.concat(chunks).toString("utf8");
}

const headerOf = (req: IncomingMessage, name: string): string | null => {
  const v = req.headers[name];
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
};

/** `POST /assistant/channels/apple/webhook` — PUBLIC (the MSP → us), signed raw body. */
export const appleWebhook = api.raw(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/assistant/channels/apple/webhook",
    sensitive: true,
  },
  async (req, resp) => {
    let status = 200;
    let body: string | null = null;
    try {
      body = await readBody(req);
    } catch {
      status = 400;
    }
    try {
      if (body !== null)
        status = (
          await handleAppleWebhook(appleWebhookDeps, {
            signature: headerOf(req, APPLE_SIGNATURE_HEADER),
            body,
          })
        ).status;
    } catch (e) {
      // Authenticated but failed part-way: answered 200 so the MSP does not resend the turn.
      warn("apple webhook failed", { error: e instanceof Error ? e.name : "unknown" });
    }
    resp.statusCode = status;
    resp.setHeader("content-type", "application/json");
    resp.end(status === 200 ? '{"ok":true}' : '{"ok":false}');
  },
);
