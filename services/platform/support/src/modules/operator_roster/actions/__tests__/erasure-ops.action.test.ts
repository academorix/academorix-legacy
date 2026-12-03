import { withGlobal } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { support, tenancy } from "~encore/clients";

import { idem } from "#lib/testing";
import { completeStepUp } from "../../../../../../../id/identity/src/__tests__/step-up/testing";
import { OperatorTenantLogRow } from "../../../../database/entities/entities";
import { cancelRefusalOf, exitDeadlineOf } from "../../../support/actions/erasure-ops.action";
import { getOrm } from "../../../../database/orm";
import { operatorWithCapabilities, supportWorld } from "../../../../contracts/testing/test-world";

/* The operator's exit erasure (ACA-2110): the clause 9.3 deadline shown back to the operator. */
describe("exitDeadlineOf", () => {
  it("is 90 days after the agreement ended", () => {
    expect(exitDeadlineOf("2027-03-14")).toBe("2027-06-12T00:00:00.000Z");
  });
  it("is null without a valid date", () => {
    expect(exitDeadlineOf(null)).toBeNull();
    expect(exitDeadlineOf(undefined)).toBeNull();
    expect(exitDeadlineOf("not a date")).toBeNull();
  });
});

describe("cancelRefusalOf", () => {
  const now = Date.parse("2027-04-01T00:00:00Z");
  const closing = { status: "closing", source: "operator", eraseAfter: "2027-04-02T00:00:00Z" };
  it("allows only an operator-started closure before erase_after", () => {
    expect(cancelRefusalOf(closing, now)).toBeNull();
    expect(cancelRefusalOf({ ...closing, eraseAfter: "2027-04-01T00:00:00Z" }, now)).toBe(
      "support_erasure_past_erase_after",
    );
    expect(cancelRefusalOf({ ...closing, eraseAfter: null }, now)).toBe(
      "support_erasure_past_erase_after",
    );
    expect(cancelRefusalOf({ ...closing, source: "owner" }, now)).toBe(
      "support_erasure_owner_started",
    );
    expect(cancelRefusalOf({ ...closing, status: "erasing" }, now)).toBe(
      "support_erasure_not_closing",
    );
  });
});

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const stable = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return errorCodeOf((e as { details?: unknown }).details) ?? String(e);
  }
};

const trailActions = async (tenantId: string) =>
  withGlobal(await getOrm(), async (em) =>
    (await em.find(OperatorTenantLogRow, { tenantId: tenantId as never })).map((r) => r.action),
  );

describe("an operator starts, watches and takes back an academy's erasure", () => {
  it("start, status, cancel: support capability, step-up, reason and typed name; audited", async () => {
    const W = await supportWorld("ersops");
    const reason = "The pilot agreement ended and the academy does not continue";
    const start = (authData: typeof W.operator, academyName = "ersops academy") =>
      support.startOperatorErasure(
        { idempotencyKey: idem(), id: W.tenantId, reason, academyName },
        { authData },
      );

    // Off the support roster: not found. A factor proved too long ago: refused (step-up).
    const billingOnly = await operatorWithCapabilities(["billing"]);
    expect(await code(start(billingOnly))).toBe("not_found");
    const stale = await operatorWithCapabilities(["support"], { fresh: false });
    expect(await code(start(stale))).toBe("permission_denied");
    // The academy's name has to be typed exactly.
    expect(await stable(start(W.operator, "ersops"))).toBe(
      "support_type_academy_name_exactly_to_confirm",
    );

    const started = await start(W.operator);
    expect(started).toMatchObject({ status: "closing", source: "operator", changed: true });
    const watched = await support.operatorErasure({ id: W.tenantId }, { authData: W.operator });
    expect(watched.status).toBe("closing");
    expect(watched.eraseAfter).toBeTruthy();

    const cancel = (authData: typeof W.operator) =>
      support.cancelOperatorErasure(
        {
          idempotencyKey: idem(),
          id: W.tenantId,
          reason: "Started by mistake, the academy renews",
        },
        { authData },
      );
    expect(await code(cancel(billingOnly))).toBe("not_found");
    expect(await code(cancel(stale))).toBe("permission_denied");
    const back = await cancel(W.operator);
    expect(back).toMatchObject({ status: "active", changed: true, eraseAfter: null });
    expect(await trailActions(W.tenantId)).toEqual(
      expect.arrayContaining(["tenant.closure_requested", "tenant.closure_cancelled"]),
    );
  });

  it("an owner's own closure is not the operator's to take back, and the refusal is not on the trail", async () => {
    const W = await supportWorld("ersowner");
    // The owner closes it themself (a fresh authenticator-app factor, the name typed): a real
    // "Confirm it's you" (ACA-3565, identity's shared `completeStepUp`), so the step-up ledger holds
    // the proof the always-asked `closeAcademy` act claims.
    const owner = await completeStepUp(W.owner);
    await tenancy.closeAcademy(
      { idempotencyKey: idem(), academyName: "ersowner academy" },
      { authData: owner },
    );
    expect(
      await stable(
        support.cancelOperatorErasure(
          { idempotencyKey: idem(), id: W.tenantId, reason: "Trying to cancel the owner's own" },
          { authData: W.operator },
        ),
      ),
    ).toBe("support_erasure_owner_started");
    expect(await trailActions(W.tenantId)).not.toContain("tenant.closure_cancelled");
    expect((await tenancy.operatorErasureStatus({ tenantId: W.tenantId })).status).toBe("closing");
  });

  it("the written confirmation exists only once the academy is erased", async () => {
    const W = await supportWorld("ersconf");
    expect(
      await stable(
        support.operatorErasureConfirmation({ id: W.tenantId }, { authData: W.operator }),
      ),
    ).toBe("support_erasure_confirmation_not_found");
    const billingOnly = await operatorWithCapabilities(["billing"]);
    expect(
      await code(
        support.operatorErasureConfirmation({ id: W.tenantId }, { authData: billingOnly }),
      ),
    ).toBe("not_found");
  });
});
