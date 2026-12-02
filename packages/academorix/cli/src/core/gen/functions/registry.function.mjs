// What the generator knows by name: the middlewares of the service app, the files it writes, the
// words it accepts in a declaration. Every entry is read from the 45 services as they are today
// (cbc6fc6270:docs/plans/encore-generator-study-2026-11.md, inventory table A and B); an unknown name is a
// refusal (G3), never a guess.

/** Bumped when the templates change in a way that alters the text of a generated file. */
export const GENERATOR_VERSION = "gen-service/2";
/** The declaration file's name; it sits at `src/service.declaration.ts` (layout.function.mjs). */
export const DECLARATION_FILE = "service.declaration.ts";
export const GENERATOR_PATH = "packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs";

/**
 * Middleware tokens -> where each comes from. `lib` is relative to `services/platform/service-kit/`; `local` is
 * relative to the service folder. `impersonationGuard(supportRecorder)` is the one call form and
 * is what makes the generator write `support-recorder.ts`.
 */
export const MIDDLEWARES = {
  principalGuard: { import: "principalGuard", lib: "principal-guard" },
  readOnlyAuthExposed: { import: "readOnlyAuthExposed", lib: "read-only" },
  readOnlyAuthInternal: { import: "readOnlyAuthInternal", lib: "read-only" },
  readOnlyGuard: { import: "readOnlyGuard", lib: "read-only" },
  humanOnly: { import: "humanOnly", lib: "read-only" },
  suspendedGuard: { import: "suspendedGuard", lib: "read-only" },
  retryAfterHeader: { import: "retryAfterHeader", lib: "rate-limit" },
  noStore: { import: "noStore", local: "./no-store" },
  "impersonationGuard(supportRecorder)": {
    import: "impersonationGuard",
    lib: "impersonation",
    needs: { import: "supportRecorder", local: "./support-recorder" },
  },
};

export const IMPERSONATION_TOKEN = "impersonationGuard(supportRecorder)";

/**
 * The generated files of a service, in the order they are written and checked, by logical name. Where each one is
 * written is `places(id)` in layout.function.mjs (`db` is src/database/database.ts, `infraDb` its re-export in src/infra).
 */
export const FILES = {
  service: "encore.service.ts",
  db: "db.ts",
  infraDb: "database.ts",
  orm: "orm.ts",
  cache: "cache.ts",
  audit: "audit-publish.ts",
  supportRecorder: "support-recorder.ts",
  erasure: "erasure.ts",
  api: "api.ts",
  topics: "topics.ts",
  subscriptions: "subscriptions.ts",
  cron: "cron.ts",
  workflows: "workflow-triggers.ts",
};

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
export const WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"];

/**
 * An idempotency op is plain text plus these placeholders, written as a template literal:
 * `revoke:{req.id}` -> `revoke:${req.id}`. Any other `{`, `}`, `$`, backtick or backslash in an op is
 * refused (an op is the cache key of a retry: a literal `{req.id}` would give every row one key).
 */
export const OP_PLACEHOLDER = /\{(a\.userID|a\.tenantID|req\.[A-Za-z_]\w*)\}/g;

/** Words the generated wrapper uses as local names; a scope helper may not be called one of them. */
export const WRAPPER_LOCALS = new Set([
  "a",
  "req",
  "orm",
  "em",
  "scope",
  "prepared",
  "early",
  "done",
  "out",
]);

/**
 * The only `http` keys; `bodyLimit` ... are refused until a service needs them (G4). `sensitive` is
 * Encore's `api({ sensitive: true })` (the request and response are kept out of traces): `true` or absent,
 * written into the `api()` options after `tags`. It is not `meta.sensitive` (special-category data, a
 * catalogue field).
 */
export const HTTP_KEYS = ["method", "path", "expose", "auth", "tags", "sensitive"];

/**
 * The only values of `http.tags`: the owner-reviewed words of lib/read-only.ts (`SAFETY_ALWAYS`,
 * `SAFETY_READ`), lib/read-only-auth-rule.ts (`WRITES_AS_CALLER`: an internal endpoint that writes as its
 * caller, which `readOnlyAuthInternal` matches by tag) and lib/support-access.ts (`FINANCIAL_TAG`,
 * `OPERATOR_SYSTEM_TAG`: an endpoint that also serves an operator's system view). A tag decides who may
 * call the endpoint while an academy is read-only or suspended, or inside a support session, so a
 * misspelt or a new one is refused instead of written; another known tag is added here when a service
 * needs it.
 */
