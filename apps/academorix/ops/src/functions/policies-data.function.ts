import { isApiError } from "@academorix/api";
import {
  useOpsPolicyTemplates,
  useOpsPublishPolicyTemplate,
  useSupportSession,
} from "@academorix/api/react";
import {
  policyLocalesToCheck,
  policyProblems,
  SITE_POLICY_SECTIONS_MAX,
  type SitePolicyContent,
  type SitePolicyRecordKind,
} from "@academorix/domain";
import { useMemo } from "react";

import {
  cardsOf,
  contentOf,
  type PolicyCard,
  type PolicyForm,
  type PolicyIssue,
} from "./policies-view.function";
import { CORE_LOCALES } from "./words-text.function";

/*
 * The Policy templates screen's data (Ops → Website → Policy templates): the server's answer over
 * the hooks of `@academorix/api/react`, mapped into the shapes of `policies-view.ts`. The server
 * decides who may read and write (the `website_content` roster capability) and asks for a fresh
 * second factor on a publish; this file decides nothing about permission.
 */

export const SECTIONS_MAX = SITE_POLICY_SECTIONS_MAX;

/**
 * What stops a publish, as the server decides it (`policyLocalesToCheck`): English, Arabic and
 * Russian must be complete, and any other language the text has started must be finished too, so a
 * language is never shown half written. A language with no words at all is optional: its page shows
 * the default language's text.
 */
export const issuesOf = (f: PolicyForm): PolicyIssue[] => {
  const content = contentOf(f);
  return policyProblems(content, policyLocalesToCheck(content, CORE_LOCALES)) as PolicyIssue[];
};

export type PoliciesLoad =
  | { status: "loading" }
  | { status: "error"; error: unknown; retry: () => void }
  | { status: "forbidden" }
  | {
      status: "ready";
      cards: readonly PolicyCard[];
      noteMax: number;
      publish: (
        kind: SitePolicyRecordKind,
        content: SitePolicyContent,
        note: string,
      ) => Promise<number>;
    };

export function usePoliciesLoad(): PoliciesLoad {
  const session = useSupportSession();
  const allowed = session.data?.capabilities?.includes("website_content") ?? false;
  const list = useOpsPolicyTemplates(allowed);
  const publishing = useOpsPublishPolicyTemplate();
  const cards = useMemo(
    () =>
      cardsOf(
        (list.data?.templates ?? []).map((r) => ({
          kind: r.kind,
          version: r.version,
          publishedAt: r.publishedAt,
          publishedBy: r.publishedByName,
          note: r.note,
          content: r.content,
        })),
      ),
    [list.data],
  );
  if (session.isPending) return { status: "loading" };
  if (!allowed || (list.isError && isApiError(list.error, "not_found")))
    return { status: "forbidden" };
  if (list.isPending) return { status: "loading" };
  if (list.isError) return { status: "error", error: list.error, retry: () => void list.refetch() };
  return {
    status: "ready",
    cards,
    noteMax: 500,
    publish: async (kind, content, note) =>
      (await publishing.mutateAsync({ kind, content, ...(note ? { note } : {}) })).version,
  };
}
