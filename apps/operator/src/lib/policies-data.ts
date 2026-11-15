import { isApiError } from "@academorix/api";
import {
  useOpsPolicyTemplates,
  useOpsPublishPolicyTemplate,
  useSupportSession,
} from "@academorix/api/react";
import {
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
} from "./policies-view";
import { WORD_LOCALES } from "./words-text";

/*
 * The Policy templates screen's data (Ops → Website → Policy templates): the server's answer over
 * the hooks of `@academorix/api/react`, mapped into the shapes of `policies-view.ts`. The server
 * decides who may read and write (the `website_content` roster capability) and asks for a fresh
 * second factor on a publish; this file decides nothing about permission.
 */

export const SECTIONS_MAX = SITE_POLICY_SECTIONS_MAX;

/** What stops a publish: every language is checked, because a template is written in all three. */
export const issuesOf = (f: PolicyForm): PolicyIssue[] =>
  policyProblems(contentOf(f), WORD_LOCALES) as PolicyIssue[];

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
