import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { withIdempotencyKey } from "../endpoint-registry";
import type { SiteLocale, SiteTemplateColour, TemplateExportFile } from "@academorix/domain";

import type {
  OpsStarterLayout,
  OpsTemplateEditInput,
  OpsTemplatesQuery,
  OpsWordsQuery,
} from "../comms/ops-website";
import { useApi } from "./api-context";

/*
 * The platform's website content in Ops (sites revamp wave 3g), over `OpsWebsiteApi`
 * (src/core/comms/ops-website.ts): the word catalogue and the starter templates. The server decides who may
 * read and write (the `website_content` roster capability, a second operator to approve a words
 * publish, a fresh second factor to go live); these hooks never decide any of it.
 *
 *   words       useOpsSiteWords, useOpsSiteWordsDraft, useOpsSiteWordVersions,
 *               useOpsEditSiteWord, useOpsImportSiteWords, useOpsRevertSiteWord, useOpsDiscardSiteWords,
 *               useOpsSubmitSiteWords, useOpsWithdrawSiteWords, useOpsApproveSiteWords,
 *               useOpsRejectSiteWords, useOpsRestoreSiteWords
 *   templates   useOpsSiteTemplates, useOpsSiteTemplate, useOpsCreateSiteTemplate,
 *               useOpsEditSiteTemplate, useOpsNewTemplateVersion, useOpsRestoreTemplateVersion,
 *               useOpsDiscardTemplateDraft, useOpsPublishSiteTemplate, useOpsRetireSiteTemplate,
 *               useOpsBringBackSiteTemplate
 *
 * Every write carries an idempotency key (`withIdempotencyKey`) and refreshes both lists, the
 * draft and the versions: one change can move the counts, the card and the diff together.
 */

export const opsWebsiteKeys = {
  all: ["ops-website"] as const,
  words: (q: OpsWordsQuery) => ["ops-website", "words", q] as const,
  draft: ["ops-website", "words-draft"] as const,
  versions: ["ops-website", "word-versions"] as const,
  templates: (q: OpsTemplatesQuery) => ["ops-website", "templates", q] as const,
  template: (key: string) => ["ops-website", "template", key] as const,
  approvers: ["ops-website", "word-approvers"] as const,
  overriders: (key: string) => ["ops-website", "word-overriders", key] as const,
  reseed: ["ops-website", "words-reseed"] as const,
  languages: ["ops-website", "word-languages"] as const,
  rosterAdmins: ["ops-website", "roster-admins"] as const,
};

// --- the word catalogue ------------------------------------------------------------------------

/** One page of phrases (search, filter and paging are the server's); the last page stays while the next loads. */
export function useOpsSiteWords(query: OpsWordsQuery, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: opsWebsiteKeys.words(query),
    queryFn: () => api.opsSiteWords(query),
    enabled,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

/** The open draft against live: every changed phrase with its problems. */
export function useOpsSiteWordsDraft(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: opsWebsiteKeys.draft,
    queryFn: () => api.opsSiteWordsDraft(),
    enabled,
    retry: false,
  });
}

export function useOpsSiteWordVersions(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: opsWebsiteKeys.versions,
    queryFn: () => api.opsSiteWordVersions(),
    enabled,
    retry: false,
  });
}

function useRefresh() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: opsWebsiteKeys.all });
}

export function useOpsEditSiteWord() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: { key: string; text: Partial<Record<"en" | "ar" | "ru", string>> }) =>
      api.opsEditSiteWord(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

/** What a bulk import of words did: phrases changed and the ones the server refused (its words). */
export interface OpsImportSiteWordsResult {
  changed: number;
  failed: { key: string; message: string }[];
}

/**
 * Bulk import of words from a file: each phrase is its own write with its own idempotency key
 * (the server stores them one by one), a few at a time; one refused phrase does not stop the
 * others. The lists refresh once, when the whole file is done.
 */
export function useOpsImportSiteWords() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (i: {
      changes: readonly { key: string; text: Partial<Record<"en" | "ar" | "ru", string>> }[];
      onProgress?: (done: number, total: number) => void;
    }): Promise<OpsImportSiteWordsResult> => {
      const failed: OpsImportSiteWordsResult["failed"] = [];
      let done = 0;
      let changed = 0;
      const queue = [...i.changes];
      const worker = async () => {
        for (let c = queue.shift(); c; c = queue.shift()) {
          try {
            await api.opsEditSiteWord(withIdempotencyKey({ key: c.key, text: c.text }));
            changed++;
          } catch (e) {
            failed.push({ key: c.key, message: e instanceof Error ? e.message : String(e) });
          }
          i.onProgress?.(++done, i.changes.length);
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      return { changed, failed };
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: opsWebsiteKeys.all }),
  });
}

export function useOpsRevertSiteWord() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: { key: string }) => api.opsRevertSiteWord(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

export function useOpsDiscardSiteWords() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => api.opsDiscardSiteWords(withIdempotencyKey({})),
    onSuccess: refresh,
  });
}

