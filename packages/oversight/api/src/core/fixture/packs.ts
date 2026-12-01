import type {
  AnswerResult,
  ChecklistDiff,
  ChecklistDiffField,
  ChecklistPacksApi,
  CloseMissing,
  EvidenceRecord,
  ItemAnswer,
  OnFileFact,
  PreIssuedChallenge,
  SampleDraw,
  ScanReading,
  VisitAmendment,
  VisitClosePreview,
  VisitPack,
  VisitPackProposal,
} from "../../contracts/checklist-packs";
import type { ChecklistAnswer } from "../../contracts/field";
import { INSPECTION_ASSUMPTIONS, VISIT_KINDS, VISIT_KIND_RULES } from "../../contracts/visit-kinds";
import {
  assemblePack,
  checkItemAnswer,
  contentHashOf,
  countItems,
  evidenceMissingFor,
  findingMissingFor,
  findingProposalOf,
  isPlannableKind,
  reasonProblem,
} from "../checklist";
import { ApiError } from "../errors";
import { refuseAPerson } from "./academy-notes";
import { LOCAL_TODAY, type AcademyKey } from "./base";
import {
  BASE_PACKS,
  addableModules,
  basePack,
  basePackOf,
  factsOf,
  itemsOfVersion,
  moduleLookup,
  MODULES,
  packDetail,
  packSummary,
  versionOn,
} from "./checklist-packs";
import { fieldVisit, visitItems } from "./field-data";
import { attachFiles, claimFile, officialUploader } from "./files";
import {
  auditVisit,
  inspectorOrReviewer,
  invalid,
  isDate,
  itemOf,
  itemsOfPin,
  myVisit,
  nextId,
  notReassigned,
  nowIso,
  outcomeOfItem,
  pinOf,
  placeOf,
  precondition,
  spineOf,
} from "./spine";
import { academyInReach, addDays } from "./reach";
import { bumpRevision } from "./revisions";
import type { FixtureRuntime } from "./runtime";

/*
 * Checklist packs, the pack a visit pins, typed answers and what blocks a close, on sample data
 * (`contracts/checklist-packs.ts`). The engine behind it is the pure module `src/core/checklist/`: the fixture
 * keeps the state and answers in the contract's shapes. A visit pins its pack at plan time (or at first
 * need for a visit of the sample world) and keeps it for ever; every change of an answer is kept.
 */

const TEXT_MAX = 2000;
const SHA256 = /^[0-9a-f]{64}$/;

/** What the register says about a scanned code in the demo: the last character decides (a sample register). */
export function registerReadingOf(code: string): ScanReading {
  const last = code.slice(-1);
  if (last === "7") return "expired";
  if (last === "8") return "revoked";
  if (last === "9") return "unknown";
  return "valid";
}

const hashNumber = (text: string): number => Number.parseInt(contentHashOf(text).slice(0, 8), 16);

/** The visit's evidence files on an item: pictures attached, files sent with answers, and the older photos. */
function evidenceCountOf(
  rt: FixtureRuntime,
  visit: { id: string; academy: AcademyKey; kind: Parameters<typeof visitItems>[0]["kind"] },
  key: string,
): number {
  const spine = spineOf(rt, visit.id);
  const attached = spine.evidence.filter((e) => e.itemKey === key).length;
  const last = spine.answers[key]?.changes.at(-1);
  const inValue =
    last && "evidence" in last.value && Array.isArray(last.value.evidence)
      ? last.value.evidence.length
      : 0;
  const sent = last?.evidenceFileIds.length ?? 0;
  const legacy = fieldVisit(rt.state, visit as never).answers[key];
  const old = (legacy?.photoFileIds?.length ?? 0) + (legacy?.photos?.length ?? 0);
  return attached + inValue + sent + old;
}

