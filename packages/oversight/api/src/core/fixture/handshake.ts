import type {
  HandshakeApi,
  HandshakeConfirmation,
  HandshakeInspector,
  HandshakeLookup,
  HandshakePhase,
  HandshakeRefusal,
  HandshakeSeed,
  HandshakeSkip,
  PublicHandshakeCodeRequested,
  PublicHandshakeResult,
  Representative,
  VisitReceipt,
} from "../../contracts/handshake";
import type { AcademyPersonRole } from "../../contracts/presence";
import { contentHashOf, HANDSHAKE_ROTATE_SECONDS, visitKindOf } from "../checklist";
import { handshakeCodeMatches } from "./demo-proofs";
import { ApiError } from "../errors";
import { refuseAPerson } from "./academy-notes";
import { LOCAL_TODAY } from "./base";
import { fieldVisit, REPLY_DAYS, visitItems } from "./field-data";
import { allInspections, type InspectionRecord } from "./inspections-data";
import { addDays } from "./reach";
import type { FixtureRuntime } from "./runtime";
import { auditVisit, invalid, myVisit, nextId, nowIso, precondition, spineOf } from "./spine";
import type { StoredHandshake } from "./spine-data";

/*
 * The handshake and the receipt on sample data (`contracts/handshake.ts`). The inspector's phone derives
 * a code from a seed and the time (`handshakeCodeOf`); the academy looks it up, sees the inspector's name
 * and approved photo, and confirms. An unknown, expired, used or another academy's code is one answer
 * (`not_found`). The public page works the same way from a token and a one-time code the demo derives
 * from the handshake's id (`publicCodeOf`): nothing is sent anywhere. Never for a mystery visit.
 */

const ROLES: readonly AcademyPersonRole[] = [
  "owner",
  "manager",
  "coach",
  "reception",
  "security",
  "other",
];
const LIFETIME_MS = 60 * 60_000;
const LOOKUP_FAILURES_MAX = 10;
/** How long the lookup stays shut after the tenth wrong code. */
const LOOKUP_LOCK_MS = 10 * 60 * 1000;
const PUBLIC_ATTEMPTS_MAX = 5;
const PUBLIC_RETRY_SECONDS = 30;

/** The one-time code of the public page for a handshake: what a real server would send to the licence's contact. */
export const publicCodeOf = (handshakeId: string): string =>
  String(Number.parseInt(contentHashOf(`${handshakeId}:otp`).slice(0, 8), 16) % 1_000_000).padStart(
    6,
    "0",
  );

const notFound = () => new ApiError("not_found", "Not found.");
const codeInvalid = () =>
  new ApiError("permission_denied", "That code does not work.", [], "code_invalid");