export const HTTP_TAGS = [
  "safety-always",
  "safety-read",
  "financial",
  "writes-as-caller",
  "operator-system",
];

/** The only keys of an endpoint's `permission`, `idempotency` and `audit` objects. */
export const PERMISSION_KEYS = ["key", "scope", "or"];
export const IDEMPOTENCY_KEYS = ["op", "key"];
/**
 * `idempotency.key`: where the request carries the key. Absent = the `Idempotency-Key` header (`Idem`,
 * the default). `"body"` = a plain `idempotencyKey: string` field of the request body (a wire that has
 * always been so); the wrapper reads `req.idempotencyKey` either way.
 */
export const IDEMPOTENCY_KEY_FORMS = ["body"];
export const AUDIT_KEYS = ["action"];

export const RECORDERS = ["recordAudit", "recordSystemAudit"];

/** Request fields that Encore clients must never carry: the session decides (AGENTS.md rules 1 and 10). */
export const FORBIDDEN_REQUEST_FIELDS = ["tenantId", "tenantID", "scopePath"];

/** Type names a request or response text may use without importing them (G10). */
export const GLOBAL_TYPES = new Set([
  "Array",
  "ReadonlyArray",
  "Record",
  "Partial",
  "Required",
  "Readonly",
  "Pick",
  "Omit",
  "Exclude",
  "Extract",
  "NonNullable",
  "Promise",
  "Date",
  "Map",
  "Set",
  // written by the generator: the local alias and the two encore.dev/api types
  "Idem",
  "Header",
  "Query",
]);

/** Keys of the declaration, by level; anything else is refused (G12 at the top, `shape` below). */
export const TOP_KEYS = [
  "name",
  "summary",
  "middlewares",
  "database",
  "idempotency",
  "audit",
  "erasure",
  "resources",
  "generated",
  "endpoints",
  "handWritten",
  "gate",
  "edgeProof",
  "preset",
  "workflows",
];
export const QUERY_KEYS = [
  "kind",
  "name",
  "doc",
  "http",
  "permission",
  "postReason",
  "prepare",
  "finish",
  "db",
  "request",
  "response",
  "typeImports",
  "handler",
  "meta",
];
export const ACTION_KEYS = [
  "kind",
  "name",
  "doc",
  "http",
  "permission",
  "idempotency",
  "audit",
  "db",
  "prepare",
  "before",
  "afterCommit",
  "finish",
  "request",
  "response",
  "typeImports",
  "handler",
  "meta",
];

/**
 * The split format (cbc6fc6270:docs/plans/encore-declaration-format-2026-11.md): one `*.action.ts` / `*.query.ts` file
 * holds one `defineAction({...})` / `defineQuery({...})`. The file's keys, by kind. `endpoint` is the
 * model's `http`, `input` its `request`, `output` its `response`; `kind` and `name` are not written (the
 * wrapper and the export identifier say them); `key` is the action's identity and is not in the hashed model.
 */
export const ENDPOINT_FILE_SUFFIX = { action: ".action.ts", query: ".query.ts" };
export const QUERY_FILE_KEYS = [
  "key",
  "doc",
  "endpoint",
  "permission",
  "postReason",
  "prepare",
  "finish",
  "db",
  "input",
  "output",
  "typeImports",
  "handler",
  "meta",
];
export const ACTION_FILE_KEYS = [
  "key",
  "doc",
  "endpoint",
  "permission",
  "idempotency",
  "audit",
  "db",
  "prepare",
  "before",
  "afterCommit",
  "finish",
  "input",
  "output",
  "typeImports",
  "handler",
  "meta",
];
/**
 * The only keys of a file's `endpoint`. An exposed endpoint (the default) has `expose: true, auth: true`:
 * both are injected and never written. An internal endpoint or a cron target writes `expose: false` (the
 * literal false, nothing else) and, only with it, `auth: true | false` (absent = the key is not written in
 * `api()` either, Encore's default).
 */
