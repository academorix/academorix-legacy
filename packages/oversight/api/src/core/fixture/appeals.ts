import type {
  AppealAgainst,
  FileAppealInput,
  AppealEffect,
  AppealMember,
  AppealOutcome,
  AppealRegisterLine,
  AppealsApi,
  AppealView,
  EnforcementLadder,
  LadderExample,
  LadderRow,
} from "../../contracts/appeals";
import type { CaseEntry, CaseLadderStep } from "../../contracts/cases";
import { ApiError, type ApiFieldError } from "../errors";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import { refuseAPerson } from "./academy-notes";
import { AGREEMENTS_NEEDED, appealPending, COMMITTEE_SIZE } from "./appeals-data";
import { committeeOf } from "./appeals-parts";
import { LOCAL_NOW, LOCAL_TODAY } from "./base";
import { caseIdOf, casesSummary, caseTimeline } from "./cases";
import {
  CASE_SEEDS,
  caseLeaf,
  caseStanding,
  licenceAfterAppeal,
  seedsOf,
  type CaseStanding,
} from "./cases-data";
import { attachFiles, claimFile, officialUploader } from "./files";
import type { Uploader } from "./files-data";
import { addDays, notFound } from "./reach";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import type { World } from "./world";

/*
 * Appeals and the enforcement ladder on sample data (boards CcAppeal and CcEnforcementMap). An
 * appeal belongs to its case: the same reach, the same four eyes, the same append-only timeline.
 * Every window and limit is read from the authority's profile; nothing here names a number of
 * days. A committee member may open the appeal of a case outside their own reach: sitting is
 * their reach for that one case.
 */

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function fail(field: string, message: string): ApiError {
  return new ApiError("invalid_argument", "Some fields need another look.", [{ field, message }]);
}

/** The next working day on or after `days` days from today (the sample world's Saturday and Sunday skipped). */
function hearingDefault(days: number): string {
  const day = addDays(LOCAL_TODAY, days);
  const wd = new Date(`${day}T00:00:00Z`).getUTCDay();
  return wd === 6 ? addDays(day, 2) : wd === 0 ? addDays(day, 1) : day;
}

const DEFAULT_HEARING_DAYS = 21;

interface Found {
  c: CaseStanding;
  seat: AppealMember | null;
}

/** The case with its appeal, for the official who may see it: reach and section, or a seat. */
function findAppeal(caller: Caller, caseId: string, state: FixtureState): Found {
  const { world, official } = caller;
  const seed = seedsOf(state).find((s) => caseIdOf(world, s) === caseId);
  if (!seed) throw notFound();
  const c = caseStanding(state, seed);
  if (!c.appeal) throw notFound();
  const seat = committeeOf(world, c).members.find((m) => m.official.id === official.id) ?? null;
  const sees = official.can.sections.includes("cases") && official.leaves.includes(caseLeaf(seed));
  if (!sees && !seat) throw notFound();
  return { c, seat };
}

const stepEntry = (entries: readonly CaseEntry[], step: AppealAgainst) =>
  [...entries].reverse().find((e) => e.kind === step);

function registerNow(world: World, c: CaseStanding, state: FixtureState): AppealRegisterLine {
  const a = world.academy(c.seed.academy);
  return {
    licenceStatus: licenceAfterAppeal(state, c.seed.academy)?.status ?? a.licence.status,
    measure: c.measure,
    appealInProgress: appealPending(c.appeal),
  };
}

