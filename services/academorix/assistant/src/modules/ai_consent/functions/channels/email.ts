import { renderEmail, type AssistantAnswerEmailProps } from "@academorix/emails";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { notifications } from "~encore/clients";

import { activeSelfHostRegion } from "../../../../../../../platform/service-kit/aws-runtime-credentials";
import { envConfig } from "../../../../../../../platform/service-kit/env-config";
import { assertFakesAllowed } from "../../../../../../../platform/service-kit/provider-mode";
import { assistantApprovalDecided } from "../approvals/events";
import { emailInbound } from "../../../../infra/cache";
import { runChannelMessage, type ChannelPorts } from "./brain";
import { dnsTxtLookup, type TxtLookup } from "./dmarc";
import {
  emailAdapter,
  emailReadOnlyCaller,
  handleEmailDecision,
  pollStoredEmails,
  type EmailDecisionDeps,
  type EmailInboundDeps,
  type MailPollDeps,
  type MailStore,
} from "./email-rule";
import { channelLinkPorts, resolveLinkedSender } from "./link";
import { s3MailStore } from "./mail-store";
import { logTurn } from "./turn-log";

/*
 * ACA-2738 — the email channel's Encore side; the rules are channels/email-rule.ts.
 *
 *   POST /internal/assistant/channels/email/poll       INTERNAL (the cron `assistant-email-inbound`,
 *                                                     every minute). ACA-3137: reads the emails SES
 *                                                     Mail Manager stored in the private bucket
 *                                                     (self-host region, channels/mail-store.ts), each
 *                                                     once, through the rules (the assistant's
 *                                                     address, SPF + DKIM + the in-app DMARC, one
 *                                                     human sender, fresh and once), then the brain
 *                                                     (`runChannelMessage`) with the shared linking
 *                                                     ports and one reply email; every object is
 *                                                     deleted after its parse.
 *   subscription `assistant-approval-decided`         ACA-2738: a decision published for email
 *                                                     resumes nothing (refused, nothing sent).
 *
 * Configuration, not a secret: `email.assistantInbound` (lib/env-config.ts: the address people write
 * to, the bucket NAME Mail Manager writes to and the rule's prefix; "" = off; the owner sets them
 * per environment once the self-host mail ingress is applied, infra/selfhost/RUNBOOK-PROD.md §11).
 * The SES receipt rule / SNS hand-over of ACA-2738 is removed (ACA-3137, CTO ruling 2 Dec: inbound
 * mail stays in the configured self-host region). Replies go through notifications (`sendTransactionalEmail`, Resend
 * or SES as `email.provider` says) with the assistant's address as Reply-To.
 *
 * Mail Manager vouches for SPF and DKIM only (email-rule.ts `mailManagerVerdicts`). DMARC is computed
 * here in the app (ACA-3137, CTO ruling 3 Dec): `dmarcLookup` wires channels/dmarc.ts `dnsTxtLookup`
 * (the host's resolvers, bounded), and any DNS error, timeout or missing record fails closed. No
 * paid scan add-on: attachments are never processed (counted only), which is the scan rule.
 *
 * ACA-2738, email is strict (CTO ruling 4, 30 Nov): the linked person is read-only here
 * (`emailReadOnlyCaller`: no write session, no press, no approval controls), every email turn is
 * untrusted (no write tool is offered), an approval says to approve in the app, and no link in an
 * email approves, changes or cancels anything (approvals/redeem.ts, approvals/api.ts).
 *
 * The academy's switch is `ai.channels.email` (OFF in production), read by THE gate for the linked
 * person's academy; this file reads no tenant, no academy and no person: the link does. An address
 * is never kept (the `assistant/email-reply` keyspace is no longer written), logged, audited or
 * stored. Never logs an address, a subject, a body, an object key or a message id.
 */

/** Sends one reply email (live: notifications; tests: `fakeAssistantMailer`). */
export interface AssistantMailer {
  send(to: string, email: AssistantAnswerEmailProps, idempotencyKey: string): Promise<boolean>;
}

interface EmailTestSetup {
  address: string | null;
  mailer: AssistantMailer;
  /** A fake bucket (and its prefix) for the poll; absent = off. */
  store?: { prefix: string; store: MailStore };
  /** ACA-3137: a fake DNS TXT lookup for the in-app DMARC; absent = no lookup (DMARC MISSING). */
  dmarcTxt?: TxtLookup;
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
  const missing: string[] = [];
  if (!address()) missing.push("email.assistantInbound.address");
  if (!prefix()) missing.push("email.assistantInbound.prefix");
  if (!store()) missing.push("email.assistantInbound.bucket");
  return missing;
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

/** Record the stored email's id once (two hours); false when it was already seen. */
async function firstSighting(messageId: string): Promise<boolean> {
  return (await emailInbound.increment({ message: messageId }, 1)) === 1;
}

let liveTxt: TxtLookup | undefined;
/** ACA-3137: the TXT lookup the in-app DMARC uses (tests: their fake, or none = MISSING). */
function dmarcLookup(): TxtLookup | null {
  if (testSetup) return testSetup.dmarcTxt ?? null;
  liveTxt ??= dnsTxtLookup();
  return liveTxt;
}

/** The inbound handler's dependencies (exported for the Encore tests). */
export const emailInboundDeps: EmailInboundDeps = {
  address,
  firstSighting,
  dmarcLookup,
  now: () => Date.now(),
  run: (email) => runChannelMessage(emailAdapter, email, emailPorts()),
  send: (to, email, key) => mailer().send(to, email, key),
  openUrl: () => envConfig().consoleUrl,
};

/** The decision handler's dependencies (exported for the Encore tests). */
export const emailDecisionDeps: EmailDecisionDeps = {
  record: logTurn,
};

/** The rule set's prefix here ("" = off). */
function prefix(): string {
  if (testSetup) return testSetup.store?.prefix ?? "";
  return envConfig().email.assistantInbound.prefix.trim();
}

/**
 * The inbound-mail bucket here, in the ACTIVE self-host region (ACA-3982 wave r3: the region model's
 * `activeCloudRegion` from `ACADEMORIX_SELFHOST_REGION`, `AWS_REGION` only as a check that must agree,
 * `activeSelfHostRegion`), or null when either isn't configured or the region is unknown (off, fail
 * closed; no region is assumed).
 */
function store(): MailStore | null {
  if (testSetup) return testSetup.store?.store ?? null;
  const bucket = envConfig().email.assistantInbound.bucket.trim();
  const region = activeSelfHostRegion(
    process.env as Record<string, string | undefined>,
    appMeta().environment.name,
  );
  return region && /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)
    ? s3MailStore({ bucket, region })
    : null;
}

/** The poll's dependencies (exported for the Encore tests). */
export const mailPollDeps: MailPollDeps = {
  prefix,
  store,
  inbound: emailInboundDeps,
  log: (event, fields) => warn(event, fields),
};

export interface AssistantEmailPollResult {
  /** Emails read (each deleted after its parse). */
  read: number;
  deleted: number;
}

/**
 * `POST /internal/assistant/channels/email/poll` — INTERNAL (the cron `assistant-email-inbound`):
 * one poll of the inbound-mail bucket. Answers counts only (never an address, a key or text).
 */
export const pollAssistantEmail = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/assistant/channels/email/poll",
    sensitive: true,
  },
  async (): Promise<AssistantEmailPollResult> => {
    try {
      const r = await pollStoredEmails(mailPollDeps);
      return { read: r.read, deleted: r.deleted };
    } catch (e) {
      warn("assistant email poll failed", { error: e instanceof Error ? e.name : "unknown" });
      return { read: 0, deleted: 0 };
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
