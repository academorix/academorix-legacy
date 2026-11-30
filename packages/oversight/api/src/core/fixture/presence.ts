import type { LngLat, Page } from "../../contracts/common";
import type {
  AcademyPersonRole,
  AttemptedVisit,
  BoundDevice,
  BoundDevices,
  CannotMakeResult,
  ConflictDeclaration,
  DevicePlace,
  PlaceCheck,
  PlaceCodeProof,
  PlaceProposal,
  PresenceApi,
  PresenceChallenge,
  ProofStamp,
  RebindRequest,
  StampResult,
  StartApproval,
  VisitException,
  VisitExceptionCounts,
  VisitRescheduled,
} from "../../contracts/presence";
import { VISIT_EXCEPTION_KINDS } from "../../contracts/presence";
import {
  contentHashOf,
  decisionNeedsReason,
  distanceBetweenM,
  distanceToOutlineM,
  judgeStamp,
  reasonProblem,
} from "../checklist";
import { demoAssertionOf, handshakeCodeMatches, handshakeCodeOf } from "./demo-proofs";
import { ApiError } from "../errors";
import { refuseAPerson } from "./academy-notes";
import { officialInReach } from "./presence-reach";
import { LOCAL_TODAY, type AcademyKey, type OfficialKey } from "./base";
import { attachFiles, claimFile, officialUploader } from "./files";
import { inspectionRow } from "./inspections";
import { allInspections, type InspectionRecord } from "./inspections-data";
import { decodeCursor, encodeCursor } from "./paging";
import { bumpRevision } from "./revisions";
import type { Caller, FixtureRuntime } from "./runtime";
import {
  auditVisit,
  invalid,
  isDate,
  myVisit,
  nextId,
  notReassigned,
  nowIso,
  peekSpine,
  placeOf,
  precondition,
  reviewer,
  rulesOf,
  spineOf,
  visitInReach,
} from "./spine";
import type { StoredDevice, StoredException, StoredMystery, StoredProposal } from "./spine-data";

/*
 * The proof of presence on sample data (`contracts/presence.ts`): one-time challenges, stamps judged
 * by the pure rules (`src/core/checklist/presence.ts`), the sixteen ways through the lock, the exceptions
 * inbox and the binding of devices. No biometric data exists here: a device is a name and a key id, and
 * the demo's simulated passkey signs with `demoAssertionOf`.
 */

const ROLES: readonly AcademyPersonRole[] = [
  "owner",
  "manager",
  "coach",
  "reception",
  "security",
  "other",
];

/** What is kept of a supervisor's code (a fixture hash, not a security hash: a real server stores a salted hash of a random code). */
const supervisorCodeHash = (inspectionId: string, code: string): string =>
  contentHashOf({ inspectionId, code, kind: "start" });

/** The code the academy's own display shows for a branch at a moment (rotating, a window of thirty seconds). */
export const licenceCodeOf = (visit: { academy: string; branch: number }, atMs: number): string =>
  handshakeCodeOf(`licence:${visit.academy}:${visit.branch}`, atMs);

function validPlace(value: unknown, field: string): DevicePlace {
  const p = value as DevicePlace | undefined;
  const at = p?.at;
  if (
    !Array.isArray(at) ||
    at.length !== 2 ||
    typeof at[0] !== "number" ||
    typeof at[1] !== "number" ||
    Math.abs(at[0]) > 180 ||
    Math.abs(at[1]) > 90
  )
    invalid(field, "A position is expected.");
  if (typeof p!.accuracyM !== "number" || !(p!.accuracyM >= 0))
    invalid(field, "The accuracy of the position is expected.");
  return p!;
}

const asLngLat = (at: readonly number[]): LngLat => [at[0]!, at[1]!];