export function handshakeFixture(rt: FixtureRuntime): HandshakeApi {
  const authorityOf = () => {
    const { authority } = rt.world();
    return { name: authority.name, shortName: authority.shortName };
  };
  const inspectorOf = (visit: InspectionRecord): HandshakeInspector => {
    const ref = rt.world().officialRef(visit.inspector);
    return {
      name: ref.name,
      initials: ref.initials,
      ...(ref.picture ? { picture: ref.picture } : {}),
    };
  };
  const viewer = () => rt.state.academySide.viewer;
  const visitOf = (id: string): InspectionRecord => {
    const v = allInspections(rt.state).find((i) => i.id === id);
    if (!v) throw notFound();
    return v;
  };
  const representative = (value: unknown): Representative => {
    const r = value as Representative | undefined;
    if (!r || !ROLES.includes(r.role)) invalid("representative", "Say who stands for the academy.");
    const name = String(r!.displayName ?? "").trim();
    if (!name || name.length > 60) invalid("representative", "A name of at most 60 characters.");
    refuseAPerson("representative", name);
    return { role: r!.role, displayName: name };
  };
  /**
   * An open handshake whose code this is, for a visit of the academy that asks. One answer for
   * everything else. The lock is checked FIRST, so a correct code does not pass while it holds;
   * tries are counted per academy and role (the academy's own session), and a lock lasts
   * `LOOKUP_LOCK_MS`.
   */
  const byCode = (code: unknown): StoredHandshake => {
    const text = String(code ?? "");
    const scope = `handshake_lookup:${viewer().academy}:${viewer().role}`;
    const counters = rt.state.spine.counters;
    const until = counters[`${scope}:until`] ?? 0;
    if (rt.nowMs() < until)
      throw new ApiError(
        "resource_exhausted",
        "Too many tries. Wait a little.",
        [],
        "too_many_attempts",
      );
    const found = Object.values(rt.state.spine.handshakes).find(
      (h) =>
        h.state === "open" &&
        rt.nowMs() <= h.expiresMs &&
        visitOf(h.inspectionId).academy === viewer().academy &&
        handshakeCodeMatches(h.seed, text, rt.nowMs()),
    );
    if (!found) {
      const failures = (counters[scope] ?? 0) + 1;
      const locked = failures >= LOOKUP_FAILURES_MAX;
      rt.state.spine.counters = {
        ...counters,
        [scope]: locked ? 0 : failures,
        ...(locked ? { [`${scope}:until`]: rt.nowMs() + LOOKUP_LOCK_MS } : {}),
      };
      if (locked)
        throw new ApiError(
          "resource_exhausted",
          "Too many tries. Wait a little.",
          [],
          "too_many_attempts",
        );
      throw notFound();
    }
    rt.state.spine.counters = { ...counters, [scope]: 0 };
    return found;
  };
  const settle = (h: StoredHandshake, state: "confirmed" | "refused", rep?: Representative) => {
    // The academy's answer for a phase is written once: a confirmed start or close is never turned into a refusal or
    // given another time, and nothing is settled on a visit that is closed.
    if (h.phase !== "reveal") {
      if (spineOf(rt, h.inspectionId).handshake[h.phase] === "confirmed")
        throw precondition("already_confirmed", "The academy already confirmed.");
      if (fieldVisit(rt.state, visitOf(h.inspectionId)).closed)
        throw precondition("visit_closed", "The visit is closed.");
    }
    h.state = state;
    h.decidedAt = nowIso(rt);
    if (rep) h.representative = rep;
    if (h.phase !== "reveal") {
      const sum = spineOf(rt, h.inspectionId).handshake;
      sum[h.phase] = state;
      if (state === "confirmed") sum[h.phase === "start" ? "startAt" : "endAt"] = h.decidedAt;
    }
  };

  const receiptOf = (visit: InspectionRecord): VisitReceipt => {
    const v = fieldVisit(rt.state, visit);
    const sp = rt.state.spine.visits[visit.id];
    const world = rt.world();
    const items = visitItems(visit);
    const receipt = sp?.receipt;
    return {
      visitId: visit.id,
      academy: world.academyRef(visit.academy),
      kind: visit.visitKind ?? visitKindOf(visit.kind),
      date: visit.date,
      inspector: inspectorOf(visit),
      ...(sp?.handshake.startAt ? { startedAt: sp.handshake.startAt } : {}),
      ...(sp?.handshake.endAt ? { endedAt: sp.handshake.endAt } : {}),
      findings: v.findings.map((f) => ({
        findingId: f.id,
        textKey: items.find((i) => i.id === f.itemId)?.key ?? "outside_checklist",
        severity: f.severity,
        replyBy: addDays(LOCAL_TODAY, REPLY_DAYS[f.severity]),
      })),
      state: receipt?.state ?? "waiting",
      ...(receipt
        ? {
            receivedAt: receipt.at,
            ...(receipt.representative ? { representative: receipt.representative } : {}),
            assurance: receipt.assurance,
          }
        : {}),
    };
  };
  /** A visit of the signed-in academy that its screen may show a receipt for: on site or done. */
  const receiptVisit = (id: string): InspectionRecord => {
    const v = visitOf(id);
    if (v.academy !== viewer().academy || (v.status !== "on_site" && v.status !== "done"))
      throw notFound();
    return v;
  };

  return {
    beginHandshake: (input) =>
      rt.write("beginHandshake", input.idempotencyKey, (): HandshakeSeed => {
        // Never for a mystery visit: the academy must not learn that it is one. The answer is the one for any
        // visit that does not exist for the caller, not a refusal that names the kind (the real server copies this).
        if (rt.state.spine.mystery.some((m) => m.id === input.inspectionId)) throw notFound();
        const { caller, visit } = myVisit(rt, input.inspectionId);
        if (input.phase !== "start" && input.phase !== "close")
          invalid("phase", "Choose start or close.");
        const v = fieldVisit(rt.state, visit);
        if (input.phase === "close" && !v.startedAt)
          throw precondition("not_started", "Start the visit first.");
        if (v.closed) throw precondition("visit_closed", "The visit is closed.");
        // A new seed ends the one before it for the same visit and phase.
        for (const h of Object.values(rt.state.spine.handshakes))
          if (h.inspectionId === visit.id && h.phase === input.phase && h.state === "open")
            h.expiresMs = rt.nowMs();
        const id = nextId(rt, "hsk");
        const stored: StoredHandshake = {
          id,
          inspectionId: visit.id,
          phase: input.phase,
          seed: `hs_${contentHashOf(`${id}:${rt.nowMs()}`)}`,
          publicToken: `pt_${contentHashOf(`${id}:public`)}`,
          official: caller.official.key,
          createdMs: rt.nowMs(),
          expiresMs: rt.nowMs() + LIFETIME_MS,
          state: "open",
        };
        rt.state.spine.handshakes = { ...rt.state.spine.handshakes, [id]: stored };
        return {
          handshakeId: id,
          phase: input.phase,
          seed: stored.seed,
          rotateSeconds: HANDSHAKE_ROTATE_SECONDS,
          expiresAt: new Date(stored.expiresMs).toISOString(),
          publicToken: stored.publicToken,
        };
      }),

    lookupHandshake: (input) =>
      rt.write("lookupHandshake", input.idempotencyKey, (): HandshakeLookup => {
        const h = byCode(input.code);
        const visit = visitOf(h.inspectionId);
        return {
          handshakeId: h.id,
          phase: h.phase,
          inspector: inspectorOf(visit),
          authority: authorityOf(),
          kind: visit.visitKind ?? visitKindOf(visit.kind),
        };
      }),

    confirmHandshake: (input) =>
      rt.write("confirmHandshake", input.idempotencyKey, (): HandshakeConfirmation => {
        const rep = representative(input.representative);
        const h = byCode(input.code);
        settle(h, "confirmed", rep);
        return {
          handshakeId: h.id,
          phase: h.phase,
          confirmedAt: h.decidedAt!,
          representative: rep,
        };
      }),

    refuseHandshake: (input) =>
      rt.write("refuseHandshake", input.idempotencyKey, (): HandshakeRefusal => {
        if (!["not_expected", "cannot_verify", "no_one_available", "other"].includes(input.reason))
          invalid("reason", "Choose a reason.");
        const h = byCode(input.code);
        settle(h, "refused");
        const visit = visitOf(h.inspectionId);
        // A refusal is recorded as obstruction, like a refused entry; the visit goes on.
        rt.state.spine.exceptions = [
          ...rt.state.spine.exceptions,
          {
            id: nextId(rt, "exc"),
            kind: "entry_refused",
            inspectionId: visit.id,
            inspector: visit.inspector,
            at: h.decidedAt!,
            state: "open",
            detail: { refusedByRole: "other" },
          },
        ];
        return {
          handshakeId: h.id,
          phase: h.phase,
          recordedAs: "obstruction",
          refusedAt: h.decidedAt!,
        };
      }),

    skipHandshake: (input) =>
      rt.write("skipHandshake", input.idempotencyKey, (): HandshakeSkip => {
        const { caller, visit } = myVisit(rt, input.inspectionId);
        if (input.phase !== "start" && input.phase !== "close")
          invalid("phase", "Choose start or close.");
        if (
          !["academy_off_system", "no_one_to_scan", "camera_failed", "other"].includes(input.reason)
        )
          invalid("reason", "Choose a reason.");
        const phase: HandshakePhase = input.phase;
        const sum = spineOf(rt, visit.id).handshake;
        if (sum[phase as "start" | "close"] === "confirmed")
          throw precondition("already_confirmed", "The academy already confirmed.");
        if (fieldVisit(rt.state, visit).closed)
          throw precondition("visit_closed", "The visit is closed.");
        sum[phase as "start" | "close"] = "skipped";
        auditVisit(rt, caller, visit, "handshake_skipped");
        return {
          inspectionId: visit.id,
          phase,
          reason: input.reason,
          recordedAs: "not_confirmed",
          at: nowIso(rt),
        };
      }),

    requestPublicHandshakeCode: (input) =>
      rt.write(
        "requestPublicHandshakeCode",
        input.idempotencyKey,
        (): PublicHandshakeCodeRequested => {
          // The same answer for every token: nothing is revealed before the code.
          const h = Object.values(rt.state.spine.handshakes).find(
            (x) =>
              x.publicToken === String(input.token ?? "") &&
              x.state === "open" &&
              rt.nowMs() <= x.expiresMs,
          );
          // A new code, asked after the wait the page announces (`retryAfterSeconds`), starts the five tries again.
          // Asked inside the wait nothing changes, so a guesser cannot reset the count by asking in a loop; the
          // answer is the same either way (and for every token).
          if (h) {
            const cooled =
              !h.otp || (h.otp.lastMs ?? 0) + PUBLIC_RETRY_SECONDS * 1000 <= rt.nowMs();
            if (cooled) h.otp = { asked: (h.otp?.asked ?? 0) + 1, attempts: 0, lastMs: rt.nowMs() };
          }
          return { sent: true, retryAfterSeconds: PUBLIC_RETRY_SECONDS };
        },
      ),

    completePublicHandshake: (input) =>
      rt.write("completePublicHandshake", input.idempotencyKey, (): PublicHandshakeResult => {
        const rep = representative(input.representative);
        const h = Object.values(rt.state.spine.handshakes).find(
          (x) => x.publicToken === String(input.token ?? ""),
        );
        if (h?.otp && h.otp.attempts >= PUBLIC_ATTEMPTS_MAX)
          throw new ApiError(
            "resource_exhausted",
            "Too many tries. Ask for a new code.",
            [],
            "too_many_attempts",
          );
        const ok =
          h &&
          h.state === "open" &&
          h.otp &&
          rt.nowMs() <= h.expiresMs &&
          String(input.code ?? "").replace(/\s|-/g, "") === publicCodeOf(h.id);
        if (!ok) {
          if (h?.otp) h.otp.attempts += 1;
          throw codeInvalid();
        }
        settle(h!, "confirmed", rep);
        const visit = visitOf(h!.inspectionId);
        return {
          inspector: inspectorOf(visit),
          authority: authorityOf(),
          kind: visit.visitKind ?? visitKindOf(visit.kind),
          confirmedAt: h!.decidedAt!,
        };
      }),

    getVisitReceipt: ({ visitId }) =>
      rt.read("getVisitReceipt", (): VisitReceipt => receiptOf(receiptVisit(visitId))),

    signReceived: (input) =>
      rt.write("signReceived", input.idempotencyKey, (): VisitReceipt => {
        const visit = receiptVisit(input.visitId);
        if (input.decision !== "received" && input.decision !== "declined")
          invalid("decision", "Choose received or declined.");
        const rep = representative(input.representative);
        const s = spineOf(rt, visit.id);
        if (s.receipt) throw precondition("already_answered", "The academy already answered.");
        s.receipt = {
          state: input.decision,
          at: nowIso(rt),
          representative: rep,
          assurance: "web_passkey",
        };
        return receiptOf(visit);
      }),
  };
}