function effectOf(
  caller: Caller,
  c: CaseStanding,
  outcome: AppealOutcome,
  newEnd: string | undefined,
  state: FixtureState,
): AppealEffect {
  const { world } = caller;
  const before = registerNow(world, c, state);
  const problems: AppealEffect["problems"] extends readonly (infer P)[] ? P[] : never = [];
  const until = c.measure?.until;
  if (outcome === "vary") {
    if (!newEnd || !DAY.test(newEnd)) problems.push({ field: "newEnd", reason: "required" });
    else if (newEnd <= LOCAL_TODAY) problems.push({ field: "newEnd", reason: "not_future" });
    else if (until && newEnd >= until) problems.push({ field: "newEnd", reason: "not_shorter" });
  }
  const measureAppealed = c.appeal?.against === "measure";
  const after: AppealRegisterLine = { ...before, appealInProgress: false };
  if (measureAppealed && outcome === "set_aside") {
    after.licenceStatus = "licensed";
    after.measure = undefined;
  } else if (measureAppealed && outcome === "vary" && c.measure && newEnd && !problems.length)
    after.measure = { kind: c.measure.kind, until: newEnd };
  return {
    outcome,
    register: { before, after },
    measureEndsOn: after.measure?.until,
    latestEnd: until ? addDays(until, -1) : undefined,
    problems,
  };
}

function build(caller: Caller, found: Found, state: FixtureState): AppealView {
  const { world, official } = caller;
  const { c, seat } = found;
  const a = c.appeal!;
  const refs = world.def.refs;
  const entries = caseTimeline(caller, c, state);
  const step = stepEntry(entries, a.against) ?? entries[entries.length - 1]!;
  const issuedOn = step.at.slice(0, 10);
  const days =
    a.against === "measure"
      ? world.profile.appealWindowDays.measure
      : world.profile.appealWindowDays.warning;
  const endsOn = addDays(issuedOn, days);
  const onTime = a.filedOn <= endsOn;
  const daysLate = onTime
    ? 0
    : Math.round(
        (Date.parse(`${a.filedOn}T00:00:00Z`) - Date.parse(`${endsOn}T00:00:00Z`)) / 86_400_000,
      );
  const committee = committeeOf(world, c);
  const law = world.def.law;
  const d = a.decision;
  const confirmed = new Set(d?.confirmations.map((x) => x.by));
  const fineEntry = [...entries].reverse().find((e) => e.fine);
  const academy = world.academy(c.seed.academy);
  const stored = state.appeals[c.seed.serial];
  const effect =
    d && !d.decidedAt ? effectOf(caller, c, d.outcome, d.newEnd, state).register.after : undefined;
  const hearing = a.hearing
    ? (() => {
        const held =
          a.hearing.date < LOCAL_TODAY ||
          (a.hearing.date === LOCAL_TODAY && a.hearing.time < LOCAL_NOW.slice(11, 16));
        return {
          date: a.hearing.date,
          time: a.hearing.time,
          place: world.def.appealHearingPlace,
          held,
          academyAttended: held ? true : undefined,
        };
      })()
    : null;
  const isChair = seat?.seat === "chair";
  return {
    revision: revisionOf(state, `appeal:${c.seed.serial}`),
    id: `${refs.appeal}-${a.serial}`,
    caseId: caseIdOf(world, c.seed),
    caseTitleKey: c.seed.titleKey,
    academy: { id: academy.id, name: academy.name },
    licenceNumber: academy.licence.number,
    officeId: academy.officeId,
    status: a.status,
    filed: { on: a.filedOn, at: a.filedAt, by: "academy_owner" },
    against: {
      step: a.against,
      issuedOn,
      entry: step,
      measure: a.against === "measure" ? (c.seed.measure ?? c.measure) : undefined,
      legal: {
        pack: law.pack,
        packVersion: "3",
        article: a.against === "measure" ? law.articles.measures : law.articles.appeals,
      },
      onRegisterSince:
        a.against === "measure" && c.seed.shownSince ? world.at(c.seed.shownSince) : undefined,
    },
    window: { days, endsOn, onTime, daysLate },
    grounds: a.grounds,
    documents: a.documents.map((x) => ({
      kind: x.kind,
      pages: x.pages,
      maskedReference: x.maskedReference,
      ...(x.fileId ? { fileId: x.fileId, fileName: x.fileName } : {}),
      on: x.on,
      note: x.note,
    })),
    committee: { members: committee.members, left: committee.left },
    hearing,
    decisionDue: addDays(a.filedOn, world.profile.appealDecisionDays),
    lateRuling: a.lateRuling
      ? {
          by: world.officialRef(a.lateRuling.by),
          at: world.at(a.lateRuling.at),
          outcome: a.lateRuling.outcome,
          reason: a.lateRuling.reason,
        }
      : null,
    decision: d
      ? {
          outcome: d.outcome,
          newEnd: d.newEnd,
          reasons: d.reasons,
          recordedBy: world.officialRef(d.by),
          recordedAt: world.at(d.at),
          confirmations: committee.members.map((m) => {
            const key = world.officials.find((o) => o.id === m.official.id)!.key;
            const hit = d.confirmations.find((x) => x.by === key);
            return hit
              ? {
                  official: m.official,
                  status: "confirmed" as const,
                  at: world.at(hit.at),
                  method: hit.method,
                }
              : { official: m.official, status: "waiting" as const };
          }),
          needed: AGREEMENTS_NEEDED,
          of: COMMITTEE_SIZE,
          decidedAt: d.decidedAt ? world.at(d.decidedAt) : undefined,
          reference: d.decidedAt ? `${refs.appealDecision}-${a.serial}` : undefined,
        }
      : null,
    fineNotPart: fineEntry?.fine ? { reference: fineEntry.fine.reference } : undefined,
    register: { now: registerNow(world, c, state), afterDecision: effect },
    can: {
      decideLate: isChair && a.status === "late_waiting",
      recordDecision: seat !== null && a.status === "in_progress" && hearing !== null,
      confirm:
        seat !== null && a.status === "decision_proposed" && !confirmed.has(official.key as never),
      scheduleHearing: isChair && a.status === "in_progress" && !stored?.decision,
    },
  };
}

