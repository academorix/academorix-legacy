import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "./fixture/index";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
} from "./index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `customadmin-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string) {
      const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role);
      if (!official) throw new Error(`no sample official with role ${role}`);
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

/** The log is the chairman's to read; the one who adds is the head of licensing. */
async function auditOf(
  api: ReturnType<typeof make>["api"],
  signInAs: (role: string) => Promise<unknown>,
) {
  await signInAs("chairman");
  const page = await api.listAuditEntries({ limit: 100 });
  await signInAs("head_of_licensing");
  return page;
}

const listed = OVERSIGHT_TEXT_KEYS.auditText as readonly string[];

/*
 * ADD A CHAIN and ADD A CONNECTION (boards CcApprovalChain and CcConnections): what an official
 * adds beside the built-in cards, kept by the demo, a line of the audit log, cleared on reset.
 */
describe.each(AUTHORITIES)("added chains and connections (%s)", (authorityId) => {
  it("lists the calls in the registry", () => {
    for (const [call, domain] of [
      ["listApprovalChains", "access"],
      ["addApprovalChain", "access"],
      ["listCustomConnections", "settings"],
      ["addConnection", "settings"],
    ] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[call]).toBe(domain);
    expect(OVERSIGHT_WRITES).toContain("addApprovalChain");
    expect(OVERSIGHT_WRITES).toContain("addConnection");
  });

  it("adds a chain that keeps the rule of different people, newest first, with a line in the audit log", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const empty = await api.listApprovalChains();
    expect(empty.chains).toEqual([]);
    expect(empty.can.add).toBe(true);
    expect(empty.options.steps).toContain("chairman");
    const builtIn = (await api.getApprovals()).chains.length;
    const auditBefore = (await auditOf(api, signInAs)).total;

    const chain = await api.addApprovalChain({
      name: "  Waive a   fee ",
      steps: ["analyst", "head_of_licensing", "chairman"],
      idempotencyKey: key(),
    });
    expect(chain).toMatchObject({ name: "Waive a fee", differentPeople: 3 });
    await api.addApprovalChain({
      name: "Close a complaint",
      steps: ["inspector", "chairman"],
      idempotencyKey: key(),
    });
    const after = await api.listApprovalChains();
    expect(after.chains.map((c) => c.name)).toEqual(["Close a complaint", "Waive a fee"]);
    // The built-in chains are untouched.
    expect((await api.getApprovals()).chains).toHaveLength(builtIn);

    const audit = await auditOf(api, signInAs);
    expect(audit.total).toBe(auditBefore + 2);
    const line = audit.items[0]!;
    expect(line.kind).toBe("settings");
    expect(line.what).toEqual({
      key: "added_approval_chain",
      params: { name: "Close a complaint", count: 2 },
    });
    expect(listed).toContain(line.what.key);
  });

  it("refuses a chain that is too short or too long, nameless, repeated or past the limit", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const bad = (input: { name: string; steps: string[] }) =>
      failure(() =>
        api.addApprovalChain({ ...input, steps: input.steps as never, idempotencyKey: key() }),
      );
    const short = await bad({ name: "Waive a fee", steps: ["chairman"] });
    expect(isApiError(short, "invalid_argument")).toBe(true);
    expect((short as { details: { field: string }[] }).details.map((d) => d.field)).toEqual([
      "steps",
    ]);
    expect(
      isApiError(
        await bad({
          name: "Waive a fee",
          steps: ["inspector", "analyst", "reviewer", "chairman", "chairman", "chairman", "x"],
        }),
        "invalid_argument",
      ),
    ).toBe(true);
    expect(
      isApiError(await bad({ name: "No", steps: ["inspector", "chairman"] }), "invalid_argument"),
    ).toBe(true);
    expect(
      isApiError(
        await bad({ name: "Waive a fee", steps: ["inspector", "somebody"] }),
        "invalid_argument",
      ),
    ).toBe(true);

    await api.addApprovalChain({
      name: "Waive a fee",
      steps: ["inspector", "chairman"],
      idempotencyKey: key(),
    });
    const again = await failure(() =>
      api.addApprovalChain({
        name: "waive a FEE",
        steps: ["inspector", "chairman"],
        idempotencyKey: key(),
      }),
    );
    expect((again as { reason?: string }).reason).toBe("already_added");
    expect((await api.listApprovalChains()).chains).toHaveLength(1);
  });

  it("answers the same chain to the same key and only to who may change officials and roles", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const k = key();
    const first = await api.addApprovalChain({
      name: "Waive a fee",
      steps: ["inspector", "chairman"],
      idempotencyKey: k,
    });
    const again = await api.addApprovalChain({
      name: "Waive a fee",
      steps: ["inspector", "chairman"],
      idempotencyKey: k,
    });
    expect(again.id).toBe(first.id);
    expect((await api.listApprovalChains()).chains).toHaveLength(1);

    await signInAs("auditor");
    expect((await api.listApprovalChains()).can.add).toBe(false);
    const denied = await failure(() =>
      api.addApprovalChain({
        name: "Another",
        steps: ["inspector", "chairman"],
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(denied, "permission_denied")).toBe(true);
  });

  it("adds a connection that is asked, not connected, with a line in the audit log", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const empty = await api.listCustomConnections();
    expect(empty.connections).toEqual([]);
    expect(empty.can.add).toBe(true);
    const auditBefore = (await auditOf(api, signInAs)).total;
    const builtIn = (await api.getConnections()).connections.length;

    const added = await api.addConnection({
      name: " Municipal   pools registry ",
      purpose: "Checks that a pool is inspected each year",
      mode: "check",
      idempotencyKey: key(),
    });
    expect(added).toMatchObject({
      name: "Municipal pools registry",
      status: "not_connected",
      mode: "check",
    });
    expect(added.askedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await api.listCustomConnections()).connections.map((c) => c.id)).toEqual([added.id]);
    expect((await api.getConnections()).connections).toHaveLength(builtIn);

    const audit = await auditOf(api, signInAs);
    expect(audit.total).toBe(auditBefore + 1);
    expect(audit.items[0]!.what).toEqual({
      key: "added_connection",
      params: { name: "Municipal pools registry" },
    });
    expect(listed).toContain("added_connection");
  });

  it("refuses a connection with no name, no purpose, an unknown mode or a repeated name, and a role without settings", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const bad = (input: { name: string; purpose: string; mode: string }) =>
      failure(() =>
        api.addConnection({ ...input, mode: input.mode as never, idempotencyKey: key() }),
      );
    const none = await bad({ name: "", purpose: "", mode: "x" });
    expect(isApiError(none, "invalid_argument")).toBe(true);
    expect((none as { details: { field: string }[] }).details.map((d) => d.field).sort()).toEqual([
      "mode",
      "name",
      "purpose",
    ]);
    await api.addConnection({
      name: "Pools registry",
      purpose: "Pool inspection dates",
      mode: "counts",
      idempotencyKey: key(),
    });
    const again = await failure(() =>
      api.addConnection({
        name: "pools REGISTRY",
        purpose: "Pool inspection dates",
        mode: "file",
        idempotencyKey: key(),
      }),
    );
    expect((again as { reason?: string }).reason).toBe("already_added");

    await signInAs("inspector");
    const denied = await failure(() =>
      api.addConnection({
        name: "Another",
        purpose: "Something it checks",
        mode: "file",
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(denied, "permission_denied") || isApiError(denied, "not_found")).toBe(true);
  });

  it("forgets what was added, and the audit lines, on reset", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const auditBefore = (await auditOf(api, signInAs)).total;
    await api.addApprovalChain({
      name: "Waive a fee",
      steps: ["inspector", "chairman"],
      idempotencyKey: key(),
    });
    await api.addConnection({
      name: "Pools registry",
      purpose: "Pool inspection dates",
      mode: "check",
      idempotencyKey: key(),
    });
    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("head_of_licensing");
    expect((await api.listApprovalChains()).chains).toEqual([]);
    expect((await api.listCustomConnections()).connections).toEqual([]);
    expect((await auditOf(api, signInAs)).total).toBe(auditBefore);
  });
});
