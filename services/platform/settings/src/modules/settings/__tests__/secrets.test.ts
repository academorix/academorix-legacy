import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { settings } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { getOrm } from "../../../database/orm";
import { installTestDefinitions, provisionAcademy } from "../../../__tests__/test-fixtures";

/*
 * Secrets are write-only (spec 049 Property 7) and the sentinel (5.4): a recognisable plaintext
 * is written, then every client-facing response, every stored row (history, values, keys) and
 * the service's source are checked for it. Only `readSecret`, for the declaring module,
 * returns it.
 */

const SENTINEL = "sentinel-PLAINTEXT-7f3a91";
type Academy = Awaited<ReturnType<typeof provisionAcademy>>;
let A: Academy;

beforeAll(async () => {
  installTestDefinitions();
  A = await provisionAcademy("sec");
});

describe("secret settings", () => {
  it("are write-only: the response carries only { set, setAt, setBy }", async () => {
    const e = await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "zztest.provider.credentials",
        value: SENTINEL,
      },
      { authData: A.owner },
    );
    expect(e.value).toBeNull();
    expect(e.inherited).toBeNull();
    expect(e.secret).toMatchObject({ set: true, setBy: A.owner.userID });
    const set = await settings.effective({ scope: "tenant" }, { authData: A.owner });
    expect(JSON.stringify(set)).not.toContain(SENTINEL);
    const one = await settings.effectiveValue(
      { key: "zztest.provider.credentials", scope: "tenant" },
      { authData: A.owner },
    );
    expect(JSON.stringify(one)).not.toContain(SENTINEL);
  });

  it("are stored as ciphertext; history and audit diffs read 'set' / 'cleared'", async () => {
    const orm = await getOrm();
    const dump = await withTenant(orm, { tenantID: A.tenantId }, async (em) => {
      const out: unknown[] = [];
      for (const t of ["scope_values", "value_history", "secret_values", "tenant_data_keys"])
        out.push(await em.execute(`SELECT * FROM ${t}`));
      return JSON.stringify(out);
    });
    expect(dump).not.toContain(SENTINEL);
    const h = await settings.history(
      { key: "zztest.provider.credentials", scope: "tenant" },
      { authData: A.owner },
    );
    expect(h.items[0]).toMatchObject({ before: null, after: "set" });
  });

  it("plaintext only to the declaring module through the internal endpoint", async () => {
    expect(
      await settings.readSecret(
        { caller: "notifications", key: "zztest.provider.credentials" },
        { authData: A.owner },
      ),
    ).toEqual({ value: SENTINEL });
    await expect(
      settings.readSecret(
        { caller: "commerce", key: "zztest.provider.credentials" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      settings.readSecret(
        { caller: "identity", key: "security.password.minLength" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("clearing removes the ciphertext and audits 'cleared'", async () => {
    const e = await settings.resetValue(
      { idempotencyKey: idem(), scope: "tenant", key: "zztest.provider.credentials" },
      { authData: A.owner },
    );
    expect(e.secret).toEqual({ set: false, setAt: null, setBy: null });
    expect(
      await settings.readSecret(
        { caller: "notifications", key: "zztest.provider.credentials" },
        { authData: A.owner },
      ),
    ).toEqual({ value: null });
  });

  it("sentinel: the service never logs, traces or publishes a value", () => {
    // No log call in the service's sources may receive a value, and the change event type
    // has no value field (events.ts). A static guard: no `log.` / `console.` call at all.
    const dir = import.meta.dirname;
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts") && !n.endsWith(".test.ts"))) {
      const src = readFileSync(join(dir, f), "utf8");
      expect({ f, logs: /\b(log|console)\.(info|debug|warn|error|log)\(/.test(src) }).toEqual({
        f,
        logs: false,
      });
    }
    const events = readFileSync(join(dir, "../../../infra/topics.ts"), "utf8");
    expect(events).not.toMatch(/^\s+value\??:/m);
  });
});