export const ENDPOINT_OPTION_KEYS = ["method", "path", "expose", "auth", "tags", "sensitive"];
/** File key -> model key, where the two differ. */
export const FILE_TO_MODEL_KEY = { endpoint: "http", input: "request", output: "response" };
/** An action key: `<resource>.<verb>`, two snake_case segments (Stackra's `Action({ key })` without the module). */
export const ACTION_KEY = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;
/** A file stem is kebab-case; the export identifier is camelCase of it. */
export const FILE_STEM = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The keys of an endpoint's `meta` (services/platform/service-kit/kit/action-meta.ts, `ActionMeta`): the reader accepts
 * exactly these, as literals. Only `app`, `module`, `input` and (on a write) `live` with its `resource` (or its
 * `liveResource`, when the notice's word differs from the hooks' one) change the generated wrapper (and so
 * the declaration hash); the others feed the catalogue and are not read here.
 */
export const META_KEYS = [
  "risk",
  "actors",
  "app",
  "module",
  "input",
  "resource",
  "invalidates",
  "live",
  "liveResource",
  "sensitive",
  "tool",
  "public",
];
/** `meta.input` is an ExportRef: the zod schema's file (relative to the service folder) and export. */
export const META_INPUT_KEYS = ["file", "export"];
/** An app key is an add-on id (`AddOnId`, packages/academorix/domain): lower snake case. */
export const APP_KEY = /^[a-z][a-z0-9_]*$/;
/**
 * A module key of MODULE_FLAGS (packages/academorix/api/src/core/flags.ts): lower camel case. The wrapper
 * refuses with `module_off` while the module is off for the caller's academy (ACA-2583).
 */
export const MODULE_KEY = /^[a-z][A-Za-z0-9]*$/;
/**
 * Names the meta blocks write into api.ts (`assertApp`, `tenancy`, `gate`, `validateInput`, `announce`,
 * `recordChange`, `recordChanged`): `meta.input.export` may not be one of them, or the import would clash.
 */
export const META_IMPORT_NAMES = new Set([
  "assertApp",
  "tenancy",
  "gate",
  "validateInput",
  "announce",
  "recordChange",
  "recordChanged",
]);

/**
 * The keys of an endpoint's `prepare`: the function, when it runs (absent = after the permission),
 * whether it takes the session's AuthData first (`caller`) and whether the wrapper awaits it (`async`).
 */
export const PREPARE_KEYS = ["file", "export", "phase", "caller", "async"];
export const PREPARE_PHASES = ["beforePermission"];

/** The keys of an action's `before` (inside the replay, ahead of the database) and `afterCommit`. */
export const BEFORE_KEYS = ["file", "export"];
export const AFTER_COMMIT_KEYS = ["file", "export"];

/** The keys of an endpoint's `finish`: the function, and the extra arguments it takes after `out`. */
export const FINISH_KEYS = ["file", "export", "caller", "request"];

/**
 * The keys of a generated topic. `file`: where the topic is written, a file of src/infra without extension
 * (`"./src/infra/events"` writes src/infra/events.ts); absent = src/infra/topics.ts. As in every reference
 * of a declaration, it is written from the declaration's own folder (`./infra/events` in src/service.declaration.ts)
 * and read from the service folder. Topics that name the same file share it. A named file is a generated file
 * (header) and replaces nothing hand-written (G21).
 */
export const GENERATED_TOPIC_KEYS = [
  "name",
  "export",
  "payload",
  "typeImports",
  "delivery",
  "file",
  "version",
  "supersedes",
  "internalJob",
];

/**
 * Event versions of a generated topic (row 14.20, apps/academorix/docs/src/internal/standards/event-versioning.md; G22): `version` is the
 * payload's literal `version: N`; a topic named `<base>-vN` carries version N, and version N >= 2 lives on
 * `<base>-vN` and names its predecessor (`supersedes: "<topic of version N-1>"`, or `{ name, removed: true }`
 * once that topic is gone). `internalJob: true` (only the owning service subscribes) is exempt.
 */
export const TOPIC_VERSION_SUFFIX = /-v(\d+)$/;
export const SUPERSEDES_KEYS = ["name", "removed"];