const NEEDS_CHAIR = () =>
  new ApiError("permission_denied", "Only the chair of the committee can do this.");
const NEEDS_SEAT = () =>
  new ApiError("permission_denied", "Only a member of the committee can do this.");

/** Writes the appeal's state, moves its revisions and answers it as the caller reads it. */
function saveAppeal(
  rt: FixtureRuntime,
  caller: Caller,
  c: CaseStanding,
  apply: (s: FixtureState["appeals"][string]) => void,
): AppealView {
  const next = { ...rt.state.appeals[c.seed.serial] };
  apply(next);
  rt.state.appeals = { ...rt.state.appeals, [c.seed.serial]: next };
  bumpRevision(rt.state, `appeal:${c.seed.serial}`);
  // The case shows its appeal, so the case changed too.
  bumpRevision(rt.state, `case:${c.seed.serial}`);
  return build(
    caller,
    {
      c: caseStanding(rt.state, c.seed),
      seat:
        committeeOf(caller.world, caseStanding(rt.state, c.seed)).members.find(
          (m) => m.official.id === caller.official.id,
        ) ?? null,
    },
    rt.state,
  );
}

/**
 * Files an appeal against a case's step, as the official records it or as the academy files it
 * through its portal (`who` is the uploader of the documents). `caller` is only whose reach and
 * timeline the case is read with; the portal passes a stand-in with the whole jurisdiction after it
 * has checked the case is its own academy's. Validation and refusals are the same for both.
 */
