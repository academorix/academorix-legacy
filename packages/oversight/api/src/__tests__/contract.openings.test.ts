import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_STEP_UP,
  OVERSIGHT_WRITES,
} from "../index";

/*
 * Opening is a write (apps/academorix/help/src/internal/specs/oversight-api.md, 8.4): every call that logs that someone opened
 * something is a write of the registry, so a cache, a prefetch or a retry of a GET can never
 * repeat an opening. Both sample authorities.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const key = (() => {
  let n = 0;
  return () => `openings-test-${(n += 1)}`;
})();

describe("the registry of openings", () => {
  it("lists every call that opens a record as a write, and none of them as a read", () => {
    const opens = Object.keys(OVERSIGHT_METHOD_DOMAINS).filter((m) => /^open[A-Z]/.test(m));
    for (const m of ["openAcademyDocument", "openEvidenceDocument", "openRequestView"])
      expect(opens).toContain(m);
    for (const m of opens) expect(OVERSIGHT_WRITES, m).toContain(m);
    expect(OVERSIGHT_METHOD_DOMAINS.openRequestView).toBe("requests");
  });

  it("asks a step-up for each of them, as for getRequestView", () => {
    for (const m of ["openRequestView", "openEvidenceDocument", "openAcademyDocument"])
      expect(OVERSIGHT_STEP_UP[m as keyof typeof OVERSIGHT_STEP_UP]).toBe("named_record");
  });
});

describe.each(AUTHORITIES)("opening a shared record (%s)", (authorityId) => {
  async function sharedRequest() {
    const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
    const chairman = (await api.demo!.listDemoOfficials()).find((o) => o.role === "chairman")!;
    await api.demo!.signInAs({ officialId: chairman.id, idempotencyKey: key() });
    const list = await api.listRequests({ limit: 100 });
    const row = list.items.find((r) => r.can.openView);
    return { api, row };
  }

  it("opens once per intent: a replay of the key writes no second opening", async () => {
    const { api, row } = await sharedRequest();
    expect(row, "the sample world has a request the chairman may open").toBeDefined();
    const k = key();
    const first = await api.openRequestView({ requestId: row!.id, idempotencyKey: k });
    expect(first.download).toBe(false);
    expect(first.request.openings).toBe(row!.openings + 1);
    const replay = await api.openRequestView({ requestId: row!.id, idempotencyKey: k });
    expect(replay).toEqual(first);
    expect((await api.listRequestOpenings({ requestId: row!.id })).length).toBe(row!.openings + 1);
    // A new intent is a new opening.
    const second = await api.openRequestView({ requestId: row!.id, idempotencyKey: key() });
    expect(second.request.openings).toBe(row!.openings + 2);
  });

  it("answers what getRequestView answers, and refuses what it refuses", async () => {
    const { api, row } = await sharedRequest();
    expect(row, "the sample world has a request the chairman may open").toBeDefined();
    const viaRead = await api.getRequestView({ requestId: row!.id });
    const viaWrite = await api.openRequestView({ requestId: row!.id, idempotencyKey: key() });
    expect(viaWrite.record).toEqual(viaRead.record);
    expect(viaWrite.request.id).toBe(viaRead.request.id);
    const none = await api
      .openRequestView({ requestId: "REQ-none", idempotencyKey: key() })
      .catch((e: unknown) => e);
    expect(isApiError(none, "not_found")).toBe(true);
    // Not signed in: unauthenticated, nothing written.
    const other = createFixtureOversightApi({ latencyMs: 0, authorityId });
    const out = await other
      .openRequestView({ requestId: row!.id, idempotencyKey: key() })
      .catch((e: unknown) => e);
    expect(isApiError(out, "unauthenticated")).toBe(true);
  });
});

describe.each(AUTHORITIES)("opening a document (%s)", (authorityId) => {
  it("writes its opening once per key, so a GET never makes it", async () => {
    const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
    const lic = (await api.demo!.listDemoOfficials()).find((o) => o.role === "head_of_licensing")!;
    await api.demo!.signInAs({ officialId: lic.id, idempotencyKey: key() });
    const before = (await api.listEvidence()).openingsToday.length;
    const k = key();
    const first = await api.openEvidenceDocument({ itemId: "ev_06", idempotencyKey: k });
    expect(await api.openEvidenceDocument({ itemId: "ev_06", idempotencyKey: k })).toEqual(first);
    // Reading the queue and the item, as often as a screen likes, adds no opening.
    await api.getEvidenceItem({ itemId: "ev_06" });
    await api.getEvidenceItem({ itemId: "ev_06" });
    expect((await api.listEvidence()).openingsToday).toHaveLength(before + 1);

    const rows = (await api.listAcademies({ limit: 100 })).items;
    const academyId = rows.find((r) => r.academy.id === "aca_elite")!.academy.id;
    const docs = await api.getAcademyDocuments({ academyId });
    const doc = docs.items.find((d) => d.canOpen)!;
    const opened = await api.openAcademyDocument({
      academyId,
      documentId: doc.id,
      idempotencyKey: key(),
    });
    expect(opened).toBeTruthy();
    const again = await api.getAcademyDocuments({ academyId });
    expect(JSON.stringify(again)).toBe(JSON.stringify(docs));
  });
});
