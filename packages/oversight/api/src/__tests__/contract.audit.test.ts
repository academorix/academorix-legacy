import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
} from "../index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `audit-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
      if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
      return official;
    },
  };
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

const reasonOf = (error: unknown) => (error as { reason?: string }).reason;

/** No answer of these domains may hold a figure about children or a child's reference. */
const CHILD = /"kind":"(value|suppressed)"|ATH-/;

/*
 * AUDIT domain (design canvas, boards CcAudit and CcAuditor), in the style of contract.test.ts:
 * written against `OversightApi`, run for both sample authorities.
 */

const listed = OVERSIGHT_TEXT_KEYS.auditText as readonly string[];

describe.each(AUTHORITIES)("audit (%s)", (authorityId) => {
  it("lists its calls in the registry", () => {
    for (const call of [
      "listAuditEntries",
      "getAuditOptions",
      "recordAuditExport",
      "setAuditAccessEnd",
      "getAuditWorkspace",
      "addAuditNote",
      "shareAuditPapers",
    ] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[call]).toBe("audit");
    for (const write of [
      "recordAuditExport",
      "setAuditAccessEnd",
      "addAuditNote",
      "shareAuditPapers",
    ])
      expect(OVERSIGHT_WRITES).toContain(write);
  });

  it("gives the log newest first, with listed sentences, no child and a hidden academy on safeguarding", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    const page = await api.listAuditEntries({ limit: 100 });
    expect(page.total).toBe(15);
    expect(page.items).toHaveLength(15);
    const times = page.items.map((e) => e.at);
    expect([...times].sort().reverse()).toEqual(times);
    // Every sentence key the log shows, the ones an entry leaves out aside.
    const keys = page.items.flatMap((e) => [
      e.what.key,
      ...(e.detail ? [e.detail.key] : []),
      ...(e.changes ?? []).flatMap((c) => [
        c.field.key,
        ...(c.before ? [c.before.key] : []),
        ...(c.after ? [c.after.key] : []),
      ]),
    ]);
    expect(keys.filter((k) => !listed.includes(k))).toEqual([]);
    const system = page.items.filter((e) => e.actor.kind === "system");
    expect(system).toHaveLength(1);
    expect(system[0]!.academy).toEqual({ kind: "hidden" });
    expect(system[0]!.reference).toBeNull();
    // A masked value arrives masked.
    expect(page.items.find((e) => e.kind === "sign_in")!.reference).toMatch(/^•••/);
    expect(JSON.stringify(page)).not.toMatch(CHILD);
  });

  it("filters by kind, official, academy, day and words, and pages", async () => {
    const { api, signInAs } = make(authorityId);
    const auditor = await signInAs("auditor");
    const options = await api.getAuditOptions();
    expect(options.kinds).toHaveLength(13);
    expect(options.access).toBeNull();
    expect(options.can).toEqual({ export: true, manageAccess: false });

    const exportsOnly = await api.listAuditEntries({ kind: "export" });
    expect(exportsOnly.items.every((e) => e.kind === "export")).toBe(true);
    expect(exportsOnly.total).toBe(2);

    const mine = await api.listAuditEntries({ officialId: auditor.id });
    expect(mine.total).toBe(5);

    const academy = options.academies[0]!;
    const there = await api.listAuditEntries({ academyId: academy.id });
    expect(there.total).toBeGreaterThan(0);
    expect(
      there.items.every((e) => e.academy?.kind === "one" && e.academy.academy.id === academy.id),
    ).toBe(true);

    const day = await api.listAuditEntries({ from: "2026-11-13", to: "2026-11-13" });
    expect(day.total).toBe(2);

    const first = await api.listAuditEntries({ limit: 5 });
    expect(first.items).toHaveLength(5);
    expect(first.nextCursor).toBeDefined();
    const second = await api.listAuditEntries({ limit: 5, cursor: first.nextCursor });
    expect(second.items[0]!.id).not.toBe(first.items[0]!.id);

    const byWords = await api.listAuditEntries({ q: "EXP-2026-0219" });
    expect(byWords.total).toBe(1);

    const unknown = await failure(() => api.listAuditEntries({ academyId: "aca_nowhere" }));
    expect(isApiError(unknown, "not_found")).toBe(true);
    const nobody = await failure(() => api.listAuditEntries({ officialId: "ofc_nobody" }));
    expect(isApiError(nobody, "not_found")).toBe(true);
  });

  it("is closed to every role but the chairman and the auditor", async () => {
    const { api, signInAs } = make(authorityId);
    for (const role of [
      "head_of_licensing",
      "inspector",
      "analyst",
      "safeguarding_lead",
      "call_centre",
    ]) {
      await signInAs(role);
      expect(isApiError(await failure(() => api.listAuditEntries()), "permission_denied")).toBe(
        true,
      );
      expect(isApiError(await failure(() => api.getAuditOptions()), "permission_denied")).toBe(
        true,
      );
    }
  });

  it("records an export as a line of the log", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("auditor");
    const before = (await api.listAuditEntries()).total;
    const bad = await failure(() =>
      api.recordAuditExport({
        from: "2026-11-14",
        to: "2026-11-01",
        format: "csv",
        reason: "",
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(bad, "invalid_argument")).toBe(true);
    const line = await api.recordAuditExport({
      from: "2026-11-01",
      to: "2026-11-14",
      format: "csv",
      reason: "Quarterly internal audit",
      idempotencyKey: key(),
    });
    expect(line).toMatchObject({ kind: "export", academy: { kind: "all" } });
    expect(line.reference).toMatch(/^EXP-2026-\d{4}$/);
    const after = await api.listAuditEntries();
    expect(after.total).toBe(before + 1);
    expect(after.items[0]!.id).toBe(line.id);

    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("auditor");
    expect((await api.listAuditEntries()).total).toBe(before);
  });

  it("leaves a line for what an official changes elsewhere in settings", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    const before = (await api.listAuditEntries()).total;
    const { delegate } = await api.getApprovals();
    await api.delegateApprovals({
      toOfficialId: delegate!.to[0]!.official.id,
      scopes: ["measure"],
      starts: "2026-11-20",
      ends: "2026-11-27",
      reason: "Annual leave",
      idempotencyKey: key(),
    });
    const after = await api.listAuditEntries();
    expect(after.total).toBe(before + 1);
    expect(after.items[0]!.what.key).toBe("delegated_approvals");
  });

  it("gives the auditor the board's workspace, and nobody else", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("auditor");
    const w = await api.getAuditWorkspace();
    expect(w.access).toMatchObject({ from: "2026-11-10", to: "2026-11-28", day: 5, days: 19 });
    expect(w.canRead).toHaveLength(6);
    expect(w.notInAccess).toEqual([
      "safeguarding_by_academy",
      "record_requests",
      "sign_in_settings",
    ]);
    expect(w.readsToday).toHaveLength(4);
    expect(w.sample).toMatchObject({ size: 25, checked: 18 });
    expect(w.sample.rows).toHaveLength(4);
    expect(w.papers).toHaveLength(2);
    for (const r of w.readsToday) expect(listed).toContain(r.what.key);
    for (const r of w.sample.rows) expect(listed).toContain(r.step.key);
    expect(JSON.stringify(w)).not.toMatch(CHILD);

    // The auditor reads; nothing in the session lets them change a record.
    const session = (await api.getSession())!;
    expect(session.can.sections).toContain("audit");
    expect(session.can).toMatchObject({
      issueCaseSteps: false,
      planInspections: false,
      requestRecords: false,
      manageSettings: false,
      manageAccess: false,
    });

    await signInAs("chairman");
    expect(isApiError(await failure(() => api.getAuditWorkspace()), "permission_denied")).toBe(
      true,
    );
  });

  it("keeps the auditor's notes private until shared", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("auditor");
    const short = await failure(() =>
      api.addAuditNote({ text: "a", result: "question", idempotencyKey: key() }),
    );
    expect(isApiError(short, "invalid_argument")).toBe(true);
    const note = await api.addAuditNote({
      text: "Approval recorded a day late",
      result: "question",
      idempotencyKey: key(),
    });
    expect(note).toMatchObject({ shared: false, result: "question" });
    expect((await api.getAuditWorkspace()).papers[0]!.id).toBe(note.id);
    const shared = await api.shareAuditPapers({ idempotencyKey: key() });
    expect(shared.papers.every((p) => p.shared)).toBe(true);
  });

  it("lets who granted the access change its end or end it, after which the auditor is out", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("auditor");
    const denied = await failure(() => api.setAuditAccessEnd({ idempotencyKey: key() }));
    expect(isApiError(denied, "permission_denied")).toBe(true);

    await signInAs("chairman");
    const options = await api.getAuditOptions();
    expect(options.access).toMatchObject({ reads: 212, ended: false, to: "2026-11-28" });
    expect(options.can.manageAccess).toBe(true);
    const past = await failure(() =>
      api.setAuditAccessEnd({ until: "2026-11-01", idempotencyKey: key() }),
    );
    expect(isApiError(past, "invalid_argument")).toBe(true);
    expect((await api.setAuditAccessEnd({ until: "2026-11-21", idempotencyKey: key() })).to).toBe(
      "2026-11-21",
    );
    expect((await api.setAuditAccessEnd({ idempotencyKey: key() })).ended).toBe(true);
    const twice = await failure(() => api.setAuditAccessEnd({ idempotencyKey: key() }));
    expect(reasonOf(twice)).toBe("already_ended");

    await signInAs("auditor");
    expect(isApiError(await failure(() => api.getAuditWorkspace()), "permission_denied")).toBe(
      true,
    );
    expect(isApiError(await failure(() => api.listAuditEntries()), "permission_denied")).toBe(true);

    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("auditor");
    expect((await api.getAuditWorkspace()).access.to).toBe("2026-11-28");
  });
});
