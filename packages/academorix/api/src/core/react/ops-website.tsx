import { useMutation, useQueryClient } from "@tanstack/react-query";

import { invalidationKeys, withIdempotencyKey } from "../endpoint-registry";
import { endpointSpecs } from "../generated/query-keys";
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
 * Generated (ACA-183): the reads and every single-call write come from `generated/hooks/ops-website.ts`
 * (`pnpm gen:hooks`; resource "ops-website" in services/endpoints.json, the "ops-website" domain of
 * hooks.config.json). A write adds its idempotency key and refreshes the whole "ops-website" root:
 * both lists, the draft and the versions, because one change can move the counts, the card and the
 * diff together.
 *
 * Stays here, with its reason:
 *   - `useOpsImportSiteWords`: one write per phrase, a few at a time, refreshing once at the end;
 *     it is many calls, not one endpoint.
 *   - `useOpsExportSiteTemplate`: a read that runs on a press (the screen saves the file), so a
 *     mutation, with no key and nothing to refresh.
 */

export {
  useOpsApproveSiteWordsMutation as useOpsApproveSiteWords,
  useOpsBringBackSiteTemplateMutation as useOpsBringBackSiteTemplate,
  useOpsClearLanguageReadMutation as useOpsClearLanguageRead,
  useOpsCreateSiteTemplateMutation as useOpsCreateSiteTemplate,
  useOpsDiscardSiteWordsMutation as useOpsDiscardSiteWords,
  useOpsDiscardTemplateDraftMutation as useOpsDiscardTemplateDraft,
  useOpsEditSiteTemplateMutation as useOpsEditSiteTemplate,
  useOpsEditSiteWordMutation as useOpsEditSiteWord,
  useOpsImportSiteTemplateMutation as useOpsImportSiteTemplate,
  useOpsNewTemplateVersionMutation as useOpsNewTemplateVersion,
  useOpsPublishSiteTemplateMutation as useOpsPublishSiteTemplate,
  useOpsRecordLanguageReadMutation as useOpsRecordLanguageRead,
  useOpsRejectSiteWordsMutation as useOpsRejectSiteWords,
  useOpsReseedSiteWordsMutation as useOpsReseedSiteWords,
  useOpsRestoreSiteWordsMutation as useOpsRestoreSiteWords,
  useOpsRestoreTemplateVersionMutation as useOpsRestoreTemplateVersion,
  useOpsRetireSiteTemplateMutation as useOpsRetireSiteTemplate,
  useOpsRevertSiteWordMutation as useOpsRevertSiteWord,
  useOpsRosterAdmins,
  useOpsSiteTemplate,
  useOpsSiteTemplates,
  useOpsSiteWordApprovers,
  useOpsSiteWordLanguages,
  useOpsSiteWordOverriders,
  useOpsSiteWords,
  useOpsSiteWordsDraft,
  useOpsSiteWordsReseed,
  useOpsSiteWordVersions,
  useOpsSubmitSiteWordsMutation as useOpsSubmitSiteWords,
  useOpsWithdrawSiteWordsMutation as useOpsWithdrawSiteWords,
} from "../generated/hooks/ops-website";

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
    // The same refresh as every other Ops website write: the whole "ops-website" root.
    onSettled: () =>
      Promise.all(
        invalidationKeys(endpointSpecs.opsWebsite.opsEditSiteWord).map((queryKey) =>
          qc.invalidateQueries({ queryKey }),
        ),
      ),
  });
}

/** A template's newest version as a file; a mutation so the screen saves it on a press. */
export function useOpsExportSiteTemplate() {
  const api = useApi();
  return useMutation({ mutationFn: (key: string) => api.opsExportSiteTemplate(key) });
}
