import type { StandardKey } from "../../contracts/academies";
import type { EntityRef, RequirementEntity } from "../../contracts/entities";
import { ApiError } from "../errors";
import { blocks, PACK, REQUIREMENTS, standardOf, STANDARDS } from "./academies-data";
import { scorecardPillars, staffMembers } from "./academies";
import { LOCAL_TODAY, type OfficialKey } from "./base";
import { caseIdOf, casesOfAcademy } from "./cases";
import { requirementsWithEvidence } from "./evidence-data";
import { STANDARD_META } from "./standards-data";
import { academyInReach, addDays, notFound } from "./reach";
import type { Caller, FixtureState } from "./runtime";

/*
 * REQUIREMENTS as entities (board CcEntityDrawersP1, "a compliance item, opened from an
 * academy's requirements"): one standard of the pack in force for one academy, and for one branch
 * where the standard is asked per branch. Its id is `<academy id>~<standard key>[~<branch id>]`.
 *
 * Everything here is worked out from what the academy page and the scorecard already say, so the
 * drawer can never disagree with them: the status is the academy's requirement list (with the
 * evidence decided in the demo), the points are the scorecard's, the figure is the scorecard's
 * measure. People appear only for the four standards that rest on an adult's credential, as the
 * academy's own staff (adults, never a child).
 */

const SEPARATOR = "~";

/** The standards that rest on one credential of each adult. */
const CREDENTIAL_OF: Partial<
  Record<
    StandardKey,
    "background_check" | "coaching_licence" | "first_aid" | "safeguarding_training"
  >
> = {
  "people.background_check": "background_check",
  "people.coaching_licence": "coaching_licence",
  "people.first_aid": "first_aid",
  "safeguarding.training_coverage": "safeguarding_training",
};

/** Days the academy has to answer a requirement asked of it. */
const DAYS_TO_ANSWER = 14;
/** How long ago the sample asks were made. */
const ASKED_DAYS_AGO = 5;

/** Whether the caller may remind the academy: the licensing and the evidence roles. */
export const mayRemind = (caller: Caller) =>
  caller.official.can.planLicences || caller.official.can.reviewEvidence;

export function requirementEntity(
  caller: Caller,
  id: string,
  state: FixtureState,
): RequirementEntity {
  const [academyId, standardKey, branchId, ...rest] = id.split(SEPARATOR);
  if (!academyId || !standardKey || rest.length > 0) throw notFound();
  const a = academyInReach(caller, academyId);
  const std = STANDARDS.find((s) => s.key === standardKey);
  if (!std) throw notFound();
  const branch = branchId ? a.branches.find((b) => b.id === branchId) : undefined;
  if (branchId && !branch) throw notFound();

  const req = requirementsWithEvidence(state, a.key, REQUIREMENTS[a.key]);
  const open = req.open.find(
    (o) => o.standard === std.key && (a.branches[o.branch ?? -1]?.id ?? undefined) === branchId,
  );
  const applicant = a.licence.status === "applicant";
  const status = open ? open.status : applicant ? "not_yet" : "approved";

  const pillars = scorecardPillars(caller, a);
  const scored = pillars?.flatMap((p) => p.standards).find((s) => s.key === std.key) ?? null;
  const sent = open?.detail?.key === "sent_on" ? String(open.detail.params?.date ?? "") : "";
  const asked =
    status === "needs_academy" ? addDays(LOCAL_TODAY, -ASKED_DAYS_AGO) : sent || undefined;
  const due = status === "needs_academy" && asked ? addDays(asked, DAYS_TO_ANSWER) : undefined;

  const credential = CREDENTIAL_OF[std.key];
  const people =
    credential && status !== "approved" && !applicant
      ? staffMembers(caller.world, a)
          .filter(
            (m) =>
              blocks(m.credentials[credential].status) ||
              m.credentials[credential].status === "expiring",
          )
          .sort(
            (x, y) =>
              Number(blocks(y.credentials[credential].status)) -
              Number(blocks(x.credentials[credential].status)),
          )
          .slice(0, 4)
          .map((m) => ({
            staffId: m.id,
            name: m.name,
            initials: m.initials,
            picture: m.picture,
            roleKey: m.roleKey,
            branchId: m.branchId,
            credential,
            status: m.credentials[credential].status,
            date: m.credentials[credential].date ?? m.credentials[credential].sentOn,
            maskedReference: m.credentials[credential].maskedReference,
          }))
      : [];

  const reminder = state.requirementReminders?.[id];
  const sections = caller.official.can.sections;
  const cases = sections.includes("cases")
    ? casesOfAcademy(caller, a.key, state).filter((c) => !c.closed && c.seed.standard === std.key)
    : [];
  const related: EntityRef[] = [
    { kind: "academy", id: a.id },
    ...cases.map((c) => ({ kind: "case" as const, id: caseIdOf(caller.world, c.seed) })),
  ];
  return {
    kind: "requirement",
    id,
    academy: { id: a.id, name: a.name },
    standardKey: std.key,
    standardId: std.key,
    pillar: standardOf(std.key).pillar,
    packVersion: PACK.version,
    status,
    source: std.source,
    renewal: STANDARD_META[std.key]!.renewal,
    verifiers: STANDARD_META[std.key]!.verifiers,
    gate: std.gate,
    branch: branch ? { id: branch.id, name: branch.name } : undefined,
    detail: open?.detail,
    asked,
    due,
    workedOutAt: caller.world.workedOutAt,
    effect: scored ? { pointsOff: scored.weight - scored.points, weight: scored.weight } : null,
    evidence: scored?.value ?? null,
    people,
    corrective: due ? { becomesOn: due } : null,
    reminded: reminder
      ? { on: reminder.on, by: caller.world.officialRef(reminder.by as OfficialKey) }
      : null,
    related,
    can: {
      openAcademy: true,
      openStandard: sections.includes("standards"),
      remind: mayRemind(caller) && status === "needs_academy" && reminder?.on !== LOCAL_TODAY,
    },
  };
}

/** The reminder: once a day for each requirement, only while it is the academy's to do. */
export function remindRequirement(
  caller: Caller,
  id: string,
  state: FixtureState,
): { remindedOn: string } {
  const entity = requirementEntity(caller, id, state);
  if (!mayRemind(caller))
    throw new ApiError("permission_denied", "Your role cannot send this reminder.");
  if (entity.status !== "needs_academy")
    throw new ApiError(
      "failed_precondition",
      "This requirement needs nothing from the academy.",
      [],
      "not_open",
    );
  if (state.requirementReminders[id]?.on === LOCAL_TODAY)
    throw new ApiError(
      "failed_precondition",
      "A reminder was already sent today.",
      [],
      "already_reminded",
    );
  state.requirementReminders[id] = { by: caller.official.key, on: LOCAL_TODAY };
  return { remindedOn: LOCAL_TODAY };
}
