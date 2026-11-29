import { needsApproval, validateContent, type MarketingContent } from "@academorix/domain";

/** One check of the explicit validation stage (backlog 12.19) shown before a campaign is scheduled. */
export interface ReadinessCheck {
  key: "content" | "audience" | "approval";
  status: "pass" | "fail" | "info";
  /** The first problem (content), or null. Wording is resolved client-side from `key` + status. */
  detail: string | null;
}

export interface ReadinessWire {
  ready: boolean;
  checks: ReadinessCheck[];
}

export interface ReadinessInput {
  content: MarketingContent | null | undefined;
  /** Distinct users reachable on the chosen channels after consent. */
  reachable: number;
  approvalThreshold: number;
}

/** Pure: what `scheduleCampaign` would reject or route to approval, reported without side effects. */
export function campaignReadiness(i: ReadinessInput): ReadinessWire {
  const problems = i.content?.default ? validateContent(i.content) : ["Write the message"];
  const checks: ReadinessCheck[] = [
    { key: "content", status: problems.length ? "fail" : "pass", detail: problems[0] ?? null },
    { key: "audience", status: i.reachable > 0 ? "pass" : "fail", detail: null },
    {
      key: "approval",
      status: needsApproval(i.reachable, i.approvalThreshold) ? "info" : "pass",
      detail: null,
    },
  ];
  return { ready: checks.every((c) => c.status !== "fail"), checks };
}