export function fileAppealCore(
  rt: FixtureRuntime,
  caller: Caller,
  input: FileAppealInput,
  who: Uploader,
): AppealView {
  const { world, official } = caller;
  const seed = seedsOf(rt.state).find((s) => caseIdOf(world, s) === input.caseId);
  if (!seed || !official.leaves.includes(caseLeaf(seed))) throw notFound();
  const c = caseStanding(rt.state, seed);
  const grounds = (input.grounds ?? "").trim();
  refuseAPerson("grounds", grounds);
  if (grounds.length < 20 || grounds.length > 1000)
    throw fail("grounds", "Write 20 to 1000 characters.");
  const ids = input.documentFileIds;
  if (
    ids !== undefined &&
    (!Array.isArray(ids) || ids.length > 5 || new Set(ids).size !== ids.length)
  )
    throw fail("documentFileIds", "Up to 5 different files.");
  const documents = ids ? ids.length : (input.documents ?? 0);
  if (!Number.isInteger(documents) || documents < 0 || documents > 5)
    throw fail("documents", "0 to 5.");
  if (ids && input.documents !== undefined && input.documents !== ids.length)
    throw fail("documents", "The count is not the number of files.");
  const claimed = (ids ?? []).map((id) =>
    claimFile(rt, id, who, ["appeal_document"], "documentFileIds"),
  );
  if (c.closed) throw new ApiError("failed_precondition", "The case is closed.", [], "case_closed");
  if (c.appeal)
    throw new ApiError("failed_precondition", "This case has an appeal.", [], "appeal_exists");
  const entries = caseTimeline(caller, c, rt.state);
  const against: AppealAgainst | null = c.measure
    ? "measure"
    : entries.some((e) => e.kind === "warning")
      ? "warning"
      : null;
  if (!against)
    throw new ApiError(
      "failed_precondition",
      "No step of this case can be appealed here.",
      [],
      "step_not_appealable",
    );
  const issued = stepEntry(entries, against)!.at.slice(0, 10);
  const days =
    against === "measure"
      ? world.profile.appealWindowDays.measure
      : world.profile.appealWindowDays.warning;
  const late = LOCAL_TODAY > addDays(issued, days);
  const n = Object.values(rt.state.appeals).filter((x) => x.filed).length;
  const serial = `2026-${String(6 + n).padStart(3, "0")}`;
  attachFiles(
    rt,
    `appeal:${c.seed.serial}`,
    claimed.map((f) => f.id),
  );
  return saveAppeal(rt, caller, c, (s) => {
    s.filed = {
      serial,
      on: LOCAL_TODAY,
      at: LOCAL_NOW.slice(11, 16),
      grounds,
      documents,
      ...(claimed.length ? { files: claimed.map((f) => ({ fileId: f.id, name: f.name })) } : {}),
      against,
      late,
    };
    if (!late) s.hearing = { date: hearingDefault(DEFAULT_HEARING_DAYS), time: "10:00" };
  });
}

/** What an appeal of a case looks like to the academy that filed it (no committee, no recorder). */
export function appealOf(rt: FixtureRuntime, caller: Caller, caseId: string): AppealView | null {
  const seed = seedsOf(rt.state).find((s) => caseIdOf(caller.world, s) === caseId);
  if (!seed) return null;
  const c = caseStanding(rt.state, seed);
  if (!c.appeal) return null;
  return build(caller, { c, seat: null }, rt.state);
}

