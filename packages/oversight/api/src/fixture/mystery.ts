import type {
  MysteryApi,
  MysteryReveal,
  MysteryReveals,
  MysteryScenario,
  MysteryState,
  MysteryVisit,
} from "../contracts/mystery";
import { checkItemAnswer, reasonProblem } from "../checklist";
import { ApiError } from "../core/errors";
import { LOCAL_TODAY, type AcademyKey } from "./base";
import { BASE_PACKS, itemsOfVersion, SCENARIOS } from "./checklist-packs";
import { allInspections, INSPECTOR_LEAVE, inspectionLeaf } from "./inspections-data";
import { academyInReach, addDays, inReach } from "./reach";
import type { Caller, FixtureRuntime } from "./runtime";
import { auditVisit, invalid, nextId, nowIso, precondition, rulesOf } from "./spine";
import type { StoredMystery } from "./spine-data";

/*
 * The mystery visit on sample data (`contracts/mystery.ts`): a restricted capability. A mystery visit is
 * kept apart from every list of visits; only an official with `can.planMysteryVisits` and the inspector it
 * is assigned to can read it, and anyone else is told nothing more than that they may not. It is never on
 * the academy's side until the reveal, its findings are not corrective actions, and its audit line names
 * neither an academy nor an inspection.
 */

const KNOWN_AFTER_VISITS = 3;
const minutes = (n: number) => n * 60_000;

const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

/**
 * Who may see or act on a mystery visit: the inspector it is given to, or a planner (the restricted right)
 * whose reach holds the academy. A planner of one office never learns of another office's mystery visits;
 * anyone else is told what is told for a visit that does not exist. Pure.
 */
export const mysteryVisibleTo = (who: {
  assigned: boolean;
  planner: boolean;
  academyInReach: boolean;
}): boolean => who.assigned || (who.planner && who.academyInReach);

