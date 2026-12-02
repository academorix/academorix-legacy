import type { ChangelogArea } from "./developers-changelog.ts";

/**
 * The words of the Developers tab (ACA-2680 item 4; the HelpDevelopers, HelpApiIntro, HelpApiObject,
 * HelpApiEndpoint, HelpDevelopersApi, HelpMcp and HelpChangelog boards) in English, Arabic and
 * Russian. Only words live here: every endpoint, field, type, permission key, event and example on a
 * developer page comes from the generated catalogue (lib/developers.generated.json,
 * scripts/developers-gen.mjs), and scripts/developers.test.mjs fails when a word here names a field,
 * operation, event or tool the catalogue does not have, or when a field the catalogue has is left
 * without words.
 *
 * Anything academies can't use today says "by invitation". Arabic: Modern Standard Arabic, Latin
 * digits, code words (field names, types, headers) stay in Latin letters. The Arabic and Russian were
 * written for this site and need the native review (TRANSLATIONS.md).
 *
 * Plain TypeScript a Node script can run as it is (the generator imports it).
 */

type Lang = "en" | "ar" | "ru";

/** The day the developer pages last changed what they say (each page's `updated`). */
export const DEV_UPDATED = "2026-11-29";

/** A page whose words changed on another day than DEV_UPDATED: that page's own `updated`. */
export const DEV_PAGE_UPDATED: Partial<Record<DevPage, string>> = {
  "get-started/connectors": "2026-12-01",
};

/**
 * The reader's own webhook address, a placeholder (`.example` is reserved, RFC 2606): the event
 * pages' endpoint bar and the value a sample sends for a webhook `url`. The only address besides
 * the API's own that a developer page may show (scripts/developers.test.mjs).
 */
export const DEV_RECEIVER = "https://your-endpoint.example";

/** The `webhook-signature` header's value as the pages show it, shown in code wherever the copy says "{signature}". */
export const DEV_SIGNATURE_VALUE = "v1,<base64>";

/** The sidebar's sections, in order (folders under content/docs/developers). */
export type DevSection = "get-started" | "api-keys" | "webhooks" | "events" | "mcp" | "changelog";

export const DEV_SECTIONS: readonly DevSection[] = [
  "get-started",
  "api-keys",
  "webhooks",
  "events",
  "mcp",
  "changelog",
];

/** Every page the generator writes, `<section>/<page>`. */
export type DevPage =
  | "get-started/introduction"
  | "get-started/connectors"
  | "api-keys/list-api-keys"
  | "api-keys/create-api-key"
  | "api-keys/revoke-api-key"
  | "api-keys/rotate-api-key"
  | "api-keys/api-key-object"
  | "webhooks/catalog"
  | "webhooks/list-deliveries"
  | "webhooks/list-endpoints"
  | "webhooks/create-endpoint"
  | "webhooks/replay-delivery"
  | "webhooks/rotate-secret"
  | "webhooks/send-test"
  | "webhooks/update-endpoint"
  | "webhooks/webhook-delivery-object"
  | "events/athlete-registered"
  | "events/invoice-issued"
  | "events/invoice-paid"
  | "events/invoice-voided"
  | "events/attendance-submitted"
  | "events/webhook-test"
  | "mcp/mcp-server"
  | "changelog/api-changes";

/**
 * Every page, in the sidebar's order (the HelpApiIntro board): each group's calls by the record they
 * act on, the list before the calls on one record, the group's object last. The generator orders the
 * operations by this list and fails on a public call it does not place.
 */
export const DEV_PAGES: readonly DevPage[] = [
  "get-started/introduction",
  "get-started/connectors",
  "api-keys/list-api-keys",
  "api-keys/create-api-key",
  "api-keys/revoke-api-key",
  "api-keys/rotate-api-key",
  "api-keys/api-key-object",
  "webhooks/catalog",
  "webhooks/list-endpoints",
  "webhooks/create-endpoint",
  "webhooks/update-endpoint",
  "webhooks/send-test",
  "webhooks/rotate-secret",
  "webhooks/list-deliveries",
  "webhooks/replay-delivery",
  "webhooks/webhook-delivery-object",
  "events/athlete-registered",
  "events/invoice-issued",
  "events/invoice-paid",
  "events/invoice-voided",
  "events/attendance-submitted",
  "events/webhook-test",
  "mcp/mcp-server",
  "changelog/api-changes",
];

export function isDevPage(path: string): path is DevPage {
  return DEV_PAGES.some((p) => p === path);
}

export interface DevCopy {
  /** The product's name (the tab and the sidebar head). */
  product: string;
  sections: Record<DevSection, string>;
  pages: Record<DevPage, { title: string; description: string }>;
  /** The parts every reference page shares. */
  ref: {
    pathParams: string;
    query: string;
    body: string;
    headers: string;
    responses: string;
    fields: string;
    optional: string;
    /** "{type} or null". */
    orNull: string;
    /** Joins the last two values of a list ("a, b or c"). */
    or: string;
    idempotencyKey: string;
    /** "{name} object": a link to an object's page. */
    objectLink: string;
    /** "Returns {shape}." */
    returns: string;
    status: {
      ok: string;
      unauthenticated: string;
      /** "{permission}" is the permission key the call needs. */
      permission_denied: string;
      not_found: string;
    };
    /**
     * The labels over a sample in the code panel: the introduction's first call, an operation's
     * request, an event's body, the signature check, an object ("{name}" is its name) and the MCP
     * server's settings.
     */
    sample: {
      first: string;
      request: string;
      example: string;
      verify: string;
      object: string;
      server: string;
    };
  };
  /** Each operation's parameters, by operation key, then the parameter's wire name. */
  params: Record<string, Record<string, string>>;
  /** Each object's fields, by object name, then the field (nested fields as `a.b`). */
  objects: Record<string, Record<string, string>>;
  intro: {
    baseUrl: string;
    baseNote: string;
    auth: string;
    authLede: string;
    authorization: string;
    authorizationType: string;
    /** "{prefix}" is the key's first letters. */
    authorizationText: string;
    scope: string;
    scopeType: string;
    scopeText: string;
    permissions: string;
    /** "{levels}" are the levels a group can take. */
    permissionsType: string;
    permissionsText: string;
    groups: string;
    pagination: string;
    /** "{limit}", "{cursor}", "{next}" are the parameter names. */
    paginationText: string;
    paginated: string;
    writes: string;
    /** "{header}" is the header's name. */
    writesText: string;
    errors: string;
    errorsText: string;
    errorCodes: Record<
      "invalid_argument" | "unauthenticated" | "permission_denied" | "not_found",
      string
    >;
    keyCallout: string;
    keyCalloutText: string;
    openapi: string;
    openapiText: string;
    download: string;
    sdk: string;
    sdkText: string;
  };
  events: {
    endpoint: string;
    endpointNote: string;
    /** Each header's line; the signature's has a "{signature}" slot for its value. */
    headers: Record<string, string>;
    fields: Record<string, string>;
    response: string;
    /** "{timeout}", "{attempts}", "{min}", "{max}". */
    responseText: string;
    /** "{tolerance}" seconds, "{id}" the dedupe header. */
    checkText: string;
    noPii: string;
    noPiiText: string;
  };
  mcp: {
    worksWith: string;
    anyClient: string;
    connect: string;
    steps: { title: string; text: string }[];
    tools: string;
    tool: string;
    does: string;
    /** Before the connector scope a person grants in Connected apps. */
    grant: string;
    modes: Record<"read" | "confirm", string>;
    toolText: Record<string, string>;
    signIn: string;
    signInText: string;
    paying: string;
    payingText: string;
    tryIt: string;
    tryLede: string;
    tryPrompt: string;
    copy: string;
    copied: string;
  };
  changelog: {
    all: string;
    areas: Record<ChangelogArea, string>;
    filter: string;
    entries: Record<string, string>;
    place: string[];
  };
  home: {
    title: string;
    lede: string;
    read: string;
    download: string;
    agent: string;
    agentLede: string;
    /** "{intro}" the introduction's Markdown address, "{event}" an event type. */
    agentPrompt: string;
    blocks: {
      keys: { title: string; text: string; link: string };
      webhooks: { title: string; text: string; link: string };
      mcp: { title: string; text: string; link: string };
      sdk: { title: string; text: string; link: string };
    };
    invitation: string;
    changelog: string;
    allChanges: string;
    cover: string;
    coverText: string;
    base: string;
    authLabel: string;
    writesNeed: string;
  };
  /**
   * The Connectors page (ACA-2703): its opening lines and the link to a connector's set-up article.
   * Every connector's name and words, and the page's headings, are the console's own (the
   * catalogue, read by the generator); only these lines are written here.
   */
  connectors: {
    lede: string;
    soon: string;
    /** "{name}" is the connector's name. */
    guide: string;
  };
}

