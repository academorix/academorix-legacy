import { renderEmail, type AssistantAnswerEmailProps } from "@academorix/emails";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { notifications } from "~encore/clients";

import { envConfig } from "../../../lib/env-config";
import { assertFakesAllowed } from "../../../lib/provider-mode";
import { assistantApprovalDecided } from "../approvals/events";
import { approvalWords } from "../approvals/words";
import { emailInbound, emailReplies } from "../cache";
import { pendingApprovalOf } from "../chat-agent";
import { runChannelMessage, type ChannelPorts, type ControlPorts } from "./brain";
import {
  emailAdapter,
  handleEmailDecision,
  handleEmailInbound,
  type EmailDecisionDeps,
  type EmailInboundDeps,
  type EmailInboundOutcome,
  type EmailPerson,
} from "./email-rule";
import { channelLinkPorts, resolveLinkedSender, type LinkedSender } from "./link";
import { linkedControls } from "./ports";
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
 *   subscription `assistant-approval-decided`         a press on the signed-in page for a question
 *                                                     asked by email: resume it as the linked person
 *                                                     and mail the outcome back.
 *
 * Configuration, not a secret: `email.assistantInbound` (lib/env-config.ts: the address people write
 * to and the SNS topic SES's receipt rule publishes to; "" = off, the owner sets them per environment
 * once SES receiving is set up, docs/runbooks/integrations-and-secrets.md). Replies go through
 * notifications (`sendTransactionalEmail`, Resend or SES as `email.provider` says) with the
 * assistant's address as Reply-To. The approval links' key is the existing `AssistantApprovalLinkKey`
 * (approvals/store.ts); unset, an approval says to approve in the app.
 *
 * The academy's switch is `ai.channels.email` (OFF in production), read by THE gate for the linked
 * person's academy; this file reads no tenant, no academy and no person: the link does. The address
 * is held only while a question waits on an emailed approval (`assistant/email-reply`, the paused
 * question's 15 minutes, taken once), so the decision can be mailed back; never logged, audited or
 * stored anywhere else. Never logs an address, a subject, a body or a message id.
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

/**
 * The approval controls for an email-linked person: the ACA-2724 signed links to the signed-in page
 * on the console, and the address kept for the decision (taken once when the page is pressed).
 * When the address can't be kept the approval says to approve in the app.
 */
function emailControls(p: LinkedSender, to: string): ControlPorts {
  const inner = linkedControls("email", p.auth, { emailBase: envConfig().consoleUrl });
  return {
    ...inner,
    issue: async (req, senderId, locale) => {
      const issued = await inner.issue(req, senderId, locale);
      if (issued.kind !== "controls") return issued;
      const kept = await emailReplies
        .set({ tenant: p.tenantId, user: p.userId, turn: req.turnId }, { address: to, locale })
        .then(
          () => true,
          () => false,
        );
      return kept
        ? issued
        : { kind: "in_app", text: approvalWords(locale).inApp, reason: "no_link" };
    },
  };
}

/** The linking ports with the email approval controls for a linked sender. */
function emailPorts(): ChannelPorts {
  const base = channelLinkPorts();
  return {
    ...base,
    resolve: async (channel, senderId) => {
      const p = await resolveLinkedSender(channel, senderId);
      return p ? { ...p.caller, controls: emailControls(p, senderId) } : null;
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

/** The linked person for an address, with the email controls and their paused question's token. */
async function emailPerson(to: string): Promise<EmailPerson | null> {
  const p = await resolveLinkedSender("email", to);
  if (!p) return null;
  return {
    tenantId: p.tenantId,
    userId: p.userId,
    caller: { ...p.caller, controls: emailControls(p, to) },
    pendingToken: async (turnId) => (await pendingApprovalOf(p.auth, turnId))?.token ?? null,
  };
}

/** The decision handler's dependencies (exported for the Encore tests). */
export const emailDecisionDeps: EmailDecisionDeps = {
  takeReplyTo: async (d) =>
    (await emailReplies
      .getAndDelete({ tenant: d.tenantId, user: d.userId, turn: d.turnId })
      .catch(() => undefined)) ?? null,
  person: emailPerson,
  send: (to, email, key) => mailer().send(to, email, key),
  openUrl: () => envConfig().consoleUrl,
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

/** A press on the signed-in page for a question asked by email: resume it, mail the outcome. */
export const _emailDecisions = new Subscription(
  assistantApprovalDecided,
  "assistant-email-decisions",
  {
    handler: async (e) => {
      if (e.channel !== "email") return;
      try {
        await handleEmailDecision(emailDecisionDeps, e);
      } catch (err) {
        warn("assistant email decision failed", {
          error: err instanceof Error ? err.name : "unknown",
        });
      }
    },
  },
);
