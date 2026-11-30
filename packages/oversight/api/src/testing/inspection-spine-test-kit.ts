import { createFixtureOversightApi } from "../core/fixture/index";
import { SCAN_MS } from "../core/fixture/files";
import {
  ApiError,
  sha256Hex,
  uploadBytes,
  type DeviceProofKind,
  type OversightApi,
  type UploadPurpose,
  type VisitChecklist,
} from "../index";
import { demoAssertionOf } from "../core/fixture/demo-proofs";

/*
 * What the inspection spine's contract tests share (not a test file): a fixture world whose clock the test
 * moves, sign-in as a sample official or academy, an upload through the real protocol, a stamp signed
 * with the demo's passkey and a visit carried to its close.
 */

export const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
/** The sample day's visits: on site (inspector one, Ace Tennis, a follow-up) and not started (inspector two, Falcons). */
export const ON_SITE = "ins_today_3";
export const NEXT = "ins_today_4";
/** Visits of the sample world that are done: a renewal and a routine one, both Elite, both inspector one's. */
export const RENEWAL = "ins_2025_0131";
export const ROUTINE = "ins_2026_0142";
export const PHONE = { 0: "dev_inspector_b_phone", 1: "dev_inspector_c_phone" } as const;
export const BROWSER = { 0: "dev_inspector_b_browser", 1: "dev_inspector_c_browser" } as const;

let counter = 0;
export const key = () => `spine-test-${(counter += 1)}`;

export async function failure(run: () => Promise<unknown>): Promise<ApiError> {
  try {
    await run();
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error("expected the call to fail");
}

export const items = (c: VisitChecklist) => c.sections.flatMap((s) => s.items);
export const bytesOf = (text: string) => new TextEncoder().encode(text);

/** A world to test in. The lock's tests need a real proof of the device (`deviceProof: "device"`, the default here; the fixture's own default is the demo's simulated one). */
export function make(authorityId: string, options: { deviceProof?: DeviceProofKind } = {}) {
  const clock = { at: Date.parse("2026-11-16T09:00:00Z") };
  const api: OversightApi = createFixtureOversightApi({
    latencyMs: 0,
    authorityId,
    deviceProof: options.deviceProof ?? "device",
    clock: () => clock.at,
  });
  const t = {
    api,
    clock,
    advance: (ms: number) => (clock.at += ms),
    iso: () => new Date(clock.at).toISOString(),
    async official(role: string, nth = 0) {
      const o = (await api.demo!.listDemoOfficials()).filter((x) => x.role === role)[nth];
      if (!o) throw new Error(`no sample official ${nth} with role ${role}`);
      await api.demo!.signInAs({ officialId: o.id, idempotencyKey: key() });
      return o;
    },
    async academy(academyId: string) {
      await api.demo!.signInAsAcademy({ academyId, role: "owner", idempotencyKey: key() });
    },
    /** A photo of a place, uploaded through the protocol and scanned. */
    async photo(name = "place.jpg") {
      const bytes = bytesOf(`a place: ${name} ${counter}`);
      const ticket = await api.createUpload({
        purpose: "visit_photo" satisfies UploadPurpose,
        fileName: name,
        contentType: "image/jpeg",
        size: bytes.length,
        sha256: sha256Hex(bytes),
        idempotencyKey: key(),
      });
      await uploadBytes(ticket, new Blob([bytes as BlobPart]));
      const file = await api.completeUpload({ uploadId: ticket.uploadId, idempotencyKey: key() });
      t.advance(SCAN_MS + 1);
      return { fileId: file.fileId, sha256: sha256Hex(bytes) };
    },
    /** A stamp of a visit signed with the demo's passkey. The caller is the visit's inspector. */
    async stamp(
      inspectionId: string,
      kind: "start" | "evidence" | "close",
      over: Record<string, unknown> = {},
      device: string = PHONE[0],
    ) {
      const challenge = await api.issuePresenceChallenge({
        purpose: kind,
        inspectionId,
        idempotencyKey: key(),
      });
      const base = {
        inspectionId,
        kind,
        challengeId: challenge.challengeId,
        assertion: demoAssertionOf(challenge.challenge, device),
        method: "position" as const,
        deviceTime: t.iso(),
        seq: 1,
        idempotencyKey: key(),
      };
      return api.stampVisit({ ...base, ...over } as Parameters<OversightApi["stampVisit"]>[0]);
    },
    /** Answers every item the visit still lacks with the older call, as the screens do today. */
    async answerAll(inspectionId: string) {
      const ch = await api.getVisitChecklist({ inspectionId });
      for (const item of items(ch))
        if (item.answer === null)
          await api.answerChecklistItem({
            inspectionId,
            itemId: item.id,
            answer: "met",
            idempotencyKey: key(),
          });
    },
  };
  return t;
}

export type World = ReturnType<typeof make>;
