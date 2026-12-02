import { Topic } from "encore.dev/pubsub";

/*
 * notifications' events (spec 048).
 *
 * `delivery-updated` v1 — a delivery of a marketing notification changed status (attempted,
 * then provider webhooks: delivered / failed). marketing keeps campaign results from it, keyed
 * by `sendId` (the intent's `data.sendId`). Only intents that carry a `sendId` are published.
 * No address, number or body: ids, channel, status, provider facts.
 *
 * `inbound-keyword` v1 — a signed provider webhook carried an opt-out keyword (STOP, إيقاف …)
 * from a number this academy messaged (channel `sms`), or Resend reported a spam complaint on
 * a marketing email (channel `email`, keyword `complaint`). marketing appends an opt-out
 * (`keyword`) for the recipient (6.3, 6.4). The number / address never leaves notifications.
 */
export interface DeliveryUpdatedV1 {
  version: 1;
  tenantId: string;
  deliveryId: string;
  sendId: string;
  campaignId: string | null;
  recipientUserId: string;
  channel: string;
  status: "sent" | "delivered" | "failed" | "bounced" | "skipped" | "opened" | "clicked";
  error: string | null;
  provider: string | null;
  accountModel: string | null;
  units: number | null;
  occurredAt: string;
}

export const deliveryUpdated = new Topic<DeliveryUpdatedV1>("delivery-updated", {
  deliveryGuarantee: "at-least-once",
});

export interface InboundKeywordV1 {
  version: 1;
  /** `${provider}:${providerMessageId or hash}` — redelivery-safe. */
  dedupeKey: string;
  tenantId: string;
  recipientUserId: string;
  channel: "sms" | "email";
  keyword: string;
  occurredAt: string;
}

export const inboundKeyword = new Topic<InboundKeywordV1>("inbound-keyword", {
  deliveryGuarantee: "at-least-once",
});

/*
 * `whatsapp-inbound` v1 — a guardian or adult athlete replied on WhatsApp (backlog 13.6) to the
 * academy that last messaged their number. messaging appends it to that person's latest direct
 * thread. It carries the sender's own text (the one place a body rides an event: the reply has
 * nowhere else to go, and messaging is its evidence store); never a number or hash.
 */
export interface WhatsAppInboundV1 {
  version: 1;
  /** `whatsapp:${providerMessageId or hash}` — redelivery-safe. */
  dedupeKey: string;
  tenantId: string;
  senderUserId: string;
  text: string;
  occurredAt: string;
}

