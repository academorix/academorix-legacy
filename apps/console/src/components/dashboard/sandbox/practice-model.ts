/*
 * Pure rules for the practice academy page (R1-46): readiness grouped by area and the parts a
 * copy to live takes. No React, so it runs under node:test. The server owns the readiness steps
 * (`GET /tenancy/readiness`); only the grouping into areas lives here, by step id.
 */

export type ReadinessAreaId = "academy" | "billing" | "people" | "data" | "other";

export interface AreaStep {
  id: string;
  state: "not_started" | "in_progress" | "done" | "blocked";
  required: boolean;
}

export const READINESS_AREA_ORDER: readonly ReadinessAreaId[] = [
  "academy",
  "billing",
  "people",
  "data",
  "other",
];

const AREA_OF: Readonly<Record<string, ReadinessAreaId>> = {
  companyInfo: "academy",
  profile: "academy",
  domain: "academy",
  plan: "billing",
  payments: "billing",
  payouts: "billing",
  team: "people",
  coach: "people",
  athletes: "people",
  families: "people",
  sampleData: "data",
};

export const areaOfStep = (id: string): ReadinessAreaId => AREA_OF[id] ?? "other";

export interface ReadinessArea<T extends AreaStep> {
  area: ReadinessAreaId;
  steps: T[];
  done: number;
  /** Required steps not yet done: what stops Go live in this area. */
  requiredOpen: number;
}

/** Group steps by area in a fixed order, keeping the server's order inside each area; empty areas are left out. */
export function groupByArea<T extends AreaStep>(steps: readonly T[]): ReadinessArea<T>[] {
  return READINESS_AREA_ORDER.map((area) => {
    const inArea = steps.filter((s) => areaOfStep(s.id) === area);
    return {
      area,
      steps: inArea,
      done: inArea.filter((s) => s.state === "done").length,
      requiredOpen: inArea.filter((s) => s.required && s.state !== "done").length,
    };
  }).filter((a) => a.steps.length > 0);
}

export type CopyPart = "branding" | "sports" | "levelLabels" | "settings" | "plans";

/** What a copy to live takes, as the server documents it. Display order. */
export const COPY_PARTS: readonly CopyPart[] = [
  "branding",
  "sports",
  "levelLabels",
  "settings",
  "plans",
];

/** What a copy never touches. */
export const COPY_NEVER = ["people", "money", "secrets", "files"] as const;

/** Parts to show after a copy: the ones copied, then the ones left out. */
export function copyOutcome(r: { copied: readonly CopyPart[]; skipped: readonly CopyPart[] }) {
  return {
    copied: COPY_PARTS.filter((p) => r.copied.includes(p)),
    skipped: COPY_PARTS.filter((p) => r.skipped.includes(p)),
  };
}