const EN: DevCopy = {
  product: "Developers",
  sections: {
    "get-started": "Get started",
    "api-keys": "API keys",
    webhooks: "Webhooks",
    events: "Events",
    mcp: "MCP and AI agents",
    changelog: "Changelog",
  },
  pages: {
    "get-started/introduction": {
      title: "API reference",
      description:
        "The public part of the Academorix API: API keys and webhooks. Requests are JSON over https.",
    },
    "get-started/connectors": {
      title: "Connectors",
      description:
        "The apps an academy can connect today: what each one does, what it can access and what stops when you disconnect it.",
    },
    "api-keys/list-api-keys": {
      title: "List API keys",
      description: "Your academy's API keys. A key's secret is never in the list.",
    },
    "api-keys/create-api-key": {
      title: "Create an API key",
      description:
        "Make a key with a scope and Full or Read per permission group. The secret is in the answer, once.",
    },
    "api-keys/revoke-api-key": {
      title: "Revoke an API key",
      description: "Stop a key at once. Its requests are refused from then on.",
    },
    "api-keys/rotate-api-key": {
      title: "Rotate an API key",
      description:
        "Replace a key: the old one is revoked and the new secret is in the answer, once.",
    },
    "api-keys/api-key-object": {
      title: "ApiKey",
      description: "An academy API key as the API shows it. The secret is never in this object.",
    },
    "webhooks/catalog": {
      title: "List event types",
      description: "The events an endpoint can receive, with their group and version.",
    },
    "webhooks/list-deliveries": {
      title: "List deliveries",
      description:
        "Every attempt to send your academy's webhook events, with its status and last error.",
    },
    "webhooks/list-endpoints": {
      title: "List endpoints",
      description: "Your academy's webhook endpoints and the events each one receives.",
    },
    "webhooks/create-endpoint": {
      title: "Create an endpoint",
      description:
        "Add an https address and the events to send it. The signing secret is in the answer, once.",
    },
    "webhooks/replay-delivery": {
      title: "Replay a delivery",
      description: "Send a delivery's body again, with the same webhook-id, as a new delivery.",
    },
    "webhooks/rotate-secret": {
      title: "Rotate the signing secret",
      description: "Make a new signing secret for an endpoint. It is in the answer, once.",
    },
    "webhooks/send-test": {
      title: "Send a test event",
      description: "Queue a webhook.test event to an enabled endpoint, to check your handler.",
    },
    "webhooks/update-endpoint": {
      title: "Update an endpoint",
      description: "Change an endpoint's address, events or description, or pause and resume it.",
    },
    "webhooks/webhook-delivery-object": {
      title: "WebhookDelivery",
      description: "One attempt to send an event to an endpoint, as the delivery log keeps it.",
    },
    "events/athlete-registered": {
      title: "athlete.registered",
      description:
        "Sent when an athlete is registered. It carries ids and the enrolment, never a name.",
    },
    "events/invoice-issued": {
      title: "invoice.issued",
      description: "Sent when an invoice is issued. Amounts are integer minor units.",
    },
    "events/invoice-paid": {
      title: "invoice.paid",
      description: "Sent when an invoice is marked paid. Amounts are integer minor units.",
    },
    "events/invoice-voided": {
      title: "invoice.voided",
      description: "Sent when an invoice is voided. Amounts are integer minor units.",
    },
    "events/attendance-submitted": {
      title: "attendance.submitted",
      description:
        "Sent when a register is submitted. It carries the session, the team and the counts, never a name.",
    },
    "events/webhook-test": {
      title: "webhook.test",
      description: "Sent when you send a test event to an endpoint. It carries the endpoint's id.",
    },
    "mcp/mcp-server": {
      title: "MCP server",
      description:
        "Connect Claude, ChatGPT, Cursor or any MCP client to a family account, to check balances and book sessions in plain words.",
    },
    "changelog/api-changes": {
      title: "Changelog",
      description: "Every change to API keys, webhooks and the MCP server, newest first.",
    },
  },
  ref: {
    pathParams: "Path parameters",
    query: "Query parameters",
    body: "Request body",
    headers: "Request headers",
    responses: "Responses",
    fields: "Fields",
    optional: "optional",
    orNull: "{type} or null",
    or: "or",
    idempotencyKey:
      "A key you make for this write, such as a UUID. Sending it again returns the first answer and changes nothing.",
    objectLink: "{name} object",
    returns: "Returns {shape}.",
    status: {
      ok: "The call worked.",
      unauthenticated: "The key is missing, revoked or expired.",
      permission_denied: "The key's person doesn't have {permission}.",
      not_found: "Nothing with that id in your academy.",
    },
    sample: {
      first: "Your first request",
      request: "Request",
      example: "Example request",
      verify: "Check the signature",
      object: "The {name} object",
      server: "Add the server",
    },
  },
  params: {
    "identity.createApiKey": {
      name: "A name to recognise the key by.",
      scopePath: "The part of the academy the key acts in. Leave it out for the whole academy.",
      permissions: "Permission group to full or read. A group left out is none.",
      expiresAt: "When the key stops working, ISO 8601. Leave it out for no end.",
    },
    "identity.revokeApiKey": { keyId: "The key's id." },
    "identity.rotateApiKey": { keyId: "The key's id." },
    "webhooks.listDeliveries": {
      endpointId: "Only this endpoint's deliveries.",
      status: "Only deliveries in this status: pending, retrying, succeeded or failed.",
      cursor: "The nextCursor of the page before.",
      limit: "How many per page.",
    },
    "webhooks.createEndpoint": {
      url: "Your https address.",
      events: "The event types to send it.",
      description: "A note for your team.",
    },
    "webhooks.replayDelivery": { id: "The delivery's id." },
    "webhooks.rotateSecret": { id: "The endpoint's id." },
    "webhooks.sendTest": { id: "The endpoint's id. The endpoint must be enabled." },
    "webhooks.updateEndpoint": {
      id: "The endpoint's id.",
      url: "Your https address.",
      events: "The event types to send it.",
      description: "A note for your team.",
      enabled: "False pauses deliveries; true resumes them.",
    },
  },
  objects: {
    ApiKey: {
      id: "The key's id.",
      name: "The name you gave it.",
      prefix: "The first characters of the key, to recognise it.",
      access: "A read key has every write refused.",
      scopePath: "The part of the academy it acts in; null is the whole academy.",
      permissions: "Permission group to full or read. A group left out is none.",
      expiresAt: "After this the key stops working; null never expires.",
      createdAt: "When it was created.",
      createdByName: "Who created it. The key acts as this person.",
      lastUsedAt: "Its last request.",
      revokedAt: "When it was revoked.",
    },
    WebhookDelivery: {
      id: "The delivery's id.",
      endpointId: "The endpoint it went to.",
      messageId: "The webhook-id your endpoint dedupes on.",
      eventType: "The event type.",
      status: "Where the delivery stands.",
      attempts: "How many tries so far.",
      lastAttemptAt: "The last try.",
      lastStatusCode: "Your endpoint's last HTTP status.",
      lastError: "A short code such as timeout or http_500, never a response body.",
      durationMs: "How long the last try took, in milliseconds.",
      replayOf: "The delivery this one replays.",
      payload: "The exact JSON body sent: ids and non-personal facts only.",
      createdAt: "When it was queued.",
    },
  },
  intro: {
    baseUrl: "Base URL",
    baseNote: "The default data region",
    auth: "Authentication",
    authLede:
      "Send your key as a bearer token. A key acts as the person who made it, inside one academy, and never holds more than they do.",
    authorization: "Authorization",
    authorizationType: "header",
    authorizationText: "Bearer {prefix}… The key is shown once, when you create it.",
    scope: "Scope",
    scopeType: "the academy or one part of it",
    scopeText: "The part of the academy the key can reach.",
    permissions: "Permissions",
    permissionsType: "{levels} per group",
    permissionsText:
      "A group left out is none. Read keeps only the calls that read. Restricted permissions, such as health and safeguarding, never reach a key.",
    groups: "Groups",
    pagination: "Pagination",
    paginationText:
      "A list that pages takes {limit} and {cursor}, and answers {next}; it is null on the last page.",
    paginated: "These lists page:",
    writes: "Writes and retries",
    writesText:
      "Every write needs an {header} header. Sending the same key again returns the first answer and changes nothing.",
    errors: "Errors",
    errorsText: "An error answers a JSON body with a code and a message.",
    errorCodes: {
      invalid_argument: "A field is missing or wrong.",
      unauthenticated: "The key is missing, revoked or expired.",
      permission_denied: "The key's person can't do this.",
      not_found: "Nothing with that id in your academy.",
    },
    keyCallout: "A key stays in its academy",
    keyCalloutText:
      "A key acts only in the academy it was made in, whichever academy its person opens.",
    openapi: "OpenAPI description",
    openapiText: "The endpoints on these pages, in one file, for your own tools and clients.",
    download: "Download OpenAPI",
    sdk: "SDK",
    sdkText: "By invitation. Until you have it, use curl, fetch or any HTTP client.",
  },
  events: {
    endpoint: DEV_RECEIVER,
    endpointNote: "Your address, https only",
    headers: {
      "webhook-id":
        "The message id. The same on every retry and replay, so you can ignore repeats.",
      "webhook-timestamp": "When this attempt was signed, in seconds.",
      "webhook-signature":
        "{signature}: an HMAC-SHA256 of the id, the timestamp and the body, keyed with your signing secret.",
    },
    fields: {
      id: "Same as webhook-id.",
      type: "The event type.",
      version: "The body's version.",
      occurredAt: "When it happened.",
      data: "The event's facts.",
      "data.athleteId": "The athlete's id.",
      "data.scopeId": "The part of the academy the athlete is registered in.",
      "data.source": "How the registration came in.",
      "data.enrollment": "The enrolment, or null when there is none yet.",
      "data.enrollment.enrollmentId": "The enrolment's id.",
      "data.enrollment.teamId": "The team's id.",
      "data.enrollment.seasonId": "The season's id.",
      "data.enrollment.sportKey": "The sport's key.",
      "data.enrollment.startedOn": "The day it starts.",
      "data.invoiceId": "The invoice's id.",
      "data.number": "The invoice number.",
      "data.total": "The invoice's total.",
      "data.total.amountMinor": "In integer minor units.",
      "data.total.currency": "The ISO 4217 currency code.",
      "data.amountDue": "What is still to pay.",
      "data.amountDue.amountMinor": "In integer minor units.",
      "data.amountDue.currency": "The ISO 4217 currency code.",
      "data.dueOn": "The day it is due.",
      "data.sessionId": "The session's id.",
      "data.teamId": "The team's id.",
      "data.state": "The register's state.",
      "data.counts": "Present, late, absent and excused, as numbers.",
      "data.counts.present": "How many were present.",
      "data.counts.late": "How many were late.",
      "data.counts.absent": "How many were absent.",
      "data.counts.excused": "How many were excused.",
      "data.endpointId": "The endpoint the test went to.",
    },
    response: "Response",
    responseText:
      "Answer with any 2xx within {timeout} seconds. Anything else, a redirect or no answer is retried, waiting {min} at first and up to {max}, {attempts} attempts in all. Then the delivery is marked failed and can be replayed from the log.",
    checkText:
      "Refuse a timestamp more than {tolerance} seconds off, and ignore a {id} you have already handled.",
    noPii: "No personal data in events",
    noPiiText:
      "Events carry ids and non-personal facts only: no names, dates of birth, contact details, health or safeguarding data.",
  },
  mcp: {
    worksWith: "Works with",
    anyClient: "Any MCP client",
    connect: "Connect an assistant",
    steps: [
      {
        title: "Allow it in Academorix",
        text: "In the app or the console: Settings, AI, Connected apps. Choose what the assistant may do. You get a connector token, shown once, for {days} days.",
      },
      {
        title: "Add the server to your assistant",
        text: "Add {url} as an MCP server and send the token in the {header} header.",
      },
      {
        title: "Ask in plain words",
        text: "The assistant calls the tools as you, with your permissions. A change shows a preview first and runs only after you confirm it.",
      },
    ],
    tools: "Tools",
    tool: "Tool",
    does: "What it does",
    grant: "Granted in Connected apps as",
    modes: { read: "Read", confirm: "Change, after you confirm" },
    toolText: {
      child_balances: "Each child's sessions left, reservations and cancellation deadlines.",
      explain_charges: "The payer's invoices with their lines, or one invoice by number.",
      booking_quote: "What would pay for a session booking, before booking.",
      book_session: "Book a session for a child.",
      cancel_booking: "Cancel a session booking.",
    },
    signIn: "Sign-in uses a connector token",
    signInText:
      "Paste a token from Connected apps. Signing in from the assistant (OAuth) is by invitation. Revoke a token at any time in Connected apps.",
    paying: "Paying is never a tool",
    payingText:
      "No assistant can pay an invoice. Athletes under 18 can't connect one, and a child without AI consent is left out of every answer.",
    tryIt: "Try it",
    tryLede: "Then ask your assistant:",
    tryPrompt:
      "How many sessions does each of my children have left this month, and when is the next cancellation deadline?",
    copy: "Copy",
    copied: "Copied",
  },
  changelog: {
    all: "All",
    areas: { "api-keys": "API keys", webhooks: "Webhooks", mcp: "MCP" },
    filter: "Show changes to",
    entries: {
      "connected-apps":
        "Connected apps: a family gives an assistant a grant for a set time and can revoke it. Every use is audited.",
      "rotate-key": "Rotate a key: the old one stops at once and the new secret is shown once.",
      "mcp-server":
        "The MCP server for family billing: balances, charges and bookings, as the person. A change runs only after they confirm.",
      webhooks: "Signed webhooks with an event catalogue, a delivery log and replay.",
      "scoped-keys":
        "Scoped keys: a key acts in the whole academy or one part of it, with Full or Read per permission group.",
      "api-keys": "Academy API keys: create, list and revoke them in Settings.",
    },
    place: ["Settings", "AI", "Connected apps"],
  },
  home: {
    title: "Build with Academorix",
    lede: "Connect your academy's own systems: scoped API keys, signed webhooks and an MCP server for AI assistants. Every request acts as a person in one academy, with their permissions.",
    read: "Read the introduction",
    download: "Download OpenAPI",
    agent: "Set up with your agent",
    agentLede:
      "Paste this into your coding agent. It reads these pages as Markdown and does the set-up with you.",
    agentPrompt:
      "Read {intro}, then help me create a read-only Academorix API key and a webhook endpoint for {event}. Verify the signature in my handler.",
    blocks: {
      keys: {
        title: "Get API keys",
        text: "Create a key in Settings, Integrations and API. Give it a scope and Full or Read per permission group.",
        link: "Authentication",
      },
      webhooks: {
        title: "Webhooks",
        text: "Signed events to your https endpoint:",
        link: "Events",
      },
      mcp: {
        title: "MCP and AI agents",
        text: "Families connect their own assistant to read balances and book sessions, with a confirmation for every change.",
        link: "MCP server",
      },
      sdk: {
        title: "SDK",
        text: "The typed client our own apps use is by invitation. Until you have it, call the API with any HTTP client.",
        link: "Introduction",
      },
    },
    invitation: "By invitation",
    changelog: "Changelog",
    allChanges: "All changes",
    cover: "What these docs cover",
    coverText:
      "Only what academies can use today; anything else says by invitation. Each page shows its status and the day it changed.",
    base: "Base URL",
    authLabel: "Auth",
    writesNeed: "Writes need",
  },
  connectors: {
    lede: "These are the apps an academy can connect today, as the console's Connectors page lists them. For each one: what it does, what it can access, and what stops and what is kept if you disconnect it.",
    soon: "Apps marked Coming soon in the console have nothing to set up yet, so this page leaves them out.",
    guide: "Set up {name} step by step",
  },
};

