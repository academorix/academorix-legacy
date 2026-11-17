/*
 * Declared webhook events: the single source of which owners' topics become public webhook
 * events (ADR 0022, platform foundations F3). Pure data, no Encore import and no import of
 * `domain.ts`, so `domain.ts` can build its catalog from it and tools/scripts/event-catalogue.mjs
 * can read it as text into docs/api/events.json.
 *
 * Key: the pub/sub topic name, exactly as declared by its owner.
 *   eventTypes  the public event types a message of that topic can produce, in catalog order
 *               (this order is the order of GET /webhooks/events, so do not reorder casually)
 *   mapper      the name of the exported `fromXxx` function in `domain.ts` that maps a message of
 *               the topic to a catalog event (kept as a name so there is no import cycle; a test
 *               checks that it exists)
 *   since       the public version of these event types when they were first offered
 *
 * A new public event = a row here + its mapper in `domain.ts` + a `Subscription` in
 * `dispatch.ts` + a test. A payload carries ids and non-personal facts only. Payload fields and
 * event types never change once published; a breaking change is a new type.
 */
export const DECLARED_WEBHOOK_EVENTS = {
  "athlete-registered": {
    eventTypes: [{ type: "athlete.registered", group: "people" }],
    mapper: "fromAthleteRegistered",
    since: 1,
  },
  "invoice-changed": {
    eventTypes: [
      { type: "invoice.issued", group: "billing" },
      { type: "invoice.paid", group: "billing" },
      { type: "invoice.voided", group: "billing" },
    ],
    mapper: "fromInvoiceChanged",
    since: 1,
  },
  "attendance-submitted": {
    eventTypes: [{ type: "attendance.submitted", group: "attendance" }],
    mapper: "fromAttendanceSubmitted",
    since: 1,
  },
} as const;

/**
 * Sent by an endpoint's "send test event" button, not from any topic, so it is not in
 * `DECLARED_WEBHOOK_EVENTS`. It is last in the public catalog.
 */
export const TEST_WEBHOOK_EVENT = { type: "webhook.test", group: "webhooks" } as const;

export type DeclaredWebhookTopic = keyof typeof DECLARED_WEBHOOK_EVENTS;

/** Every public event type a topic can produce, as a union of string literals. */
export type DeclaredEventType =
  (typeof DECLARED_WEBHOOK_EVENTS)[DeclaredWebhookTopic]["eventTypes"][number]["type"];

export interface DeclaredEventRow {
  type: DeclaredEventType | typeof TEST_WEBHOOK_EVENT.type;
  group: string;
}

/** The public catalog rows: declared topics in declaration order, then the test event. */
export function declaredCatalog(): readonly DeclaredEventRow[] {
  const rows: DeclaredEventRow[] = [];
  for (const topic of Object.keys(DECLARED_WEBHOOK_EVENTS) as DeclaredWebhookTopic[])
    for (const e of DECLARED_WEBHOOK_EVENTS[topic].eventTypes)
      rows.push({ type: e.type, group: e.group });
  rows.push({ type: TEST_WEBHOOK_EVENT.type, group: TEST_WEBHOOK_EVENT.group });
  return rows;
}