export function presenceFixture(rt: FixtureRuntime): PresenceApi {
  const isoOf = (ms: number) => new Date(ms).toISOString();
  const deviceView = (world: Caller["world"], d: StoredDevice): BoundDevice => ({
    id: d.id,
    name: d.name,
    kind: d.kind,
    platform: d.platform,
    state: d.state,
    boundAt: d.boundAt,
    ...(d.lastUsedAt ? { lastUsedAt: d.lastUsedAt } : {}),
    attestation: d.attestation,
    owner: world.officialRef(d.official),
  });
  const rebindView = (
    world: Caller["world"],
    r: ReturnType<typeof rebinds>[number],
  ): RebindRequest => {
    const device = rt.state.spine.devices.find((d) => d.id === r.deviceId)!;
    return {
      id: r.id,
      device: deviceView(world, device),
      official: world.officialRef(r.official),
      reason: r.reason,
      state: r.state,
      requestedAt: r.requestedAt,
      ...(r.decidedBy ? { decidedBy: world.officialRef(r.decidedBy) } : {}),
      ...(r.decidedAt ? { decidedAt: r.decidedAt } : {}),
    };
  };
  const rebinds = () => rt.state.spine.rebinds;

  const exceptionView = (caller: Caller, e: StoredException): VisitException => {
    const visit = allInspections(rt.state).find((i) => i.id === e.inspectionId)!;
    const can = caller.official.can;
    const decidable =
      e.state === "open" &&
      can.reviewVisits &&
      (e.kind !== "appears_permanently_closed" || can.decideClosures) &&
      e.inspector !== caller.official.key;
    return {
      id: e.id,
      kind: e.kind,
      inspectionId: e.inspectionId,
      academy: caller.world.academyRef(visit.academy),
      inspector: caller.world.officialRef(e.inspector),
      at: e.at,
      state: e.state,
      ...(e.decision ? { decision: e.decision } : {}),
      ...(e.decidedBy ? { decidedBy: caller.world.officialRef(e.decidedBy) } : {}),
      ...(e.decidedAt ? { decidedAt: e.decidedAt } : {}),
      ...(e.decisionReason ? { decisionReason: e.decisionReason } : {}),
      summary: { key: e.kind },
      counted: true,
      canDecide: Boolean(decidable),
      ...(e.detail || e.proposalId
        ? { detail: { ...e.detail, ...(e.proposalId ? { proposalId: e.proposalId } : {}) } }
        : {}),
    };
  };
  const addException = (
    visit: InspectionRecord,
    caller: Caller,
    kind: StoredException["kind"],
    more: Partial<StoredException> = {},
  ): StoredException => {
    const e: StoredException = {
      id: nextId(rt, "exc"),
      kind,
      inspectionId: visit.id,
      inspector: visit.inspector,
      at: nowIso(rt),
      state: "open",
      raisedBy: caller.official.key,
      ...more,
    };
    rt.state.spine.exceptions = [...rt.state.spine.exceptions, e];
    auditVisit(rt, caller, visit, "visit_exception_recorded");
    return e;
  };
  /** A finding the system or the inspector's report opens outside the checklist. */
  const openFinding = (visit: InspectionRecord, what: string, severity: "major" | "minor") => {
    const mine = (rt.state.fieldVisits[visit.id] ??= { answers: {}, findings: [] });
    const n = mine.findings.filter((f) => f.outsideChecklist).length + 1;
    mine.findings = [
      ...mine.findings,
      {
        id: `f_${visit.id}_extra_${n}`,
        itemId: `extra_${n}`,
        severity,
        what,
        photos: [],
        outsideChecklist: true,
        standardKey: "licensing.trade_licence",
      },
    ];
  };
  const reasonOf = (value: unknown, field: string, required: boolean): string | undefined => {
    if (value === undefined && !required) return undefined;
    const problem = reasonProblem(value);
    if (problem) invalid(field, problem);
    return (value as string).trim();
  };
  /**
   * A picture that proves a record (the entrance at a stamp, the sign of a new place, a closed gate, a closure): it is
   * the inspector's own and scanned clean (`claimFile`), it proves ONE record only, and once it does the record
   * refers to it, so it cannot be deleted afterwards (`attachProof`).
   */
  const proofPicture = (caller: Caller, fileId: unknown, field: string) => {
    const f = claimFile(rt, fileId, officialUploader(caller), ["visit_photo"], field);
    if (f.attachedTo.length > 0)
      throw precondition(
        "proof_picture_used",
        "This picture already proves another record. Take a new one.",
      );
    return f;
  };
  const attachProof = (owner: string, fileId: unknown) => {
    if (typeof fileId === "string") attachFiles(rt, owner, [fileId]);
  };
  const ownMystery = (caller: Caller, id: string): StoredMystery | undefined =>
    rt.state.spine.mystery.find((m) => m.id === id && m.inspector === caller.official.key);
  const exceptionOf = (caller: Caller, id: string): StoredException => {
    const e = rt.state.spine.exceptions.find((x) => x.id === id);
    if (!e) throw new ApiError("not_found", "Not found.");
    // An exception on a visit outside the caller's reach is not found.
    visitInReach(rt, caller, e.inspectionId);
    return e;
  };

  return {
    issuePresenceChallenge: (input) =>
      rt.write("issuePresenceChallenge", input.idempotencyKey, (): PresenceChallenge => {
        const caller = rt.caller("inspections");
        if (!["start", "evidence", "close", "handshake"].includes(input.purpose))
          invalid("purpose", "Choose what the proof is for.");
        if (!ownMystery(caller, input.inspectionId)) myVisit(rt, input.inspectionId);
        const id = nextId(rt, "chl");
        const stored = {
          id,
          official: caller.official.key,
          purpose: input.purpose,
          inspectionId: input.inspectionId,
          challenge: `ch_${contentHashOf(`${id}:${rt.nowMs()}`)}`,
          expiresAtMs: rt.nowMs() + rulesOf(rt).presenceChallengeMinutes * 60_000,
        };
        rt.state.spine.challenges = { ...rt.state.spine.challenges, [id]: stored };
        return {
          challengeId: id,
          challenge: stored.challenge,
          purpose: input.purpose,
          inspectionId: input.inspectionId,
          expiresAt: isoOf(stored.expiresAtMs),
        };
      }),

    stampVisit: (input) =>
      rt.write("stampVisit", input.idempotencyKey, (): StampResult => {
        const caller = rt.caller("inspections");
        const mystery = ownMystery(caller, input.inspectionId);
        const visit = mystery ? undefined : myVisit(rt, input.inspectionId).visit;
        if (visit) notReassigned(rt, visit);
        if (mystery && !input.silent) invalid("silent", "A stamp of this visit is silent.");
        if (mystery) {
          // A restricted visit is stamped silently, but not outside its window, in order, and once per kind: a later
          // stamp never overwrites the first.
          const nowMs = rt.nowMs();
          if (nowMs < Date.parse(mystery.window.from) || nowMs > Date.parse(mystery.window.to))
            throw precondition(
              "window_closed",
              "This visit can only be stamped inside its window.",
            );
          if (input.kind === "start" && mystery.stampedAt)
            throw precondition("already_started", "The start was already stamped.");
          if (input.kind === "close" && !mystery.stampedAt)
            throw precondition("not_started", "Stamp the start of the visit first.");
          if (input.kind === "close" && mystery.leftAt)
            throw precondition("already_done", "The end was already stamped.");
        }
        if (!mystery && input.silent) invalid("silent", "Only a restricted visit stamps silently.");
        if (!["start", "evidence", "close"].includes(input.kind))
          invalid("kind", "Choose the kind of stamp.");
        if (
          !["position", "licence_code", "entrance_photo", "supervisor_code"].includes(input.method)
        )
          invalid("method", "Choose how the place is shown.");
        if (!Number.isInteger(input.seq) || input.seq < 0)
          invalid("seq", "A sequence number is expected.");
        if (typeof input.deviceTime !== "string" || Number.isNaN(Date.parse(input.deviceTime)))
          invalid("deviceTime", "The device's time is expected.");
        const spine = rt.state.spine;
        const stamps: ProofStamp[] = mystery ? mystery.stamps : spineOf(rt, visit!.id).stamps;
        // A repeat of a stamp already taken answers the first result.
        const again = stamps.find((s) => s.seq === input.seq && s.kind === input.kind);
        if (again) return strip(again);

        const challenge = spine.challenges[input.challengeId];
        if (
          !challenge ||
          challenge.official !== caller.official.key ||
          challenge.inspectionId !== input.inspectionId ||
          challenge.purpose !== input.kind
        )
          throw new ApiError(
            "permission_denied",
            "That challenge is not yours.",
            [],
            "assertion_invalid",
          );
        if (challenge.usedAt)
          throw precondition("challenge_used", "That challenge was already used.");
        if (rt.nowMs() > challenge.expiresAtMs)
          throw precondition("challenge_expired", "That challenge ran out. Ask for another.");
        const match = /^demo-assertion:([^:]+):/.exec(String(input.assertion ?? ""));
        const device = match ? spine.devices.find((d) => d.id === match[1]) : undefined;
        // The assertion is the device's signature of the challenge the server issued.
        if (
          !device ||
          device.official !== caller.official.key ||
          input.assertion !== demoAssertionOf(challenge.challenge, device.id)
        )
          throw new ApiError(
            "permission_denied",
            "The proof does not match.",
            [],
            "assertion_invalid",
          );
        if (device.state !== "active")
          throw precondition("device_not_bound", "This device is not bound to your account.");

        const place = placeOf(
          rt,
          mystery ? { academy: mystery.academy as AcademyKey, branch: mystery.branch } : visit!,
          caller.world,
        );
        let proven = false;
        let position: DevicePlace | undefined;
        if (input.method === "position") {
          if (input.place !== undefined) position = validPlace(input.place, "place");
          else if (!input.placeDeclined) invalid("place", "Give the place, or say why not.");
        } else if (input.method === "licence_code") {
          const confirmedAt = mystery ? undefined : spineOf(rt, visit!.id).placeCodeAt;
          // A confirmed code proves the place for a while, not for every later stamp: it is asked for again.
          if (
            !mystery &&
            (!confirmedAt ||
              rt.nowMs() - Date.parse(confirmedAt) > rulesOf(rt).licenceCodeValidMinutes * 60_000)
          )
            throw precondition(
              "code_not_confirmed",
              "Confirm the code on the academy's screen first.",
            );
          proven = true;
          if (input.place !== undefined) position = validPlace(input.place, "place");
        } else if (input.method === "entrance_photo") {
          proofPicture(caller, input.entrancePhotoFileId, "entrancePhotoFileId");
          proven = true;
        } else {
          // The supervisor's code opens a START and nothing else, and only once.
          if (input.kind !== "start")
            throw new ApiError(
              "permission_denied",
              "That code only starts a visit.",
              [],
              "code_invalid",
            );
          const code = visit ? spineOf(rt, visit.id).supervisorCode : undefined;
          if (code && code.attempts >= rulesOf(rt).codeAttempts)
            throw precondition(
              "code_attempts",
              "Too many tries. Ask the supervisor for a new code.",
            );
          if (
            !code ||
            code.used ||
            rt.nowMs() > code.expiresAtMs ||
            code.hash !== supervisorCodeHash(visit!.id, String(input.supervisorCode ?? ""))
          ) {
            if (code) code.attempts += 1;
            throw new ApiError("permission_denied", "That code does not work.", [], "code_invalid");
          }
          // Consumed by the first start stamp it passes.
          code.used = true;
          proven = true;
        }
        const judged = judgeStamp({
          method: input.method,
          ...(position
            ? { position: { at: asLngLat(position.at), accuracyM: position.accuracyM } }
            : {}),
          declined: Boolean(input.placeDeclined),
          outline: place.outline,
          marginM: place.marginM,
          proven,
          ...(input.signals ? { signals: input.signals } : {}),
          deviceKind: device.kind,
          deviceTimeMs: Date.parse(input.deviceTime),
          serverTimeMs: rt.nowMs(),
          lock: rulesOf(rt).presenceLock,
        });
        const stamp: ProofStamp = {
          stampId: nextId(rt, "stp"),
          kind: input.kind,
          place: judged.place,
          distanceM: judged.distanceM === null ? null : Math.round(judged.distanceM),
          accuracyM: judged.accuracyM,
          flags: judged.flags,
          assurance: judged.assurance,
          serverReceivedAt: nowIso(rt),
          deviceTime: input.deviceTime,
          startAllowed: judged.startAllowed,
          ...(input.silent ? { silent: true } : {}),
          seq: input.seq,
          method: input.method,
          deviceId: device.id,
        };
        challenge.usedAt = nowIso(rt);
        device.lastUsedAt = stamp.serverReceivedAt;
        if (mystery) {
          mystery.stamps = [...mystery.stamps, stamp];
          if (input.kind === "start") mystery.stampedAt = stamp.serverReceivedAt;
          if (input.kind === "close") mystery.leftAt = stamp.serverReceivedAt;
        } else {
          const s = spineOf(rt, visit!.id);
          s.stamps = [...s.stamps, stamp];
        }
        if (input.method === "entrance_photo")
          attachProof(`stamp:${stamp.stampId}`, input.entrancePhotoFileId);
        return strip(stamp);
      }),

    checkPlace: ({ inspectionId, place }) =>
      rt.read("checkPlace", (): PlaceCheck => {
        const { caller, visit } = myVisit(rt, inspectionId);
        const here = validPlace(place, "place");
        const target = placeOf(rt, visit, caller.world);
        const d = distanceToOutlineM(asLngLat(here.at), target.outline);
        const lock = rulesOf(rt).presenceLock;
        const state =
          d <= target.marginM ? "at_place" : d <= target.marginM * 3 ? "near" : "off_site";
        return {
          state,
          distanceM: Math.round(d),
          marginM: target.marginM,
          accuracyM: here.accuracyM,
          canStart: lock === "off" || state === "at_place",
          lock,
          placeKind: target.kind,
          navigateTo: target.at,
        };
      }),

    confirmPlaceByCode: (input) =>
      rt.write("confirmPlaceByCode", input.idempotencyKey, (): PlaceCodeProof => {
        const { visit } = myVisit(rt, input.inspectionId);
        const s = spineOf(rt, visit.id);
        if (s.codeAttempts >= rulesOf(rt).codeAttempts)
          throw precondition("code_attempts", "Too many tries. Ask the supervisor for a code.");
        const seed = `licence:${visit.academy}:${visit.branch}`;
        if (!handshakeCodeMatches(seed, String(input.code ?? ""), rt.nowMs())) {
          s.codeAttempts += 1;
          throw new ApiError(
            "permission_denied",
            "That code is not the one on the screen.",
            [],
            "code_invalid",
          );
        }
        s.placeCodeAt = nowIso(rt);
        return {
          inspectionId: visit.id,
          confirmedAt: s.placeCodeAt,
          attemptsLeft: rulesOf(rt).codeAttempts - s.codeAttempts,
        };
      }),

    proposeVisitPlace: (input) =>
      rt.write("proposeVisitPlace", input.idempotencyKey, (): PlaceProposal => {
        const { caller, visit } = myVisit(rt, input.inspectionId);
        const here = validPlace(input.place, "place");
        proofPicture(caller, input.signFileId, "signFileId");
        const target = placeOf(rt, visit, caller.world);
        const distanceM = Math.round(distanceBetweenM(asLngLat(here.at), target.at));
        const e = addException(visit, caller, "place_proposal", { detail: { distanceM } });
        const proposal = {
          id: nextId(rt, "plc"),
          inspectionId: visit.id,
          state: "waiting" as const,
          place: here,
          distanceM,
          signFileId: input.signFileId,
          proposedAt: nowIso(rt),
          exceptionId: e.id,
        };
        e.proposalId = proposal.id;
        rt.state.spine.proposals = { ...rt.state.spine.proposals, [proposal.id]: proposal };
        attachProof(`place:${proposal.id}`, input.signFileId);
        openFinding(visit, "The branch is not at the address on the licence.", "minor");
        return proposalView(caller.world, proposal);
      }),

    decideVisitPlace: (input) =>
      rt.write("decideVisitPlace", input.idempotencyKey, (): PlaceProposal => {
        const caller = reviewer(rt);
        const proposal = rt.state.spine.proposals[input.proposalId];
        if (!proposal) throw new ApiError("not_found", "Not found.");
        const visit = visitInReach(rt, caller, proposal.inspectionId);
        if (visit.inspector === caller.official.key)
          throw precondition("same_approver", "Nobody decides about their own visit.");
        if (proposal.state !== "waiting")
          throw precondition("already_decided", "That place was already decided.");
        if (input.decision !== "accept" && input.decision !== "reject")
          invalid("decision", "Choose accept or reject.");
        const reason = reasonOf(
          input.reason,
          "reason",
          decisionNeedsReason("place_proposal", input.decision),
        );
        proposal.state = input.decision === "accept" ? "accepted" : "rejected";
        proposal.decidedBy = caller.official.key;
        proposal.decidedAt = nowIso(rt);
        const e = rt.state.spine.exceptions.find((x) => x.id === proposal.exceptionId)!;
        e.state = "decided";
        e.decision = input.decision === "accept" ? "accept" : "reject";
        e.decidedBy = caller.official.key;
        e.decidedAt = proposal.decidedAt;
        if (reason) e.decisionReason = reason;
        auditVisit(rt, caller, visit, "place_decided");
        bumpRevision(rt.state, `visit:${visit.id}`);
        return proposalView(caller.world, proposal);
      }),

    recordAttemptedVisit: (input) =>
      rt.write("recordAttemptedVisit", input.idempotencyKey, (): AttemptedVisit => {
        const { caller, visit } = myVisit(rt, input.inspectionId);
        if (!["closed_gate", "nobody_there", "locked"].includes(input.reason))
          invalid("reason", "Choose what you found.");
        proofPicture(caller, input.gateFileId, "gateFileId");
        const spine = rt.state.spine;
        const attempts = (spine.attempts[visit.academy] ?? 0) + 1;
        spine.attempts = { ...spine.attempts, [visit.academy]: attempts };
        const before = rulesOf(rt).attemptsBeforeNotice;
        const attempted = addException(visit, caller, "attempted_visit", { detail: { attempts } });
        attachProof(`exception:${attempted.id}`, input.gateFileId);
        return {
          attemptId: nextId(rt, "att"),
          inspectionId: visit.id,
          attempts,
          attemptsBeforeNotice: before,
          revisitSuggested: attempts < before,
          noticeSent: attempts === before,
        };
      }),

    reportVisitException: (input) =>
      rt.write("reportVisitException", input.idempotencyKey, (): VisitException => {
        const { caller, visit } = myVisit(rt, input.inspectionId);
        if (input.kind !== "appears_permanently_closed" && input.kind !== "entry_refused")
          invalid("kind", "Choose what happened.");
        if (input.note !== undefined) {
          const note = String(input.note).trim();
          if (note.length > 300) invalid("note", "At most 300 characters.");
          refuseAPerson("note", note);
        }
        if (input.kind === "appears_permanently_closed") {
          proofPicture(caller, input.evidenceFileId, "evidenceFileId");
          const e = addException(visit, caller, "appears_permanently_closed");
          attachProof(`exception:${e.id}`, input.evidenceFileId);
          return exceptionView(caller, e);
        }
        if (!ROLES.includes(input.refusedByRole as AcademyPersonRole))
          invalid("refusedByRole", "Say who refused, by role.");
        if (input.nameAsGiven !== undefined) {
          const name = String(input.nameAsGiven).trim();
          if (name.length > 60) invalid("nameAsGiven", "At most 60 characters.");
          refuseAPerson("nameAsGiven", name);
        }
        const e = addException(visit, caller, "entry_refused", {
          detail: { refusedByRole: input.refusedByRole },
        });
        // A refused entry is a finding in itself and the enforcement ladder applies.
        openFinding(visit, "Entry was refused.", "major");
        return exceptionView(caller, e);
      }),

    listVisitExceptions: (query = {}) =>
      rt.read("listVisitExceptions", (): Page<VisitException> => {
        const caller = reviewer(rt);
        const rows = rt.state.spine.exceptions
          .filter((e) => {
            try {
              visitInReach(rt, caller, e.inspectionId);
              return true;
            } catch {
              return false;
            }
          })
          .filter(
            (e) =>
              (!query.kind || e.kind === query.kind) &&
              (!query.state || e.state === query.state) &&
              (!query.inspectorId ||
                caller.world.official(e.inspector as OfficialKey).id === query.inspectorId),
          )
          // Open first, then the newest.
          .sort(
            (a, b) =>
              Number(b.state === "open") - Number(a.state === "open") || b.at.localeCompare(a.at),
          );
        const limit = Math.min(100, Math.max(1, query.limit ?? 25));
        const offset = decodeCursor(query.cursor, rows.length);
        return {
          items: rows.slice(offset, offset + limit).map((e) => exceptionView(caller, e)),
          ...(offset + limit < rows.length ? { nextCursor: encodeCursor(offset + limit) } : {}),
          total: rows.length,
        };
      }),

    getVisitExceptionCounts: (query = {}) =>
      rt.read("getVisitExceptionCounts", (): VisitExceptionCounts => {
        const caller = rt.caller();
        if (!caller.official.can.reviewVisits && !caller.official.can.sections.includes("reports"))
          throw new ApiError("permission_denied", "Your role cannot read these counts.");
        for (const field of ["from", "to"] as const) {
          const value = query[field];
          if (value !== undefined && !isDate(value))
            invalid(field, "A day as YYYY-MM-DD is expected.");
        }
        if (query.from !== undefined && query.to !== undefined && query.to < query.from)
          invalid("to", "The period cannot end before it starts.");
        const within = (at: string) =>
          (query.from === undefined || at.slice(0, 10) >= query.from) &&
          (query.to === undefined || at.slice(0, 10) <= query.to);
        const reachable = (inspectionId: string) => {
          try {
            visitInReach(rt, caller, inspectionId);
            return true;
          } catch {
            return false;
          }
        };
        const rows = rt.state.spine.exceptions.filter(
          (e) => within(e.at) && reachable(e.inspectionId),
        );
        const byKind = VISIT_EXCEPTION_KINDS.map((kind) => {
          const mine = rows.filter((e) => e.kind === kind);
          return { kind, total: mine.length, open: mine.filter((e) => e.state === "open").length };
        });
        const offSiteStarts = Object.entries(rt.state.spine.visits).reduce(
          (n, [id, v]) =>
            n +
            (reachable(id)
              ? v.stamps.filter(
                  (s) => s.kind === "start" && s.place === "off_site" && within(s.serverReceivedAt),
                ).length
              : 0),
          0,
        );
        return {
          ...(query.from !== undefined ? { from: query.from } : {}),
          ...(query.to !== undefined ? { to: query.to } : {}),
          total: rows.length,
          open: rows.filter((e) => e.state === "open").length,
          byKind,
          offSiteStarts,
        };
      }),

    decideVisitException: (input) =>
      rt.write("decideVisitException", input.idempotencyKey, (): VisitException => {
        const caller = reviewer(rt);
        const e = exceptionOf(caller, input.exceptionId);
        const visit = visitInReach(rt, caller, e.inspectionId);
        // The view says `canDecide: false` to the visit's own inspector; the call says the same.
        if (e.inspector === caller.official.key)
          throw precondition("same_approver", "Nobody decides about their own visit.");
        if (e.kind === "place_proposal" || e.kind === "start_approval")
          invalid("exceptionId", "This has its own call to decide it.", "wrong_kind");
        if (e.state !== "open") throw precondition("already_decided", "That was already decided.");
        const reason = reasonOf(
          input.reason,
          "reason",
          decisionNeedsReason(e.kind, input.decision),
        );
        const now = nowIso(rt);
        const decide = (decision: NonNullable<StoredException["decision"]>) => {
          e.state = "decided";
          e.decision = decision;
          e.decidedBy = caller.official.key;
          e.decidedAt = now;
          if (reason) e.decisionReason = reason;
        };
        if (e.kind === "appears_permanently_closed") {
          if (!caller.official.can.decideClosures)
            throw new ApiError("permission_denied", "Only a licensing officer decides this.");
          if (input.decision !== "confirm" && input.decision !== "dismiss")
            invalid("decision", "Confirm that it is closed, or dismiss it.");
          decide(input.decision);
          auditVisit(rt, caller, visit, "visit_closure_decided");
        } else if (e.kind === "incident_measure") {
          if (input.decision === "lift") {
            decide("lift");
            if (e.measure) e.measure.state = "lifted";
          } else if (input.decision === "confirm") {
            const m = (e.measure ??= { state: "waiting_duty_officer" });
            if (m.state === "waiting_duty_officer") {
              // The duty officer takes the measure for a short fixed time; a second person confirms it within the
              // authority's window (settings `immediateMeasureHours` and `immediateMeasureSecondPersonHours`).
              const fixedHours = rulesOf(rt).immediateMeasureHours;
              const secondPersonWithinHours = rulesOf(rt).immediateMeasureSecondPersonHours;
              m.state = "in_force";
              m.startedBy = caller.official.key;
              m.endsAt = isoOf(rt.nowMs() + fixedHours * 3_600_000);
              m.secondPersonDueBy = isoOf(rt.nowMs() + secondPersonWithinHours * 3_600_000);
              e.detail = {
                ...e.detail,
                measureEndsAt: m.endsAt,
                secondPersonDueBy: m.secondPersonDueBy,
              };
            } else if (m.state === "in_force") {
              if (m.startedBy === caller.official.key)
                throw precondition("same_approver", "A second person must confirm the measure.");
              m.state = "confirmed";
              m.confirmedBy = caller.official.key;
              decide("confirm");
            }
          } else invalid("decision", "Confirm the measure, or lift it.");
          auditVisit(rt, caller, visit, "incident_measure_decided");
        } else {
          if (input.decision !== "acknowledge") invalid("decision", "Acknowledge it.");
          decide("acknowledge");
          auditVisit(rt, caller, visit, "exception_acknowledged");
          // The position a help request shared is for the supervisor who answers it: it goes when it is acknowledged.
          if (e.detail?.place) {
            const { place: _shared, ...rest } = e.detail;
            e.detail = rest;
          }
        }
        bumpRevision(rt.state, `visit:${visit.id}`);
        return exceptionView(caller, e);
      }),

    cannotMakeVisit: (input) =>
      rt.write("cannotMakeVisit", input.idempotencyKey, (): CannotMakeResult => {
        const { caller, visit } = myVisit(rt, input.inspectionId);
        if (
          !["accident", "breakdown", "illness", "family_emergency", "weather", "other"].includes(
            input.reason,
          )
        )
          invalid("reason", "Choose the reason.");
        if (input.safetyAcknowledged !== true)
          throw precondition("safety_unconfirmed", "Say that you are safe, or ask for help.");
        const s = spineOf(rt, visit.id);
        if (
          peekSpine(rt, visit.id)?.stamps.some((x) => x.kind === "start") &&
          visit.status === "on_site"
        )
          throw precondition("already_started", "The visit is under way.");
        const at = nowIso(rt);
        s.reassignedAt = at;
        const e = addException(visit, caller, "cannot_make");
        return {
          exceptionId: e.id,
          inspectionId: visit.id,
          returnedToPool: true,
          routeReplanned: true,
          at,
        };
      }),

    declareConflict: (input) =>
      rt.write("declareConflict", input.idempotencyKey, (): ConflictDeclaration => {
        const { caller, visit } = myVisit(rt, input.inspectionId);
        if (!["family", "financial", "former_employer", "other"].includes(input.kind))
          invalid("kind", "Choose the kind of conflict.");
        const at = nowIso(rt);
        spineOf(rt, visit.id).reassignedAt = at;
        const e = addException(visit, caller, "conflict");
        return {
          exceptionId: e.id,
          inspectionId: visit.id,
          academy: caller.world.academyRef(visit.academy),
          at,
        };
      }),

    requestSupervisorApproval: (input) =>
      rt.write("requestSupervisorApproval", input.idempotencyKey, (): VisitException => {
        const { caller, visit } = myVisit(rt, input.inspectionId);
        reasonOf(input.reason, "reason", true);
        if (
          rt.state.spine.exceptions.some(
            (e) => e.kind === "start_approval" && e.inspectionId === visit.id && e.state === "open",
          )
        )
          throw precondition("already_asked", "A start is already waiting for approval.");
        return exceptionView(
          caller,
          addException(visit, caller, "start_approval", {
            detail: { reason: reasonOf(input.reason, "reason", true) },
          }),
        );
      }),

    approveVisitStart: (input) =>
      rt.write("approveVisitStart", input.idempotencyKey, (): StartApproval => {
        const caller = reviewer(rt);
        const e = exceptionOf(caller, input.exceptionId);
        if (e.kind !== "start_approval")
          invalid("exceptionId", "This is not a start waiting for approval.", "wrong_kind");
        if (e.state !== "open") throw precondition("already_decided", "That was already decided.");
        if (e.inspector === caller.official.key)
          throw precondition("same_approver", "Nobody approves their own start.");
        const reason = reasonOf(input.reason, "reason", true);
        const visit = visitInReach(rt, caller, e.inspectionId);
        const code = String(
          100_000 +
            ((Number.parseInt(e.id.replace(/\D/g, "") || "1", 10) * 7919 + 424_243) % 900_000),
        );
        const expiresAtMs = rt.nowMs() + rulesOf(rt).supervisorCodeMinutes * 60_000;
        spineOf(rt, visit.id).supervisorCode = {
          hash: supervisorCodeHash(visit.id, code),
          expiresAtMs,
          used: false,
          attempts: 0,
          exceptionId: e.id,
        };
        e.state = "decided";
        e.decision = "approve";
        e.decidedBy = caller.official.key;
        e.decidedAt = nowIso(rt);
        if (reason) e.decisionReason = reason;
        auditVisit(rt, caller, visit, "visit_start_approved");
        return {
          exceptionId: e.id,
          code,
          expiresAt: isoOf(expiresAtMs),
          approvedBy: caller.world.officialRef(caller.official.key),
        };
      }),

    rescheduleVisit: (input) =>
      rt.write("rescheduleVisit", input.idempotencyKey, (): VisitRescheduled => {
        const caller = rt.caller("inspections");
        const visit = visitInReach(rt, caller, input.inspectionId);
        const mine =
          caller.official.can.conductInspections && visit.inspector === caller.official.key;
        if (!mine && !caller.official.can.reviewVisits && !caller.official.can.planInspections)
          throw new ApiError("permission_denied", "Your role cannot move a visit.");
        if (
          !["interrupted", "academy_closed", "inspector_unavailable", "other"].includes(
            input.reason,
          )
        )
          invalid("reason", "Choose the reason.");
        if (
          typeof input.date !== "string" ||
          !/^\d{4}-\d{2}-\d{2}$/.test(input.date) ||
          input.date < LOCAL_TODAY
        )
          invalid("date", "A day that is not in the past.");
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(input.time ?? "")))
          invalid("time", "A time is required.");
        if (visit.status === "done" || visit.status === "cancelled")
          throw precondition("visit_closed", "The visit is over.");
        const previous = { date: visit.date, time: visit.time };
        rt.state.spine.rescheduled = {
          ...rt.state.spine.rescheduled,
          [visit.id]: { date: input.date, time: input.time },
        };
        bumpRevision(rt.state, `visit:${visit.id}`);
        auditVisit(rt, caller, visit, "visit_rescheduled");
        const all = allInspections(rt.state);
        const now = all.find((i) => i.id === visit.id)!;
        return { inspection: inspectionRow(caller.world, now, all), previous, status: now.status };
      }),

    listBoundDevices: (query = {}) =>
      rt.read("listBoundDevices", (): BoundDevices => {
        const caller = rt.caller();
        const all = query.scope === "authority";
        if (query.scope !== undefined && query.scope !== "mine" && query.scope !== "authority")
          invalid("scope", "Choose mine or authority.");
        if (all && !caller.official.can.reviewVisits)
          throw new ApiError(
            "permission_denied",
            "Your role cannot read every official's devices.",
          );
        // The authority's view is the view of the officials the caller's reach meets, never every official's.
        const mine = (key: OfficialKey) =>
          all
            ? officialInReach(caller.official, caller.world.official(key))
            : key === caller.official.key;
        return {
          devices: rt.state.spine.devices
            .filter((d) => mine(d.official))
            .map((d) => deviceView(caller.world, d)),
          rebinds: rt.state.spine.rebinds
            .filter((r) => mine(r.official))
            .map((r) => rebindView(caller.world, r)),
          canApprove: caller.official.can.reviewVisits,
        };
      }),

    beginDeviceBinding: (input) =>
      rt.write("beginDeviceBinding", input.idempotencyKey, () => {
        const caller = rt.caller();
        const name = String(input.name ?? "").trim();
        if (!name || name.length > 60) invalid("name", "A name of at most 60 characters.");
        refuseAPerson("name", name);
        if (!["native", "web"].includes(input.kind)) invalid("kind", "Choose native or web.");
        if (!["ios", "android", "web"].includes(input.platform))
          invalid("platform", "Choose the platform.");
        if ((input.kind === "web") !== (input.platform === "web"))
          invalid("platform", "A browser is the web platform.");
        const id = nextId(rt, "bnd");
        const binding = {
          id,
          official: caller.official.key,
          name,
          kind: input.kind,
          platform: input.platform,
          challenge: `bc_${id}_${Math.abs(rt.nowMs()) % 1_000_033}`,
          expiresAtMs: rt.nowMs() + rulesOf(rt).deviceBindingMinutes * 60_000,
        };
        rt.state.spine.bindings = { ...rt.state.spine.bindings, [id]: binding };
        return {
          bindingId: id,
          challenge: binding.challenge,
          relyingParty: {
            id: caller.world.authority.hosts.officials,
            name: caller.world.authority.shortName,
          },
          expiresAt: isoOf(binding.expiresAtMs),
        };
      }),

    completeDeviceBinding: (input) =>
      rt.write("completeDeviceBinding", input.idempotencyKey, (): BoundDevice => {
        const caller = rt.caller();
        const b = rt.state.spine.bindings[input.bindingId];
        if (!b || b.official !== caller.official.key) throw new ApiError("not_found", "Not found.");
        if (b.done) throw precondition("already_done", "That binding is finished.");
        if (rt.nowMs() > b.expiresAtMs)
          throw precondition("expired", "That binding ran out. Start again.");
        const key = String(input.publicKeyId ?? "").trim();
        if (!key || key.length > 64) invalid("publicKeyId", "The id of the new key is expected.");
        if (
          input.attestation !== undefined &&
          !["ok", "failed", "unavailable"].includes(input.attestation)
        )
          invalid("attestation", "Choose what the system said.");
        // A second phone is not bound on the official's word alone: while one is active, a manager approves the
        // rebind first (the old key ends), then the new one is bound. A browser is not a phone and is not held to it.
        if (
          b.kind === "native" &&
          rt.state.spine.devices.some(
            (d) => d.official === caller.official.key && d.kind === "native" && d.state !== "ended",
          )
        )
          throw precondition(
            "rebind_required",
            "This account already has a phone: ask for a rebind, a manager approves it.",
          );
        b.done = true;
        const device: StoredDevice = {
          id: nextId(rt, "dev"),
          official: caller.official.key,
          name: b.name,
          kind: b.kind,
          platform: b.platform,
          state: "active",
          boundAt: nowIso(rt),
          attestation: b.kind === "web" ? "not_applicable" : (input.attestation ?? "unavailable"),
          publicKeyId: key,
        };
        rt.state.spine.devices = [...rt.state.spine.devices, device];
        auditVisit(rt, caller, null, "device_bound");
        return deviceView(caller.world, device);
      }),

    requestRebind: (input) =>
      rt.write("requestRebind", input.idempotencyKey, (): RebindRequest => {
        const caller = rt.caller();
        const device = rt.state.spine.devices.find(
          (d) => d.id === input.deviceId && d.official === caller.official.key,
        );
        if (!device) throw new ApiError("not_found", "Not found.");
        if (!["new_phone", "biometrics_changed", "lost", "other"].includes(input.reason))
          invalid("reason", "Choose the reason.");
        if (rt.state.spine.rebinds.some((r) => r.deviceId === device.id && r.state === "waiting"))
          throw precondition("already_requested", "A rebind is already waiting.");
        // A device that has ended asks for nothing: it is bound again as a new device, never revived by a decline.
        if (device.state === "ended")
          throw precondition("device_not_bound", "That device is not bound any more.");
        const r = {
          id: nextId(rt, "rbd"),
          deviceId: device.id,
          official: caller.official.key,
          reason: input.reason,
          state: "waiting" as const,
          requestedAt: nowIso(rt),
        };
        device.state = "rebind_pending";
        rt.state.spine.rebinds = [...rt.state.spine.rebinds, r];
        return rebindView(caller.world, r);
      }),

    approveRebind: (input) =>
      rt.write("approveRebind", input.idempotencyKey, (): RebindRequest => {
        const caller = reviewer(rt);
        const r = rt.state.spine.rebinds.find((x) => x.id === input.rebindId);
        // A rebind of an official the caller's reach does not meet is not found, as one that does not exist.
        if (!r || !officialInReach(caller.official, caller.world.official(r.official)))
          throw new ApiError("not_found", "Not found.");
        if (r.state !== "waiting")
          throw precondition("already_decided", "That was already decided.");
        if (r.official === caller.official.key)
          throw precondition("same_approver", "Nobody approves their own rebind.");
        if (input.decision !== "approve" && input.decision !== "decline")
          invalid("decision", "Choose approve or decline.");
        const device = rt.state.spine.devices.find((d) => d.id === r.deviceId)!;
        r.state = input.decision === "approve" ? "approved" : "declined";
        r.decidedBy = caller.official.key;
        r.decidedAt = nowIso(rt);
        // Approved: the old key stops working and a new one can be bound. Declined: it works as before.
        device.state = input.decision === "approve" ? "ended" : "active";
        auditVisit(rt, caller, null, "rebind_decided");
        return rebindView(caller.world, r);
      }),
  };
}

function proposalView(world: Caller["world"], p: StoredProposal): PlaceProposal {
  return {
    proposalId: p.id,
    inspectionId: p.inspectionId,
    state: p.state,
    distanceM: p.distanceM,
    finding: "address_differs",
    proposedAt: p.proposedAt,
    ...(p.decidedBy ? { decidedBy: world.officialRef(p.decidedBy) } : {}),
    ...(p.decidedAt ? { decidedAt: p.decidedAt } : {}),
  };
}

/** The result of a stamp without the bookkeeping the server keeps beside it. */
function strip(stamp: ProofStamp): StampResult {
  const { seq: _seq, method: _method, deviceId: _deviceId, ...result } = stamp;
  return result;
}
