import { renderEmail, type AssistantAnswerEmailProps } from "@academorix/emails";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { notifications } from "~encore/clients";

import { envConfig } from "../../../../../../../platform/service-kit/env-config";
import { assertFakesAllowed } from "../../../../../../../platform/service-kit/provider-mode";
import { assistantApprovalDecided } from "../approvals/events";
import { emailInbound } from "../../../../infra/cache";
import { runChannelMessage, type ChannelPorts } from "./brain";
import {
  emailAdapter,
  emailReadOnlyCaller,
  handleEmailDecision,
  handleEmailInbound,
  type EmailDecisionDeps,
  type EmailInboundDeps,
  type EmailInboundOutcome,
} from "./email-rule";
import { channelLinkPorts, resolveLinkedSender } from "./link";
import { logTurn } from "./turn-log";

/*
 * ACA-2738 — the email channel's Encore side; the rules are channels/email-rule.ts.
 *
 *   POST /internal/assistant/channels/email/inbound   INTERNAL (notifications' SES webhook → us).
 *                                                     One SES "Received" notification, already
 *                                                     SNS-verified there (signature, certificate host,
 *                                                     the configured inbound topic), through the rules:
 *                                                     the assistant's address, SPF + DKIM + DMARC,
 *                                                     one human sender, fresh and once, then the brain
 *                                                     (`runChannelMessage`) with the shared linking
 *                                                     ports, and one reply email.
 *   subscription `assistant-approval-decided`         ACA-2738: a decision published for email
 *                                                     resumes nothing (refused, nothing sent).
 *
 * Configuration, not a secret: `email.assistantInbound` (lib/env-config.ts: the address people write
 * to and the SNS topic SES's receipt rule publishes to; "" = off, the owner sets them per environment
 * once SES receiving is set up, apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md). Replies go through
 * notifications (`sendTransactionalEmail`, Resend or SES as `email.provider` says) with the
 * assistant's address as Reply-To.
 *
 * ACA-2738, email is strict (CTO ruling 4, 30 Nov): the linked person is read-only here
 * (`emailReadOnlyCaller`: no write session, no press, no approval controls), every email turn is
 * untrusted (no write tool is offered), an approval says to approve in the app, and no link in an
 * email approves, changes or cancels anything (approvals/redeem.ts, approvals/api.ts).
 *
 * The academy's switch is `ai.channels.email` (OFF in production), read by THE gate for the linked
 * person's academy; this file reads no tenant, no academy and no person: the link does. An address
 * is never kept (the `assistant/email-reply` keyspace is no longer written), logged, audited or
 * stored. Never logs an address, a subject, a body or a message id.
 */

/** Sends one reply email (live: notifications; tests: `fakeAssistantMailer`). */
export interface AssistantMailer {
  send(to: string, email: AssistantAnswerEmailProps, idempotencyKey: string): Promise<boolean>;
}

interface EmailTestSetup {
  address: string | null;
  mailer: AssistantMailer;
}

let testSetup: EmailTestSetup | undefined;
/** Tests only: the inbound address and a fake sender, or undefined to restore. */
export function setEmailForTests(s: EmailTestSetup | undefined): void {
  if (s !== undefined) assertFakesAllowed("setEmailForTests");
  testSetup = s;
}

/** The assistant's inbound address here, or null when the email channel isn't set up. */
function address(): string | null {
  if (testSetup) return testSetup.address;
  const a = envConfig().email.assistantInbound.address.trim();
  return a || null;
}

/** Replies through notifications' transactional email, the assistant's address as Reply-To. */
const liveMailer: AssistantMailer = {
  async send(to, email, idempotencyKey) {
    const r = await renderEmail("assistant-answer", email);
    const replyTo = address();
    const res = await notifications.sendTransactionalEmail({
      to,
      subject: r.subject,
      html: r.html,
      text: r.text,
      idempotencyKey,
      ...(replyTo ? { replyTo } : {}),
    });
    return res.status === "sent";
  },
};

const mailer = (): AssistantMailer => testSetup?.mailer ?? liveMailer;

/** What an operator must set before the email channel works here (names only). */
export function emailMissing(): string[] {
  return address() ? [] : ["email.assistantInbound.address"];
}

/** The linking ports, the linked sender read-only on email (ACA-2738). */
function emailPorts(): ChannelPorts {
  const base = channelLinkPorts();
  return {
    ...base,
    resolve: async (channel, senderId) => {
      const p = await resolveLinkedSender(channel, senderId);
      return p ? emailReadOnlyCaller(p.caller) : null;
    },
  };
}

/** Record SES's message id once (two hours); false when it was already seen. */
async function firstSighting(messageId: string): Promise<boolean> {
  return (await emailInbound.increment({ message: messageId }, 1)) === 1;
}

/** The inbound handler's dependencies (exported for the Encore tests). */
export const emailInboundDeps: EmailInboundDeps = {
  address,
  firstSighting,
  now: () => Date.now(),
  run: (email) => runChannelMessage(emailAdapter, email, emailPorts()),
  send: (to, email, key) => mailer().send(to, email, key),
  openUrl: () => envConfig().consoleUrl,
};

/** The decision handler's dependencies (exported for the Encore tests). */
export const emailDecisionDeps: EmailDecisionDeps = {
  record: logTurn,
};

export interface AssistantEmailInbound {
  /** SES's notification, as SNS delivered it (the message body, JSON). */
  message: string;
}

export interface AssistantEmailInboundResult {
  outcome: EmailInboundOutcome | "failed";
}

/**
 * `POST /internal/assistant/channels/email/inbound` — INTERNAL: notifications' SES webhook hands one
 * verified "Received" notification here. Answers the outcome word only (never an address or text).
 */
export const receiveAssistantEmail = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/assistant/channels/email/inbound",
    sensitive: true,
  },
  async (req: AssistantEmailInbound): Promise<AssistantEmailInboundResult> => {
    try {
      const r = await handleEmailInbound(emailInboundDeps, {
        message: typeof req.message === "string" ? req.message : "",
      });
      return { outcome: r.outcome };
    } catch (e) {
      warn("assistant email failed", { error: e instanceof Error ? e.name : "unknown" });
      return { outcome: "failed" };
    }
  },
);

/** ACA-2738: a decision published for email resumes nothing (refused, nothing sent). */
export const _emailDecisions = new Subscription(
  assistantApprovalDecided,
  "assistant-email-decisions",
  {
    handler: async (e) => {
      if (e.channel !== "email") return;
      try {
        await handleEmailDecision(emailDecisionDeps, e);
        warn("assistant email decision refused", { outcome: "refused" });
      } catch (err) {
        warn("assistant email decision failed", {
          error: err instanceof Error ? err.name : "unknown",
        });
      }
    },
  },
);
