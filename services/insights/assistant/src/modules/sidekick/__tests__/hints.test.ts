import { newPublicId } from "@academorix/db";
import { AI_NOTICE_VERSION, EMPTY_AI_HINT_STATE } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, assistant, config, settings } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import {
  buildTestWorld,
  type TestWorld,
} from "../../../../../../academy/people/src/__tests__/testing";

/*
 * The hint endpoints (plan ai-full-scope §5): the server applies the frequency rules when the app
 * is about to show a hint (3 unused showings, 3 a day, stopped after "Don't suggest this" or 2
 * uses), Reset clears them, and each member's counters are their own user setting (another
 * member's are never reachable). With `ai.hints` off every endpoint answers not_found
 * (notifications/ai-hints.test.ts covers the inbox side and the flag-off delivery).
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

let A: TestWorld;
let mona: AuthData;
let sara: AuthData;

const shown = (who: AuthData, kind = "family.billing") =>
  assistant.aiHintShown({ idempotencyKey: idem(), kind }, { authData: who });

beforeAll(async () => {
  A = await buildTestWorld("aihints");
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: A.owner },
  );
  mona = A.guardianAuth(newPublicId("user"), "Mona");
  sara = A.guardianAuth(newPublicId("user"), "Sara");
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: A.tenantId,
      key: "ai.hints",
      value: true,
      reason: "test",
    },
    { authData: operator },
  );
});

describe("hint frequency (server side)", () => {
  it("shows a kind at most 3 times while unused, and 3 hints a day in all", async () => {
    expect((await shown(mona)).show).toBe(true);
    expect((await shown(mona)).show).toBe(true);
    const third = await shown(mona);
    expect(third.show).toBe(true);
    expect(third.state.kinds["family.billing"]).toEqual({ shown: 3, used: 0, off: false });
    // The daily cap is reached too: another kind waits for tomorrow.
    expect((await shown(mona, "family.week")).show).toBe(false);
    const fourth = await shown(mona);
    expect(fourth.show).toBe(false);
    expect(fourth.state.kinds["family.billing"]?.shown).toBe(3);
  });

  it("Reset clears the counters; Don't suggest this stops a kind; 2 uses stop it", async () => {
    const reset = await assistant.resetAiHints({ idempotencyKey: idem() }, { authData: mona });
    expect(reset.state).toEqual(EMPTY_AI_HINT_STATE);
    expect((await assistant.aiHints({ authData: mona })).state).toEqual(EMPTY_AI_HINT_STATE);

    await assistant.aiHintDismissed(
      { idempotencyKey: idem(), kind: "family.week" },
      { authData: mona },
    );
    expect((await shown(mona, "family.week")).show).toBe(false);

    expect((await shown(mona, "family.todo")).show).toBe(true);
    await assistant.aiHintUsed({ idempotencyKey: idem(), kind: "family.todo" }, { authData: mona });
    const used = await assistant.aiHintUsed(
      { idempotencyKey: idem(), kind: "family.todo" },
      { authData: mona },
    );
    expect(used.state.kinds["family.todo"]?.used).toBe(2);
    expect((await shown(mona, "family.todo")).show).toBe(false);
  });

  it("refuses an unknown or special-category kind", async () => {
    await expect(shown(mona, "safeguarding.case")).rejects.toMatchObject({ code: "not_found" });
    await expect(shown(mona, "medical.note")).rejects.toMatchObject({ code: "not_found" });
  });

  it("another member's counters are unreachable: each member reads and writes only their own", async () => {
    await shown(mona, "family.billing");
    const theirs = await assistant.aiHints({ authData: sara });
    expect(theirs.state).toEqual(EMPTY_AI_HINT_STATE);
    // Sara's reset never touches Mona's counters.
    await assistant.resetAiHints({ idempotencyKey: idem() }, { authData: sara });
    expect((await assistant.aiHints({ authData: mona })).state).not.toEqual(EMPTY_AI_HINT_STATE);
    // The setting holds coded kinds and counts only: anything else is refused.
    await expect(
      settings.putValue(
        {
          idempotencyKey: idem(),
          scope: "user",
          key: "ai.hints.state",
          value: { ...EMPTY_AI_HINT_STATE, child: "Tariq" },
        },
        { authData: sara },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
