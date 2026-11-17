import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { actorOf, auditMessage } from "./audit";
import { agentActorOf, agentActorRefusal, stripWireActor, withAgentActor } from "./agent-actor";
import type { AuthData } from "./auth-data";
import { refusedForPrincipal } from "./principal-guard";
import { authAs, grant } from "./testing";

/*
 * F24, the agent actor kind (docs/plans/actor-kind-f24-2026-11-16.md): the assistant's own path is
 * the only way to set it, a client cannot, an authority never has it, and the audit line carries it.
 */

const ROOT = join(__dirname, "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const sara = authAs({
  tenantID: "ten_a",
  userID: "usr_sara",
  name: "Sara Haddad",
  grants: [grant("owner", "alpha")],
});

const authority = (): AuthData => ({
  ...authAs({ tenantID: null, userID: "usr_official", name: "An Official" }),
  principal: "authority",
  authority: {
    authorityID: "aut_x",
    role: "inspector",
    admin: false,
    allReach: false,
    officeIDs: [],
    areaIDs: [],
    sports: null,
  },
});

describe("withAgentActor", () => {
  it("marks the member's own AuthData as the assistant's call and keeps their rights", () => {
    const a = withAgentActor(sara, "book_session");
    expect(a.actor).toEqual({ kind: "agent", tool: "book_session", onBehalfOf: "usr_sara" });
    expect({ ...a, actor: undefined }).toEqual({ ...sara, actor: undefined });
    expect(sara.actor).toBeUndefined();
  });

  it("refuses an authority principal, a missing user and an Impersonation Session", () => {
    expect(() => withAgentActor(authority(), "book_session")).toThrowError(/Oversight official/);
    expect(() => withAgentActor({ ...sara, userID: "" }, "book_session")).toThrowError(
      /signed-in member/,
    );
    const acting = {
      ...sara,
      actingFor: {
        operatorUserID: "usr_op",
        operatorName: "Op",
        grantID: "sag_1",
        grantScope: "academy",
        sessionID: "ims_1",
        special: false,
        expiresAt: "2026-12-01T00:00:00.000Z",
      },
    };
    expect(() => withAgentActor(acting, "book_session")).toThrowError(/Impersonation Session/);
  });

  it("refuses with the shared code and an empty tool name", () => {
    expect(() => withAgentActor(authority(), "t")).toThrowError(
      expect.objectContaining({ code: "permission_denied" }),
    );
    expect(() => withAgentActor(sara, "  ")).toThrowError(/name the assistant tool/);
  });
});

describe("agentActorRefusal and agentActorOf", () => {
  it("an authority principal with an agent actor is refused", () => {
    const a = {
      ...authority(),
      actor: { kind: "agent" as const, tool: "t", onBehalfOf: "usr_official" },
    };
    expect(agentActorRefusal(a)).toMatch(/authority principal is never an agent/);
    expect(agentActorOf(a)).toBeNull();
  });

  it("an actor that is not for the AuthData's own member is refused", () => {
    const forged = {
      ...sara,
      actor: { kind: "agent" as const, tool: "t", onBehalfOf: "usr_other" },
    };
    expect(agentActorRefusal(forged)).toMatch(/only for the member/);
    expect(agentActorOf(forged)).toBeNull();
  });

  it("no actor is no refusal", () => {
    expect(agentActorRefusal(sara)).toBeNull();
    expect(agentActorOf(sara)).toBeNull();
  });

  it("the principal guard's second line refuses the authority-plus-agent claim", () => {
    // the guard rule itself is unchanged; the refusal above is what it now also throws on
    expect(refusedForPrincipal({ principal: "authority", tags: [] })).toBe(true);
    const guard = read("services/lib/principal-guard.ts");
    expect(guard).toContain("agentActorRefusal(a)");
  });
});

