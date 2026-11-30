import type { HttpRoutes } from "./routes";

/*
 * The platform's website content in Ops (`OpsWebsiteApi`, src/core/comms/ops-website.ts) over `marketing`.
 * Spread into `HTTP_ROUTES` (routes.ts); its own file so parallel lanes don't edit the same table.
 * The server answers `not_found` to anyone without the `website_content` roster capability.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const OPS_WEBSITE_ROUTES: HttpRoutes = {
  // --- the word catalogue ------------------------------------------------------------------------
  opsSiteWords: {
    service: "marketing",
    endpoint: "GET /marketing/ops/site-words",
    impl: (c) => (q) =>
      wire(
        c.enc.marketing.opsSiteWords({
          ...(q?.q ? { q: q.q } : {}),
          ...(q?.kind ? { kind: q.kind } : {}),
          ...(q?.missing ? { missing: true } : {}),
          ...(q?.missingIn ? { missingIn: q.missingIn } : {}),
          ...(q?.changed ? { changed: true } : {}),
          ...(q?.offset ? { offset: q.offset } : {}),
          ...(q?.limit ? { limit: q.limit } : {}),
        }),
      ),
  },
  opsSiteWordsDraft: {
    service: "marketing",
    endpoint: "GET /marketing/ops/site-words/draft",
    impl: (c) => () => wire(c.enc.marketing.opsSiteWordsDraft()),
  },
  opsSiteWordVersions: {
    service: "marketing",
    endpoint: "GET /marketing/ops/site-words/versions",
    impl: (c) => () => wire(c.enc.marketing.opsSiteWordVersions()),
  },
  opsEditSiteWord: {
    service: "marketing",
    endpoint: "PUT /marketing/ops/site-words/draft",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsEditSiteWord({
          idempotencyKey: i.idempotencyKey,
          key: i.key,
          text: { ...i.text },
        }),
      ),
  },
  opsRevertSiteWord: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-words/draft/revert",
    impl: (c) => (i) =>
      wire(c.enc.marketing.opsRevertSiteWord({ idempotencyKey: i.idempotencyKey, key: i.key })),
  },
  opsDiscardSiteWords: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-words/draft/discard",
    impl: (c) => (i) =>
      wire(c.enc.marketing.opsDiscardSiteWords({ idempotencyKey: i.idempotencyKey })),
  },
  opsSubmitSiteWords: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-words/draft/submit",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsSubmitSiteWords({
          idempotencyKey: i.idempotencyKey,
          ...(i.note ? { note: i.note } : {}),
          ...(i.approverId ? { approverId: i.approverId } : {}),
        }),
      ),
  },
  opsSiteWordApprovers: {
    service: "marketing",
    endpoint: "GET /marketing/ops/site-words/approvers",
    impl: (c) => () => wire(c.enc.marketing.opsSiteWordApprovers()),
  },
  opsSiteWordOverriders: {
    service: "marketing",
    endpoint: "GET /marketing/ops/site-words/overriders",
    impl: (c) => (key) => wire(c.enc.marketing.opsSiteWordOverriders({ key })),
  },
  opsSiteWordsReseed: {
    service: "marketing",
    endpoint: "GET /marketing/ops/site-words/reseed",
    impl: (c) => () => wire(c.enc.marketing.opsSiteWordsReseed()),
  },
  opsReseedSiteWords: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-words/reseed",
    impl: (c) => (i) =>
      wire(c.enc.marketing.opsReseedSiteWords({ idempotencyKey: i.idempotencyKey })),
  },
  opsSiteWordLanguages: {
    service: "marketing",
    endpoint: "GET /marketing/ops/site-word-languages",
    impl: (c) => () => wire(c.enc.marketing.opsSiteWordLanguages()),
  },
  opsRecordLanguageRead: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-word-languages/read",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsRecordLanguageRead({
          idempotencyKey: i.idempotencyKey,
          locale: i.locale,
          readerName: i.readerName,
          readOn: i.readOn,
        }),
      ),
  },
  opsClearLanguageRead: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-word-languages/read/clear",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsClearLanguageRead({
          idempotencyKey: i.idempotencyKey,
          locale: i.locale,
        }),
      ),
  },
  opsWithdrawSiteWords: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-words/draft/withdraw",
    impl: (c) => (i) =>
      wire(c.enc.marketing.opsWithdrawSiteWords({ idempotencyKey: i.idempotencyKey })),
  },
  opsApproveSiteWords: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-words/draft/approve",
    impl: (c) => (i) =>
      wire(c.enc.marketing.opsApproveSiteWords({ idempotencyKey: i.idempotencyKey })),
  },
  opsRejectSiteWords: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-words/draft/reject",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsRejectSiteWords({ idempotencyKey: i.idempotencyKey, reason: i.reason }),
      ),
  },
  opsRestoreSiteWords: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-words/versions/restore",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsRestoreSiteWords({
          idempotencyKey: i.idempotencyKey,
          version: i.version,
        }),
      ),
  },

  // --- the starter templates ---------------------------------------------------------------------
  opsSiteTemplates: {
    service: "marketing",
    endpoint: "GET /marketing/ops/site-templates",
    impl: (c) => (q) =>
      wire(
        c.enc.marketing.opsSiteTemplates({
          ...(q?.status ? { status: q.status } : {}),
          ...(q?.sport ? { sport: q.sport } : {}),
          ...(q?.q ? { q: q.q } : {}),
        }),
      ),
  },
  opsSiteTemplate: {
    service: "marketing",
    endpoint: "GET /marketing/ops/site-templates/detail",
    impl: (c) => (key) => wire(c.enc.marketing.opsSiteTemplate({ key })),
  },
  opsCreateSiteTemplate: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-templates",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsCreateSiteTemplate({
          idempotencyKey: i.idempotencyKey,
          name: { ...i.name },
          ...(i.suits ? { suits: [...i.suits] } : {}),
          ...(i.copyOf ? { copyOf: i.copyOf } : {}),
          ...(i.layout ? { layout: i.layout } : {}),
          ...(i.colour ? { colour: i.colour } : {}),
        }),
      ),
  },
  opsEditSiteTemplate: {
    service: "marketing",
    endpoint: "PUT /marketing/ops/site-templates/draft",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsEditSiteTemplate({
          idempotencyKey: i.idempotencyKey,
          key: i.key,
          ...(i.name ? { name: { ...i.name } } : {}),
          ...(i.description ? { description: { ...i.description } } : {}),
          ...(i.suits ? { suits: [...i.suits] } : {}),
          ...(i.layout ? { layout: i.layout } : {}),
          ...(i.needs === undefined ? {} : { needs: i.needs }),
          ...(i.colour ? { colour: i.colour } : {}),
          ...(i.words ? { words: i.words as never } : {}),
        }),
      ),
  },
  opsNewTemplateVersion: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-templates/version",
    impl: (c) => (i) =>
      wire(c.enc.marketing.opsNewTemplateVersion({ idempotencyKey: i.idempotencyKey, key: i.key })),
  },
  opsRestoreTemplateVersion: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-templates/restore",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsRestoreTemplateVersion({
          idempotencyKey: i.idempotencyKey,
          key: i.key,
          version: i.version,
        }),
      ),
  },
  opsDiscardTemplateDraft: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-templates/discard",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsDiscardTemplateDraft({ idempotencyKey: i.idempotencyKey, key: i.key }),
      ),
  },
  opsPublishSiteTemplate: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-templates/publish",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsPublishSiteTemplate({
          idempotencyKey: i.idempotencyKey,
          key: i.key,
          ...(i.note ? { note: i.note } : {}),
        }),
      ),
  },
  opsRetireSiteTemplate: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-templates/retire",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsRetireSiteTemplate({
          idempotencyKey: i.idempotencyKey,
          key: i.key,
          reason: i.reason,
        }),
      ),
  },
  opsBringBackSiteTemplate: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-templates/bring-back",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsBringBackSiteTemplate({ idempotencyKey: i.idempotencyKey, key: i.key }),
      ),
  },
  opsExportSiteTemplate: {
    service: "marketing",
    endpoint: "GET /marketing/ops/site-templates/export",
    impl: (c) => (key) => wire(c.enc.marketing.opsExportSiteTemplate({ key })),
  },
  opsImportSiteTemplate: {
    service: "marketing",
    endpoint: "POST /marketing/ops/site-templates/import",
    impl: (c) => (i) =>
      wire(
        c.enc.marketing.opsImportSiteTemplate({
          idempotencyKey: i.idempotencyKey,
          file: i.file as never,
        }),
      ),
  },

  // --- who to ask for access ---------------------------------------------------------------------
  opsRosterAdmins: {
    service: "marketing",
    endpoint: "GET /marketing/ops/roster-admins",
    impl: (c) => () => wire(c.enc.marketing.opsRosterAdmins()),
  },
};