/** Usual minutes of a pack: a base, more for what is seen on site than for what is on file. */
export function minutesOf(items: { onFile: boolean }[]): number {
  const onFile = items.filter((i) => i.onFile).length;
  const onSite = items.length - onFile;
  return Math.max(15, Math.ceil((15 + onSite * 3 + onFile) / 5) * 5);
}

const FIELDS: readonly ChecklistDiffField[] = [
  "text",
  "type",
  "standard",
  "severity",
  "reply",
  "evidence",
  "gate",
  "weight",
  "condition",
];

function changedFields(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): ChecklistDiffField[] {
  const read = (i: Record<string, unknown>): Record<ChecklistDiffField, unknown> => ({
    text: i["text"] ?? i["textKey"],
    type: i["type"],
    standard: i["standardKey"],
    severity: i["severity"],
    reply: [i["replyDays"], i["replyHours"]],
    evidence: i["evidence"],
    gate: i["gate"],
    weight: i["weight"],
    condition: i["condition"],
  });
  const x = read(a);
  const y = read(b);
  return FIELDS.filter((f) => contentHashOf(x[f]) !== contentHashOf(y[f]));
}

type Visit = Parameters<typeof pinOf>[2];
type Caller = ReturnType<FixtureRuntime["caller"]>;

/**
 * What a close needs. A visit answered through the typed call closes against its whole pinned pack and
 * is held to the evidence and reason rules; one answered through the older call closes against the older
 * checklist, where an unanswered item or a missing finding blocks it, and an answer written or edited through
 * the older call is held to the evidence and reason rules too. An answer recorded before those rules is kept
 * as it was (`recordedBeforeEvidenceRule` on the read) and does not block (ACA-865).
 */
export function closePreviewOf(
  rt: FixtureRuntime,
  caller: Caller,
  visit: Visit,
): VisitClosePreview {
  const pin = pinOf(rt, caller, visit);
  const items = itemsOfPin(pin, visit);
  const s = spineOf(rt, visit.id);
  const typed = Boolean(s.typed);
  const legacyIds = new Set(visitItems(visit).map((i) => i.id));
  const scope = typed ? items : items.filter((i) => legacyIds.has(i.key));
  const v = fieldVisit(rt.state, visit);
  const missing: CloseMissing[] = [];
  const outcomes: Record<ChecklistAnswer, number> = {
    met: 0,
    not_met: 0,
    not_seen: 0,
    not_applicable: 0,
  };
  let answered = 0;
  for (const item of scope) {
    const outcome = outcomeOfItem(rt, visit, item);
    const hasNoWeight = item.type === "text" || item.type === "note";
    if (outcome === null && !(hasNoWeight && s.answers[item.key])) {
      missing.push({ itemKey: item.key, kind: "unanswered" });
      continue;
    }
    if (outcome !== null) outcomes[outcome] += 1;
    answered += 1;
    // An item that is not met needs its finding, on a visit answered either way.
    if (
      findingMissingFor(
        outcome,
        v.findings.some((f) => f.itemId === item.key),
      )
    )
      missing.push({ itemKey: item.key, kind: "finding_missing" });
    // An older-checklist answer is held to the evidence and reason rules once it was written or edited under
    // them; one recorded before the rule is kept as it was and never rewritten (ACA-865).
    if (!typed && !v.answers[item.key]?.underRule) continue;
    if (evidenceMissingFor(item, outcome, evidenceCountOf(rt, visit, item.key)))
      missing.push({ itemKey: item.key, kind: "evidence_missing" });
    // An answer sent by the older call carries no reason: a typed visit needs one for these two.
    if (
      !s.answers[item.key] &&
      (outcome === "not_seen" || outcome === "not_applicable") &&
      !v.answers[item.key]?.note
    )
      missing.push({ itemKey: item.key, kind: "reason_missing" });
  }
  return {
    inspectionId: visit.id,
    canClose: missing.length === 0,
    missing,
    totals: { items: scope.length, answered },
    outcomes,
    findings: v.findings.length,
    integrityRequired: true,
    handshake: s.handshake.close,
  };
}