const AR: DevCopy = {
  product: "المطوّرون",
  sections: {
    "get-started": "البداية",
    "api-keys": "مفاتيح API",
    webhooks: "خطافات الويب",
    events: "الأحداث",
    mcp: "MCP ووكلاء الذكاء الاصطناعي",
    changelog: "سجل التغييرات",
  },
  pages: {
    "get-started/introduction": {
      title: "مرجع الواجهة البرمجية",
      description:
        "الجزء العام من واجهة أكاديموريكس البرمجية: مفاتيح API وخطافات الويب. الطلبات بصيغة JSON عبر https.",
    },
    "get-started/connectors": {
      title: "الموصلات",
      description:
        "التطبيقات التي يمكن لأكاديميتك ربطها اليوم: ما يقدمه كلٌّ منها، وما يمكنه الوصول إليه، وما الذي يتوقف عند فصله.",
    },
    "api-keys/list-api-keys": {
      title: "عرض مفاتيح API",
      description: "مفاتيح API الخاصة بأكاديميتك. لا يظهر سرّ أي مفتاح في القائمة.",
    },
    "api-keys/create-api-key": {
      title: "إنشاء مفتاح API",
      description:
        "أنشئ مفتاحًا بنطاق ومستوى كامل أو قراءة لكل مجموعة صلاحيات. يظهر السرّ في الرد مرة واحدة.",
    },
    "api-keys/revoke-api-key": {
      title: "إلغاء مفتاح API",
      description: "أوقف المفتاح فورًا. تُرفض طلباته بعد ذلك.",
    },
    "api-keys/rotate-api-key": {
      title: "تدوير مفتاح API",
      description: "استبدل المفتاح: يُلغى القديم ويظهر السرّ الجديد في الرد مرة واحدة.",
    },
    "api-keys/api-key-object": {
      title: "ApiKey",
      description: "مفتاح API للأكاديمية كما تعرضه الواجهة. لا يظهر السرّ في هذا الكائن أبدًا.",
    },
    "webhooks/catalog": {
      title: "عرض أنواع الأحداث",
      description: "الأحداث التي يمكن أن تصل إلى نقطة الاستقبال، مع مجموعتها وإصدارها.",
    },
    "webhooks/list-deliveries": {
      title: "عرض عمليات التسليم",
      description: "كل محاولة لإرسال أحداث أكاديميتك، مع حالتها وآخر خطأ.",
    },
    "webhooks/list-endpoints": {
      title: "عرض نقاط الاستقبال",
      description: "نقاط استقبال خطافات الويب في أكاديميتك والأحداث التي تصل إلى كل منها.",
    },
    "webhooks/create-endpoint": {
      title: "إنشاء نقطة استقبال",
      description: "أضف عنوان https والأحداث التي تُرسل إليه. يظهر سرّ التوقيع في الرد مرة واحدة.",
    },
    "webhooks/replay-delivery": {
      title: "إعادة إرسال تسليم",
      description: "أرسل نص التسليم مرة أخرى، بالمعرّف webhook-id نفسه، كتسليم جديد.",
    },
    "webhooks/rotate-secret": {
      title: "تدوير سرّ التوقيع",
      description: "أنشئ سرّ توقيع جديدًا لنقطة استقبال. يظهر في الرد مرة واحدة.",
    },
    "webhooks/send-test": {
      title: "إرسال حدث تجريبي",
      description: "أضف حدث webhook.test إلى قائمة الإرسال لنقطة استقبال مفعّلة، لتختبر معالجك.",
    },
    "webhooks/update-endpoint": {
      title: "تعديل نقطة استقبال",
      description: "غيّر عنوان نقطة الاستقبال أو أحداثها أو وصفها، أو أوقفها مؤقتًا واستأنفها.",
    },
    "webhooks/webhook-delivery-object": {
      title: "WebhookDelivery",
      description: "محاولة واحدة لإرسال حدث إلى نقطة استقبال، كما يحفظها سجل التسليم.",
    },
    "events/athlete-registered": {
      title: "athlete.registered",
      description: "يُرسل عند تسجيل رياضي. يحمل المعرّفات والقيد، ولا يحمل اسمًا أبدًا.",
    },
    "events/invoice-issued": {
      title: "invoice.issued",
      description: "يُرسل عند إصدار فاتورة. المبالغ أعداد صحيحة بأصغر وحدة للعملة.",
    },
    "events/invoice-paid": {
      title: "invoice.paid",
      description: "يُرسل عند تسجيل فاتورة مدفوعة. المبالغ أعداد صحيحة بأصغر وحدة للعملة.",
    },
    "events/invoice-voided": {
      title: "invoice.voided",
      description: "يُرسل عند إلغاء فاتورة. المبالغ أعداد صحيحة بأصغر وحدة للعملة.",
    },
    "events/attendance-submitted": {
      title: "attendance.submitted",
      description: "يُرسل عند تقديم سجل حضور. يحمل الحصة والفريق والأعداد، ولا يحمل اسمًا أبدًا.",
    },
    "events/webhook-test": {
      title: "webhook.test",
      description: "يُرسل عندما ترسل حدثًا تجريبيًا إلى نقطة استقبال. يحمل معرّف نقطة الاستقبال.",
    },
    "mcp/mcp-server": {
      title: "خادم MCP",
      description:
        "اربط Claude أو ChatGPT أو Cursor أو أي عميل MCP بحساب العائلة، لمعرفة الأرصدة وحجز الحصص بكلمات عادية.",
    },
    "changelog/api-changes": {
      title: "سجل التغييرات",
      description: "كل تغيير على مفاتيح API وخطافات الويب وخادم MCP، الأحدث أولًا.",
    },
  },
  ref: {
    pathParams: "معاملات المسار",
    query: "معاملات الاستعلام",
    body: "نص الطلب",
    headers: "ترويسات الطلب",
    responses: "الردود",
    fields: "الحقول",
    optional: "اختياري",
    orNull: "{type} أو null",
    or: "أو",
    idempotencyKey:
      "مفتاح تنشئه لهذه الكتابة، مثل UUID. إرساله مرة أخرى يعيد الرد الأول ولا يغيّر شيئًا.",
    objectLink: "الكائن {name}",
    returns: "يعيد {shape}.",
    status: {
      ok: "نجح الطلب.",
      unauthenticated: "المفتاح مفقود أو ملغى أو منتهي الصلاحية.",
      permission_denied: "صاحب المفتاح لا يملك {permission}.",
      not_found: "لا يوجد شيء بهذا المعرّف في أكاديميتك.",
    },
    sample: {
      first: "طلبك الأول",
      request: "الطلب",
      example: "مثال على الطلب",
      verify: "تحقّق من التوقيع",
      object: "الكائن {name}",
      server: "أضف الخادم",
    },
  },
  params: {
    "identity.createApiKey": {
      name: "اسم تتعرّف به على المفتاح.",
      scopePath: "جزء الأكاديمية الذي يعمل فيه المفتاح. اتركه فارغًا ليشمل الأكاديمية كلها.",
      permissions: "مجموعة الصلاحيات مقابل full أو read. المجموعة غير المذكورة لا صلاحية لها.",
      expiresAt: "موعد توقف المفتاح بصيغة ISO 8601. اتركه فارغًا ليبقى بلا نهاية.",
    },
    "identity.revokeApiKey": { keyId: "معرّف المفتاح." },
    "identity.rotateApiKey": { keyId: "معرّف المفتاح." },
    "webhooks.listDeliveries": {
      endpointId: "عمليات تسليم نقطة الاستقبال هذه فقط.",
      status: "عمليات التسليم في هذه الحالة فقط: pending أو retrying أو succeeded أو failed.",
      cursor: "قيمة nextCursor من الصفحة السابقة.",
      limit: "العدد في كل صفحة.",
    },
    "webhooks.createEndpoint": {
      url: "عنوان https الخاص بك.",
      events: "أنواع الأحداث التي تُرسل إليه.",
      description: "ملاحظة لفريقك.",
    },
    "webhooks.replayDelivery": { id: "معرّف التسليم." },
    "webhooks.rotateSecret": { id: "معرّف نقطة الاستقبال." },
    "webhooks.sendTest": { id: "معرّف نقطة الاستقبال. يجب أن تكون مفعّلة." },
    "webhooks.updateEndpoint": {
      id: "معرّف نقطة الاستقبال.",
      url: "عنوان https الخاص بك.",
      events: "أنواع الأحداث التي تُرسل إليه.",
      description: "ملاحظة لفريقك.",
      enabled: "القيمة false توقف التسليم مؤقتًا، والقيمة true تستأنفه.",
    },
  },
  objects: {
    ApiKey: {
      id: "معرّف المفتاح.",
      name: "الاسم الذي أعطيته له.",
      prefix: "الأحرف الأولى من المفتاح، لتتعرّف عليه.",
      access: "المفتاح من نوع read تُرفض كل عمليات الكتابة به.",
      scopePath: "جزء الأكاديمية الذي يعمل فيه؛ القيمة null تعني الأكاديمية كلها.",
      permissions: "مجموعة الصلاحيات مقابل full أو read. المجموعة غير المذكورة لا صلاحية لها.",
      expiresAt: "يتوقف المفتاح بعد هذا الموعد؛ القيمة null تعني بلا نهاية.",
      createdAt: "وقت إنشائه.",
      createdByName: "من أنشأه. يعمل المفتاح باسم هذا الشخص.",
      lastUsedAt: "آخر طلب به.",
      revokedAt: "وقت إلغائه.",
    },
    WebhookDelivery: {
      id: "معرّف التسليم.",
      endpointId: "نقطة الاستقبال التي أُرسل إليها.",
      messageId: "قيمة webhook-id التي تستبعد بها نقطة الاستقبال التكرار.",
      eventType: "نوع الحدث.",
      status: "حالة التسليم.",
      attempts: "عدد المحاولات حتى الآن.",
      lastAttemptAt: "آخر محاولة.",
      lastStatusCode: "آخر رمز حالة HTTP من نقطة الاستقبال.",
      lastError: "رمز قصير مثل timeout أو http_500، وليس نص رد أبدًا.",
      durationMs: "مدة آخر محاولة بالمللي ثانية.",
      replayOf: "التسليم الذي يعيد هذا التسليم إرساله.",
      payload: "نص JSON المُرسل كما هو: معرّفات وحقائق غير شخصية فقط.",
      createdAt: "وقت إضافته إلى قائمة الإرسال.",
    },
  },
  intro: {
    baseUrl: "العنوان الأساسي",
    baseNote: "منطقة البيانات الافتراضية",
    auth: "المصادقة",
    authLede:
      "أرسل مفتاحك كرمز Bearer. يعمل المفتاح باسم الشخص الذي أنشأه، داخل أكاديمية واحدة، ولا يملك أكثر مما يملكه.",
    authorization: "Authorization",
    authorizationType: "ترويسة",
    authorizationText: "Bearer {prefix}… يظهر المفتاح مرة واحدة عند إنشائه.",
    scope: "النطاق",
    scopeType: "الأكاديمية أو جزء منها",
    scopeText: "جزء الأكاديمية الذي يصل إليه المفتاح.",
    permissions: "الصلاحيات",
    permissionsType: "{levels} لكل مجموعة",
    permissionsText:
      "المجموعة غير المذكورة لا صلاحية لها. مستوى read يُبقي طلبات القراءة فقط. الصلاحيات المقيّدة، مثل الصحة والحماية، لا تصل إلى أي مفتاح.",
    groups: "المجموعات",
    pagination: "تقسيم الصفحات",
    paginationText:
      "القائمة المقسّمة إلى صفحات تأخذ {limit} و{cursor}، وتعيد {next}؛ وقيمته null في الصفحة الأخيرة.",
    paginated: "هذه القوائم مقسّمة إلى صفحات:",
    writes: "الكتابة وإعادة المحاولة",
    writesText:
      "كل عملية كتابة تحتاج إلى الترويسة {header}. إرسال المفتاح نفسه مرة أخرى يعيد الرد الأول ولا يغيّر شيئًا.",
    errors: "الأخطاء",
    errorsText: "يعيد الخطأ نص JSON فيه رمز ورسالة.",
    errorCodes: {
      invalid_argument: "حقل مفقود أو غير صحيح.",
      unauthenticated: "المفتاح مفقود أو ملغى أو منتهي الصلاحية.",
      permission_denied: "صاحب المفتاح لا يستطيع فعل ذلك.",
      not_found: "لا يوجد شيء بهذا المعرّف في أكاديميتك.",
    },
    keyCallout: "يبقى المفتاح في أكاديميته",
    keyCalloutText:
      "يعمل المفتاح فقط في الأكاديمية التي أُنشئ فيها، أيًّا كانت الأكاديمية التي يفتحها صاحبه.",
    openapi: "وصف OpenAPI",
    openapiText: "نقاط النهاية في هذه الصفحات، في ملف واحد، لأدواتك وعملائك.",
    download: "تنزيل OpenAPI",
    sdk: "حزمة SDK",
    sdkText: "بدعوة. إلى أن تحصل عليها، استخدم curl أو fetch أو أي عميل HTTP.",
  },
  events: {
    endpoint: DEV_RECEIVER,
    endpointNote: "عنوانك، https فقط",
    headers: {
      "webhook-id": "معرّف الرسالة. يبقى كما هو في كل إعادة محاولة وإعادة إرسال، لتتجاهل التكرار.",
      "webhook-timestamp": "وقت توقيع هذه المحاولة، بالثواني.",
      "webhook-signature":
        "{signature}: قيمة HMAC-SHA256 للمعرّف والوقت والنص، مفتاحها سرّ التوقيع الخاص بك.",
    },
    fields: {
      id: "مثل webhook-id.",
      type: "نوع الحدث.",
      version: "إصدار النص.",
      occurredAt: "وقت وقوعه.",
      data: "حقائق الحدث.",
      "data.athleteId": "معرّف الرياضي.",
      "data.scopeId": "جزء الأكاديمية الذي سُجّل فيه الرياضي.",
      "data.source": "طريقة وصول التسجيل.",
      "data.enrollment": "القيد، أو null إن لم يوجد بعد.",
      "data.enrollment.enrollmentId": "معرّف القيد.",
      "data.enrollment.teamId": "معرّف الفريق.",
      "data.enrollment.seasonId": "معرّف الموسم.",
      "data.enrollment.sportKey": "مفتاح الرياضة.",
      "data.enrollment.startedOn": "يوم البدء.",
      "data.invoiceId": "معرّف الفاتورة.",
      "data.number": "رقم الفاتورة.",
      "data.total": "إجمالي الفاتورة.",
      "data.total.amountMinor": "عدد صحيح بأصغر وحدة للعملة.",
      "data.total.currency": "رمز العملة وفق ISO 4217.",
      "data.amountDue": "المبلغ المتبقي للدفع.",
      "data.amountDue.amountMinor": "عدد صحيح بأصغر وحدة للعملة.",
      "data.amountDue.currency": "رمز العملة وفق ISO 4217.",
      "data.dueOn": "يوم الاستحقاق.",
      "data.sessionId": "معرّف الحصة.",
      "data.teamId": "معرّف الفريق.",
      "data.state": "حالة سجل الحضور.",
      "data.counts": "الحاضرون والمتأخرون والغائبون والمعذورون، كأعداد.",
      "data.counts.present": "عدد الحاضرين.",
      "data.counts.late": "عدد المتأخرين.",
      "data.counts.absent": "عدد الغائبين.",
      "data.counts.excused": "عدد المعذورين.",
      "data.endpointId": "نقطة الاستقبال التي أُرسل إليها الحدث التجريبي.",
    },
    response: "الرد",
    responseText:
      "أجب بأي رمز 2xx خلال {timeout} ثوانٍ. أي رد آخر أو إعادة توجيه أو عدم الرد يُعاد إرساله، بانتظار {min} أولًا وحتى {max}، {attempts} محاولات في المجموع. بعد ذلك يُسجَّل التسليم فاشلًا ويمكن إعادة إرساله من السجل.",
    checkText: "ارفض أي وقت يبعد أكثر من {tolerance} ثانية، وتجاهل أي {id} عالجته من قبل.",
    noPii: "لا بيانات شخصية في الأحداث",
    noPiiText:
      "تحمل الأحداث معرّفات وحقائق غير شخصية فقط: لا أسماء ولا تواريخ ميلاد ولا بيانات اتصال ولا بيانات صحية أو حماية.",
  },
  mcp: {
    worksWith: "يعمل مع",
    anyClient: "أي عميل MCP",
    connect: "اربط مساعدًا",
    steps: [
      {
        title: "اسمح به في أكاديموريكس",
        text: "في التطبيق أو لوحة التحكم: الإعدادات، الذكاء الاصطناعي، التطبيقات المتصلة. اختر ما يمكن للمساعد فعله. تحصل على رمز ربط يظهر مرة واحدة، صالح {days} يومًا.",
      },
      {
        title: "أضف الخادم إلى مساعدك",
        text: "أضف {url} كخادم MCP وأرسل الرمز في الترويسة {header}.",
      },
      {
        title: "اسأل بكلمات عادية",
        text: "يستدعي المساعد الأدوات باسمك وبصلاحياتك. أي تغيير يعرض معاينة أولًا ولا يُنفَّذ إلا بعد تأكيدك.",
      },
    ],
    tools: "الأدوات",
    tool: "الأداة",
    does: "ما تفعله",
    grant: "يُمنح في التطبيقات المتصلة باسم",
    modes: { read: "قراءة", confirm: "تغيير بعد تأكيدك" },
    toolText: {
      child_balances: "الحصص المتبقية لكل طفل وحجوزاته ومواعيد الإلغاء.",
      explain_charges: "فواتير الدافع مع بنودها، أو فاتورة واحدة برقمها.",
      booking_quote: "ما الذي سيدفع ثمن حجز حصة، قبل الحجز.",
      book_session: "احجز حصة لطفل.",
      cancel_booking: "ألغِ حجز حصة.",
    },
    signIn: "تسجيل الدخول برمز ربط",
    signInText:
      "الصق رمزًا من التطبيقات المتصلة. تسجيل الدخول من المساعد (OAuth) متاح بدعوة. ألغِ أي رمز في أي وقت من التطبيقات المتصلة.",
    paying: "الدفع ليس أداة أبدًا",
    payingText:
      "لا يستطيع أي مساعد دفع فاتورة. لا يستطيع الرياضيون دون 18 عامًا ربط مساعد، والطفل الذي لا توجد موافقة على الذكاء الاصطناعي له يُستبعد من كل إجابة.",
    tryIt: "جرّبه",
    tryLede: "ثم اسأل مساعدك:",
    tryPrompt: "كم حصة بقيت لكل طفل من أطفالي هذا الشهر، ومتى أقرب موعد للإلغاء؟",
    copy: "نسخ",
    copied: "نُسخ",
  },
  changelog: {
    all: "الكل",
    areas: { "api-keys": "مفاتيح API", webhooks: "خطافات الويب", mcp: "MCP" },
    filter: "اعرض التغييرات على",
    entries: {
      "connected-apps":
        "التطبيقات المتصلة: تمنح العائلة المساعد إذنًا لمدة محددة ويمكنها إلغاؤه. كل استخدام مسجّل في سجل التدقيق.",
      "rotate-key": "تدوير المفتاح: يتوقف القديم فورًا ويظهر السرّ الجديد مرة واحدة.",
      "mcp-server":
        "خادم MCP لفوترة العائلات: الأرصدة والرسوم والحجوزات، باسم الشخص. لا يُنفَّذ أي تغيير إلا بعد تأكيده.",
      webhooks: "خطافات ويب موقّعة مع قائمة أحداث وسجل تسليم وإعادة إرسال.",
      "scoped-keys":
        "مفاتيح بنطاق: يعمل المفتاح في الأكاديمية كلها أو في جزء منها، بمستوى كامل أو قراءة لكل مجموعة صلاحيات.",
      "api-keys": "مفاتيح API للأكاديمية: أنشئها واعرضها وألغها من الإعدادات.",
    },
    place: ["الإعدادات", "الذكاء الاصطناعي", "التطبيقات المتصلة"],
  },
  home: {
    title: "ابنِ مع أكاديموريكس",
    lede: "اربط أنظمة أكاديميتك الخاصة: مفاتيح API بنطاق، وخطافات ويب موقّعة، وخادم MCP لمساعدي الذكاء الاصطناعي. كل طلب يعمل باسم شخص في أكاديمية واحدة، وبصلاحياته.",
    read: "اقرأ المقدمة",
    download: "تنزيل OpenAPI",
    agent: "أعدّه مع وكيلك",
    agentLede: "الصق هذا في وكيل البرمجة لديك. يقرأ هذه الصفحات بصيغة Markdown ويُعدّ كل شيء معك.",
    agentPrompt:
      "اقرأ {intro}، ثم ساعدني في إنشاء مفتاح API للقراءة فقط في أكاديموريكس ونقطة استقبال خطافات ويب للحدث {event}. تحقّق من التوقيع في معالجي.",
    blocks: {
      keys: {
        title: "احصل على مفاتيح API",
        text: "أنشئ مفتاحًا من الإعدادات، التكاملات وAPI. حدّد له نطاقًا ومستوى كاملًا أو قراءة لكل مجموعة صلاحيات.",
        link: "المصادقة",
      },
      webhooks: {
        title: "خطافات الويب",
        text: "أحداث موقّعة إلى نقطة استقبال https الخاصة بك:",
        link: "الأحداث",
      },
      mcp: {
        title: "MCP ووكلاء الذكاء الاصطناعي",
        text: "تربط العائلات مساعدها الخاص لقراءة الأرصدة وحجز الحصص، مع تأكيد لكل تغيير.",
        link: "خادم MCP",
      },
      sdk: {
        title: "حزمة SDK",
        text: "العميل البرمجي الذي تستخدمه تطبيقاتنا متاح بدعوة. إلى أن تحصل عليه، استدعِ الواجهة بأي عميل HTTP.",
        link: "المقدمة",
      },
    },
    invitation: "بدعوة",
    changelog: "سجل التغييرات",
    allChanges: "كل التغييرات",
    cover: "ما تغطيه هذه الصفحات",
    coverText:
      "ما تستطيع الأكاديميات استخدامه اليوم فقط؛ وما عدا ذلك مكتوب أنه بدعوة. تعرض كل صفحة حالتها ويوم تغييرها.",
    base: "العنوان الأساسي",
    authLabel: "المصادقة",
    writesNeed: "الكتابة تحتاج إلى",
  },
  connectors: {
    lede: "هذه هي التطبيقات التي يمكن لأكاديميتك ربطها اليوم، كما تعرضها صفحة الموصلات في لوحة التحكم. لكل تطبيق: ما يقدمه، وما يمكنه الوصول إليه، وما الذي يتوقف وما الذي يُحتفظ به إذا فصلته.",
    soon: "التطبيقات الموسومة بعبارة «قريبًا» في لوحة التحكم ليس فيها ما يُعَدّ بعد، لذلك لا تذكرها هذه الصفحة.",
    guide: "إعداد {name} خطوة بخطوة",
  },
};