export const whatsappInbound = new Topic<WhatsAppInboundV1>("whatsapp-inbound", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `assistant-whatsapp-inbound` v1 — a person wrote to the Academorix Assistant's own WhatsApp
 * number (ACA-2733, whatsapp-interactive.ts), never the academy messaging number. Only the
 * assistant channel adapter (ACA-2735) subscribes; comms/messaging never does, so nothing here can
 * reach a staff-family thread, and nothing sent to the messaging number is ever published here.
 * Verified (signed webhook), once per Meta message id and fresh (five minutes); a plain message
 * from a phone that sent STOP to the assistant is never published.
 *
 * No academy and no user: the adapter names both from the channel link only (ACA-2718; AGENTS.md
 * rule 10), never from the number or the text. It carries the sender's number (E.164), because
 * the adapter links and answers by it, and the sender's own text; neither is ever logged.
 *
 * ACA-2734: a pressed reply button, a picked list row or a template's quick-reply button arrives
 * with `reply` (its reply id, `ax.…`, never a record id) and `contextMessageId` (the assistant's
 * message it answers); `text` is then the button's or row's title. Typed text never carries a
 * reply. Both are optional so a message published before them still reads.
 */
export interface AssistantWhatsAppReply {
  kind: "button_reply" | "list_reply" | "quick_reply";
  /** The reply id the assistant sent; the adapter maps it to the stored answer and re-checks it. */
  id: string;
  /** The words on the button or row. */
  title: string;
}

export interface AssistantWhatsAppInboundV1 {
  version: 1;
  /** `whatsapp-assistant:${providerMessageId}` — redelivery-safe. */
  dedupeKey: string;
  providerMessageId: string;
  /** The sender's WhatsApp number, E.164. */
  from: string;
  text: string;
  /** The message was exactly STOP or START (the messaging number's keywords): already applied to the assistant number. */
  control: "stop" | "start" | null;
  /** What the person pressed or picked; null for typed text (ACA-2734). */
  reply?: AssistantWhatsAppReply | null;
  /** The Meta id of the assistant's message this answers, when Meta names one (ACA-2734). */
  contextMessageId?: string | null;
  /** ACA-2735: Meta marked the message forwarded; the adapter offers that turn no write. */
  forwarded?: boolean;
  /** Meta's time for the message. */
  sentAt: string;
  receivedAt: string;
}

export const assistantWhatsAppInbound = new Topic<AssistantWhatsAppInboundV1>(
  "assistant-whatsapp-inbound",
  { deliveryGuarantee: "at-least-once" },
);

/*
 * `notifications-workflow-tick` — a poke for this service's workflow engine (BL 14.15,
 * workflows.ts): published after a run starts or a WhatsApp receipt completes a step, so the
 * next step runs now instead of at the next one-minute cron. No payload beyond the time;
 * a lost poke only delays the work to the cron.
 */
export interface WorkflowTickV1 {
  version: 1;
  at: string;
}

/** @internal-job — only notifications subscribes (jobs.ts). */
export const workflowTick = new Topic<WorkflowTickV1>("notifications-workflow-tick", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `background-job-resume` v1 (V2) — run a queued background job again as a new attempt: its
 * worker went silent (the jobs sweeper, `jobs.ts`) or the member pressed "Try again" (or, with
 * `discard`, "Discard": the stored input is deleted instead; ACA-2467). Each service that queues
 * jobs (`platform/service-kit/queued-jobs.ts`) subscribes and acts only on its own `service`: it reads the job's
 * stored input and starter from its database (`job_inputs`) and runs it as that member, carrying
 * on from the checkpoint the last attempt saved. Ids and counters only.
 */
export interface BackgroundJobResumeV1 {
  version: 1;
  tenantId: string;
  jobId: string;
  /** The Encore service that queued it (people, tenancy, iam, marketing, commerce, finance, reports). */
  service: string;
  /** The attempt to run; an older attempt still alive is fenced off by notifications. */
  attempt: number;
  /**
   * ACA-2467: the member discarded the failed job — the service deletes its stored input and
   * checkpoint and runs nothing. A producer from before this field ignores it, and the attempt it
   * carries is the failed one, so that producer's lease answers "already run" and nothing runs.
   */
  discard?: boolean;
}

export const backgroundJobResume = new Topic<BackgroundJobResumeV1>("background-job-resume", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `announcement-fanout` v1 (ACA-2120) — deliver one slice of an announcement's recipients in the
 * background. `POST /notifications/admin/announcements` (and the scheduled-announcement cron)
 * record the announcement with its resolved `recipient_ids`, publish one message per
 * 50 recipients (`ANNOUNCEMENT_FANOUT_BATCH`) and answer at once; the subscription
 * (`announcement-fanout.ts`) sends recipients `[from, to)` of that list. Ids and offsets only:
 * no title, body or recipient id rides the bus. Redelivery-safe: each recipient's inbox row is
 * keyed `announcement:<id>:<user>` and claimed before any channel is sent.
 */
export interface AnnouncementFanoutV1 {
  version: 1;
  tenantId: string;
  announcementId: string;
  /** Index into the announcement's `recipient_ids`, inclusive. */
  from: number;
  /** Index into the announcement's `recipient_ids`, exclusive. */
  to: number;
}

/** @internal-job — only notifications subscribes (announcement-fanout.ts). */
export const announcementFanout = new Topic<AnnouncementFanoutV1>("announcement-fanout", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `notification-dispatch` v1 (ACA-2242) — wake a dispatcher for one academy's due deliveries.
 * The delivery rows are the queue (durable, written before this is published); the message only
 * says "there is work". Two topics, two lanes: `notification-dispatch-urgent` takes only urgent
 * rows (safeguarding: priority 0 push, 1 other channels), so an emergency is never queued behind
 * an announcement or a campaign the other lane is still sending. Ids only: no recipient or content.
 */
export interface NotificationDispatchV1 {
  version: 1;
  tenantId: string;
  requestedAt: string;
}

/** @internal-job — only notifications subscribes (dispatcher.ts). */
export const notificationDispatchUrgent = new Topic<NotificationDispatchV1>(
  "notification-dispatch-urgent",
  { deliveryGuarantee: "at-least-once" },
);

/** @internal-job — only notifications subscribes (dispatcher.ts). */
export const notificationDispatch = new Topic<NotificationDispatchV1>("notification-dispatch", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `emergency-delivery-failed` v1 (ACA-2242, CTO ruling 25 Nov) — an emergency alert's push
 * (priority 0) failed for good: the provider refused the one re-send, or the delivery was found
 * unfinished a second time; or (ACA-2251, `reason: "no_device"`) it could not go at all: no working
 * device, or the provider answered "bounced". Safety marks the recipient "not delivered" in the alert's roll-call and
 * its emergency heartbeat reports unhealthy until that recipient acknowledges (or 24 h pass).
 * Published from the delivery row (`undelivered_reported_at` is the outbox mark), at least once.
 * Ids and a time only: never a name, a child, a title or the provider's text.
 */
export interface EmergencyDeliveryFailedV1 {
  version: 1;
  tenantId: string;
  /** The emergency broadcast (`emergencyBroadcast` public id), from the alert's data. */
  broadcastId: string;
  recipientUserId: string;
  deliveryId: string;
  channel: string;
  failedAt: string;
  /**
   * ACA-2251: "failed" (the push and its one re-send failed; safety's heartbeat counts it) or
   * "no_device" (the recipient has no working device: no push token, or the provider answered
   * "bounced"; never counted by the heartbeat). Absent on messages published before = "failed".
   */
  reason?: "failed" | "no_device";
}

export const emergencyDeliveryFailed = new Topic<EmergencyDeliveryFailedV1>(
  "emergency-delivery-failed",
  { deliveryGuarantee: "at-least-once" },
);
