import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { notifications, settings } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../service-kit/testing";
import {
  buildTestWorld,
  type TestWorld,
} from "../../../../../../academorix/people/src/__tests__/testing";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { smsCredentialsKey } from "../functions/settings-definitions.function";

/*
 * ACA-2676: the academy's SMS provider credentials have their own permission,
 * `notifications.providers.manage` (owner / admin by default; guests of an organization that
 * requires single sign-on never hold it, iam org-guest-grant-rule.ts). Holding
 * `notifications.settings.edit` (a branch manager's notification defaults, which a guest may hold)
 * still saves the academy's defaults, but writes, replaces or clears no credential on any path:
 * the SMS provider page and the generic settings write and reset. A refused write leaves no
 * stored value, no history row and no audit event. Every provider call is unreachable here: no
 * write in this file verifies, so nothing leaves the machine.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
  }
};

const VALUES = {
  accountSid: "AC-aca2676",
  apiKeySid: "SK-aca2676",
  apiKeySecret: "key-secret-aca2676",
  authToken: "tok-aca2676-value",
};

let W: TestWorld;
/** A member holding exactly `notifications.settings.edit` at the academy root (what a guest may hold). */
let defaultsEditor: ReturnType<typeof authAs>;

beforeAll(async () => {
  W = await buildTestWorld("smscredperm");
  defaultsEditor = authAs({
    tenantID: W.tenantId,
    name: "Ghada Guest",
    grants: [
      {
        ...grant("owner", W.rootPath),
        role: null,
        permission: "notifications.settings.edit",
      },
    ],
  });
});

afterEach(() => vi.restoreAllMocks());

const credentialAudits = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.filter(([m]) => {
    if (typeof m !== "object" || m === null || !("action" in m) || !("target" in m)) return false;
    const target = m.target;
    const id =
      typeof target === "object" && target !== null && "id" in target ? String(target.id) : "";
    return (
      m.action === "provider_config.credentials_set" ||
      id.startsWith("notifications.providers.sms.")
    );
  });

const twilioStatus = () =>
  settings.moduleSecretStatus({
    caller: "notifications",
    tenantId: W.tenantId,
    key: smsCredentialsKey("twilio"),
  });

const twilioHistory = () =>
  settings.history({ key: smsCredentialsKey("twilio"), scope: "tenant" }, { authData: W.owner });

describe("SMS provider credentials need notifications.providers.manage (ACA-2676)", () => {
  it("a member with notification defaults still saves them", async () => {
    const next = await notifications.updateNotificationDefaults(
      { idempotencyKey: idem(), quietHours: { enabled: true, start: "21:30", end: "06:30" } },
      { authData: defaultsEditor },
    );
    expect(next.quietHours).toEqual({ enabled: true, start: "21:30", end: "06:30" });
  });

  it("but is refused the credentials on every path: no value, no history, no audit", async () => {
    const audit = vi.spyOn(auditRecorded, "publish");
    expect(
      await code(
        notifications.setSmsProviderCredentials(
          { idempotencyKey: idem(), provider: "twilio", values: VALUES },
          { authData: defaultsEditor },
        ),
      ),
    ).toBe("permission_denied");
    // The generic settings write and reset check the key's own permission, not the page's.
    expect(
      await code(
        settings.putValue(
          {
            idempotencyKey: idem(),
            scope: "tenant",
            key: smsCredentialsKey("twilio"),
            value: JSON.stringify(VALUES),
          },
          { authData: defaultsEditor },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        settings.resetValue(
          { idempotencyKey: idem(), scope: "tenant", key: smsCredentialsKey("twilio") },
          { authData: defaultsEditor },
        ),
      ),
    ).toBe("permission_denied");
    expect((await twilioStatus()).set).toBe(false);
    expect((await twilioHistory()).items).toEqual([]);
    expect(credentialAudits(audit)).toEqual([]);
  });

  it("the built-in branch manager keeps notification defaults and is refused the credentials", async () => {
    expect(
      await code(
        notifications.updateNotificationDefaults(
          { idempotencyKey: idem(), digestAt: "18:30" },
          { authData: W.branchManager },
        ),
      ),
    ).toBe("ok");
    expect(
      await code(
        notifications.setSmsProviderCredentials(
          { idempotencyKey: idem(), provider: "twilio", values: VALUES },
          { authData: W.branchManager },
        ),
      ),
    ).toBe("permission_denied");
    expect((await twilioStatus()).set).toBe(false);
  });

  it("an admin writes them: stored sealed, never echoed, audited by field name only", async () => {
    // As the SMS page does it (and sms.test.ts): the academy's provider and own account first; the
    // view reports the credentials of the academy's own provider.
    const cfg = await notifications.smsProviderConfig({ authData: W.admin });
    await notifications.updateSmsProviderConfig(
      {
        idempotencyKey: idem(),
        version: cfg.version,
        provider: "twilio",
        accountModel: "byo",
        sender: `MG${"a".repeat(32)}`,
      },
      { authData: W.admin },
    );
    const audit = vi.spyOn(auditRecorded, "publish");
    const view = await notifications.setSmsProviderCredentials(
      { idempotencyKey: idem(), provider: "twilio", values: VALUES },
      { authData: W.admin },
    );
    expect(view.credentials.set).toBe(true);
    expect(view.canEditCredentials).toBe(true);
    expect(JSON.stringify(view)).not.toContain(VALUES.authToken);
    expect((await twilioStatus()).set).toBe(true);
    const audits = credentialAudits(audit);
    expect(audits.length).toBeGreaterThan(0);
    expect(JSON.stringify(audits)).not.toContain(VALUES.authToken);
    expect(JSON.stringify(audits)).not.toContain(VALUES.apiKeySecret);
  });

  it("a member with notification defaults can't replace or clear the admin's credentials", async () => {
    const before = await twilioStatus();
    expect(before.set).toBe(true);
    const historyBefore = (await twilioHistory()).items.length;
    const audit = vi.spyOn(auditRecorded, "publish");
    expect(
      await code(
        notifications.setSmsProviderCredentials(
          { idempotencyKey: idem(), provider: "twilio", values: { ...VALUES, authToken: "other" } },
          { authData: defaultsEditor },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        settings.resetValue(
          { idempotencyKey: idem(), scope: "tenant", key: smsCredentialsKey("twilio") },
          { authData: defaultsEditor },
        ),
      ),
    ).toBe("permission_denied");
    const after = await twilioStatus();
    expect(after).toEqual(before);
    expect((await twilioHistory()).items).toHaveLength(historyBefore);
    expect(credentialAudits(audit)).toEqual([]);
  });

  it("the view tells the console who may write them", async () => {
    expect((await notifications.smsProviderConfig({ authData: W.owner })).canEditCredentials).toBe(
      true,
    );
    // settings.tenant.view alone reads nothing here; marketing.view reads the view, never edits.
    const reader = authAs({
      tenantID: W.tenantId,
      name: "Mona Marketing",
      grants: [{ ...grant("owner", W.rootPath), role: null, permission: "marketing.view" }],
    });
    const seen = await notifications.smsProviderConfig({ authData: reader });
    expect(seen.canEdit).toBe(false);
    expect(seen.canEditCredentials).toBe(false);
  });
});