const RU: DevCopy = {
  product: "Разработчикам",
  sections: {
    "get-started": "Начало работы",
    "api-keys": "Ключи API",
    webhooks: "Вебхуки",
    events: "События",
    mcp: "MCP и ИИ-агенты",
    changelog: "Журнал изменений",
  },
  pages: {
    "get-started/introduction": {
      title: "Справочник API",
      description:
        "Открытая часть API Academorix: ключи API и вебхуки. Запросы идут в формате JSON по https.",
    },
    "get-started/connectors": {
      title: "Подключения",
      description:
        "Приложения, которые академия может подключить уже сейчас: что даёт каждое, к чему у него есть доступ и что перестанет работать после отключения.",
    },
    "api-keys/list-api-keys": {
      title: "Список ключей API",
      description: "Ключи API вашей академии. Секрет ключа в списке не показывается.",
    },
    "api-keys/create-api-key": {
      title: "Создать ключ API",
      description:
        "Создайте ключ с областью действия и уровнем «полный» или «чтение» для каждой группы прав. Секрет придёт в ответе один раз.",
    },
    "api-keys/revoke-api-key": {
      title: "Отозвать ключ API",
      description: "Сразу остановите ключ. После этого его запросы отклоняются.",
    },
    "api-keys/rotate-api-key": {
      title: "Заменить ключ API",
      description: "Замените ключ: старый отзывается, а новый секрет придёт в ответе один раз.",
    },
    "api-keys/api-key-object": {
      title: "ApiKey",
      description:
        "Ключ API академии в том виде, в каком его показывает API. Секрета в объекте нет.",
    },
    "webhooks/catalog": {
      title: "Список типов событий",
      description: "События, которые может получать адрес приёма, с их группой и версией.",
    },
    "webhooks/list-deliveries": {
      title: "Список доставок",
      description:
        "Каждая попытка отправить события вашей академии, с её статусом и последней ошибкой.",
    },
    "webhooks/list-endpoints": {
      title: "Список адресов приёма",
      description:
        "Адреса приёма вебхуков вашей академии и события, которые получает каждый из них.",
    },
    "webhooks/create-endpoint": {
      title: "Создать адрес приёма",
      description:
        "Добавьте адрес https и события для него. Секрет подписи придёт в ответе один раз.",
    },
    "webhooks/replay-delivery": {
      title: "Повторить доставку",
      description: "Отправьте тело доставки ещё раз, с тем же webhook-id, как новую доставку.",
    },
    "webhooks/rotate-secret": {
      title: "Заменить секрет подписи",
      description: "Создайте новый секрет подписи для адреса приёма. Он придёт в ответе один раз.",
    },
    "webhooks/send-test": {
      title: "Отправить тестовое событие",
      description:
        "Поставьте событие webhook.test в очередь на включённый адрес, чтобы проверить обработчик.",
    },
    "webhooks/update-endpoint": {
      title: "Изменить адрес приёма",
      description: "Измените адрес, события или описание, приостановите или возобновите доставку.",
    },
    "webhooks/webhook-delivery-object": {
      title: "WebhookDelivery",
      description: "Одна попытка отправить событие на адрес приёма, как её хранит журнал доставок.",
    },
    "events/athlete-registered": {
      title: "athlete.registered",
      description:
        "Отправляется при регистрации спортсмена. Несёт идентификаторы и зачисление, без имени.",
    },
    "events/invoice-issued": {
      title: "invoice.issued",
      description:
        "Отправляется при выставлении счёта. Суммы — целые числа в минимальных единицах.",
    },
    "events/invoice-paid": {
      title: "invoice.paid",
      description:
        "Отправляется, когда счёт отмечен оплаченным. Суммы — целые числа в минимальных единицах.",
    },
    "events/invoice-voided": {
      title: "invoice.voided",
      description:
        "Отправляется при аннулировании счёта. Суммы — целые числа в минимальных единицах.",
    },
    "events/attendance-submitted": {
      title: "attendance.submitted",
      description:
        "Отправляется, когда журнал посещаемости отправлен. Несёт занятие, команду и счётчики, без имён.",
    },
    "events/webhook-test": {
      title: "webhook.test",
      description:
        "Отправляется, когда вы шлёте тестовое событие на адрес приёма. Несёт его идентификатор.",
    },
    "mcp/mcp-server": {
      title: "Сервер MCP",
      description:
        "Подключите Claude, ChatGPT, Cursor или любой клиент MCP к семейному аккаунту, чтобы простыми словами узнавать остатки и бронировать занятия.",
    },
    "changelog/api-changes": {
      title: "Журнал изменений",
      description: "Все изменения ключей API, вебхуков и сервера MCP, новые сверху.",
    },
  },
  ref: {
    pathParams: "Параметры пути",
    query: "Параметры запроса",
    body: "Тело запроса",
    headers: "Заголовки запроса",
    responses: "Ответы",
    fields: "Поля",
    optional: "необязательно",
    orNull: "{type} или null",
    or: "или",
    idempotencyKey:
      "Ключ, который вы создаёте для этой записи, например UUID. Повторная отправка вернёт первый ответ и ничего не изменит.",
    objectLink: "Объект {name}",
    returns: "Возвращает {shape}.",
    status: {
      ok: "Запрос выполнен.",
      unauthenticated: "Ключа нет, он отозван или истёк.",
      permission_denied: "У владельца ключа нет права {permission}.",
      not_found: "В вашей академии нет ничего с таким идентификатором.",
    },
    sample: {
      first: "Ваш первый запрос",
      request: "Запрос",
      example: "Пример запроса",
      verify: "Проверьте подпись",
      object: "Объект {name}",
      server: "Добавьте сервер",
    },
  },
  params: {
    "identity.createApiKey": {
      name: "Название, по которому вы узнаете ключ.",
      scopePath: "Часть академии, где действует ключ. Не указывайте, чтобы охватить всю академию.",
      permissions: "Группа прав и уровень full или read. Группа, которой нет в списке, недоступна.",
      expiresAt:
        "Когда ключ перестанет работать, в формате ISO 8601. Не указывайте для бессрочного ключа.",
    },
    "identity.revokeApiKey": { keyId: "Идентификатор ключа." },
    "identity.rotateApiKey": { keyId: "Идентификатор ключа." },
    "webhooks.listDeliveries": {
      endpointId: "Только доставки этого адреса приёма.",
      status: "Только доставки в этом статусе: pending, retrying, succeeded или failed.",
      cursor: "Значение nextCursor с предыдущей страницы.",
      limit: "Сколько на странице.",
    },
    "webhooks.createEndpoint": {
      url: "Ваш адрес https.",
      events: "Типы событий, которые на него отправлять.",
      description: "Заметка для вашей команды.",
    },
    "webhooks.replayDelivery": { id: "Идентификатор доставки." },
    "webhooks.rotateSecret": { id: "Идентификатор адреса приёма." },
    "webhooks.sendTest": { id: "Идентификатор адреса приёма. Адрес должен быть включён." },
    "webhooks.updateEndpoint": {
      id: "Идентификатор адреса приёма.",
      url: "Ваш адрес https.",
      events: "Типы событий, которые на него отправлять.",
      description: "Заметка для вашей команды.",
      enabled: "false приостанавливает доставку, true возобновляет её.",
    },
  },
  objects: {
    ApiKey: {
      id: "Идентификатор ключа.",
      name: "Название, которое вы ему дали.",
      prefix: "Первые символы ключа, чтобы его узнать.",
      access: "Ключу read отказано во всех записях.",
      scopePath: "Часть академии, где он действует; null — вся академия.",
      permissions: "Группа прав и уровень full или read. Группа, которой нет в списке, недоступна.",
      expiresAt: "После этого ключ перестаёт работать; null — бессрочно.",
      createdAt: "Когда он создан.",
      createdByName: "Кто его создал. Ключ действует от имени этого человека.",
      lastUsedAt: "Его последний запрос.",
      revokedAt: "Когда он отозван.",
    },
    WebhookDelivery: {
      id: "Идентификатор доставки.",
      endpointId: "Адрес приёма, на который она ушла.",
      messageId: "webhook-id, по которому адрес приёма отсеивает повторы.",
      eventType: "Тип события.",
      status: "Состояние доставки.",
      attempts: "Сколько было попыток.",
      lastAttemptAt: "Последняя попытка.",
      lastStatusCode: "Последний HTTP-статус вашего адреса.",
      lastError: "Короткий код, например timeout или http_500, но никогда не тело ответа.",
      durationMs: "Сколько длилась последняя попытка, в миллисекундах.",
      replayOf: "Доставка, которую повторяет эта.",
      payload: "Отправленное тело JSON как есть: только идентификаторы и неличные факты.",
      createdAt: "Когда она поставлена в очередь.",
    },
  },
  intro: {
    baseUrl: "Базовый адрес",
    baseNote: "Регион данных по умолчанию",
    auth: "Аутентификация",
    authLede:
      "Передавайте ключ как токен Bearer. Ключ действует от имени создавшего его человека, в одной академии, и никогда не получает больше прав, чем у него.",
    authorization: "Authorization",
    authorizationType: "заголовок",
    authorizationText: "Bearer {prefix}… Ключ показывается один раз, при создании.",
    scope: "Область действия",
    scopeType: "академия или её часть",
    scopeText: "Часть академии, до которой дотягивается ключ.",
    permissions: "Права",
    permissionsType: "{levels} для каждой группы",
    permissionsText:
      "Группа, которой нет в списке, недоступна. Уровень read оставляет только чтение. Ограниченные права, например здоровье и защита детей, ключу не передаются.",
    groups: "Группы",
    pagination: "Постраничный вывод",
    paginationText:
      "Список со страницами принимает {limit} и {cursor} и возвращает {next}; на последней странице это null.",
    paginated: "Со страницами отдаются эти списки:",
    writes: "Запись и повторы",
    writesText:
      "Каждой записи нужен заголовок {header}. Повторная отправка того же ключа вернёт первый ответ и ничего не изменит.",
    errors: "Ошибки",
    errorsText: "Ошибка возвращает тело JSON с кодом и сообщением.",
    errorCodes: {
      invalid_argument: "Поле пропущено или неверно.",
      unauthenticated: "Ключа нет, он отозван или истёк.",
      permission_denied: "Владелец ключа не может это сделать.",
      not_found: "В вашей академии нет ничего с таким идентификатором.",
    },
    keyCallout: "Ключ остаётся в своей академии",
    keyCalloutText:
      "Ключ действует только в той академии, где его создали, какую бы академию ни открыл его владелец.",
    openapi: "Описание OpenAPI",
    openapiText: "Конечные точки с этих страниц одним файлом, для ваших инструментов и клиентов.",
    download: "Скачать OpenAPI",
    sdk: "SDK",
    sdkText: "По приглашению. Пока его нет, используйте curl, fetch или любой HTTP-клиент.",
  },
  events: {
    endpoint: DEV_RECEIVER,
    endpointNote: "Ваш адрес, только https",
    headers: {
      "webhook-id":
        "Идентификатор сообщения. Он одинаков при каждом повторе, так что дубли можно пропускать.",
      "webhook-timestamp": "Когда подписана эта попытка, в секундах.",
      "webhook-signature":
        "{signature}: HMAC-SHA256 от идентификатора, времени и тела на вашем секрете подписи.",
    },
    fields: {
      id: "То же, что webhook-id.",
      type: "Тип события.",
      version: "Версия тела.",
      occurredAt: "Когда это произошло.",
      data: "Факты события.",
      "data.athleteId": "Идентификатор спортсмена.",
      "data.scopeId": "Часть академии, где зарегистрирован спортсмен.",
      "data.source": "Откуда пришла регистрация.",
      "data.enrollment": "Зачисление или null, если его ещё нет.",
      "data.enrollment.enrollmentId": "Идентификатор зачисления.",
      "data.enrollment.teamId": "Идентификатор команды.",
      "data.enrollment.seasonId": "Идентификатор сезона.",
      "data.enrollment.sportKey": "Ключ вида спорта.",
      "data.enrollment.startedOn": "День начала.",
      "data.invoiceId": "Идентификатор счёта.",
      "data.number": "Номер счёта.",
      "data.total": "Сумма счёта.",
      "data.total.amountMinor": "Целое число в минимальных единицах.",
      "data.total.currency": "Код валюты по ISO 4217.",
      "data.amountDue": "Сколько осталось оплатить.",
      "data.amountDue.amountMinor": "Целое число в минимальных единицах.",
      "data.amountDue.currency": "Код валюты по ISO 4217.",
      "data.dueOn": "Срок оплаты.",
      "data.sessionId": "Идентификатор занятия.",
      "data.teamId": "Идентификатор команды.",
      "data.state": "Состояние журнала посещаемости.",
      "data.counts": "Присутствовали, опоздали, отсутствовали и по уважительной причине, числами.",
      "data.counts.present": "Сколько присутствовали.",
      "data.counts.late": "Сколько опоздали.",
      "data.counts.absent": "Сколько отсутствовали.",
      "data.counts.excused": "Сколько отсутствовали по уважительной причине.",
      "data.endpointId": "Адрес приёма, куда ушёл тест.",
    },
    response: "Ответ",
    responseText:
      "Ответьте любым кодом 2xx за {timeout} секунд. Любой другой ответ, перенаправление или молчание повторяется: сначала через {min}, затем до {max}, всего {attempts} попыток. После этого доставка помечается неудачной, и её можно повторить из журнала.",
    checkText:
      "Отклоняйте время, отстоящее больше чем на {tolerance} секунд, и пропускайте {id}, который уже обработали.",
    noPii: "В событиях нет персональных данных",
    noPiiText:
      "События несут только идентификаторы и неличные факты: без имён, дат рождения, контактов, данных о здоровье и защите детей.",
  },
  mcp: {
    worksWith: "Работает с",
    anyClient: "Любой клиент MCP",
    connect: "Подключите ассистента",
    steps: [
      {
        title: "Разрешите его в Academorix",
        text: "В приложении или консоли: Настройки, ИИ, Подключённые приложения. Выберите, что ассистенту можно делать. Вы получите токен подключения, он показывается один раз и действует {days} дней.",
      },
      {
        title: "Добавьте сервер в ассистента",
        text: "Добавьте {url} как сервер MCP и передавайте токен в заголовке {header}.",
      },
      {
        title: "Спрашивайте простыми словами",
        text: "Ассистент вызывает инструменты от вашего имени и с вашими правами. Изменение сначала показывает предпросмотр и выполняется только после вашего подтверждения.",
      },
    ],
    tools: "Инструменты",
    tool: "Инструмент",
    does: "Что делает",
    grant: "Выдаётся в подключённых приложениях как",
    modes: { read: "Чтение", confirm: "Изменение, после подтверждения" },
    toolText: {
      child_balances: "Остаток занятий каждого ребёнка, брони и сроки отмены.",
      explain_charges: "Счета плательщика с позициями или один счёт по номеру.",
      booking_quote: "Чем будет оплачена бронь занятия, до бронирования.",
      book_session: "Забронировать занятие для ребёнка.",
      cancel_booking: "Отменить бронь занятия.",
    },
    signIn: "Вход по токену подключения",
    signInText:
      "Вставьте токен из раздела «Подключённые приложения». Вход из ассистента (OAuth) — по приглашению. Отозвать токен можно в любой момент там же.",
    paying: "Оплата — никогда не инструмент",
    payingText:
      "Ни один ассистент не может оплатить счёт. Спортсмены младше 18 лет не могут его подключить, а ребёнок без согласия на ИИ не попадает ни в один ответ.",
    tryIt: "Попробуйте",
    tryLede: "Затем спросите ассистента:",
    tryPrompt:
      "Сколько занятий осталось у каждого из моих детей в этом месяце и когда ближайший срок отмены?",
    copy: "Скопировать",
    copied: "Скопировано",
  },
  changelog: {
    all: "Все",
    areas: { "api-keys": "Ключи API", webhooks: "Вебхуки", mcp: "MCP" },
    filter: "Показать изменения",
    entries: {
      "connected-apps":
        "Подключённые приложения: семья даёт ассистенту доступ на срок и может его отозвать. Каждое использование записывается в журнал аудита.",
      "rotate-key":
        "Замена ключа: старый сразу перестаёт работать, а новый секрет показывается один раз.",
      "mcp-server":
        "Сервер MCP для семейных платежей: остатки, начисления и брони от имени человека. Изменение выполняется только после его подтверждения.",
      webhooks: "Подписанные вебхуки с каталогом событий, журналом доставок и повтором.",
      "scoped-keys":
        "Ключи с областью действия: вся академия или её часть, с уровнем «полный» или «чтение» для каждой группы прав.",
      "api-keys": "Ключи API академии: создание, список и отзыв в настройках.",
    },
    place: ["Настройки", "ИИ", "Подключённые приложения"],
  },
  home: {
    title: "Разработка с Academorix",
    lede: "Подключите собственные системы академии: ключи API с областью действия, подписанные вебхуки и сервер MCP для ИИ-ассистентов. Каждый запрос действует от имени человека в одной академии, с его правами.",
    read: "Читать введение",
    download: "Скачать OpenAPI",
    agent: "Настройте с вашим агентом",
    agentLede:
      "Вставьте это в своего агента для программирования. Он прочитает эти страницы в Markdown и всё настроит вместе с вами.",
    agentPrompt:
      "Прочитай {intro}, затем помоги мне создать ключ API Academorix только для чтения и адрес приёма вебхуков для {event}. Проверь подпись в моём обработчике.",
    blocks: {
      keys: {
        title: "Получите ключи API",
        text: "Создайте ключ в разделе Настройки, Интеграции и API. Задайте область действия и уровень «полный» или «чтение» для каждой группы прав.",
        link: "Аутентификация",
      },
      webhooks: {
        title: "Вебхуки",
        text: "Подписанные события на ваш адрес https:",
        link: "События",
      },
      mcp: {
        title: "MCP и ИИ-агенты",
        text: "Семьи подключают своего ассистента, чтобы смотреть остатки и бронировать занятия, с подтверждением каждого изменения.",
        link: "Сервер MCP",
      },
      sdk: {
        title: "SDK",
        text: "Типизированный клиент наших приложений — по приглашению. Пока его нет, вызывайте API любым HTTP-клиентом.",
        link: "Введение",
      },
    },
    invitation: "По приглашению",
    changelog: "Журнал изменений",
    allChanges: "Все изменения",
    cover: "Что описано здесь",
    coverText:
      "Только то, чем академии могут пользоваться сегодня; остальное помечено «по приглашению». На каждой странице видны её статус и день изменения.",
    base: "Базовый адрес",
    authLabel: "Аутентификация",
    writesNeed: "Записи нужен",
  },
  connectors: {
    lede: "Здесь перечислены приложения, которые академия может подключить уже сейчас, так же как на странице «Подключения» в консоли. Для каждого: что оно даёт, к чему у него есть доступ, что перестанет работать и что сохранится, если его отключить.",
    soon: "У приложений с пометкой «Скоро» в консоли пока нечего настраивать, поэтому на этой странице их нет.",
    guide: "Пошаговая настройка {name}",
  },
};

export const DEV_COPY: Record<Lang, DevCopy> = { en: EN, ar: AR, ru: RU };
