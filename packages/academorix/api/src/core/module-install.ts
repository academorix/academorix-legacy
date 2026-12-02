/**
 * @file module-install.ts
 * @description Installed by default, activated through the Requirements centre (ACA-2564 step 3).
 *
 * Every module in the catalogue (`MODULE_FLAGS`) is installed: it is listed for every academy,
 * never hidden because a flag is off. Its module flag is now the switch (the catalogue default, an
 * operator override, the plan and the business type, all answered by the server), and a module is
 * active only when that switch is on AND every requirement that blocks it is met. A module that is
 * switched on but still owes something says "Installed, needs setup"; one waiting for Academorix's
 * own part (a signed privacy assessment, an engine that is not wired yet) says "Coming" and is
 * never an academy task.
 *
 * The five requirement types are the board's (ACA-2564): an academy acceptance, a named person, a
 * provider connection or verification, a guardian consent and a platform-side item. Where a
 * requirement is read from:
 *
 *   register   a row of the academy's Requirements centre (`GET /tenancy/requirements`): met only
 *              when the server answered `done`; a row the server does not list is not owed by this
 *              academy (card payments off, a school), never ticked
 *   platform   met only while the server has the module switched on: an operator turns such a
 *              module on once Academorix's part is done (flags.ts notes), so off means "Coming"
 *   guardian   never met by the academy: each family answers in the app on first use, the academy
 *              sees the coverage and can't answer for them, so it never blocks activation here
 *
 * Nothing here decides access. The server still enforces every gate (module gates, the community
 * readiness gate, the Stripe account check, consent ledgers); this reads the same answers so the
 * console can say why a module is not live yet. Nothing is pre-ticked: a requirement the reader
 * can't see is `unknown`, never met. Every acceptance stays recorded server-side with who, when and
 * the text version (ACA-2165 / ACA-2585); this file records nothing.
 *
 * The key unions are written out (not `(typeof X)[number]`) so an Encore endpoint may name them.
 */
import type { RequirementKey, RequirementStatus } from "@academorix/domain";

import type { ModuleKey } from "./flags";

/** The five requirement types of the Requirements centre board (ACA-2564). */
export type ModuleRequirementType =
  | "academy_acceptance"
  | "named_person"
  | "provider"
  | "guardian_consent"
  | "platform";

/** Every requirement type, in the board's order. */
export const MODULE_REQUIREMENT_TYPES: readonly ModuleRequirementType[] = [
  "academy_acceptance",
  "named_person",
  "provider",
  "guardian_consent",
  "platform",
];

/** The requirements a module can wait for. */
export type ModuleRequirementId =
  | "safeguarding_lead"
  | "payout_details"
  | "business_verification"
  | "sms_sender_name"
  | "footbar_guardian_consent"
  | "marketing_guardian_opt_in"
  | "community_dpia"
  | "person_registry"
  | "mediaday_dpia"
  | "showcase_renderer"
  | "showcase_dpia";

/** Every module requirement id (checked against the union by `satisfies`). */
export const MODULE_REQUIREMENT_IDS = [
  "safeguarding_lead",
  "payout_details",
  "business_verification",
  "sms_sender_name",
  "footbar_guardian_consent",
  "marketing_guardian_opt_in",
  "community_dpia",
  "person_registry",
  "mediaday_dpia",
  "showcase_renderer",
  "showcase_dpia",
] as const satisfies readonly ModuleRequirementId[];

/** Where a requirement's answer comes from (see the file header). */
export type ModuleRequirementSource = "register" | "platform" | "guardian";

/** One thing a module waits for. */
export interface ModuleRequirement {
  id: ModuleRequirementId;
  type: ModuleRequirementType;
  source: ModuleRequirementSource;
  /** The Requirements centre row it reads (`source: "register"` only), else null. */
  register: RequirementKey | null;
  /**
   * True: the module is not active until this is met, because the server refuses without it.
   * False: shown so the academy knows, but the module runs without it.
   */
  blocks: boolean;
}

const register = (
  id: ModuleRequirementId,
  type: ModuleRequirementType,
  key: RequirementKey,
  blocks: boolean,
): ModuleRequirement => ({ id, type, source: "register", register: key, blocks });
const platform = (id: ModuleRequirementId): ModuleRequirement => ({
  id,
  type: "platform",
  source: "platform",
  register: null,
  blocks: true,
});
const guardian = (id: ModuleRequirementId): ModuleRequirement => ({
  id,
  type: "guardian_consent",
  source: "guardian",
  register: null,
  blocks: false,
});

/**
 * What each module waits for, in the order the module's page lists it. A module not named here
 * needs nothing beyond its switch. Only requirements with an answer the server already gives are
 * listed (medical lead and payroll admin are not modelled yet, ACA-2564 scan gap 7).
 *
 * - community: Academorix signs its privacy assessment (CD-9); the server's readiness gate refuses
 *   every post while the academy has no safeguarding lead.
 * - messages: the safeguarding lead oversees threads (shown; the server does not refuse without it).
 * - payments: card payments settle only to an active Stripe account (the server's account check);
 *   the business verification gates Academorix Pay, not the module.
 * - marketing: the SMS sender name for SMS sends; each family's opt-in (the consent ledger).
 * - wearables: each family's consent to share Footbar data, given per athlete in the app.
 * - globalIds / mediaday / showcase: Academorix's own part, never an academy task.
 */