/**
 * `workflows: true` (rows 14.15 and 14.22): the durable-workflow engine's two triggers, written into
 * `workflow-triggers.ts`. The engine itself is the service's own `workflows()` in `./workflows.function`
 * (packages/figentra/workflows). The names are the ones the hand-written services (tenancy,
 * notifications) already use, so a converted service keeps its Encore resources.
 */
export const WORKFLOW_KEYS = ["title", "every", "maxConcurrency"];
export const WORKFLOW_ENGINE = { file: "./workflows.function", export: "workflows" };
/** The workflow engine's file in the layout is `fixedHandFiles(id).workflows` (layout.function.mjs). */
export const WORKFLOW_DEFAULTS = {
  title: "Run due workflow steps: timers, retries, crashed-worker leases and outbox leftovers",
  every: "1m",
  maxConcurrency: 2,
};
/** The exports `workflow-triggers.ts` writes; none of them may be declared anywhere else in the service. */
export const WORKFLOW_EXPORTS = {
  payload: "WorkflowTickV1",
  topic: "workflowTick",
  subscription: "_workflowTick",
  endpoint: "runWorkflows",
  cron: "_workflows",
};
/** The Encore names of a service's workflow triggers (topic, subscription, cron, internal path). */
export const workflowNames = (service) => ({
  topic: `${service}-workflow-tick`,
  subscription: `${service}-workflow-tick`,
  cron: `${service}-workflows`,
  path: `/internal/${service}/workflows/tick`,
});

/**
 * The app declaration (`services/app.declaration.ts`, `defineApp({...})`: the `kind-encore-app` presets of
 * cbc6fc6270:docs/plans/define-app.md). `presets` is the only key: service defaults a declaration takes by naming
 * `preset`. The gateway and CORS stay in `services/encore.app` (one gateway per product): those keys are
 * refused with that answer, never written.
 */
export const APP_FILE = "services/app.declaration.ts";
export const APP_KEYS = ["presets"];
export const APP_ENCORE_KEYS = [
  "id",
  "lang",
  "global_cors",
  "globalCors",
  "cors",
  "gateway",
  "gateways",
  "build",
];
/**
 * What a preset may hold: the service keys it defaults, and the defaults of generated topics and subscriptions.
 * A service's own value always wins; `idempotency` and `audit` are taken only by a service that has a write
 * needing them (a keyed write, an audited write), so a preset never adds a file a service does not use.
 * Rate limits are the `retryAfterHeader` middleware, the event delivery guarantee is `topics.delivery`.
 */
export const PRESET_KEYS = ["middlewares", "idempotency", "audit", "topics", "subscriptions"];
export const PRESET_TOPIC_KEYS = ["delivery"];
export const PRESET_SUBSCRIPTION_KEYS = ["ackDeadline", "maxConcurrency", "retryPolicy"];
/** A preset name: lower kebab case. */
export const PRESET_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
/** `generated.topics[].file`: `./src/infra/<stem>`, no extension. */
export const TOPIC_FILE = /^\.\/src\/infra\/[A-Za-z][A-Za-z0-9-]*$/;
/** The default generated topics file (`FILES.topics`) without extension. */
export const DEFAULT_TOPIC_FILE = "./src/infra/topics";
/** The other generated files of src/infra: a topics file may not take one of their names. */
export const INFRA_STEMS = ["database", "cache", "cron", "secrets", "buckets"];

/** The keys of the `erasure` object; `name` is the word reported to tenancy when it is not the service name. */
export const ERASURE_KEYS = ["mode", "summary", "name"];

/** The only value of `permission.scope` besides `null` and `{ from }`: held on ANY granted path. */
export const SCOPE_ANY_GRANTED = "anyGranted";

/** The only `database.access` value: no tenant is set, the tables carry no RLS (`withGlobal`). */
export const DATABASE_ACCESS = ["global"];

/** The keys of a generated subscription's `retryPolicy`; they are written in this order. */
export const RETRY_POLICY_KEYS = ["minBackoff", "maxBackoff", "maxRetries"];

/** A backoff is an Encore duration of one unit: `500ms`, `30s`, `10m`, `1h`. */
export const DURATION = /^[1-9]\d*(ms|s|m|h)$/;

/** Relative path from a service folder to `services/<rest>` (`academorix/structure` -> `../../../`). */
export function servicesPrefix(serviceId) {
  return "../".repeat(serviceId.split("/").length);
}
