import type { FormSummary, FormVersion } from "../forms";
import type { HttpRoutes } from "./routes";

/* Academy-authored forms (services/platform/forms, row 12.37) — spread into `HTTP_ROUTES`. */

/** Wire → contract: the wire widens the kind / op / status / target unions to string. */
const version = async (p: Promise<unknown>) => (await p) as FormVersion;

export const FORMS_ROUTES: HttpRoutes = {
  forms: {
    service: "forms",
    endpoint: "GET /forms",
    impl: (c) => async () => (await c.enc.forms.listForms()) as { items: FormSummary[] },
  },
  formDraft: {
    service: "forms",
    endpoint: "GET /forms/:key/draft",
    impl: (c) => (key) => version(c.enc.forms.getDraft(key)),
  },
  saveFormDraft: {
    service: "forms",
    endpoint: "PUT /forms/:key/draft",
    impl: (c) => (i) =>
      version(
        c.enc.forms.saveDraft(i.key, { idempotencyKey: i.idempotencyKey, document: i.document }),
      ),
  },
  publishForm: {
    service: "forms",
    endpoint: "PUT /forms/:key/publish",
    impl: (c) => (i) =>
      version(c.enc.forms.publishForm(i.key, { idempotencyKey: i.idempotencyKey })),
  },
  discardFormDraft: {
    service: "forms",
    endpoint: "DELETE /forms/:key/draft",
    impl: (c) => (i) => c.enc.forms.discardDraft(i.key, { idempotencyKey: i.idempotencyKey }),
  },
  publishedForm: {
    service: "forms",
    endpoint: "GET /forms/:key",
    impl: (c) => (q) =>
      version(
        c.enc.forms.getPublishedForm(q.key, q.version === undefined ? {} : { version: q.version }),
      ),
  },
};