export const MODULE_REQUIREMENTS: Readonly<
  Partial<Record<ModuleKey, readonly ModuleRequirement[]>>
> = {
  community: [
    platform("community_dpia"),
    register("safeguarding_lead", "named_person", "safeguarding_lead", true),
  ],
  messages: [register("safeguarding_lead", "named_person", "safeguarding_lead", false)],
  payments: [
    register("payout_details", "provider", "payout_details", true),
    register("business_verification", "provider", "business_verification", false),
  ],
  marketing: [
    register("sms_sender_name", "provider", "sms_sender_name", false),
    guardian("marketing_guardian_opt_in"),
  ],
  wearables: [guardian("footbar_guardian_consent")],
  globalIds: [platform("person_registry")],
  mediaday: [platform("mediaday_dpia")],
  showcase: [platform("showcase_renderer"), platform("showcase_dpia")],
};

/** What a module waits for (empty: nothing beyond its switch). */
export const moduleRequirementsOf = (module: ModuleKey): readonly ModuleRequirement[] =>
  MODULE_REQUIREMENTS[module] ?? [];

/**
 * Where one requirement stands for this academy:
 *   met        the server answered it done (register), or the module is on (platform)
 *   to_do      the academy owes it and has not finished it (asked again and rejected count here)
 *   in_review  sent, waiting for a person at Academorix
 *   not_owed   the academy's Requirements centre does not list it (it does not apply)
 *   coming     Academorix's own part is not done yet
 *   coverage   families answer it themselves; the academy sees how many have
 *   unknown    the reader can't see the answer (never shown as met)
 */
export type ModuleRequirementStatus =
  | "met"
  | "to_do"
  | "in_review"
  | "not_owed"
  | "coming"
  | "coverage"
  | "unknown";

/**
 * A module's state on its card:
 *   active       switched on and nothing that blocks it is open
 *   needs_setup  installed and switched on, but a blocking requirement is still open
 *   coming       installed; Academorix's own part is not done yet
 *   off          installed and switched off for this academy (an operator can switch it on)
 *   not_in_plan  installed, but the academy's plan does not include it
 */
export type ModuleInstallState = "active" | "needs_setup" | "coming" | "off" | "not_in_plan";

/** The server's answers a module's state is read from. */
export interface ModuleInstallFacts {
  /** The module switch as the server answered it (catalogue default, overrides, plan, type). */
  switchedOn: boolean;
  /** Whether the plan includes it; null while the plan is unknown. */
  inPlan: boolean | null;
  /**
   * The academy's Requirements centre rows by key (`GET /tenancy/requirements` items), or null
   * while it loads or when the reader may not read it.
   */
  register: ReadonlyMap<RequirementKey, RequirementStatus> | null;
}

/** One requirement with where it stands. */
export interface ModuleRequirementRow {
  requirement: ModuleRequirement;
  status: ModuleRequirementStatus;
}

/** A module's state and its requirements, as the card and the module page show them. */
export interface ModuleInstall {
  module: ModuleKey;
  state: ModuleInstallState;
  requirements: ModuleRequirementRow[];
  /** True while some blocking requirement could not be read (the state then trusts the switch). */
  unverified: boolean;
}

/** Where one requirement stands, from the server's answers. */
export function requirementStatus(
  req: ModuleRequirement,
  facts: Pick<ModuleInstallFacts, "switchedOn" | "register">,
): ModuleRequirementStatus {
  if (req.source === "guardian") return "coverage";
  if (req.source === "platform") return facts.switchedOn ? "met" : "coming";
  if (!facts.register || !req.register) return "unknown";
  const status = facts.register.get(req.register);
  if (status === undefined) return "not_owed";
  if (status === "done") return "met";
  return status === "in_review" ? "in_review" : "to_do";
}

/** True when a requirement no longer holds the module back. */
const cleared = (s: ModuleRequirementStatus): boolean =>
  s === "met" || s === "not_owed" || s === "coverage";

/**
 * A module's state: Coming while Academorix's part is open, then the plan, then the switch, then
 * the academy's own blocking requirements. A blocking requirement the reader can't see leaves the
 * state to the switch and marks it `unverified` (never "met", never a guess that it is open).
 */
export function moduleInstall(module: ModuleKey, facts: ModuleInstallFacts): ModuleInstall {
  const requirements = moduleRequirementsOf(module).map((requirement) => ({
    requirement,
    status: requirementStatus(requirement, facts),
  }));
  const blocking = requirements.filter((r) => r.requirement.blocks);
  const unverified = blocking.some((r) => r.status === "unknown");
  const state: ModuleInstallState = blocking.some((r) => r.status === "coming")
    ? "coming"
    : facts.inPlan === false
      ? "not_in_plan"
      : !facts.switchedOn
        ? "off"
        : blocking.some((r) => !cleared(r.status) && r.status !== "unknown")
          ? "needs_setup"
          : "active";
  return { module, state, requirements, unverified };
}

/** The register rows of a requirements answer, by key (the input `moduleInstall` reads). */
export function registerOf(
  items: readonly { key: RequirementKey; status: RequirementStatus }[] | null | undefined,
): ReadonlyMap<RequirementKey, RequirementStatus> | null {
  return items ? new Map(items.map((i) => [i.key, i.status] as const)) : null;
}
