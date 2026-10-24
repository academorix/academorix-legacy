import type { EndpointSpec } from "../endpoint-registry";
import { useEndpointQuery } from "./endpoint-hooks";
import { usePageWrite } from "./page-write";

/*
 * Settings → Forms and the published-form renderer (row 12.37). Every write refreshes "forms"
 * (list, drafts and published versions share the root) plus "audit".
 */

const LIST: EndpointSpec = { resource: "forms", op: "list", method: "GET" };
const ONE: EndpointSpec = { resource: "forms", op: "get", method: "GET", params: ["key"] };
const PUBLISHED: EndpointSpec = {
  resource: "forms",
  op: "get",
  method: "GET",
  params: ["key", "version"],
};

export const useForms = (enabled = true) =>
  useEndpointQuery(LIST, { list: true }, (api) => api.forms(), { enabled });

export const useFormDraft = (key: string | undefined, enabled = true) =>
  useEndpointQuery(ONE, { draft: key }, (api) => api.formDraft(key!), {
    enabled: enabled && !!key,
  });

/** A published version only — what families and the registration flow draw. */
export const usePublishedForm = (key: string | undefined, version?: number) =>
  useEndpointQuery(
    PUBLISHED,
    { published: key, version },
    (api) => api.publishedForm({ key: key!, ...(version === undefined ? {} : { version }) }),
    { enabled: !!key },
  );

export const useSaveFormDraft = () => usePageWrite("saveFormDraft", ["forms"]);
export const usePublishForm = () => usePageWrite("publishForm", ["forms"]);
export const useDiscardFormDraft = () => usePageWrite("discardFormDraft", ["forms"]);
/** Registration's form changes what the registration options carry: refresh those too. */
export const useAssignForm = () => usePageWrite("assignForm", ["forms", "enrollment"]);
