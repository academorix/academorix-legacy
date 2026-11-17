import { describe, expect, it } from "vitest";

import { cacheOptions, endpointKey, invalidationKeys } from "../endpoint-registry";
import { endpointSpecs } from "../generated/query-keys";
import * as assistant from "./assistant";
import { assistantKeys } from "./assistant";

/*
 * F15j (wave A, A2 and A4): the identity avatar, the trial video consent, the business party link and most of
 * the assistant come from the generator. This pins what the screens rely on: the writes refresh what they
 * refreshed before, every generated read sits under the key prefix the hand-written code still refreshes or
 * writes, the saved conversations are sensitive (never kept once unused, never persisted), and every name the
 * screens import is still exported.
 */

const roots = (spec: Parameters<typeof invalidationKeys>[0]) =>
  invalidationKeys(spec).map((k) => k[0]);
// parts compared by value: a generated key ends in its params object ({}), a fresh object each time
const startsWith = (key: readonly unknown[], prefix: readonly unknown[]) =>
  prefix.every((part, i) => JSON.stringify(key[i]) === JSON.stringify(part));

describe("A2 writes", () => {
  it("the avatar save refreshes me", () => {
    expect(roots(endpointSpecs.identity.saveMyAvatar)).toEqual(["me"]);
    expect(endpointSpecs.identity.saveMyAvatar.idempotent).toBe(true);
  });

  it("the trial video consent refreshes trials, the trial video reads, the dashboards and the audit log", () => {
    expect(roots(endpointSpecs.trials.recordTrialVideoConsent)).toEqual([
      "trials",
      "trial-video",
      "admin",
      "audit",
    ]);
    expect(endpointSpecs.trials.recordTrialVideoConsent.idempotent).toBe(true);
  });

  it("the business party link refreshes verification, the dashboards and the audit log", () => {
    expect(roots(endpointSpecs.verification.linkBusinessVerificationParty)).toEqual([
      "verification",
      "admin",
      "audit",
    ]);
    expect(endpointSpecs.verification.linkBusinessVerificationParty.idempotent).toBe(true);
  });

  it("the verification review case read is still never kept once unused", () => {
    expect(cacheOptions(endpointSpecs.verification.verificationReviewCase)).toEqual({
      gcTime: 0,
      meta: { persist: false },
    });
  });
});

describe("assistant keys", () => {
  const A = endpointSpecs.assistant;

  it("the keys a hand write puts the answer into are the keys the reads use", () => {
    expect(assistantKeys.sidekick).toEqual(endpointKey(A.sidekickSettings));
    expect(assistantKeys.hints).toEqual(endpointKey(A.aiHints));
    expect(assistantKeys.permissions).toEqual(endpointKey(A.aiPermissions));
    expect(assistantKeys.academyFeatures).toEqual(endpointKey(A.academyAiFeatures));
  });

  it("every generated read sits under the prefix a hand write refreshes", () => {
    const pairs = [
      [A.aiSettings, assistantKeys.aiSettings],
      [A.assistantAvailability, assistantKeys.availability],
      [A.myAiCredits, assistantKeys.myCredits],
      [A.academyAiCredits, assistantKeys.academyCredits],
      [A.aiAllowances, assistantKeys.allowances],
      [A.connectorGrants, assistantKeys.connectorGrants],
    ] as const;
    for (const [spec, prefix] of pairs) {
      expect(startsWith(endpointKey(spec), prefix)).toBe(true);
      expect(endpointKey(spec)[0]).toBe("assistant");
    }
  });

  it("the operator feedback and saved guides keys are the generated ones for their input", () => {
    expect(assistantKeys.operatorFeedback(7)).toEqual(
      endpointKey(A.assistantOperatorFeedbackQuery, { days: 7 }),
    );
    expect(assistantKeys.savedGuides("console")).toEqual(
      endpointKey(A.savedGuidesQuery, { app: "console" }),
    );
  });

  it("both saved-conversation reads sit under the threads root", () => {
    expect(
      startsWith(endpointKey(A.assistantThreadsQuery, { limit: 20 }), assistantKeys.threads),
    ).toBe(true);
    expect(
      startsWith(endpointKey(A.assistantThreadQuery, { id: "t1" }), assistantKeys.threads),
    ).toBe(true);
  });
});

describe("assistant writes and sensitivity", () => {
  const A = endpointSpecs.assistant;

  it("rename, delete and draft feedback refresh the saved conversations", () => {
    for (const w of [A.renameAssistantThread, A.deleteAssistantThread, A.assistantDraftFeedback]) {
      expect(roots(w)).toEqual(["assistantThreads"]);
      expect(w.idempotent).toBe(true);
    }
  });

  it("the workflow opt-in refreshes the workflows", () => {
    expect(roots(A.setAssistantWorkflow)).toEqual(["assistantWorkflows"]);
  });

  it("the cap, grant and guide writes refresh the assistant reads and carry a key", () => {
    for (const w of [A.setMemberAiCap, A.createConnectorGrant, A.saveGuide]) {
      expect(roots(w)).toEqual(["assistant"]);
      expect(w.idempotent).toBe(true);
    }
  });

  it("the saved conversations are not kept once unused and never persisted", () => {
    for (const r of [A.assistantThreadsQuery, A.assistantThreadQuery]) {
      expect(cacheOptions(r)).toEqual({ gcTime: 0, meta: { persist: false } });
    }
  });

  it("the plain reads are cached as before", () => {
    for (const r of [A.myAiCredits, A.aiHints, A.sidekickSettings, A.assistantWorkflows]) {
      expect(cacheOptions(r)).toEqual({});
    }
  });
});

describe("assistant exports", () => {
  it("every hook name the screens import is still exported", () => {
    const names = [
      "useAcademyAiCredits",
      "useAcademyAiFeatures",
      "useAiAllowances",
      "useAiHintPress",
      "useAiHints",
      "useAiOperatorFeedback",
      "useAiOperatorSpend",
      "useAiPermissions",
      "useAiSettings",
      "useAssistantAvailability",
      "useAssistantChat",
      "useAssistantDraftFeedback",
      "useAssistantRun",
      "useAssistantThread",
      "useAssistantThreads",
      "useAssistantWorkflows",
      "useCheckAiProvider",
      "useConnectorConsent",
      "useConnectorGrants",
      "useCreateConnectorGrant",
      "useDeleteAssistantThread",
      "useMyAiCredits",
      "useMyAssistantJobs",
      "useOperatorAcademyAiHealth",
      "useOperatorTicketAiTriage",
      "useRenameAssistantThread",
      "useResetAiHints",
      "useRevokeConnectorGrant",
      "useSaveGuide",
      "useSavedGuides",
      "useSetAcademyAiFeatures",
      "useSetAiPermissions",
      "useSetAiPreferences",
      "useSetAssistantWorkflow",
      "useSetMemberAiCap",
      "useSidekickSettings",
      "useUpdateAiSettings",
    ] as const;
    const exported = assistant as Record<string, unknown>;
    for (const n of names) expect(typeof exported[n], n).toBe("function");
  });
});