export function appealsFixture(rt: FixtureRuntime): AppealsApi {
  const save = (
    caller: Caller,
    c: CaseStanding,
    apply: (s: FixtureState["appeals"][string]) => void,
  ) => saveAppeal(rt, caller, c, apply);

  return {
    getAppeal: ({ caseId }) =>
      rt.read("getAppeal", () => {
        const caller = rt.caller();
        return build(caller, findAppeal(caller, caseId, rt.state), rt.state);
      }),

    getAppealEffect: ({ caseId, outcome, newEnd }) =>
      rt.read("getAppealEffect", () => {
        const caller = rt.caller();
        const { c } = findAppeal(caller, caseId, rt.state);
        return effectOf(caller, c, outcome, newEnd, rt.state);
      }),

    fileAppeal: (input) =>
      rt.write("fileAppeal", input.idempotencyKey, () => {
        const caller = rt.caller("cases");
        if (!caller.official.can.issueCaseSteps)
          throw new ApiError("permission_denied", "Your role cannot record an appeal.");
        return fileAppealCore(rt, caller, input, officialUploader(caller));
      }),

    scheduleAppealHearing: (input) =>
      rt.write("scheduleAppealHearing", input.idempotencyKey, () => {
        const caller = rt.caller();
        const found = findAppeal(caller, input.caseId, rt.state);
        if (found.seat?.seat !== "chair") throw NEEDS_CHAIR();
        const { c } = found;
        checkRevision(rt.state, `appeal:${c.seed.serial}`, input.revision);
        if (c.appeal!.status !== "in_progress")
          throw new ApiError(
            "failed_precondition",
            "The hearing cannot be moved now.",
            [],
            "not_in_progress",
          );
        const due = addDays(c.appeal!.filedOn, caller.world.profile.appealDecisionDays);
        if (!DAY.test(input.date ?? "") || input.date <= LOCAL_TODAY || input.date > due)
          throw fail("date", "A day after today and before the decision is due.");
        if (!TIME.test(input.time ?? "")) throw fail("time", "A time such as 10:00.");
        return save(caller, c, (s) => {
          s.hearing = { date: input.date, time: input.time };
        });
      }),

    decideLateAppeal: (input) =>
      rt.write("decideLateAppeal", input.idempotencyKey, () => {
        const caller = rt.caller();
        const found = findAppeal(caller, input.caseId, rt.state);
        if (found.seat?.seat !== "chair") throw NEEDS_CHAIR();
        const { c } = found;
        if (c.appeal!.status !== "late_waiting")
          throw new ApiError("failed_precondition", "This appeal is not waiting.", [], "not_late");
        if (input.outcome !== "accepted" && input.outcome !== "declined")
          throw fail("outcome", "Accept it or decline it.");
        const reason = (input.reason ?? "").trim();
        refuseAPerson("reason", reason);
        if (reason.length < 20 || reason.length > 500)
          throw fail("reason", "Write 20 to 500 characters.");
        return save(caller, c, (s) => {
          s.lateRuling = {
            by: caller.official.key,
            at: LOCAL_NOW,
            outcome: input.outcome,
            reason,
          };
          if (input.outcome === "accepted")
            s.hearing = { date: hearingDefault(DEFAULT_HEARING_DAYS), time: "10:00" };
        });
      }),

    proposeAppealDecision: (input) =>
      rt.write("proposeAppealDecision", input.idempotencyKey, () => {
        const caller = rt.caller();
        const found = findAppeal(caller, input.caseId, rt.state);
        if (!found.seat) throw NEEDS_SEAT();
        const { c } = found;
        if (c.appeal!.status === "decision_proposed" || c.appeal!.status === "decided")
          throw new ApiError(
            "failed_precondition",
            "A decision is already recorded.",
            [],
            "already_recorded",
          );
        if (c.appeal!.status !== "in_progress" || !c.appeal!.hearing)
          throw new ApiError(
            "failed_precondition",
            "The committee cannot decide yet.",
            [],
            "not_in_progress",
          );
        const reasons = (input.reasons ?? "").trim();
        refuseAPerson("reasons", reasons);
        const problems: ApiFieldError[] = [];
        if (
          !["uphold", "vary", "set_aside"].includes(input.outcome) ||
          // Only a measure has an end to shorten.
          (input.outcome === "vary" && c.appeal!.against !== "measure")
        )
          problems.push({ field: "outcome", message: "Choose what the committee decides." });
        if (reasons.length < 20 || reasons.length > 700)
          problems.push({ field: "reasons", message: "Write 20 to 700 characters." });
        const effect = effectOf(caller, c, input.outcome, input.newEnd, rt.state);
        for (const p of effect.problems) problems.push({ field: p.field, message: p.reason });
        if (problems.length)
          throw new ApiError("invalid_argument", "Some fields need another look.", problems);
        return save(caller, c, (s) => {
          s.decision = {
            outcome: input.outcome,
            newEnd: input.outcome === "vary" ? input.newEnd : undefined,
            reasons,
            by: caller.official.key,
            at: LOCAL_NOW,
            // The member who records the decision agrees with it.
            confirmations: [{ by: caller.official.key, at: LOCAL_NOW, method: "passkey" }],
          };
        });
      }),

    confirmAppealDecision: (input) =>
      rt.write("confirmAppealDecision", input.idempotencyKey, () => {
        const caller = rt.caller();
        const found = findAppeal(caller, input.caseId, rt.state);
        if (!found.seat) throw NEEDS_SEAT();
        const { c } = found;
        const d = c.appeal!.decision;
        if (c.appeal!.status !== "decision_proposed" || !d)
          throw new ApiError(
            "failed_precondition",
            "No decision waits for confirmation.",
            [],
            "nothing_to_confirm",
          );
        if (input.method !== "passkey" && input.method !== "sign_in")
          throw fail("method", "Confirm with a passkey or your sign-in.");
        if (d.confirmations.some((x) => x.by === caller.official.key))
          throw new ApiError(
            "failed_precondition",
            "You already confirmed this decision.",
            [],
            "already_confirmed",
          );
        return save(caller, c, (s) => {
          const next = {
            ...s.decision!,
            confirmations: [
              ...s.decision!.confirmations,
              { by: caller.official.key, at: LOCAL_NOW, method: input.method },
            ],
          };
          // Two of three make it final: it moves the case, the register and the academy now.
          if (next.confirmations.length >= AGREEMENTS_NEEDED) next.decidedAt = LOCAL_NOW;
          s.decision = next;
        });
      }),

    getEnforcementLadder: () =>
      rt.read("getEnforcementLadder", (): EnforcementLadder => {
        const caller = rt.caller("cases");
        const { world, official } = caller;
        const p = world.profile;
        const second = world.def.secondApproverFor;
        const row = (r: LadderRow) => r;
        const measureRow = (key: "pause" | "suspension" | "revoke" | "ban"): LadderRow =>
          row({
            key,
            appealDays: p.appealWindowDays.measure,
            second: "required",
            maxMonths:
              key === "pause"
                ? p.enforcement.measureMaxMonths.pause
                : key === "suspension"
                  ? p.enforcement.measureMaxMonths.suspension
                  : key === "ban"
                    ? p.enforcement.measureMaxMonths.ban
                    : undefined,
          });
        const example = ((): LadderExample | null => {
          for (const seed of CASE_SEEDS) {
            if (!official.leaves.includes(caseLeaf(seed)) || !seed.shownSince) continue;
            const c = caseStanding(rt.state, seed);
            const entry = seed.entries.find((e) => e.kind === "measure");
            if (!entry?.measure || !entry.approver || c.closed) continue;
            const a = world.academy(seed.academy);
            return {
              caseId: caseIdOf(world, seed),
              academy: { id: a.id, name: a.name },
              licenceNumber: a.licence.number,
              measure: entry.measure,
              issued: {
                by: world.officialRef(entry.by as never),
                at: world.at(entry.issuedAt ?? entry.at),
              },
              approved: {
                by: world.officialRef(entry.approver),
                at: world.at(entry.approvedAt ?? entry.at),
              },
              onRegisterAt: world.at(seed.shownSince),
              appealWindowEndsOn: addDays(entry.at.slice(0, 10), p.appealWindowDays.measure),
              appealInProgress: appealPending(c.appeal),
              decisionDue: c.appeal ? addDays(c.appeal.filedOn, p.appealDecisionDays) : undefined,
            };
          }
          return null;
        })();
        return {
          pack: world.def.law.pack,
          packVersion: "3",
          articles: {
            measures: world.def.law.articles.measures,
            appeals: world.def.law.articles.appeals,
          },
          rows: [
            row({ key: "opened", second: "never" }),
            row({ key: "notice", windowRange: [7, 14], second: "never" }),
            row({
              key: "warning",
              correctiveDays: [7, 14, 30],
              appealDays: p.appealWindowDays.warning,
              second: second.includes("warning") ? "set_by_authority" : "never",
            }),
            row({ key: "fine_reference", second: "required" }),
            measureRow("pause"),
            measureRow("suspension"),
            measureRow("revoke"),
            measureRow("ban"),
            row({ key: "appeal", windowDays: p.appealDecisionDays, second: "never" }),
            row({ key: "closed", second: "only_if_ends_early" }),
          ],
          settings: {
            appealWindowDays: p.appealWindowDays,
            appealDecisionDays: p.appealDecisionDays,
            measureMaxMonths: p.enforcement.measureMaxMonths,
            fineSchedule: p.enforcement.fineSchedule
              ? { currency: p.fineCurrency, ...p.enforcement.fineSchedule }
              : null,
            secondApproverFor: second.filter((k): k is CaseLadderStep => k !== "close"),
          },
          example,
          summary: casesSummary(rt.state, official.leaves),
        };
      }),
  };
}
