import { GENESIS_HASH } from "@academorix/audit";
import { describe, expect, it } from "vitest";

import {
  auditDraftProblem,
  auditPageSize,
  canReadAudit,
  decodeAuditCursor,
  encodeAuditCursor,
  likePattern,
  lineIdOf,
  sealLine,
  verifyLines,
  type AuditDraft,
  type AuditLine,
} from "../functions/audit";

/* The rules of the authority's audit log (ADR 0065), pure: what a line may hold, the chain, the page. */

const AUT = "aut_0193a1b2c3d4e5f60718293a4b5c6d7e";
const OTHER = "aut_0193a1b2c3d4e5f60718293a4b5c6d7f";
const USR = "usr_0193a1b2c3d4e5f60718293a4b5c6d70";

const read: AuditDraft = {
  actor: { kind: "official", userId: USR, role: "chairman" },
  kind: "read",
  what: { key: "oversight.audit.text.read_audit_log", params: { filtered: "no" } },
  academy: null,
};

const system: AuditDraft = {
  actor: { kind: "system" },
  kind: "system",
  what: { key: "oversight.audit.text.register_replaced", params: { academies: 12 } },
  academy: { kind: "all" },
};

function chain(n: number, authorityId = AUT): AuditLine[] {
  const out: AuditLine[] = [];
  for (let i = 0; i < n; i += 1) {
    const head = out.length
      ? { seq: out[out.length - 1]!.seq, hash: out[out.length - 1]!.hash }
      : null;
    out.push(
      sealLine(head, authorityId, i % 2 ? system : read, new Date(Date.UTC(2026, 10, 27, 9, i))),
    );
  }
  return out;
}

describe("oversight audit: what a line may hold", () => {
  it("accepts ids, codes and counts", () => {
    expect(auditDraftProblem(read)).toBeNull();
    expect(auditDraftProblem(system)).toBeNull();
    expect(
      auditDraftProblem({
        ...read,
        kind: "opening",
        academy: { kind: "one", academyRef: "REG-0042" },
        reference: "NR-••••-7781",
      }),
    ).toBeNull();
  });

  it("refuses a sentence or a name in a parameter (no space fits)", () => {
    expect(
      auditDraftProblem({ ...read, what: { key: read.what.key, params: { who: "Sara Ahmed" } } }),
    ).toBe("what.params.who");
    expect(
      auditDraftProblem({
        ...read,
        detail: {
          key: "oversight.audit.detail.reason",
          params: { reason: "because they were late" },
        },
      }),
    ).toBe("detail.params.reason");
  });

  it("refuses a key outside the audit catalogue, an unknown kind or role", () => {
    expect(auditDraftProblem({ ...read, what: { key: "free text", params: {} } })).toBe("what.key");
    expect(auditDraftProblem({ ...read, kind: "delete" as never })).toBe("kind");
    expect(
      auditDraftProblem({ ...read, actor: { kind: "official", userId: USR, role: "mayor" } }),
    ).toBe("actor.role");
    expect(
      auditDraftProblem({
        ...read,
        actor: { kind: "official", userId: "someone", role: "chairman" },
      }),
    ).toBe("actor.userId");
  });

  it("a hidden academy carries no reference (a safeguarding line)", () => {
    expect(auditDraftProblem({ ...read, academy: { kind: "hidden" }, reference: "SG-0001" })).toBe(
      "reference",
    );
    expect(auditDraftProblem({ ...read, academy: { kind: "hidden" } })).toBeNull();
  });
});

describe("oversight audit: the chain", () => {
  it("starts at the genesis hash and links every line to the one before", () => {
    const lines = chain(4);
    expect(lines.map((l) => l.seq)).toEqual([1, 2, 3, 4]);
    expect(lines[0]!.prevHash).toBe(GENESIS_HASH);
    for (let i = 1; i < lines.length; i += 1) expect(lines[i]!.prevHash).toBe(lines[i - 1]!.hash);
    expect(verifyLines(AUT, lines)).toMatchObject({ ok: true, lines: 4 });
  });

  it("names a changed line", () => {
    const lines = chain(4);
    lines[2] = { ...lines[2]!, kind: "decision" };
    expect(verifyLines(AUT, lines)).toEqual({
      ok: false,
      lines: 2,
      seq: 3,
      break: "hash_mismatch",
    });
  });

  it("names a changed parameter, whatever the key order it comes back in", () => {
    const lines = chain(2);
    const second = lines[1]!;
    const reordered = {
      ...second,
      what: { key: second.what.key, params: { ...second.what.params } },
    };
    expect(verifyLines(AUT, [lines[0]!, reordered]).ok).toBe(true);
    const changed = { ...second, what: { key: second.what.key, params: { academies: 13 } } };
    expect(verifyLines(AUT, [lines[0]!, changed])).toMatchObject({ ok: false, seq: 2 });
  });

  it("names a deleted or reordered line", () => {
    const lines = chain(4);
    expect(verifyLines(AUT, [lines[0]!, lines[2]!, lines[3]!])).toMatchObject({
      ok: false,
      seq: 3,
      break: "seq_gap",
    });
    expect(verifyLines(AUT, [lines[1]!, lines[0]!])).toMatchObject({ ok: false, break: "seq_gap" });
  });

  it("names a line moved in from another authority's chain", () => {
    const mine = chain(2);
    const theirs = chain(3, OTHER);
    expect(verifyLines(AUT, [...mine, theirs[2]!])).toMatchObject({
      ok: false,
      seq: 3,
      break: "other_authority",
    });
  });

  it("continues from the head of the part already checked", () => {
    const lines = chain(5);
    const first = verifyLines(AUT, lines.slice(0, 3));
    if (!first.ok) throw new Error("first part should hold");
    expect(verifyLines(AUT, lines.slice(3), first.head, first.lines)).toMatchObject({
      ok: true,
      lines: 5,
    });
  });
});

describe("oversight audit: reading the log", () => {
  it("is the chairman's; the auditor waits for a granted window, everyone else is refused", () => {
    expect(canReadAudit("chairman")).toBe(true);
    expect(canReadAudit("auditor")).toBe(false);
    expect(canReadAudit("inspector")).toBe(false);
    expect(canReadAudit("head_of_licensing")).toBe(false);
  });

  it("cursors are opaque and only ours decode", () => {
    expect(decodeAuditCursor(encodeAuditCursor(42))).toBe(42);
    expect(decodeAuditCursor("42")).toBeNull();
    expect(decodeAuditCursor(Buffer.from("aud:-1").toString("base64url"))).toBeNull();
    expect(decodeAuditCursor("not a cursor!")).toBeNull();
  });

  it("pages hold 1 to 100 lines, 25 by default", () => {
    expect(auditPageSize(undefined)).toBe(25);
    expect(auditPageSize(0)).toBe(1);
    expect(auditPageSize(500)).toBe(100);
    expect(auditPageSize(10)).toBe(10);
  });

  it("line ids are Latin and padded; a search takes % and _ literally", () => {
    expect(lineIdOf(7)).toBe("AUD-000007");
    expect(likePattern("50%_x")).toBe("%50\\%\\_x%");
  });
});