export function useOpsSubmitSiteWords() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: { note?: string; approverId?: string } = {}) =>
      api.opsSubmitSiteWords(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

export function useOpsWithdrawSiteWords() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => api.opsWithdrawSiteWords(withIdempotencyKey({})),
    onSuccess: refresh,
  });
}

/** A second operator approves: the version is live for every academy at once (asks for a fresh second factor). */
export function useOpsApproveSiteWords() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => api.opsApproveSiteWords(withIdempotencyKey({})),
    onSuccess: refresh,
  });
}

export function useOpsRejectSiteWords() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: { reason: string }) => api.opsRejectSiteWords(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

export function useOpsRestoreSiteWords() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: { version: number }) => api.opsRestoreSiteWords(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

// --- the starter templates ---------------------------------------------------------------------

export function useOpsSiteTemplates(query: OpsTemplatesQuery = {}, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: opsWebsiteKeys.templates(query),
    queryFn: () => api.opsSiteTemplates(query),
    enabled,
    retry: false,
  });
}

/** One template: its card, every version with the academies on it, and the texts the editor shows. */
export function useOpsSiteTemplate(key: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: opsWebsiteKeys.template(key ?? ""),
    queryFn: () => api.opsSiteTemplate(key!),
    enabled: key !== null,
    retry: false,
  });
}

export function useOpsCreateSiteTemplate() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: {
      name: Partial<Record<"en" | "ar" | "ru", string>>;
      suits?: readonly string[];
      copyOf?: string;
      layout?: OpsStarterLayout;
      colour?: SiteTemplateColour;
    }) => api.opsCreateSiteTemplate(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

export function useOpsEditSiteTemplate() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: OpsTemplateEditInput) => api.opsEditSiteTemplate(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

export function useOpsNewTemplateVersion() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: { key: string }) => api.opsNewTemplateVersion(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

export function useOpsRestoreTemplateVersion() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: { key: string; version: number }) =>
      api.opsRestoreTemplateVersion(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

export function useOpsDiscardTemplateDraft() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: { key: string }) => api.opsDiscardTemplateDraft(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

/** Publish the draft as the next version (asks for a fresh second factor). */
export function useOpsPublishSiteTemplate() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: { key: string; note?: string }) =>
      api.opsPublishSiteTemplate(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

export function useOpsRetireSiteTemplate() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: { key: string; reason: string }) =>
      api.opsRetireSiteTemplate(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

export function useOpsBringBackSiteTemplate() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: { key: string }) => api.opsBringBackSiteTemplate(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

// --- approvers, overriders, the seed, files and who to ask ------------------------------------------

/** The operators who can approve the draft (roster `website_content`, the caller left out). */
export function useOpsSiteWordApprovers(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: opsWebsiteKeys.approvers,
    queryFn: () => api.opsSiteWordApprovers(),
    enabled,
    retry: false,
  });
}

/** The academies that reword a phrase ("3 academies override this: See which"). */
export function useOpsSiteWordOverriders(key: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: opsWebsiteKeys.overriders(key ?? ""),
    queryFn: () => api.opsSiteWordOverriders(key!),
    enabled: key !== null,
    retry: false,
  });
}

/** What putting the code's seed over the catalogue would add, change and leave. */
export function useOpsSiteWordsReseed(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: opsWebsiteKeys.reseed,
    queryFn: () => api.opsSiteWordsReseed(),
    enabled,
    retry: false,
  });
}

/** Apply the seed to words no operator has reworded (asks for a fresh second factor). */
export function useOpsReseedSiteWords() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => api.opsReseedSiteWords(withIdempotencyKey({})),
    onSuccess: refresh,
  });
}

/** The fifteen languages with the native reader's record of each (Ops → Words → Languages). */
export function useOpsSiteWordLanguages(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: opsWebsiteKeys.languages,
    queryFn: () => api.opsSiteWordLanguages(),
    enabled,
    retry: false,
  });
}

/** Record that a native reader has read a Beta language (the reader's name and the day). */
export function useOpsRecordLanguageRead() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: { locale: SiteLocale; readerName: string; readOn: string }) =>
      api.opsRecordLanguageRead(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

/** Take a language's native reader record back. */
export function useOpsClearLanguageRead() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: { locale: SiteLocale }) => api.opsClearLanguageRead(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

/** A template's newest version as a file; a mutation so the screen saves it on a press. */
export function useOpsExportSiteTemplate() {
  const api = useApi();
  return useMutation({ mutationFn: (key: string) => api.opsExportSiteTemplate(key) });
}

export function useOpsImportSiteTemplate() {
  const api = useApi();
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (i: { file: TemplateExportFile }) =>
      api.opsImportSiteTemplate(withIdempotencyKey(i)),
    onSuccess: refresh,
  });
}

/** The operators who administer the roster, by name, for "Ask <name> for access". */
export function useOpsRosterAdmins(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: opsWebsiteKeys.rosterAdmins,
    queryFn: () => api.opsRosterAdmins(),
    enabled,
    retry: false,
  });
}