describe("a client cannot set the actor kind", () => {
  it("stripWireActor removes an actor and leaves everything else", () => {
    const forged = {
      ...sara,
      actor: { kind: "agent" as const, tool: "x", onBehalfOf: "usr_sara" },
    };
    const clean = stripWireActor(forged);
    expect("actor" in clean).toBe(false);
    expect(clean).toEqual(sara);
    expect(stripWireActor(sara)).toBe(sara);
  });

  it("the authHandler's output goes through stripWireActor", () => {
    const src = read("services/platform/identity/auth.ts");
    expect(src).toMatch(/return stripWireActor\(\s*await authDataFor\(/);
  });

  it("the authHandler reads only the known headers: none of them can carry an actor", () => {
    const src = read("services/platform/identity/auth.ts");
    const block = /export interface AuthParams \{([\s\S]*?)\n\}/.exec(src)?.[1] ?? "";
    const names = [...block.matchAll(/Header<"([^"]+)">/g)].map((m) => m[1]);
    expect(names.sort()).toEqual([
      "Authorization",
      "Cookie",
      "Origin",
      "X-Scope-Path",
      "X-Tenant-Hint",
    ]);
    for (const x of ["X-Actor", "X-Agent", "X-On-Behalf-Of", "X-Actor-Kind"])
      expect(names).not.toContain(x);
    expect(block).not.toMatch(/\bactor\b|onBehalfOf/i);
  });

  it("no exposed endpoint takes an actor, actorKind or onBehalfOf (F2 catalogue)", () => {
    const inv = JSON.parse(read("tests/e2e/api/inventory.json")) as {
      endpoints: {
        service: string;
        endpoint: string;
        expose: boolean;
        fields?: { wireName: string }[];
      }[];
    };
    // Two existing, unrelated filters named `actor`: neither reaches AuthData or an audit actor.
    const allowed = new Set([
      "settings.importLegacyOverrides.actor",
      "website.websiteActivity.actor",
    ]);
    const banned =
      /^(actor|actorkind|actor_kind|onbehalfof|on_behalf_of|agent)$|^x-(actor|agent|on-behalf)/i;
    const found = inv.endpoints
      .filter((e) => e.expose)
      .flatMap((e) =>
        (e.fields ?? [])
          .filter((f) => banned.test(f.wireName))
          .map((f) => `${e.service}.${e.endpoint}.${f.wireName}`),
      )
      .filter((k) => !allowed.has(k));
    expect(found).toEqual([]);
  });
});

describe("the audit line carries the actor kind", () => {
  it("an agent write is audited as agent with the member as onBehalfOf", () => {
    const m = auditMessage(withAgentActor(sara, "book_session"), "ten_a", {
      action: "athlete.updated",
      scopePath: "alpha",
      target: { type: "athlete", id: "ath_1" },
    });
    expect(m.actor).toMatchObject({
      userId: "usr_sara",
      name: "Assistant",
      kind: "agent",
      tool: "book_session",
      onBehalfOf: { userId: "usr_sara", name: "Sara Haddad" },
    });
  });

  it("the same write from the console has no kind: it reads as user", () => {
    const actor = actorOf(sara);
    expect("kind" in actor).toBe(false);
    expect(actor).toEqual({
      userId: "usr_sara",
      personId: null,
      name: "Sara Haddad",
      role: "owner",
      onBehalfOf: null,
    });
  });

  it("a scheduled job's purpose reads as job; an Impersonation Session never reads as agent", () => {
    expect(actorOf({ ...sara, purpose: "ai.workflow.coach_brief" }).kind).toBe("job");
    const acting = {
      ...sara,
      actor: { kind: "agent" as const, tool: "t", onBehalfOf: "usr_sara" },
      actingFor: {
        operatorUserID: "usr_op",
        operatorName: "Op",
        grantID: "sag_1",
        grantScope: "academy",
        sessionID: "ims_1",
        special: false,
        expiresAt: "2026-12-01T00:00:00.000Z",
      },
    };
    const actor = actorOf(acting);
    expect(actor.role).toBe("support_operator");
    expect("kind" in actor).toBe(false);
  });

  it("an agent claim the rules refuse is not honoured: the line reads as the person", () => {
    const forged = {
      ...sara,
      actor: { kind: "agent" as const, tool: "t", onBehalfOf: "usr_other" },
    };
    expect("kind" in actorOf(forged)).toBe(false);
  });
});