export function packsFixture(rt: FixtureRuntime): ChecklistPacksApi {
  const text = (value: unknown, field: string, max: number) => {
    if (value !== undefined && typeof value !== "string") invalid(field, "Text is expected.");
    const out = ((value as string | undefined) ?? "").trim();
    if (out.length > max) invalid(field, `At most ${max} characters.`);
    refuseAPerson(field, out);
    return out;
  };
  const files = (
    caller: ReturnType<FixtureRuntime["caller"]>,
    ids: readonly string[],
    field: string,
  ) => ids.map((id) => claimFile(rt, id, officialUploader(caller), ["visit_photo"], field));
  const syncEvidenceFiles = (visitId: string) => {
    const s = spineOf(rt, visitId);
    const ids = [
      ...s.evidence.map((e) => e.fileId),
      ...Object.values(s.answers).flatMap((a) => a.changes.flatMap((c) => c.evidenceFileIds)),
    ];
    attachFiles(rt, `spine:${visitId}`, [...new Set(ids)]);
  };
  /** The visit is started, not closed and not paused: the state an answer needs. */
  const answerable = (visit: Parameters<typeof fieldVisit>[1]) => {
    notReassigned(rt, visit);
    const v = fieldVisit(rt.state, visit);
    if (!v.startedAt) throw precondition("not_started", "Start the visit first.");
    if (v.closed) throw precondition("visit_closed", "The visit is closed.");
    if (spineOf(rt, visit.id).pauses.some((p) => p.to === undefined))
      throw precondition("visit_paused", "The visit is paused. Resume it first.");
  };

  return {
    listChecklistPacks: (query = {}) =>
      rt.read("listChecklistPacks", () => {
        rt.caller();
        return BASE_PACKS.filter((p) => !query.kind || p.kind === query.kind).flatMap((p) =>
          p.versions.map((v) => packSummary(p, v)),
        );
      }),

    getChecklistPack: ({ packId, version }) =>
      rt.read("getChecklistPack", () => {
        rt.caller();
        const pack = basePack(packId);
        if (!pack) throw new ApiError("not_found", "Not found.");
        const found =
          version === undefined
            ? pack.versions[0]
            : pack.versions.find((v) => v.version === Number(version));
        if (!found) throw new ApiError("not_found", "Not found.");
        return packDetail(pack, found);
      }),

    listChecklistModules: (query = {}) =>
      rt.read("listChecklistModules", () => {
        rt.caller();
        if (
          query.source !== undefined &&
          !["core", "sport", "facility", "kind"].includes(query.source)
        )
          invalid("source", "Choose a source of modules.");
        return MODULES.filter((m) => !query.source || m.source === query.source).map((m) => ({
          ...m,
        }));
      }),

    getChecklistDiff: ({ packId, from, to }) =>
      rt.read("getChecklistDiff", (): ChecklistDiff => {
        rt.caller();
        const pack = basePack(packId);
        if (!pack) throw new ApiError("not_found", "Not found.");
        const a = pack.versions.find((v) => v.version === Number(from));
        const b = pack.versions.find((v) => v.version === Number(to));
        if (!a || !b) throw new ApiError("not_found", "Not found.");
        const ia = new Map(itemsOfVersion(a).map((i) => [i.key, i]));
        const ib = new Map(itemsOfVersion(b).map((i) => [i.key, i]));
        const modules = [...new Set([...a.slots, ...b.slots].map((s) => s.moduleKey))].flatMap(
          (moduleKey) => {
            const x = a.slots.find((s) => s.moduleKey === moduleKey)?.version ?? null;
            const y = b.slots.find((s) => s.moduleKey === moduleKey)?.version ?? null;
            return x === y ? [] : [{ moduleKey, from: x, to: y }];
          },
        );
        return {
          packId,
          from: a.version,
          to: b.version,
          added: [...ib.values()]
            .filter((i) => !ia.has(i.key))
            .map((i) => ({ key: i.key, moduleKey: i.moduleKey })),
          removed: [...ia.values()]
            .filter((i) => !ib.has(i.key))
            .map((i) => ({ key: i.key, moduleKey: i.moduleKey })),
          changed: [...ib.values()].flatMap((i) => {
            const before = ia.get(i.key);
            if (!before) return [];
            const fields = changedFields(
              before as unknown as Record<string, unknown>,
              i as unknown as Record<string, unknown>,
            );
            return fields.length ? [{ key: i.key, moduleKey: i.moduleKey, fields }] : [];
          }),
          modules,
          pastVisitsRescored: false,
        };
      }),

    getVisitPackProposal: (query) =>
      rt.read("getVisitPackProposal", (): VisitPackProposal => {
        const caller = rt.caller();
        if (!caller.official.can.planInspections)
          throw new ApiError("permission_denied", "Your role cannot plan an inspection.");
        const a = academyInReach(caller, query.academyId);
        if (!a.branches.some((b) => b.id === query.branchId))
          invalid("branchId", "Choose a branch of this academy.");
        if (!VISIT_KINDS.includes(query.kind)) invalid("kind", "Choose a kind of visit.");
        if (!isPlannableKind(query.kind))
          invalid("kind", "A mystery visit is planned with its own call.");
        if (query.date !== undefined && !isDate(query.date))
          invalid("date", "Give the day of the visit.");
        const base = basePackOf(query.kind);
        // The version in force on the day of the visit (today when no day is given): the visit keeps it.
        const day = query.date ?? LOCAL_TODAY;
        const version = versionOn(query.kind, day);
        const newer = base.versions.find((v) => v.version > version.version);
        const facts = factsOf(a);
        const preview = "Preview of a change to the pack.";
        const asList = (v: unknown) => (Array.isArray(v) ? (v as string[]) : v ? [String(v)] : []);
        const result = assemblePack({
          packId: base.packId,
          kind: query.kind,
          slots: version.slots,
          lookup: moduleLookup,
          facts,
          version: version.version,
          add: asList(query.addModules).map((moduleKey) => ({ moduleKey, reason: preview })),
          remove: asList(query.removeModules).map((moduleKey) => ({ moduleKey, reason: preview })),
          by: caller.official.id,
        });
        if (!result.ok) invalid("modules", result.message, result.refusal);
        const { items, modules, ref } = result.assembly;
        const counts = countItems(items);
        const inPack = new Set(modules.map((m) => m.key));
        const rechecks = VISIT_KIND_RULES[query.kind].fromOpenFindings
          ? visitItems({ id: "proposal", academy: a.key, kind: "follow_up" }).filter(
              (i) => i.recheck,
            ).length
          : 0;
        return {
          academy: { id: a.id, name: a.name },
          kind: query.kind,
          notice: VISIT_KIND_RULES[query.kind].notice,
          packVersion: {
            packId: base.packId,
            title: base.title,
            version: version.version,
            publishedOn: version.publishedOn,
            inForceOn: day,
            ...(newer ? { newer: { version: newer.version, publishedOn: newer.publishedOn } } : {}),
          },
          packRef: ref,
          facts,
          modules,
          addable: addableModules()
            .filter((m) => !inPack.has(m.key))
            .map((m) => ({ key: m.key, title: m.title, source: m.source })),
          items,
          onFile: counts.onFile,
          onSite: counts.onSite,
          rechecks,
          estMinutes: Math.max(
            minutesOf([...items, ...Array.from({ length: rechecks }, () => ({ onFile: false }))]),
            15,
          ),
        };
      }),

    getVisitPack: ({ inspectionId }) =>
      rt.read("getVisitPack", (): VisitPack => {
        const { caller, visit } = inspectorOrReviewer(rt, inspectionId);
        const pin = pinOf(rt, caller, visit);
        const items = itemsOfPin(pin, visit);
        const s = spineOf(rt, visit.id);
        void s;
        const place = placeOf(rt, visit, caller.world);
        // A batch of single-use challenges per purpose travels with the pack, so a start, a piece of evidence and the
        // close can each be stamped with no signal. The start's ids are the ones it always had.
        const challenges: PreIssuedChallenge[] = [];
        for (const purpose of ["start", "evidence", "close"] as const) {
          for (let n = 1; n <= INSPECTION_ASSUMPTIONS.preIssuedChallenges[purpose]; n += 1) {
            const id =
              purpose === "start" ? `pre_${visit.id}_${n}` : `pre_${visit.id}_${purpose}_${n}`;
            const stored = (rt.state.spine.challenges[id] ??= {
              id,
              official: visit.inspector,
              purpose,
              inspectionId: visit.id,
              challenge: `ch_${contentHashOf(id)}`,
              expiresAtMs: rt.nowMs() + 12 * 3_600_000,
            });
            challenges.push({
              challengeId: id,
              challenge: stored.challenge,
              purpose,
              expiresAt: new Date(stored.expiresAtMs).toISOString(),
            });
          }
        }
        const onFile: OnFileFact[] = items
          .filter((i) => i.onFile)
          .map((i) => ({
            itemKey: i.key,
            checkedOn: addDays(LOCAL_TODAY, -(2 + (hashNumber(`${visit.id}:${i.key}`) % 15))),
            state: "in_date" as const,
          }));
        return {
          inspectionId: visit.id,
          kind: pin.kind,
          packRef: pin.ref,
          items,
          onFile,
          place,
          challenges,
          // The challenges' ids are in it, so a pack saved before a batch per purpose is fetched again.
          etag: contentHashOf({
            ref: pin.ref.packVersionId,
            margin: place.marginM,
            onFile,
            challenges: challenges.map((c) => c.challengeId),
          }).slice(0, 12),
          pinnedAt: pin.pinnedAt,
        };
      }),

    drawSample: (input) =>
      rt.write("drawSample", input.idempotencyKey, (): SampleDraw => {
        const { caller, visit } = myVisit(rt, input.inspectionId);
        const pin = pinOf(rt, caller, visit);
        const item = itemOf(itemsOfPin(pin, visit), input.itemKey);
        if (!item.sample) invalid("itemKey", "This item takes no sample.");
        const s = spineOf(rt, visit.id);
        const drawn = s.samples[item.key];
        if (drawn) return drawn;
        const refs = Array.from({ length: item.sample!.size }, (_, n) => {
          const code = 10 + (hashNumber(`${visit.id}:${item.key}:${n}`) % 89);
          return `SF-••${code}-${n + 1}`;
        });
        const draw: SampleDraw = {
          sampleId: `smp_${visit.id}_${item.key}`,
          itemKey: item.key,
          source: item.sample!.source,
          refs,
          drawnAt: nowIso(rt),
        };
        s.samples = { ...s.samples, [item.key]: draw };
        return draw;
      }),

    submitItemAnswer: (input) =>
      rt.write("submitItemAnswer", input.idempotencyKey, (): AnswerResult => {
        const { caller, visit } = myVisit(rt, input.inspectionId);
        answerable(visit);
        const pin = pinOf(rt, caller, visit);
        if (input.packVersionId !== pin.ref.packVersionId)
          throw precondition(
            "pack_version_mismatch",
            "This visit was made with another version of the checklist.",
          );
        const items = itemsOfPin(pin, visit);
        const item = itemOf(items, input.itemKey);
        if (!Number.isInteger(input.seq) || input.seq < 0)
          invalid("seq", "A sequence number is expected.");
        if (typeof input.capturedAt !== "string" || Number.isNaN(Date.parse(input.capturedAt)))
          invalid("capturedAt", "The time the answer was given is expected.");
        const s = spineOf(rt, visit.id);
        const entry = (s.answers[item.key] ??= { changes: [] });
        const done = entry.changes.find((c) => c.seq === input.seq);
        if (done)
          return {
            status: "duplicate",
            itemKey: item.key,
            seq: input.seq,
            outcome: done.outcome,
            changes: entry.changes.length,
          };
        const last = entry.changes.at(-1);
        if (last && last.seq > input.seq)
          return {
            status: "rejected",
            reason: "older_than_stored",
            itemKey: item.key,
            seq: input.seq,
            outcome: last.outcome,
            changes: entry.changes.length,
          };
        const value = input.value as ItemAnswer;
        if (!value || typeof value !== "object") invalid("value", "An answer is expected.");
        if (value.kind === "video" || value.kind === "voice")
          invalid("value", "Video and voice files wait for the files service.", "unsupported_type");
        if (
          value.kind === "photo" &&
          (!Array.isArray(value.evidence) || value.evidence.length === 0)
        )
          throw precondition("evidence_required", "Add the picture this item asks for.");
        const note = text(input.note, "note", TEXT_MAX);
        let register: ScanReading | undefined;
        if (value.kind === "scan" && typeof value.code === "string")
          register = registerReadingOf(value.code);
        if (value.kind === "photo") {
          // The picture is a file of a place: the upload's own scan is the person check.
          if (
            !value.evidence.every(
              (e) => typeof e?.fileId === "string" && SHA256.test(e.sha256 ?? ""),
            )
          )
            invalid("value", "Each file needs its id and its SHA-256 fingerprint.");
          files(
            caller,
            value.evidence.map((e) => e.fileId),
            "value",
          );
        }
        if (value.kind === "sample") {
          const drawn = s.samples[item.key];
          if (!drawn || drawn.sampleId !== value.sampleId)
            invalid("value", "The sample was not drawn for this item.");
          const sent = (value.checks ?? [])
            .map((c) => c.ref)
            .sort()
            .join("|");
          if (sent !== [...drawn!.refs].sort().join("|"))
            invalid("value", "Check the files the server picked.");
        }
        const sentIds = input.evidenceFileIds ?? [];
        if (!Array.isArray(sentIds) || new Set(sentIds).size !== sentIds.length)
          invalid("evidenceFileIds", "Different file ids are expected.");
        files(caller, sentIds, "evidenceFileIds");
        const check = checkItemAnswer(item, value, {
          today: LOCAL_TODAY,
          ...(register ? { register } : {}),
        });
        if (!check.ok) invalid(check.field, check.message);
        const outcome = check.outcome;
        entry.changes.push({
          at: input.capturedAt,
          seq: input.seq,
          value,
          outcome,
          ...(note ? { note } : {}),
          evidenceFileIds: [...sentIds],
        });
        s.typed = true;
        // The older checklist reads the same answer, so a screen on either shows it.
        const mine = (rt.state.fieldVisits[visit.id] ??= { answers: {}, findings: [] });
        if (outcome) {
          mine.answers[item.key] = {
            ...mine.answers[item.key],
            answer: outcome,
            ...(note ? { note } : {}),
          };
          // A finding on an item that is no longer "not met" is withdrawn: the history keeps what it was.
          if (outcome !== "not_met")
            mine.findings = mine.findings.filter((f) => f.itemId !== item.key);
        }
        syncEvidenceFiles(visit.id);
        const evidence = evidenceCountOf(rt, visit, item.key);
        const missing = evidenceMissingFor(item, outcome, evidence);
        return {
          status: "accepted",
          itemKey: item.key,
          seq: input.seq,
          outcome,
          ...(missing ? { evidenceMissing: true } : {}),
          ...(outcome === "not_met" ? { findingProposed: findingProposalOf(item) } : {}),
          ...(register ? { register } : {}),
          changes: entry.changes.length,
        };
      }),

    attachEvidence: (input) =>
      rt.write("attachEvidence", input.idempotencyKey, (): EvidenceRecord => {
        const { caller, visit } = myVisit(rt, input.inspectionId);
        answerable(visit);
        const pin = pinOf(rt, caller, visit);
        const item =
          input.itemKey === undefined ? undefined : itemOf(itemsOfPin(pin, visit), input.itemKey);
        if (typeof input.sha256 !== "string" || !SHA256.test(input.sha256))
          invalid("sha256", "The file's SHA-256 fingerprint is expected.");
        if (typeof input.capturedAt !== "string" || Number.isNaN(Date.parse(input.capturedAt)))
          invalid("capturedAt", "The time the picture was taken is expected.");
        const s = spineOf(rt, visit.id);
        if (s.evidence.some((e) => e.fileId === input.fileId))
          throw precondition("already_recorded", "That file is already on the visit.");
        if (item && evidenceCountOf(rt, visit, item.key) >= item.evidence.max)
          invalid("itemKey", `At most ${item.evidence.max} files on this item.`);
        const [file] = files(caller, [input.fileId], "fileId");
        if (input.stamp !== undefined) {
          const stamp = s.stamps.find((x) => x.stampId === input.stamp!.stampId);
          if (!stamp || stamp.kind !== "evidence")
            invalid("stamp", "Use a stamp taken with this picture.");
        }
        const record: EvidenceRecord = {
          evidenceId: nextId(rt, "evd"),
          inspectionId: visit.id,
          ...(item ? { itemKey: item.key } : {}),
          fileId: file!.id,
          sha256: input.sha256,
          capturedAt: input.capturedAt,
          serverReceivedAt: nowIso(rt),
          ...(input.stamp ? { stampId: input.stamp.stampId } : {}),
          fromGallery: Boolean(input.fromGallery),
        };
        s.evidence = [...s.evidence, record];
        syncEvidenceFiles(visit.id);
        return record;
      }),

    getVisitClosePreview: ({ inspectionId }) =>
      rt.read("getVisitClosePreview", (): VisitClosePreview => {
        const { caller, visit } = inspectorOrReviewer(rt, inspectionId);
        return closePreviewOf(rt, caller, visit);
      }),

    amendVisit: (input) =>
      rt.write("amendVisit", input.idempotencyKey, (): VisitAmendment => {
        const { caller, visit } = inspectorOrReviewer(rt, input.inspectionId);
        const v = fieldVisit(rt.state, visit);
        if (!v.closed) throw precondition("not_closed", "Only a closed visit is amended.");
        const pin = pinOf(rt, caller, visit);
        const item = itemOf(itemsOfPin(pin, visit), input.itemKey);
        const problem = reasonProblem(input.reason);
        if (problem) invalid("reason", problem);
        const check = checkItemAnswer(item, input.newValue, { today: LOCAL_TODAY });
        if (!check.ok) invalid("newValue", check.message);
        const outcome = check.outcome;
        const s = spineOf(rt, visit.id);
        const entry = (s.answers[item.key] ??= { changes: [] });
        const before = outcomeOfItem(rt, visit, item);
        entry.changes.push({
          at: nowIso(rt),
          seq: (entry.changes.at(-1)?.seq ?? 0) + 1,
          value: input.newValue,
          outcome,
          note: `amended: ${input.reason.trim()}`,
          evidenceFileIds: [],
        });
        const amendment: VisitAmendment = {
          id: nextId(rt, "amd"),
          inspectionId: visit.id,
          itemKey: item.key,
          by: caller.world.officialRef(caller.official.key),
          at: nowIso(rt),
          reason: input.reason.trim(),
          from: before,
          to: outcome,
        };
        s.amendments = [...s.amendments, amendment];
        auditVisit(rt, caller, visit, "visit_amended");
        bumpRevision(rt.state, `visit:${visit.id}`);
        return amendment;
      }),
  };
}
