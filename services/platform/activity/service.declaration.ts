import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the activity service: what tools/scripts/gen-service.mjs reads (it never
 * runs this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts,
 * support-recorder.ts, erasure.ts and api.ts. Literals only. Texts (doc, request, response) are
 * copied character for character from the source they replace.
 *
 * Four of the seventeen endpoints are generated: the display-id lookup and the three QR token
 * calls whose permission is one key (`console.access` or `console.workspace` at any scope). The
 * others stay by hand (handWritten below, with the reason of each): the six comment endpoints
 * check a per-record read right that may ask studio, not a permission key, and the rest are
 * POST writes with no idempotency key, internal endpoints or demo-data endpoints.
 *
 * The order of the generated endpoints is the order they had by hand: session, permission, input
 * check, replay (writes), transaction, audit line. The cursor of `recordActivity`
 * (base64url of isoDate|id) is in comments.ts and did not change.
 */
export const declaration = defineService({
  name: "activity",
  summary: `activity — record identity and collaboration (spec 056 §14, §16; D8, D10), product-agnostic:
the human display id of a record (ATH-000123, per-tenant sequence), revocable QR tokens that
resolve to a record, and the Activity of a record — comments with replies, mentions,
attachments, reactions, edit / delete / resolve / pin. It never reads another service's
records: a record is its type + public id; the owning screen decides who opens it.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: {
    name: "activity",
    migrations: "./migrations",
    entities: ["CommentRow", "ReactionRow", "RecordRefRow", "RecordQrRow"],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: {
    mode: "standard",
    summary: `activity's part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — the activity feed is personal data (it may name a child).
\`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  endpoints: [
    {
      kind: "query",
      name: "resolveRecordRef",
      doc: null,
      http: { method: "GET", path: "/records/refs/:displayId", expose: true, auth: true },
      permission: { key: "console.access", scope: null },
      prepare: { file: "./record-handlers", export: "prepareResolveRecordRef" },
      request: "{ displayId: string }",
      response: "RecordRefWire",
      typeImports: [{ from: "./wire", names: ["RecordRefWire"] }],
      handler: { file: "./record-handlers", export: "resolveRecordRefHandler" },
      meta: { risk: "L0", app: null, sensitive: false },
    },
    {
      kind: "query",
      name: "recordQrTokens",
      doc: null,
      http: { method: "GET", path: "/records/qr-tokens", expose: true, auth: true },
      permission: { key: "console.workspace", scope: null },
      prepare: { file: "./record-handlers", export: "prepareRecordQrTokens" },
      request: `{ publicId: Query<string, "publicId"> }`,
      response: "{ tokens: RecordQrWire[] }",
      typeImports: [{ from: "./wire", names: ["RecordQrWire"] }],
      handler: { file: "./record-handlers", export: "recordQrTokensHandler" },
      meta: { risk: "L1", app: null, sensitive: false },
    },
    {
      kind: "action",
      name: "issueRecordQr",
      doc: null,
      http: { method: "POST", path: "/records/qr-tokens", expose: true, auth: true },
      permission: { key: "console.workspace", scope: null },
      idempotency: { op: "issueRecordQr" },
      audit: { action: "record_qr.issued" },
      prepare: { file: "./record-handlers", export: "prepareIssueRecordQr" },
      request: `{
    idempotencyKey: Header<"Idempotency-Key">;
    publicId: string;
  }`,
      response: "RecordQrWire",
      typeImports: [{ from: "./wire", names: ["RecordQrWire"] }],
      handler: { file: "./record-handlers", export: "issueRecordQrHandler" },
      meta: { risk: "L1", app: null, live: false, sensitive: false },
    },
    {
      kind: "action",
      name: "revokeRecordQr",
      doc: null,
      http: { method: "PUT", path: "/records/qr-tokens/:id/revoke", expose: true, auth: true },
      permission: { key: "console.workspace", scope: null },
      idempotency: { op: "revokeRecordQr" },
      audit: { action: "record_qr.revoked" },
      prepare: { file: "./record-handlers", export: "prepareRevokeRecordQr" },
      request: `{ id: string; idempotencyKey: Header<"Idempotency-Key"> }`,
      response: "RecordQrWire",
      typeImports: [{ from: "./wire", names: ["RecordQrWire"] }],
      handler: { file: "./record-handlers", export: "revokeRecordQrHandler" },
      meta: { risk: "L1", app: null, live: false, sensitive: false },
    },
  ],
  handWritten: {
    endpoints: [
      // the read right is per record: for a board thread it asks studio (`readerOf`), so a coach without `console.workspace` may read; no single permission key fits, and a declared one would refuse the coach
      { export: "recordActivity", file: "./comments" },
      // same per-record read right as recordActivity (`readerOf`), and with no record the right is `console.workspace` at the academy root
      { export: "mentionable", file: "./comments" },
      // same per-record read right (`readerOf`, which may call studio) before the replay, then a call to files and the mention notices after the commit
      { export: "addComment", file: "./comments" },
      // the read right is checked inside `inComment` after a first read of the thread's record, and the notices follow the audit line
      { export: "editComment", file: "./comments" },
      // the read right is checked inside `inComment`; the files' removal sits between the commit and a conditional audit line
      { export: "setCommentState", file: "./comments" },
      // the read right is checked inside `inComment`; the reaction is one conflict-safe statement, naturally idempotent, with no replay and no audit
      { export: "setReaction", file: "./comments" },
      // a PUT that assigns display ids, with no idempotency key (a record keeps its number) and no audit: neither a query nor an action
      { export: "recordRefs", file: "./records" },
      // internal (expose: false); the generator writes exposed endpoints only
      { export: "lookupRecordRefs", file: "./records" },
      // a POST that is a read: no idempotency key, no audit (a query cannot be a POST)
      { export: "resolveRecordQr", file: "./records" },
      // a POST write with no idempotency key and no audit (a ping that only moves a counter): neither a query nor an action
      { export: "appPing", file: "./app-sessions" },
      // internal (expose: false, no auth option), called by the reports service
      { export: "appActiveForReports", file: "./app-sessions" },
      // internal demo-seed endpoint (expose: false, no auth option)
      { export: "demoCoverage", file: "./demo-data" },
      // internal demo-purge endpoint (expose: false)
      { export: "purgeAll", file: "./demo-purge" },
      // internal demo-purge endpoint (expose: false)
      { export: "purgeReviewTenant", file: "./demo-purge" },
      // internal demo-purge endpoint (expose: false)
      { export: "purgeSample", file: "./demo-purge" },
    ],
  },
});
