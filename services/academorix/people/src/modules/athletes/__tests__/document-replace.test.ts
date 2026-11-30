import { toIsoDate } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { replacementProblem } from "../actions/documents.action";
import { buildTestWorld, draft, idem, type TestWorld } from "../../../__tests__/testing";

/* Replace an expired or rejected document with a new copy (spec 056 §12, row 2.62). */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );
const day = (n: number) => toIsoDate(new Date(Date.now() + n * 86_400_000));

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("rpl");
});

const create = async () => {
  const r = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
  for (const g of r.guardians) await W.claim(g.userId);
  return r;
};

describe("replacementProblem", () => {
  it("needs an in-date copy for a type that expires", () => {
    const today = day(0);
    expect(replacementProblem({ type: "passport", expiresOn: day(-1) }, today)).toMatch(/in date/);
    expect(replacementProblem({ type: "passport", expiresOn: today }, today)).toMatch(/in date/);
    expect(replacementProblem({ type: "passport", expiresOn: day(365) }, today)).toBeNull();
    expect(replacementProblem({ type: "other", label: null }, today)).not.toBeNull();
  });
});

describe("replaceDocument", () => {
  it("a guardian replaces a rejected record: the old one is archived and points at the new copy", async () => {
    const r = await create();
    const old = r.documents[0]!;
    const g = W.guardianAuth(r.guardians[0]!.userId);
    await people.rejectDocument(
      { idempotencyKey: idem(), documentId: old.id, reason: "Blurry scan" },
      { authData: W.frontDesk },
    );
    const next = await people.replaceDocument(
      { idempotencyKey: idem(), documentId: old.id, expiresOn: day(400) },
      { authData: g },
    );
    expect(next).toMatchObject({
      type: old.type,
      verifiedAt: null,
      rejection: null,
      archivedAt: null,
      replacedById: null,
    });
    const after = await people.getAthlete({ id: r.athlete.id }, { authData: W.owner });
    const was = after.documents.find((x) => x.id === old.id)!;
    expect(was.archivedAt).not.toBeNull();
    expect(was.replacedById).toBe(next.id);
    // Only the new copy counts.
    expect(after.documents.filter((x) => !x.archivedAt && x.type === old.type)).toHaveLength(1);
    // A second replace of the same old record is refused.
    expect(
      await code(
        people.replaceDocument(
          { idempotencyKey: idem(), documentId: old.id, expiresOn: day(400) },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("refuses an out-of-date copy, another family and a coach", async () => {
    const r = await create();
    const other = await create();
    const old = r.documents[0]!;
    const g = W.guardianAuth(other.guardians[0]!.userId);
    expect(
      await code(
        people.replaceDocument(
          { idempotencyKey: idem(), documentId: old.id, type: "passport", expiresOn: day(-3) },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        people.replaceDocument(
          { idempotencyKey: idem(), documentId: old.id, expiresOn: day(400) },
          { authData: g },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        people.replaceDocument(
          { idempotencyKey: idem(), documentId: old.id, expiresOn: day(400) },
          { authData: W.coach },
        ),
      ),
    ).not.toBe("ok");
  });

  it("is idempotent on the key", async () => {
    const r = await create();
    const old = r.documents[0]!;
    const key = idem();
    const req = { idempotencyKey: key, documentId: old.id, expiresOn: day(400) };
    const a = await people.replaceDocument(req, { authData: W.frontDesk });
    const b = await people.replaceDocument(req, { authData: W.frontDesk });
    expect(b.id).toBe(a.id);
  });
});