export function mysteryFixture(rt: FixtureRuntime): MysteryApi {
  const planner = (): Caller => {
    const caller = rt.caller("inspections");
    if (!caller.official.can.planMysteryVisits)
      throw new ApiError("permission_denied", "Your role cannot do this.");
    return caller;
  };
  const dueMs = (m: StoredMystery, rulesMinutes: number) =>
    m.leftAt ? Date.parse(m.leftAt) + minutes(rulesMinutes + m.extraMinutes) : undefined;
  const checklistMinutes = () => rulesOf(rt).mysteryChecklistMinutes;
  const stateOf = (m: StoredMystery): MysteryState => {
    if (m.revealedAt) return "revealed";
    if (m.submittedAt) return "submitted";
    if (!m.stampedAt) return "planned";
    if (!m.leftAt) return "on_site";
    return rt.nowMs() > dueMs(m, checklistMinutes())! ? "window_closed" : "checklist_due";
  };
  const scenarioOf = (key: string) => SCENARIOS.find((s) => s.key === key);
  const itemsOf = (key: string) => {
    const pack = BASE_PACKS.find((p) => p.packId === `pack_mystery_${key}`)!;
    return itemsOfVersion(pack.versions[0]!);
  };
  const view = (caller: Caller, m: StoredMystery): MysteryVisit => {
    const academy = caller.world.academy(m.academy as AcademyKey);
    const branch = academy.branches[m.branch] ?? academy.branches[0]!;
    const scenario = scenarioOf(m.scenarioKey)!;
    const due = dueMs(m, checklistMinutes());
    return {
      id: m.id,
      academy: caller.world.academyRef(m.academy as AcademyKey),
      branch: { id: branch.id, name: branch.name },
      scenario: { key: scenario.key, title: scenario.title },
      window: m.window,
      inspector: caller.world.officialRef(m.inspector),
      plannedBy: caller.world.officialRef(m.plannedBy),
      state: stateOf(m),
      ...(m.stampedAt ? { stampedAt: m.stampedAt } : {}),
      ...(m.leftAt ? { leftAt: m.leftAt } : {}),
      ...(due && !m.submittedAt ? { checklistDueBy: new Date(due).toISOString() } : {}),
      ...(m.submittedAt ? { submittedAt: m.submittedAt } : {}),
      findings: m.findings,
      ...(m.submittedAt && !m.revealedAt
        ? { revealDueBy: addDays(m.submittedAt.slice(0, 10), rulesOf(rt).mysteryRevealDays) }
        : {}),
      ...(m.revealedAt ? { revealedAt: m.revealedAt } : {}),
    };
  };
  const visibleTo = (caller: Caller, m: StoredMystery): boolean =>
    mysteryVisibleTo({
      assigned: m.inspector === caller.official.key,
      planner: caller.official.can.planMysteryVisits,
      academyInReach: inReach(caller, caller.world.academy(m.academy as AcademyKey)),
    });
  const find = (caller: Caller, id: string): StoredMystery => {
    const m = rt.state.spine.mystery.find((x) => x.id === id);
    // Someone who may not know of mystery visits is told the same as for a visit that does not exist.
    if (!m) throw new ApiError("not_found", "Not found.");
    if (!visibleTo(caller, m)) throw new ApiError("not_found", "Not found.");
    return m;
  };

  return {
    listMysteryScenarios: () =>
      rt.read("listMysteryScenarios", (): MysteryScenario[] => {
        planner();
        return SCENARIOS.map((s) => ({
          key: s.key,
          title: s.title,
          brief: s.brief,
          items: itemsOf(s.key).length,
          packId: `pack_mystery_${s.key}`,
          version: 1,
          minutes: s.minutes,
        }));
      }),

    listMysteryVisits: () =>
      rt.read("listMysteryVisits", (): MysteryVisit[] => {
        const caller = rt.caller("inspections");
        const can = caller.official.can;
        if (!can.planMysteryVisits && !can.conductInspections)
          throw new ApiError("permission_denied", "Your role cannot do this.");
        return rt.state.spine.mystery
          .filter((m) => visibleTo(caller, m))
          .map((m) => view(caller, m));
      }),

    planMysteryVisit: (input) =>
      rt.write("planMysteryVisit", input.idempotencyKey, (): MysteryVisit => {
        const caller = planner();
        const academy = academyInReach(caller, input.academyId);
        const branch = academy.branches.findIndex((b) => b.id === input.branchId);
        if (branch < 0) invalid("branchId", "Choose a branch of this academy.");
        const scenario = scenarioOf(String(input.scenarioKey ?? ""));
        if (!scenario) invalid("scenarioKey", "Choose a scenario.");
        const w = input.window;
        if (!w || !isIso(w.from) || !isIso(w.to) || Date.parse(w.to) <= Date.parse(w.from))
          invalid("window", "A window that ends after it begins.");
        if (Date.parse(w.to) - Date.parse(w.from) > 14 * 86_400_000)
          invalid("window", "A window of at most 14 days.");
        if (w.to.slice(0, 10) < LOCAL_TODAY) invalid("window", "The window is in the past.");
        const leaf = inspectionLeaf({ academy: academy.key, branch });
        const inspector = caller.world.officials.find(
          (o) => o.id === input.inspectorId && o.role === "inspector" && o.can.conductInspections,
        );
        if (!inspector || !inspector.leaves.includes(leaf))
          invalid("inspectorId", "Choose an inspector who covers this branch.");
        // The academy must not have met the inspector: not one of its last visits.
        const known = allInspections(rt.state)
          .filter((i) => i.academy === academy.key && i.status === "done")
          .sort((a, b) => b.date.localeCompare(a.date))
          .slice(0, KNOWN_AFTER_VISITS)
          .some((i) => i.inspector === inspector!.key);
        if (known)
          throw precondition(
            "inspector_known",
            "The academy has met this inspector in its recent visits.",
          );
        const leave = INSPECTOR_LEAVE.some(
          (l) =>
            l.inspector === inspector!.key &&
            l.from <= w.to.slice(0, 10) &&
            l.to >= w.from.slice(0, 10),
        );
        if (leave)
          throw precondition("inspector_on_leave", "The inspector is on leave in that window.");
        const m: StoredMystery = {
          id: nextId(rt, "mys"),
          academy: academy.key,
          branch,
          scenarioKey: scenario!.key,
          window: { from: w.from, to: w.to },
          inspector: inspector!.key,
          plannedBy: caller.official.key,
          plannedAt: nowIso(rt),
          extraMinutes: 0,
          answers: {},
          findings: 0,
          stamps: [],
        };
        rt.state.spine.mystery = [...rt.state.spine.mystery, m];
        // The audit line names neither the academy nor the visit.
        auditVisit(rt, caller, null, "restricted_record_changed");
        return view(caller, m);
      }),

    submitMysteryChecklist: (input) =>
      rt.write("submitMysteryChecklist", input.idempotencyKey, (): MysteryVisit => {
        const caller = rt.caller("inspections");
        const m = rt.state.spine.mystery.find(
          (x) => x.id === input.visitId && x.inspector === caller.official.key,
        );
        if (!m) throw new ApiError("not_found", "Not found.");
        if (m.submittedAt)
          throw precondition("already_answered", "The checklist was already sent.");
        if (!m.stampedAt) throw precondition("not_started", "Start the visit first.");
        if (!m.leftAt) throw precondition("not_ready", "Stamp the end of the visit first.");
        if (rt.nowMs() > dueMs(m, checklistMinutes())!)
          throw precondition("window_closed", "The time to answer has ended.");
        const items = itemsOf(m.scenarioKey);
        if (!Array.isArray(input.answers) || input.answers.length !== items.length)
          invalid("answers", `Answer all ${items.length} items.`);
        let findings = 0;
        const answers: StoredMystery["answers"] = {};
        for (const a of input.answers) {
          const item = items.find((i) => i.key === a?.itemKey);
          if (!item || a.itemKey in answers)
            invalid("answers", "Answer each item of the scenario once.");
          const check = checkItemAnswer(item!, a.value, { today: LOCAL_TODAY });
          if (!check.ok) invalid("answers", check.message);
          if (check.outcome === "not_met") findings += 1;
          answers[a.itemKey] = a.value;
        }
        m.answers = answers;
        m.findings = findings;
        m.submittedAt = nowIso(rt);
        return view(caller, m);
      }),

    extendMysteryChecklist: (input) =>
      rt.write("extendMysteryChecklist", input.idempotencyKey, (): MysteryVisit => {
        const caller = planner();
        const m = find(caller, input.visitId);
        if (!Number.isInteger(input.minutes) || input.minutes < 5 || input.minutes > 120)
          invalid("minutes", "From 5 to 120 minutes.");
        if (!m.leftAt || m.submittedAt)
          throw precondition("not_waiting", "There is no checklist waiting for more time.");
        // More time is a grant to be accounted for: at most two hours in all, and every grant is audited.
        const cap = rulesOf(rt).mysteryExtensionMaxMinutes;
        if (m.extraMinutes + input.minutes > cap)
          invalid("minutes", `At most ${cap} minutes of extra time in all.`);
        const problem = reasonProblem(input.reason);
        if (problem) invalid("reason", problem);
        m.extraMinutes += input.minutes;
        m.extensions = [
          ...(m.extensions ?? []),
          {
            minutes: input.minutes,
            reason: input.reason.trim(),
            by: caller.official.key,
            at: nowIso(rt),
          },
        ];
        auditVisit(rt, caller, null, "restricted_record_changed");
        return view(caller, m);
      }),

    revealMystery: (input) =>
      rt.write("revealMystery", input.idempotencyKey, (): MysteryVisit => {
        const caller = planner();
        const m = find(caller, input.visitId);
        if (m.revealedAt) throw precondition("already_done", "The academy was already told.");
        if (!m.submittedAt) throw precondition("not_submitted", "Wait for the checklist.");
        m.revealedAt = nowIso(rt);
        auditVisit(rt, caller, null, "restricted_record_changed");
        return view(caller, m);
      }),

    getMysteryReveal: () =>
      rt.read("getMysteryReveal", (): MysteryReveals => {
        const { academy } = rt.state.academySide.viewer;
        return {
          reveals: rt.state.spine.mystery
            .filter((m) => m.academy === academy && m.revealedAt)
            .map((m): MysteryReveal => ({
              visitId: m.id,
              date: m.window.from.slice(0, 10),
              scenario: { key: m.scenarioKey, title: scenarioOf(m.scenarioKey)!.title },
              revealedAt: m.revealedAt!,
              findings: m.findings,
              next: m.findings > 0 ? "announced_follow_up" : "none",
            })),
        };
      }),
  };
}
