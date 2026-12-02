import { newPublicId, withGlobal } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import { OperatorTenantLogRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * ACA-2772: an operator's own account change in the operator trail. Written for `encore test` (not
 * run on the box). A roster operator's change is one platform-wide `operator.account_change` row
 * with the change's words only; someone off the roster, a change not in the list or a malformed id
 * records nothing, so the endpoint cannot write a row about anyone else or with free text.
 */

const rows = async (userId: string) =>
  withGlobal(await getOrm(), (em) =>
    em.find(OperatorTenantLogRow, { operatorUserId: userId, action: "operator.account_change" }),
  );

describe("operator trail: the operator's own account changes", () => {
  it("a roster operator's change is one row, platform-wide, in words", async () => {
    const userId = newPublicId("user");
    await support.devAddOperator({ userId, capabilities: [] });
    const r = await support.recordOperatorAccountChange({
      operatorUserId: userId,
      event: "passkey.removed",
    });
    expect(r).toEqual({ recorded: true });
    const found = await rows(userId);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      tenantId: null,
      kind: "action",
      body: "Their own account: removed a passkey.",
      subjectKey: "passkey.removed",
    });
  });

  it("records nothing off the roster, for an unknown change or a malformed id", async () => {
    const outsider = newPublicId("user");
    expect(
      await support.recordOperatorAccountChange({
        operatorUserId: outsider,
        event: "password.changed",
      }),
    ).toEqual({ recorded: false });
    const operator = newPublicId("user");
    await support.devAddOperator({ userId: operator, capabilities: [] });
    for (const event of ["grant.given", "password.changed; drop table", ""])
      expect(
        await support.recordOperatorAccountChange({ operatorUserId: operator, event }),
      ).toEqual({ recorded: false });
    expect(
      await support.recordOperatorAccountChange({
        operatorUserId: "someone@example.test",
        event: "password.changed",
      }),
    ).toEqual({ recorded: false });
    expect(await rows(outsider)).toEqual([]);
    expect(await rows(operator)).toEqual([]);
  });
});
